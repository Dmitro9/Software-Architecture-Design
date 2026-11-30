# Лабораторна робота №1: Вимоги, архітектурні стилі та C4

**Предмет:** Проєктування архітектури ПЗ та хмарна інфраструктура  
**Тема системи:** CampusRoom — вебсистема бронювання навчальних кімнат та коворкінгів

## Зміст репозиторію

- `docs/01-system-and-requirements.md` — опис проблеми, межі системи, ролі, сценарії використання, аналіз складності та сценарії якості.
- `docs/adr/0001-modular-monolith.md` — порівняння архітектурних стилів та ADR щодо вибору модульного моноліту.
- `diagrams/c4-context.mmd` — вихідний код діаграми C4 System Context (Mermaid).
- `diagrams/c4-container.mmd` — вихідний код діаграми C4 Container (Mermaid).
- `diagrams/exports/` — експортовані зображення діаграм (PNG).

## Діаграми

### C4 System Context
![C4 System Context](diagrams/exports/c4-context.png)

### C4 Container
![C4 Container](diagrams/exports/c4-container.png)

## Короткий висновок

У межах роботи визначено межі системи **CampusRoom** та сформульовано три вимірювані вимоги до якості: цілісність даних при конкурентному бронюванні, час відгуку API та доступність сервісу. Саме вимога суворої узгодженості (відсутність подвійного бронювання однієї кімнати) та обмежений розмір команди (1 розробник) безпосередньо вплинули на вибір **модульного моноліту** з єдиною реляційною БД PostgreSQL. Така структура дозволяє використовувати локальні ACID-транзакції без розподілених блокувань і зменшує операційну складність розгортання, зберігаючи можливість виділити окремі модулі в мікросервіси при зростанні навантаження.

## Лабораторна робота №2: DDD і доменне ядро з портами й адаптерами

У межах другої роботи визначено піддомени (Core, Supporting, Generic), три обмежені контексти (`Booking`, `Room Catalog`, `Notification`), карту контекстів та єдиний словник термінів, а також реалізовано ізольоване доменне ядро на TypeScript за принципом портів і адаптерів.

- `docs/02-ddd-model.md` — піддомени, обмежені контексти, карта взаємодії, словник термінів (Ubiquitous Language), інваріанти та переходи станів.
- `docs/adr/0002-hexagonal-domain-core.md` — ADR-0002 про ізоляцію доменного ядра.
- `diagrams/context-map.mmd` — карта обмежених контекстів (Mermaid).
- `src/domain/` — доменне ядро:
  - `booking.ts` — корінь агрегату `Booking` (стани `CONFIRMED`, `CANCELLED`, `COMPLETED`, правило скасування за 15 хв).
  - `time-slot.ts` — об'єкт-значення `TimeSlot` (перевірка `end > start` і тривалості 30–240 хв).
  - `events.ts` — доменні події `BookingCreated` та `BookingCancelled`.
  - `booking-repository.ts` — порт репозиторію `BookingRepository`.
- `src/infrastructure/in-memory-booking-repository.ts` — адаптер сховища в пам'яті (`InMemoryBookingRepository`).
- `src/tests/booking.test.ts` — модульні тести (створення агрегату, валідація значень, порушення інваріантів, заборонені переходи станів, генерація подій, збереження й отримання з репозиторію).

### Команди відтворення та запуску тестів

Потрібен **Node.js 20+**.

```bash
npm install
npm test
```
---

## Лабораторна робота №3: Взаємодія компонентів і узгодженість даних. Патерн Saga

Реалізовано локальну симуляцію оркестрованої Saga для процесу **«Резервування слоту кімнати → Планування підтвердження»** з окремим станом кожного учасника, ідемпотентністю за `operation_id`, компенсацією та повторним виконанням після збою компенсації.

