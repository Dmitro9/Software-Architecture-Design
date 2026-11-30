# Лабораторна робота №6: Подійна взаємодія та ідемпотентна обробка

## 1. Подія та споживач
- **Подія (факт):** `BookingCreated` — бронювання кімнати успішно підтверджено.
- **Споживач:** `NotificationConsumer` — реєструє підтвердження для відправки користувачу в локальному сховищі SQLite (`notifications`).

### Схема події `BookingCreated` (версія 1.0)
```json
{
  "event_id": "evt-001",
  "type": "BookingCreated",
  "schema_version": "1.0",
  "occurred_at": "2026-11-30T10:00:00.000Z",
  "booking_id": "bk-101",
  "payload": {
    "room_id": "room-101",
    "user_id": "user-42",
    "start": "2026-12-10T10:00:00.000Z",
    "end": "2026-12-10T11:30:00.000Z"
  }
}
