# Лабораторна робота №7: API Gateway та захист від каскадних відмов

## 1. Межі компонентів і маршрути
- **API Gateway (`src/gateway/gateway-server.ts`)** виконує лише інфраструктурні політики: маршрутизацію, обмеження частоти запитів (Rate Limiting), прокидання `x-request-id`, захист викликів читання (Timeout, Deadline, Retry + Backoff + Jitter, Circuit Breaker) та санітарне журналювання (без токенів і ПДн).
- **Bookings API (`src/api/server.ts`, ЛР 5)** залишається єдиним місцем перевірки доменних правил (`Booking`, `TimeSlot`).
- **RoomSensorStub (`src/gateway/dependency-stub.ts`)** — керована HTTP-заглушка залежності (`GET /internal/rooms/:id/status`), яка дозволяє задавати затримку, кількість помилок `503` та підраховує фактичні звернення.

| Зовнішній маршрут Gateway | Внутрішня ціль | Політика стійкості |
|---|---|---|
| `GET /gw/rooms/:id/availability` | `RoomSensorStub` | Rate Limit + Circuit Breaker + Timeout/Deadline + Retry (Exponential Backoff + Jitter) |
| `POST /gw/bookings`, `GET /gw/bookings/:id`, `POST /gw/bookings/:id/cancel` | `Bookings API` (ЛР 5) | Rate Limit + Timeout; **без автоматичного Retry для операцій зміни стану (`POST`)** |

## 2. Можливий BFF-вигляд відповіді (Mobile BFF)
Для мобільного клієнта BFF може агрегувати відповідь `Bookings API` і `RoomSensorStub` у компактний об'єкт без зайвих полів:
```json
{
  "roomId": "room-101",
  "isAvailableNow": true,
  "nextFreeSlot": "11:30",
  "activeBookingId": "bk-101"
}