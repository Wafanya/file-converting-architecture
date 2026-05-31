# 📄⚙️ Мікросервісна система конвертації документів

## 🎯 Основне завдання

Розробити backend-систему, яка дозволяє:

- завантажити файл для конвертації;
- створити job на конвертацію;
- передати файл у CloudConvert;
- відстежувати статус конвертації;
- отримати результат після завершення;
- підписатися на подію про завершення конвертації через SSE;
- Запустити всю систему локально однією командою (docker-compose).

---

## ✅ Що має бути результатом цього ДЗ?

На виході має бути репозиторій, який містить:

- 2–3 мікросервіси;
- `docker-compose.yml`;
- `README.md` (інструкція запуску);
- приклади API-запитів;
- короткий опис архітектури;
- Інтеграція з CloudConvert.

**Система має підніматися однією командою:**

```bash
docker compose up --build
```

---

## 🧩 Варіант на 2 мікросервіси

### 1) API Service

Відповідає за:

- прийом HTTP-запитів;
- завантаження файлів;
- створення conversion job;
- повернення `jobId`;
- перевірку статусу job;
- endpoint для отримання результату;
- SSE endpoint для підписки на події.

### 2) Conversion Service

Відповідає за:

- обробку conversion job;
- інтеграцію з CloudConvert;
- оновлення статусу job;
- обробку помилок;
- збереження результату конвертації.

---

## 🧩 Варіант на 3 мікросервіси

### 1) API Gateway / File Service

Відповідає за:

- HTTP API;
- upload файлів;
- створення job;
- базову валідацію запитів;
- взаємодію з іншими сервісами.

### 2) Conversion Service

Відповідає за:

- інтеграцію з CloudConvert;
- запуск конвертації;
- polling або обробку результату від CloudConvert;
- оновлення статусу job;
- retry logic, якщо реалізовано.

### 3) Notification Service

Відповідає за:

- SSE-підписки;
- відправку подій клієнтам;
- повідомлення про зміну статусу job;
- повідомлення про успішне або неуспішне завершення конвертації.

---

# 🧠 Логіка

## 1) Завантаження файлу для конвертації

Потрібно реалізувати endpoint:

```
POST /conversions
```

Альтернативний варіант:

```
POST /files/convert
```

Endpoint має приймати:

- файл;
- цільовий формат конвертації;
- опціональні metadata.

Приклад запиту:

```bash
curl -X POST http://localhost:3000/conversions \
  -F "file=@example.docx" \
  -F "targetFormat=pdf"
```

Очікувана відповідь:

```json
{
  "jobId": "job_123",
  "status": "in_progress"
}
```

---

## 2) Перевірка статусу job

Потрібно реалізувати endpoint:

```
GET /conversions/:jobId/status
```

Можливі статуси:

```
pending
in_progress
done
failed
```

Приклад відповіді для job в процесі:

```json
{
  "jobId": "job_123",
  "status": "in_progress",
  "createdAt": "2026-05-27T10:00:00.000Z",
  "updatedAt": "2026-05-27T10:01:15.000Z"
}
```

Приклад відповіді для завершеної job:

```json
{
  "jobId": "job_123",
  "status": "done",
  "downloadUrl": "http://localhost:3000/conversions/job_123/result"
}
```

Приклад відповіді для failed job:

```json
{
  "jobId": "job_123",
  "status": "failed",
  "error": "CloudConvert conversion failed"
}
```

---

## 3) SSE endpoint для підписки на події

Потрібно реалізувати endpoint:

```
GET /conversions/:jobId/events
```

Endpoint має працювати через **Server-Sent Events**.

Він має повідомляти клієнта про зміну статусу job:

```
event: status
data: {"jobId":"job_123","status":"in_progress"}
```

Коли job завершена успішно:

```
event: completed
data: {"jobId":"job_123","status":"done","downloadUrl":"http://localhost:3000/conversions/job_123/result"}
```

Коли job завершена з помилкою:

```
event: failed
data: {"jobId":"job_123","status":"failed","error":"Conversion failed"}
```

> **SSE endpoint ДУЖЕ зручно дебажити прямо в браузері.** Для цього достатньо відкрити лінку:
> ```
> http://localhost:3000/conversions/{jobId}/events
> ```
> Браузер буде тримати з'єднання відкритим і показувати події, які приходять із сервера.

---

## 4) Отримання результату конвертації

Рекомендовано реалізувати endpoint:

```
GET /conversions/:jobId/result
```

Endpoint має:

- повернути готовий файл;
- або зробити redirect на URL результату;
- або повернути JSON з посиланням на файл.

Приклад відповіді:

```json
{
  "jobId": "job_123",
  "status": "done",
  "downloadUrl": "https://..."
}
```

Якщо файл ще не готовий:

```json
{
  "jobId": "job_123",
  "status": "in_progress",
  "message": "File is not ready yet"
}
```

---

# ⭐ Додаткові endpoints (НЕ ОБОВ'ЯЗКОВО, але дуже бажано)

## 1) Список conversion jobs

```
GET /conversions
```

Приклад відповіді:

