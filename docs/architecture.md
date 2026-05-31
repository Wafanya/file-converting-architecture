# Архітектура системи конвертації документів

Цей документ описує **актуальну** архітектуру: **Auth Service :3003**, Gateway proxy, JWT, fair queue, SSE proxy.

> **Demo:** http://localhost:3000/demo — live-діаграма та вкладка «Архітектура»

---

## Огляд системи

```mermaid
flowchart LR
  Client[Клієнт JWT]
  API[API_Gateway :3000]
  Auth[Auth_Service :3003]
  Conv[Conversion_Service :3001]
  Notif[Notification_Service :3002]
  DB[(PostgreSQL)]
  Redis[Redis_PubSub]
  CC[CloudConvert]

  Client -->|"POST /auth/*"| API
  API -->|"proxy"| Auth
  Auth --> DB
  Client -->|"POST /conversions Bearer"| API
  Client -->|"GET /events SSE proxy"| API
  API -->|"proxy stream"| Notif
  API --> DB
  API -->|"job.updated + queue.tick"| Redis
  Redis -->|"queue.tick"| Conv
  Conv -->|"claim queued"| DB
  Conv --> CC
  Conv -->|"job.updated"| Redis
  Redis --> Notif
  Notif --> API
```

---

## Сервіси та їх ролі

### 1. API Gateway (`:3000`)

**Публічний API для клієнта (єдина точка входу):**

- `POST /auth/register`, `POST /auth/login`, `GET /auth/me` — **proxy** → Auth Service :3003
- JWT guard на `/conversions/*` (локальна валідація, shared `JWT_SECRET`)
- `POST /conversions` — один файл → job `queued`
- `POST /conversions/batch` — до 50 файлів, усі в чергу (без 429 на batch)
- `GET /conversions`, `GET /conversions/:id`, `GET /status`, `GET /result`
- `GET /conversions/:id/events` — **SSE proxy** до Notification Service
- `POST /conversions/:id/cancel` — скасування лише `queued`

**Внутрішня логіка upload:**

1. JWT → `userId` (або `anonymous` якщо `AUTH_REQUIRED=false`)
2. Перевірка queue capacity (`MAX_QUEUED_JOBS_PER_USER`, `MAX_QUEUED_JOBS_TOTAL`)
3. Файл → `uploads/{jobId}/input.*`
4. PostgreSQL INSERT (`status: queued`, `userId`)
5. Redis `job.updated` (queued) + `job.queue.tick`
6. Відповідь `{ jobId, status: "queued" }` — миттєво

**Чому не CloudConvert тут:** довга робота винесена в Conversion Service; gateway не блокує HTTP.

---

### 2. Auth Service (`:3003`)

**Окремий мікросервіс автентифікації:**

- `POST /auth/register`, `POST /auth/login` — bcrypt + JWT
- `GET /auth/me` — поточний user з Bearer token
- Таблиця `users` у PostgreSQL
- Клієnt **не ходить напряму** — лише через Gateway proxy на :3000

Gateway валідує JWT на `/conversions/*` **локально** (той самий `JWT_SECRET`), без HTTP до Auth на кожен upload.

---

### 3. Conversion Service (`:3001`)

**Fair queue scheduler** (не слухає `job.created`):

- Підписка на `job.queue.tick` + interval (`FAIR_QUEUE_INTERVAL_MS`, default 500ms)
- Round-robin між `userId`: claim найстаріший `queued` → `in_progress`
- Ліміти: `MAX_CONCURRENT_CONVERSIONS`, `MAX_JOBS_PER_USER_CONCURRENT`
- `processClaimedJob` → CloudConvert (або mock) → `done` / `failed`
- Публікує `job.updated` у Redis на кожну зміну статусу

**HTTP:** лише `GET /health` — клієнт сюди не ходить.

---

### 4. Notification Service (`:3002`)

- `GET /conversions/:id/events` — SSE (напряму або через proxy gateway)
- Subscribe Redis `job.updated`, фільтр по `jobId`
- Події: `status` (queued, in_progress), `completed`, `failed`

**Чому окремий сервіс:** long-lived SSE не конкурує з upload на gateway.

---

## Інфраструктура

### PostgreSQL — source of truth

Таблиця `conversion_jobs` + `users` (Auth Service):

```
conversion_jobs: id, userId, originalFileName, sourceFormat, targetFormat, status,
  cloudConvertJobId, inputFilePath, resultFileUrl, error, metadata, createdAt, updatedAt
users: id, email, passwordHash, createdAt
```

**Статуси:** `queued` → `in_progress` → `done` | `failed`

