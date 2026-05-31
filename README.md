# Document Conversion Microservices

Мікросервісна система конвертації документів (NestJS + PostgreSQL + Redis + CloudConvert).

## Швидкий старт

```bash
cp .env.example .env
# Додайте CloudConvert API key у .env
docker compose up --build
```

**Demo-сторінка:** [http://localhost:3000/demo](http://localhost:3000/demo)

## CloudConvert API key

1. Зареєструйтесь на [cloudconvert.com](https://cloudconvert.com)
2. Створіть API key
3. Додайте в `.env`: `CLOUDCONVERT_API_KEY=ваш_ключ`

### Mock-режим (без витрати кредитів)

Поки тестуєте систему локально, у `.env` залиште:

```env
CLOUDCONVERT_MOCK=true
```

Conversion Service **не викликає** CloudConvert API — імітує затримку ~2.5 сек і копіює файл як «результат». Усі інші частини (Redis, SSE, status, download) працюють як у production.

Коли будете готові до справжньої конвертації:

```env
CLOUDCONVERT_MOCK=false
```

і перезапустіть: `docker compose up --build`

## Перевірка

```bash
curl http://localhost:3000/health
curl http://localhost:3001/health
curl http://localhost:3002/health

curl -X POST http://localhost:3000/conversions \
  -F "file=@example.docx" \
  -F "targetFormat=pdf"

curl http://localhost:3000/conversions/JOB_ID/status
curl -N http://localhost:3002/conversions/JOB_ID/events
curl -O http://localhost:3000/conversions/JOB_ID/result
```

## Архітектура

Детальний опис: [docs/architecture.md](docs/architecture.md)

## Сервіси

| Сервіс | Порт | Опис |
|--------|------|------|
| api-gateway | 3000 | HTTP API, upload, status, result |
| conversion-service | 3001 | CloudConvert worker |
| notification-service | 3002 | SSE events |

## Фази реалізації

| Фаза | Статус |
|------|--------|
| 1 — Скелет + Docker | ✅ |
| 2 — API Gateway (upload, status) | ✅ |
| 3 — Conversion + CloudConvert | ✅ |
| 4 — Notification SSE | ✅ |
| 5 — GET /result | ✅ |
| 6 — Docs + demo | ✅ |
