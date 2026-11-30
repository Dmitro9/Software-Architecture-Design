# Лабораторна робота №3: Патерн Saga в CampusRoom

## 1. Процес, учасники та власники даних

**Бізнес-процес:** Створення бронювання кімнати з гарантованим плануванням email-підтвердження.

| Учасник | Власник даних | Локальна операція | Компенсація |
|---|---|---|---|
| **RoomSlotParticipant** (Booking/Room Context) | Таблиця/сховище зарезервованих слотів (`reservations`) | `ReserveRoomSlot` — резервує кімнату на заданий часовий слот | `ReleaseRoomSlot` — звільняє раніше зарезервований слот |
| **NotificationParticipant** (Notification Context) | Черга/сховище запланованих листів (`notifications`) | `ScheduleConfirmation` — реєструє завдання на відправку підтвердження | Не потрібна (останній крок) |
| **BookingSagaOrchestrator** | Стан екземплярів Saga (`sagas`) та діагностичний журнал (`logs`) | Керує послідовністю кроків і запуском компенсації | Переводить Saga у `COMPENSATION_PENDING` при збої компенсації |

## 2. Контракти команд

Кожна команда містить `type`, `saga_id` (для кореляції кроків) та `operation_id` (для ідемпотентності):

- **`ReserveRoomSlot`**: `{ type: "ReserveRoomSlot", saga_id, operation_id, payload: { bookingId, roomId, userId, slot } }`
- **`ReleaseRoomSlot`** *(компенсація)*: `{ type: "ReleaseRoomSlot", saga_id, operation_id, payload: { bookingId } }`
- **`ScheduleConfirmation`**: `{ type: "ScheduleConfirmation", saga_id, operation_id, payload: { bookingId, userId, roomId } }`

**Ідемпотентність:** кожен учасник зберігає мапу `processedOperations[operation_id]`. Повторна команда з тим самим `operation_id` повертає збережений результат без повторної зміни стану.

## 3. Обмеження після перезапуску процесу

Поточна реалізація є **локальною симуляцією в оперативній пам'яті одного процесу**. Після аварійного перезапуску:
1. Втрачається стан оркестратора (зокрема активні Saga у станах `STARTED` та `COMPENSATION_PENDING`).
2. Втрачається кеш ідемпотентності (`processedOperations`) в учасників — повторно доставлена команда після рестарту може створити дубль.
3. Не перевіряється реальна мережева доставка (втрата пакетів, таймаути, порядок повідомлень).

*Як вирішується в продакшені:* стан оркестратора, таблиця `processed_operations` і Outbox-черга зберігаються в персистентній БД (PostgreSQL), а фоновий процес після рестарту довиконує незавершені Saga.