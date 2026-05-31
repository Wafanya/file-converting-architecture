# Архітектура системи конвертації документів

Цей документ пояснює, **хто з ким спілкується**, **чому саме так**, і показує **конкретний приклад** одного conversion job.

> **Поточний стан проєкту:** реалізовано повний flow — upload, CloudConvert, SSE, download result. Demo: http://localhost:3000/demo

---

## Огляд системи

```mermaid
flowchart LR
  Client[Клієнт]
  API[API_Gateway :3000]
  Conv[Conversion_Service :3001]
  Notif[Notification_Service :3002]
  DB[(PostgreSQL)]
  Redis[Redis_PubSub]
  CC[CloudConvert]

  Client -->|"POST /conversions"| API
  Client -->|"GET /status, /result"| API
  Client -->|"SSE /events"| Notif
  API --> DB
  API -->|"publish job.created"| Redis
  Redis -->|"subscribe job.created"| Conv
  Conv --> DB
  Conv --> CC
  Conv -->|"publish job.updated"| Redis
  Redis -->|"subscribe job.updated"| Notif
  Notif --> Client
```

---

## Сервіси та їх ролі

### 1. API Gateway (`:3000`)

**Що робить:**
- Приймає HTTP-запити від клієнта
- Завантажує файл і зберігає його локально (`uploads/{jobId}/`)
- Створює запис job у PostgreSQL зі статусом `pending`
- Публікує подію `job.created` у Redis
- Повертає клієнту `{ jobId, status }` **одразу** (за ~200 ms)
- Відповідає на `GET /conversions/:jobId/status` і `GET /result` (result — у Фазі 5)

**Куди ходить:**
| Куди | Протокол | Навіщо |
|------|----------|--------|
| PostgreSQL | SQL | Зберегти/прочитати стан job |
| Redis | Pub/Sub | Сказати Conversion Service: «є новий job» |
| Локальний диск | FS | Зберегти uploaded файл |

**Чому не викликає CloudConvert:**
CloudConvert працює хвилини. Якщо викликати його тут — HTTP-запит клієнта «висить» хвилини, worker зайнятий, timeout.

---

### 2. Conversion Service (`:3001`)

**Що робить (Фаза 3 — ще не реалізовано):**
- Слухає Redis-канал `job.created`
- Змінює статус job → `in_progress`
- Відправляє файл у CloudConvert, чекає результат (polling)
- Зберігає результат, змінює статус → `done` або `failed`
- Публікує `job.updated` у Redis

**Куди ходить:**
| Куди | Протокол | Навіщо |
|------|----------|--------|
| Redis | Subscribe `job.created` | Дізнатися про новий job |
| PostgreSQL | SQL | Оновити статус job |
| CloudConvert | HTTPS REST | Конвертувати файл |
| Redis | Publish `job.updated` | Повідомити Notification про зміну статусу |

**Чому окремий сервіс:**
Повільна, важка робота із зовнішнім API. Можна масштабувати окремо (3 conversion workers), не чіпаючи API.

---

### 3. Notification Service (`:3002`)

**Що робить (Фаза 4 — ще не реалізовано):**
- Тримає довгі SSE-з'єднання від клієнтів
- Слухає Redis `job.updated`
- Push-ить події клієntу: `status`, `completed`, `failed`

**Куди ходить:**
| Куди | Протокол | Навіщо |
|------|----------|--------|
| Redis | Subscribe `job.updated` | Дізнатися про зміну статусу |
| Клієnt | SSE | Push подій без polling |

**Чому окремий сервіс:**
SSE тримає з'єднання відкритими хвилини. Якщо тримати їх у API Gateway — upload-запити конкурують за ресурси з long-lived connections.

---

## Інфраструктура

### PostgreSQL — «пам'ять» системи

Зберігає **повний стан** кожного job:

```
id, originalFileName, sourceFormat, targetFormat, status,
cloudConvertJobId, inputFilePath, resultFileUrl, error,
createdAt, updatedAt
```

**Чому PostgreSQL, а не лише Redis:**
- Дані переживають рестарт
- Клієnt може запитати `GET /status` у будь-який момент
- Можна подивитись історію job-ів

### Redis Pub/Sub — «сигналізація»

Передає **миттєві події** між сервісами:

| Канал | Хто публікує | Хто слухає | Зміст |
|-------|-------------|------------|-------|
| `job.created` | API Gateway | Conversion Service | `{ jobId, inputPath, targetFormat, ... }` |
| `job.updated` | Conversion Service | Notification Service | `{ jobId, status, downloadUrl?, error? }` |

**Чому Redis, а не прямий HTTP виклик:**
- API не чекає відповіді від Conversion — одразу відповідає клієntу
- Conversion і Notification **не знають один про одного** — слабке зв'язування (decoupling)
- Легко додати більше workers або нових слухачів

**Важливо:** Redis Pub/Sub не зберігає повідомлення назавжди. Якщо Conversion Service був вимкнений у момент publish — подія загубиться. Тому **PostgreSQL — source of truth**, а Redis — лише «гей, подивись, щось нове».

### CloudConvert — зовнішній сервіс

Не наш код. Conversion Service викликає їх REST API:
1. Upload файлу
2. Create conversion job
3. Poll статусу до `finished`
4. Download результату

---

## Приклад: повний flow одного job

**Сценарій:** користувач конвертує `contract.docx` → `pdf`

### Крок 1 — Upload (API Gateway)

```bash
curl -X POST http://localhost:3000/conversions \
  -F "file=@contract.docx" \
  -F "targetFormat=pdf"
```

