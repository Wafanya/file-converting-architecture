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

## CloudConvert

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
| POST | `/conversions` | Upload файлу + `targetFormat` (+ optional `metadata` JSON) |
| GET | `/conversions` | Список job-ів (останні 100) |
| GET | `/conversions/:jobId` | Детальна інформація |
| GET | `/conversions/:jobId/status` | Статус job |
| GET | `/conversions/:jobId/result` | Завантажити результат |
| GET | `/conversions/:jobId/events` | SSE (proxy → Notification Service) |
| POST | `/conversions/:jobId/cancel` | Скасувати pending job |
| DELETE | `/conversions/:jobId` | Скасувати pending job |
| GET | `/health` | Healthcheck (кожен сервіс) |

**SSE** доступний на `:3000` (proxy) і напряму на `:3002` (Notification Service).

---

## Приклади curl

```bash
# Health
curl http://localhost:3000/health
curl http://localhost:3001/health
curl http://localhost:3002/health

# Створити job
curl -X POST http://localhost:3000/conversions \
  -F "file=@example.docx" \
  -F "targetFormat=pdf" \
  -F 'metadata={"label":"contract"}'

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

# Скасувати (лише pending)
curl -X POST http://localhost:3000/conversions/JOB_ID/cancel
```

---

## Rate limiter

Обмеження (налаштовуються в `.env`):

- `MAX_CONCURRENT_CONVERSIONS=30` — max одночасних `in_progress` job-ів
- `MAX_CONVERSIONS_PER_MINUTE=30` — max POST `/conversions` за хвилину

При перевищенні:

```json
{
  "statusCode": 429,
  "message": "Rate limit exceeded. Please try again later."
}
```

---

## Скасування job

| Статус | Поведінка |
|--------|-----------|
| `pending` | Скасовується → `failed` + SSE `failed` |
| `in_progress` | **409 Conflict** — CloudConvert job не можна зупинити |
| `done` / `failed` | **400** — вже завершено |

---

## Архітектура

Детальний опис: [docs/architecture.md](docs/architecture.md)

| Сервіс | Порт | Роль |
|--------|------|------|
| api-gateway | 3000 | HTTP API, upload, CRUD jobs, SSE proxy |
| conversion-service | 3001 | CloudConvert worker, retry logic |
| notification-service | 3002 | SSE push |
| PostgreSQL | 5432 | Стан job-ів |
| Redis | 6379 | Pub/Sub між сервісами |

---

## Зберігання стану

PostgreSQL — `conversion_jobs` (persistent). Redis Pub/Sub — сигналізація між сервісами (не source of truth).

---

## Сервіси та health

Кожен мікросервіс: `GET /health` → `{ "status": "ok", "service": "..." }`