- `docs/03-saga-design.md` — опис учасників, власників даних, контрактів команд (`ReserveRoomSlot`, `ReleaseRoomSlot`, `ScheduleConfirmation`) та обмежень після перезапуску процесу.
- `diagrams/saga-sequence.mmd` — діаграма послідовності (Mermaid).
- `src/saga/contracts.ts` — контракти команд, результатів і статусів Saga.
- `src/saga/participants.ts` — учасники `RoomSlotParticipant` та `NotificationParticipant` із власним станом і кешем ідемпотентності.
- `src/saga/orchestrator.ts` — `BookingSagaOrchestrator` із діагностичним журналом та підтримкою `retryCompensation`.
- `src/tests/saga.test.ts` — 4 перевірки: успішний сценарій, відмова другого кроку з компенсацією, ідемпотентність при повторі команд, помилка компенсації (`COMPENSATION_PENDING`) із подальшим успішним повтором.

---

## Команди відтворення та запуску тестів

Потрібен **Node.js 20+**.

```bash
npm install
npm run test:domain   # тести ЛР 2 (5 тестів)
npm run test:saga     # тести ЛР 3 (4 тести + журнали станів)
npm test              # запуск усіх тестів разом (9 тестів)
```

## Лабораторна робота №4: Оцінювання архітектури та багатометриковий вибір конфігурації

- `docs/04-architecture-evaluation.md` — аналіз ризиків, чутливих параметрів і компромісів (ATAM), порівняння трьох конфігурацій розміщення (A1 Single-VM, A2 Managed PaaS + Managed DB, A3 K8s Microservices) за 4 критеріями, розрахунок нормованих втрат та інтегральної оцінки $J$ для двох наборів ваг, аналіз вигод і витрат (CBAM).
- `docs/adr/0003-deployment-configuration.md` — підсумковий ADR-0003 щодо вибору конфігурації **A2 (Managed PaaS + Managed PostgreSQL)**.
- `src/evaluation/evaluate.ts` — скрипт автоматичного розрахунку нормованих втрат і інтегральної оцінки $J$.

---

## Команди відтворення

Потрібен **Node.js 20+**.

```bash
npm install
npm run test:domain   # тести ЛР 2 (5 тестів)
npm run test:saga     # тести ЛР 3 (4 тести + журнали станів)
npm test              # запуск усіх тестів (9 тестів)
npm run evaluate      # багатометриковий розрахунок ЛР 4
```
---

## Лабораторна робота №5: Проєктування API та перевірка контрактів

- `openapi.yaml` — специфікація REST API у форматі OpenAPI 3.1.1 для ресурсу `bookings` (`POST /api/bookings`, `GET /api/bookings/{id}`, `POST /api/bookings/{id}/cancel`).
- `docs/adr/0004-rest-api-style.md` — порівняння REST, gRPC і GraphQL та обґрунтування вибору REST.
- `contracts/booking-contract.json` — файл очікувань споживача (consumer expectations).
- `src/api/server.ts` — HTTP-адаптер (`node:http`) до доменного ядра з ЛР 2.
- `src/api/client.ts` — HTTP-клієнт `BookingsApiClient` для виконання сценарію `create -> get -> cancel`.
- `src/tests/api.test.ts` — інтеграційні тести API (`201`, `200`, `400`, `404`, `409`).
- `src/tests/contract-consumer.test.ts` — перевірка очікувань споживача на тестовій відповіді.
- `src/tests/contract-provider.test.ts` — верифікація реального провайдера за `contracts/booking-contract.json`.

---

## Версії інструментів

- **Node.js:** `v20+` (використовуються вбудовані `node:http`, `node:test`, `fetch`)
- **TypeScript:** `^5.7.0`
- **OpenAPI:** `3.1.1`

## Команди локального запуску

```bash
npm install
npm run test:domain    # тести ЛР 2 (5 тестів)
npm run test:saga      # тести ЛР 3 (4 тести)
npm run evaluate       # багатометриковий розрахунок ЛР 4
npm run test:api       # тести REST API ЛР 5 (4 тести)
npm run test:contract  # контрактні тести consumer + provider ЛР 5 (2 тести)
npm test               # запуск усіх тестів проєкту разом
```
---
## Лабораторна робота №6: Подійна взаємодія та ідемпотентна обробка повідомлень