Для `queued` у `GET /status`: `queuePosition`, `jobsAhead`.

### Redis Pub/Sub — сигналізація

| Канал | Хто публікує | Хто слухає | Зміст |
|-------|-------------|------------|-------|
| `job.queue.tick` | API Gateway | Conversion scheduler | «перевір чергу» |
| `job.updated` | Gateway + Conversion | Notification | `{ jobId, status, downloadUrl?, error? }` |

> **`job.created` не використовується.** Нові job-и лише в PostgreSQL; scheduler claim-ить з БД.

### CloudConvert

Conversion Service: upload → job → poll → download → `uploads/{jobId}/result.{format}`.

Mock (`CLOUDCONVERT_MOCK=true`): ~2.5 с, копія файлу без API.

---

## Приклад: повний flow одного job

### Крок 1 — Upload (API Gateway)

```bash
curl -X POST http://localhost:3000/conversions \
  -H "Authorization: Bearer TOKEN" \
  -F "file=@contract.docx" \
  -F "targetFormat=pdf"
```

```
1. JWT → userId
2. Файл → uploads/{jobId}/input.docx
3. INSERT PostgreSQL: status=queued
4. PUBLISH job.updated (queued)
5. PUBLISH job.queue.tick
6. Response 201: { jobId, status: "queued" }
```

### Крок 2 — Fair queue (Conversion Service)

```
Scheduler tick / queue.tick
  → round-robin userId
  → claim queued → in_progress (optimistic UPDATE)
  → PUBLISH job.updated (in_progress)
  → CloudConvert / mock
  → UPDATE done + result file
  → PUBLISH job.updated (done, downloadUrl)
```

### Крок 3 — SSE (через gateway)

```bash
curl -N "http://localhost:3000/conversions/JOB_ID/events?access_token=TOKEN"
```

```
Browser → API :3000/events (proxy)
       → Notification :3002/events
Redis job.updated → Notification → stream → API → Browser

event: status     → queued / in_progress
event: completed  → done + downloadUrl
```

### Крок 4 — Polling (опційно)

```bash
curl http://localhost:3000/conversions/JOB_ID/status
```

Читає PostgreSQL — той самий стан, що в SSE.

### Крок 5 — Download

```bash
curl -O http://localhost:3000/conversions/JOB_ID/result
```

---

## Sequence diagram

```mermaid
sequenceDiagram
  participant C as Клієнт
  participant API as API_Gateway
  participant DB as PostgreSQL
  participant R as Redis
  participant Conv as Conversion_Scheduler
  participant CC as CloudConvert
  participant Notif as Notification

  C->>API: POST /conversions (JWT)
  API->>DB: INSERT queued
  API->>R: job.updated + queue.tick
  API->>C: { jobId, queued }

  C->>API: GET /events (SSE proxy)
  API->>Notif: upstream SSE

  R->>Conv: queue.tick
  Conv->>DB: claim → in_progress
  Conv->>R: job.updated
  R->>Notif: job.updated
  Notif->>API: SSE status
  API->>C: SSE status

  Conv->>CC: convert
  Conv->>DB: done
  Conv->>R: job.updated done
  Notif->>API: SSE completed
  API->>C: SSE completed

  C->>API: GET /result
  API->>C: file
```

---

## Типи комунікації

| Тип | Де | Навіщо |
|-----|-----|--------|
| **Sync HTTP** | Клієнт ↔ Gateway | auth, upload, batch, status, result |
| **SSE proxy** | Gateway ↔ Notification | один origin `:3000` для EventSource |
| **Async Pub/Sub** | Між сервісами | queue tick, status push |
| **SQL claim** | Conversion ↔ PostgreSQL | fair queue, source of truth |

---

## Порти та endpoints

| Сервіс | Порт | Endpoints |
|--------|------|-----------|
| API Gateway | 3000 | `/auth/*`, `/conversions/*`, `/demo`, `/health` |
| Conversion Service | 3001 | `/health` + background scheduler |
| Notification Service | 3002 | `/conversions/:id/events`, `/health` |
| PostgreSQL | 5432 | internal |
| Redis | 6379 | internal |

---

## Реалізовані фази

| Фаза | Статус | Що додано |
|------|--------|-----------|
| 1–6 | ✅ | Скелет, gateway, conversion, notification, result, demo |
| 7 | ✅ | list, detail, cancel, metadata |
| 8–10 | ✅ | retry, SSE proxy :3000 |
| 11 | ✅ | JWT auth, ownership per userId |
| 12 | ✅ | Fair queue (round-robin), batch 50, `queued` status |