**Що відбувається всередині API Gateway:**

```
1. Отримує файл через multipart/form-data
2. Генерує jobId = "a1b2c3d4-..."
3. Зберігає файл → uploads/a1b2c3d4.../input.docx
4. INSERT у PostgreSQL:
     { id: "a1b2c3d4...", status: "pending", sourceFormat: "docx", targetFormat: "pdf" }
5. PUBLISH у Redis (канал job.created):
     { event: "job.created", jobId: "a1b2c3d4...", inputPath: "...", targetFormat: "pdf" }
6. Відповідає клієntу (200ms):
     { "jobId": "a1b2c3d4...", "status": "pending" }
```

**Клієnt отримав jobId і може закрити POST-запит.**

---

### Крок 2 — Перевірка статусу (API Gateway → PostgreSQL)

```bash
curl http://localhost:3000/conversions/a1b2c3d4.../status
```

**Відповідь (на цьому етапі — Фаза 2):**
```json
{
  "jobId": "a1b2c3d4-...",
  "status": "pending",
  "createdAt": "2026-05-31T10:00:00.000Z",
  "updatedAt": "2026-05-31T10:00:00.000Z"
}
```

Статус `pending` — Conversion Service ще не обробив job (Фаза 3).

---

### Крок 3 — Обробка (Conversion Service) — Фаза 3

```
Redis → Conversion Service: job.created { jobId: "a1b2c3d4..." }
  ↓
Conversion Service:
  1. UPDATE PostgreSQL: status = "in_progress"
  2. PUBLISH Redis: job.updated { status: "in_progress" }
  3. POST CloudConvert: upload + create job
  4. Poll CloudConvert кожні 3 сек: "готово?"
  5. Download result.pdf
  6. UPDATE PostgreSQL: status = "done", resultFileUrl = "..."
  7. PUBLISH Redis: job.updated { status: "done", downloadUrl: "..." }
```

---

### Крок 4 — SSE push (Notification Service) — Фаза 4

Клієnt відкриває (у браузері або curl -N):
```
GET http://localhost:3002/conversions/a1b2c3d4.../events
```

```
Notification Service отримує job.updated з Redis
  ↓
SSE → клієnt:
  event: status
  data: {"jobId":"a1b2c3d4...","status":"in_progress"}

  ... через 30 секунд ...

  event: completed
  data: {"jobId":"a1b2c3d4...","status":"done","downloadUrl":"http://localhost:3000/conversions/a1b2c3d4.../result"}
```

---

### Крок 5 — Завантаження результату (API Gateway) — Фаза 5

```bash
curl -O http://localhost:3000/conversions/a1b2c3d4.../result
```

---

## Sequence diagram (повний flow)

```mermaid
sequenceDiagram
  participant C as Клієнт
  participant API as API_Gateway
  participant DB as PostgreSQL
  participant R as Redis
  participant Conv as Conversion_Service
  participant CC as CloudConvert
  participant Notif as Notification_Service

  C->>API: POST /conversions (file)
  API->>DB: INSERT job (pending)
  API->>R: publish job.created
  API->>C: { jobId, status: pending }

  Note over Conv: Фаза 3
  R->>Conv: job.created
  Conv->>DB: UPDATE in_progress
  Conv->>R: publish job.updated
  Conv->>CC: upload + convert
  CC-->>Conv: result
  Conv->>DB: UPDATE done
  Conv->>R: publish job.updated

  Note over Notif: Фаза 4
  C->>Notif: GET /events (SSE)
  R->>Notif: job.updated
  Notif->>C: event: completed

  C->>API: GET /result
  API->>C: file.pdf
```

---

## Чому два типи комунікації?

| Тип | Де використовується | Чому |
|-----|---------------------|------|
| **Sync HTTP** | Клієnt ↔ API Gateway | Швидкі запити: upload, status, download |
| **Async Pub/Sub** | Між сервісами | Не блокувати API; decoupling |
| **SSE push** | Notification → Клієnt | Клієnt не polling-ить status кожні 2 сек |

---

## Порти та endpoints

| Сервіс | Порт | Endpoints |
|--------|------|-----------|
| API Gateway | 3000 | `GET/POST /conversions`, `GET /conversions/:id`, `/:id/status`, `/:id/result`, `/:id/events` (SSE proxy), `/:id/cancel`, `/health`, `/demo` |
| Conversion Service | 3001 | Worker: Redis + CloudConvert + retry |
| Notification Service | 3002 | `GET /conversions/:id/events` (SSE), `/health` |
| PostgreSQL | 5432 | internal |
| Redis | 6379 | internal |

---

## Що реалізовано / що далі

| Фаза | Статус | Що додано |
|------|--------|-----------|
| 1 — Скелет | ✅ | Docker Compose, 3 сервіси, `/health` |
| 2 — API Gateway | ✅ | Upload, PostgreSQL, Redis publish, status |
| 3 — Conversion | ✅ | CloudConvert, polling, job.updated |
| 4 — Notification | ✅ | SSE endpoint |
| 5 — Result | ✅ | GET /result |
| 6 — Docs + demo | ✅ | README, architecture.md, demo UI |
| 7 — Optional endpoints | ✅ | list, detail, cancel, metadata |
| 8 — Rate limiter | ✅ | 429 + Redis per-minute + concurrent |
| 9 — SSE proxy :3000 | ✅ | Proxy до Notification Service |
| 10 — Retry logic | ✅ | CloudConvert up to 3 retries |