- `docker-compose.yml` — локальний стенд RabbitMQ (`rabbitmq:3.13-management`).
- `docs/06-event-driven-and-idempotency.md` — схема події `BookingCreated` (v1.0), вимоги до порядку, межі гарантій, аналіз ризику Dual-Write та Transactional Outbox.
- `docs/adr/0005-rabbitmq-vs-kafka.md` — ADR-0005: порівняння RabbitMQ та Apache Kafka.
- `diagrams/eda-flow.mmd` — діаграма подійної взаємодії (Mermaid).
- `src/eda/` — схема й валідатор подій (`event-schema.ts`), атомарне сховище SQLite (`storage.ts`), публікатор із publisher confirms (`publisher.ts`) та ідемпотентний споживач із manual ACK, retry і DLQ (`consumer.ts`).
- `src/tests/eda.test.ts` — 5 перевірок: успішна обробка, дублікат `event_id`, збій до commit + retry, зупинка після commit до ACK + перезапуск споживача, невалідне повідомлення в DLQ.

---

## Версії інструментів

- **Node.js:** `v20+`
- **TypeScript:** `^5.7.0`
- **OpenAPI:** `3.1.1`
- **RabbitMQ:** `3.13-management` (Docker Compose)
- **Бібліотеки ЛР 6:** `amqplib`, `better-sqlite3`

## Команди локального запуску

```bash
npm install
npm run test:domain    # тести ЛР 2 (5 тестів)
npm run test:saga      # тести ЛР 3 (4 тести)
npm run evaluate       # багатометриковий розрахунок ЛР 4
npm run test:api       # тести REST API ЛР 5 (4 тести)
npm run test:contract  # контрактні тести ЛР 5 (2 тести)
```
---

# Для ЛР 6 (потрібен запущений Docker):
docker compose up -d
npm run test:eda       # 5 перевірок RabbitMQ + SQLite

## Лабораторна робота №7: API Gateway та захист від каскадних відмов

- `docs/07-gateway-and-resilience.md` — межі компонентів, маршрути, приклад Mobile BFF-відповіді, параметри timeout, deadline, retry+jitter, circuit breaker і rate limiting.
- `docs/adr/0006-resilience-tradeoffs.md` — ADR-0006 про компроміс між швидкою відмовою, навантаженням і шансом відновлення.
- `diagrams/gateway-architecture.mmd` — схема API Gateway та керованої залежності.
- `src/gateway/dependency-stub.ts` — керована HTTP-заглушка `RoomSensorStub`.
- `src/gateway/resilience.ts` — реалізація `CircuitBreaker`, `FixedWindowRateLimiter` і `fetchWithResilience`.
- `src/gateway/gateway-server.ts` — локальний API Gateway перед API з ЛР 5.
- `src/gateway/benchmark.ts` — порівняння 30 запитів до та після захисту.
- `src/tests/gateway.test.ts` — 5 сценаріїв стійкості + перевірка відсутності автоматичного retry для `POST`.

---

## Версії інструментів

- **Node.js:** `v20+`
- **TypeScript:** `^5.7.0`
- **OpenAPI:** `3.1.1`
- **RabbitMQ:** `3.13-management` (Docker Compose)

## Команди локального запуску та скидання стану

```bash
npm install
npm run test:domain    # ЛР 2: тести доменного ядра (5 тестів)
npm run test:saga      # ЛР 3: тести Saga (4 тести)
npm run evaluate       # ЛР 4: багатометриковий розрахунок
npm run test:api       # ЛР 5: тести REST API (4 тести)
npm run test:contract  # ЛР 5: контрактні тести (2 тести)

# ЛР 6 (потрібен Docker):
docker compose up -d
npm run test:eda       # 5 перевірок RabbitMQ + SQLite

# ЛР 7 (стан заглушки, breaker і rate limiter скидається автоматично в beforeEach):
npm run test:gateway   # 6 перевірок API Gateway і стійкості
npm run bench:gateway  # порівняння 30 запитів ДО та ПІСЛЯ захисту