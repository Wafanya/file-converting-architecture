# Document Conversion Microservices

Мікросервісна система конвертації документів (NestJS + PostgreSQL + Redis + CloudConvert).

## Швидкий старт

```bash
cp .env.example .env
# Додайте CloudConvert API key у .env (або залиште CLOUDCONVERT_MOCK=true)
docker compose up --build
```

**Demo-сторінка:** [http://localhost:3000/demo](http://localhost:3000/demo)

---

## CloudConvert — які конвертації

Інтеграція: один [CloudConvert Job](https://cloudconvert.com/apis/file-conversion) = `import/upload` → `convert` → `export/url` ≈ **1 credit** (~ від $0.008/файл).

**PDF → *** (найдешевші за складністю — один convert task):

| Tier | Формати |
|------|---------|
| cheapest | `txt`, `html` |
| standard | `docx`, `doc`, `rtf`, `odt`, `epub`, `csv`, `xlsx` |
| image | `jpg`, `jpeg`, `png` |

**Інші файли (docx, png, …):** → `pdf`, `docx`, `png`, `jpg`

```bash
# Список форматів API
curl http://localhost:3000/conversions/formats
curl http://localhost:3000/conversions/formats/pdf
```

`CLOUDCONVERT_MOCK=true` — без credits (копія файлу). Реальна конвертація: `CLOUDCONVERT_MOCK=false` + `CLOUDCONVERT_API_KEY`.

---

## PostgreSQL і Redis — чи потрібні credentials?

**Ні, окремих акаунтів не потрібно.** У `docker-compose` все локально:

| Сервіс | Credentials | Звідки |
|--------|-------------|--------|
| **PostgreSQL** | `postgres` / `postgres`, DB `conversions` | `docker-compose.yml` (defaults) |
| **Redis** | без пароля | `redis://redis:6379` всередині Docker |

У `.env` можна залишити defaults з `.env.example` — **єдиний зовнішній ключ**, який тобі реально потрібен для продакшен-тесту конвертації, це **`CLOUDCONVERT_API_KEY`**. Також **`JWT_SECRET`** (генеруєш сам).

---

## CloudConvert (API key)

1. API key: [cloudconvert.com/dashboard/api/v2/keys](https://cloudconvert.com/dashboard/api/v2/keys)
2. Додайте в `.env`: `CLOUDCONVERT_API_KEY=ваш_ключ`

### Mock-режим (без витрати кредитів)

```env
CLOUDCONVERT_MOCK=true
```

Conversion Service імітує конвертацію (~2.5 сек). Для справжньої конвертації: `CLOUDCONVERT_MOCK=false`.

---

## API Endpoints

| Method | Endpoint | Опис |
|--------|----------|------|
| POST | `/auth/register` | Реєстрація `{ email, password }` |
| POST | `/auth/login` | Логін → `{ accessToken, userId, email }` |
| GET | `/auth/me` | Поточний юзер (Bearer token) |
| POST | `/conversions` | Upload файлу + `targetFormat` (+ optional `metadata` JSON) |
| POST | `/conversions/batch` | До 50 файлів за раз — усі приймаються в чергу |
| GET | `/conversions` | Список job-ів (останні 100) |
| GET | `/conversions/:jobId` | Детальна інформація |
| GET | `/conversions/:jobId/status` | Статус job |
| GET | `/conversions/:jobId/result` | Завантажити результат |
| GET | `/conversions/:jobId/events` | SSE (proxy → Notification Service) |
| POST | `/conversions/:jobId/cancel` | Скасувати queued job |
| DELETE | `/conversions/:jobId` | Скасувати queued job |
| GET | `/health` | Healthcheck (кожен сервіс) |

**SSE** доступний на `:3000` (proxy) і напряму на `:3002` (Notification Service).

---

## Авторизація (JWT) — Auth Service :3003

**Auth Service** — окремий мікросервіс. Клієnt завжди ходить на **:3000**; Gateway **проксує** `/auth/*` → Auth Service.

Gateway **валідує JWT локально** (shared `JWT_SECRET`) на `/conversions/*`.

```bash
# Через Gateway (рекомендовано)
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"secret12"}'

# Логін
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"secret12"}'
# → { "accessToken": "...", "userId": "uuid", "email": "..." }

# Запити з токеном
curl -X POST http://localhost:3000/conversions \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -F "file=@example.docx" \
  -F "targetFormat=pdf"

# SSE (EventSource не шле headers — token у query)
curl -N "http://localhost:3000/conversions/JOB_ID/events?access_token=YOUR_TOKEN"
```

**Що дає auth:**
- `userId` береться з JWT (не можна підробити `X-User-Id`)
- Кожен бачить лише **свої** job-и (403 на чужі)
- Fair queue працює по `userId` з акаунта

**Env:** `JWT_SECRET`, `JWT_EXPIRES_IN=7d`, `AUTH_REQUIRED=true` (для dev без логіну: `false` → `anonymous`).

---

## Приклади curl

```bash
# Health
curl http://localhost:3000/health
curl http://localhost:3001/health
curl http://localhost:3002/health
curl http://localhost:3003/health

# Створити job (з user id для fair queue)
curl -X POST http://localhost:3000/conversions \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -F "file=@example.docx" \
  -F "targetFormat=pdf"

# Batch — до 50 файлів, усі в чергу без 429
curl -X POST http://localhost:3000/conversions/batch \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -F "files=@a.docx" \
  -F "files=@b.docx" \
  -F "targetFormat=pdf"

# Список job-ів
curl http://localhost:3000/conversions

# Деталі job
curl http://localhost:3000/conversions/JOB_ID

# Статус
curl http://localhost:3000/conversions/JOB_ID/status

# SSE (як у ДЗ — через :3000)
curl -N http://localhost:3000/conversions/JOB_ID/events

# Або напряму Notification Service
curl -N http://localhost:3002/conversions/JOB_ID/events

# Результат
curl -O http://localhost:3000/conversions/JOB_ID/result

# Скасувати (лише queued)
curl -X POST http://localhost:3000/conversions/JOB_ID/cancel
```

---

## Fair queue (round-robin між юзерами)

Замість rate limiter — **черга зі справедливим розподілом**:

1. `POST /conversions` або `/batch` → job одразу `queued` (без 429 на batch)
2. Conversion Service **round-robin** між `userId` — кожен юзер отримує чергу по черзі
3. Scheduler публікує `job.updated` → SSE

**Env (`.env`):**

| Змінна | Default | Опис |
|--------|---------|------|
| `MAX_QUEUED_JOBS_PER_USER` | 100 | Max job-ів у черзі на юзера |
| `MAX_QUEUED_JOBS_TOTAL` | 500 | Max job-ів у черзі загалом |
| `MAX_BATCH_UPLOAD_SIZE` | 50 | Max файлів за один batch upload |
| `MAX_CONCURRENT_CONVERSIONS` | 5 | Max одночасних `in_progress` |
| `MAX_JOBS_PER_USER_CONCURRENT` | 2 | Max паралельних job-ів на юзера |
| `FAIR_QUEUE_INTERVAL_MS` | 500 | Інтервал scheduler tick |

**User ID:** з JWT (`sub` claim) — один акаунт = одна черга в fair queue.

**Batch 50 файлів:** усі приймаються в чергу; клієнт отримує `{ accepted: 50, jobs: [...] }` — без помилки rate limit.

```bash
# Статус queued job показує позицію в черзі
curl http://localhost:3000/conversions/JOB_ID/status
# → { "status": "queued", "queuePosition": 12, "jobsAhead": 11, ... }
```

---

## Скасування job

| Статус | Поведінка |
|--------|-----------|
| `queued` | Скасовується → `failed` + SSE `failed` |
| `in_progress` | **409 Conflict** — CloudConvert job не можна зупинити |
| `done` / `failed` | **400** — вже завершено |

---

## Архітектура

Детальний опис: [docs/architecture.md](docs/architecture.md)

| Сервіс | Порт | Роль |
|--------|------|------|
| api-gateway | 3000 | HTTP entry, JWT guard, auth proxy, conversions, SSE proxy |
| auth-service | 3003 | Register/login, users, JWT issuance |
| conversion-service | 3001 | Fair queue scheduler, CloudConvert worker |
| notification-service | 3002 | SSE push |
| PostgreSQL | 5432 | `conversion_jobs` + `users` |
| Redis | 6379 | Pub/Sub між сервісами |

---

## Зберігання стану

PostgreSQL — `conversion_jobs` + `users` (Auth Service). Redis Pub/Sub — сигналізація між сервісами (не source of truth).

---

## Сервіси та health

Кожен мікросервіс: `GET /health` → `{ "status": "ok", "service": "..." }`