```json
[
  {
    "jobId": "job_123",
    "sourceFormat": "docx",
    "targetFormat": "pdf",
    "status": "done",
    "createdAt": "2026-05-27T10:00:00.000Z"
  }
]
```

---

## 2) Детальна інформація про job

```
GET /conversions/:jobId
```

Приклад відповіді:

```json
{
  "jobId": "job_123",
  "originalFileName": "contract.docx",
  "sourceFormat": "docx",
  "targetFormat": "pdf",
  "status": "done",
  "cloudConvertJobId": "cloudconvert-job-id",
  "downloadUrl": "http://localhost:3000/conversions/job_123/result",
  "createdAt": "2026-05-27T10:00:00.000Z",
  "updatedAt": "2026-05-27T10:02:30.000Z"
}
```

---

## 3) Скасування job

```
POST /conversions/:jobId/cancel
```

Альтернативний варіант:

```
DELETE /conversions/:jobId
```

Цю функцію можна реалізувати як додаткову. Якщо CloudConvert job вже запущена і її неможливо скасувати, достатньо описати це обмеження в README.

---

## 4) Healthcheck endpoints

Кожен мікросервіс має мати endpoint:

```
GET /health
```

Приклад відповіді:

```json
{
  "status": "ok",
  "service": "conversion-service"
}
```

---

## 🗄️ Зберігання стану job

Потрібно зберігати інформацію про conversion jobs.

Можливі варіанти:

- PostgreSQL;
- Redis;
- SQLite;
- in-memory storage.

Рекомендований варіант:

```
PostgreSQL або Redis
```

Якщо використовується `in-memory storage`, **потрібно явно описати** обмеження такого підходу в README.

---

## 🧾 Приклад можливої моделі conversion job

```typescript
{
  id: string;
  originalFileName: string;
  sourceFormat: string;
  targetFormat: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
  cloudConvertJobId?: string;
  inputFilePath?: string;
  resultFileUrl?: string;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}
```

---

# 🧪 Optional завдання

## 1) Rate limiter для processing jobs

Реалізувати обмеження кількості conversion jobs, які одночасно або за певний період відправляються в CloudConvert.

Приклади лімітів:

```
Не більше 30 активних conversion jobs одночасно
```

або

```
Не більше 30 conversion requests за хвилину
```

Можливі варіанти реалізації:

- Redis;
- queue;
- BullMQ;
- in-memory limiter;
- власна проста реалізація.

Очікувана поведінка:

- якщо ліміт не перевищено — job запускається;
- якщо ліміт перевищено — job очікує в черзі;
- або API повертає `429 Too Many Requests`.

Приклад відповіді:

```json
{
  "statusCode": 429,
  "message": "Rate limit exceeded. Please try again later."
}
```

---

# 📝 Що має містити README?

## 1) Як запустити проєкт

```bash
cp .env.example .env
docker compose up --build
```

---

## 2) Як перевірити роботу

Приклад створення conversion job:

```bash
curl -X POST http://localhost:3000/conversions \
  -F "file=@example.docx" \
  -F "targetFormat=pdf"
```

Перевірка статусу:

```bash
curl http://localhost:3000/conversions/job_123/status
```

Отримання результату:

```bash
curl http://localhost:3000/conversions/job_123/result
```

Підписка на SSE events:

```bash
curl http://localhost:3000/conversions/job_123/events
```

Або просто відкрити в браузері:

```
http://localhost:3000/conversions/job_123/events
```

---

## 3) Опис архітектури

У `README.md` або `docs/architecture.md` потрібно описати:

- які сервіси є в системі;
- за що відповідає кожен сервіс;
- як сервіси комунікують між собою;
- де зберігається стан job;
- як відбувається інтеграція з CloudConvert;
- як працює SSE.

---

# 🔁 Приклад user flow

```
1.  Користувач відправляє файл на POST /conversions.
2.  API Service приймає файл.
3.  API Service створює локальну job зі статусом pending.
4.  Conversion Service забирає job в обробку.
5.  Статус job змінюється на in_progress.
6.  Conversion Service створює job у CloudConvert.
7.  CloudConvert виконує конвертацію.
8.  Conversion Service отримує результат.
9.  Статус job змінюється на done або failed.
10. SSE endpoint відправляє подію клієнту.
11. Користувач отримує або завантажує готовий файл.
```

---

# 👩‍💻 Рекомендований стек технологій

| Компонент          | Технологія              | Примітка                                                                  |
| ------------------ | ----------------------- | ------------------------------------------------------------------------- |
| Мова програмування | TypeScript              |                                                                           |
| Backend framework  | NestJS                  | **Це наш основний фреймворк**. Раджу його використовувати для мікросервісів |
| База даних         | PostgreSQL або Redis     |                                                                           |
| Queue / PubSub     | Nats, Redis             |                                                                           |
| Контейнеризація    | Docker + Docker Compose |                                                                           |

---

# ✅ А тепер — про фінальний результат

- [ ] посилання на GitHub / GitLab репозиторій;
- [ ] інструкцію запуску;
- [ ] приклади API-запитів;
- [ ] короткий опис архітектури;
- [ ] скрін або коротке відео демонстрації роботи.
