import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import amqp from "amqplib";
import { BookingEventPublisher, DLQ_QUEUE, MAIN_QUEUE } from "../eda/publisher.js";
import { NotificationConsumer } from "../eda/consumer.js";
import { NotificationStorage } from "../eda/storage.js";
import { BookingCreatedEventMessage } from "../eda/event-schema.js";

const AMQP_URL = process.env.RABBITMQ_URL ?? "amqp://guest:guest@localhost:5672";
const DB_PATH = "data/campusroom-eda-test.sqlite";

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await condition()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error("Timeout waiting for condition");
}

async function purgeQueues(): Promise<void> {
  const conn = await amqp.connect(AMQP_URL);
  const ch = await conn.createConfirmChannel();
  await ch.assertQueue(MAIN_QUEUE, { durable: true });
  await ch.assertQueue(DLQ_QUEUE, { durable: true });
  await ch.purgeQueue(MAIN_QUEUE);
  await ch.purgeQueue(DLQ_QUEUE);
  await ch.close();
  await conn.close();
}

async function getDlqCount(): Promise<number> {
  const conn = await amqp.connect(AMQP_URL);
  const ch = await conn.createChannel();
  const info = await ch.checkQueue(DLQ_QUEUE);
  await ch.close();
  await conn.close();
  return info.messageCount;
}

function makeEvent(eventId: string, bookingId: string): BookingCreatedEventMessage {
  return {
    event_id: eventId,
    type: "BookingCreated",
    schema_version: "1.0",
    occurred_at: "2026-11-30T10:00:00.000Z",
    booking_id: bookingId,
    payload: {
      room_id: "room-101",
      user_id: "user-42",
      start: "2026-12-10T10:00:00.000Z",
      end: "2026-12-10T11:30:00.000Z",
    },
  };
}

describe("Lab 6: Event-Driven Interaction & Idempotency (RabbitMQ + SQLite)", () => {
  let publisher: BookingEventPublisher;
  let storage: NotificationStorage;

  before(async () => {
    storage = new NotificationStorage(DB_PATH);
    publisher = new BookingEventPublisher(AMQP_URL);
    await publisher.connect();
  });

  beforeEach(async () => {
    storage.clearAll();
    await purgeQueues();
  });

  after(async () => {
    await publisher.close();
    storage.close();
  });

  it("1. Успішна обробка (очікувано 1 бізнес-результат)", async () => {
    const consumer = new NotificationConsumer(AMQP_URL, storage);
    await consumer.start();

    await publisher.publishRaw(makeEvent("evt-1", "bk-1"));
    await waitFor(() => storage.getNotifications().length === 1);
    await consumer.stop();

    console.log("\n--- CHECK 1: SUCCESS ---");
    console.log("Expected: 1 | Actual:", storage.getNotifications().length);
    console.log("Logs:", consumer.logs);

    assert.equal(storage.getNotifications().length, 1);
    assert.deepEqual(storage.getProcessedEventIds(), ["evt-1"]);
  });

  it("2. Дві публікації з однаковим event_id (дедуплікація -> 1 бізнес-результат)", async () => {
    const consumer = new NotificationConsumer(AMQP_URL, storage);
    await consumer.start();

    const dupEvent = makeEvent("evt-dup-2", "bk-2");
    await publisher.publishRaw(dupEvent);
    await publisher.publishRaw(dupEvent);

    await waitFor(() => consumer.logs.filter((l) => l.includes("ACK_SENT")).length === 2);
    await consumer.stop();

    console.log("\n--- CHECK 2: DUPLICATE EVENT_ID ---");
    console.log("Expected: 1 | Actual:", storage.getNotifications().length);
    console.log("Logs:", consumer.logs);

    assert.equal(storage.getNotifications().length, 1);
    assert.deepEqual(storage.getProcessedEventIds(), ["evt-dup-2"]);
  });

  it("3. Збій до commit з подальшим повтором (1 бізнес-результат)", async () => {
    const consumer = new NotificationConsumer(AMQP_URL, storage, 3, 100);
    await consumer.start({ failBeforeCommitTimes: 1 });

    await publisher.publishRaw(makeEvent("evt-retry-3", "bk-3"));
    await waitFor(() => storage.getNotifications().length === 1);
    await consumer.stop();

    console.log("\n--- CHECK 3: FAIL BEFORE COMMIT + RETRY ---");
    console.log("Expected: 1 | Actual:", storage.getNotifications().length);
    console.log("Logs:", consumer.logs);

    assert.equal(storage.getNotifications().length, 1);
    assert.ok(consumer.logs.some((l) => l.includes("ATTEMPT_1_FAILED")));
  });

  it("4. Зупинка після commit до ACK + перезапуск споживача (повторна доставка -> 1 результат)", async () => {
    const consumer1 = new NotificationConsumer(AMQP_URL, storage);
    await consumer1.start({ crashAfterCommitBeforeAck: true });

    await publisher.publishRaw(makeEvent("evt-crash-4", "bk-4"));
    await waitFor(() => consumer1.logs.some((l) => l.includes("CRASH_AFTER_COMMIT_BEFORE_ACK")));

    // Перезапускаємо споживача (нова інстанція + повторне відкриття SQLite)
    const consumer2 = new NotificationConsumer(AMQP_URL, storage);
    await consumer2.start();
    await waitFor(() => consumer2.logs.some((l) => l.includes("ACK_SENT")));
    await consumer2.stop();

    console.log("\n--- CHECK 4: CRASH AFTER COMMIT BEFORE ACK + RESTART ---");
    console.log("Expected: 1 | Actual:", storage.getNotifications().length);
    console.log("Consumer 1 logs:", consumer1.logs);
    console.log("Consumer 2 logs:", consumer2.logs);

    assert.equal(storage.getNotifications().length, 1);
    assert.ok(consumer2.logs.some((l) => l.includes("DUPLICATE_IGNORED")));
  });

  it("5. Невалідне повідомлення потрапляє в DLQ (0 бізнес-результатів, 1 у DLQ)", async () => {
    const consumer = new NotificationConsumer(AMQP_URL, storage);
    await consumer.start();

    await publisher.publishRaw({ broken: true, missing_event_id: 123 });
    await waitFor(async () => (await getDlqCount()) === 1);
    await consumer.stop();

    const dlqCount = await getDlqCount();
    console.log("\n--- CHECK 5: INVALID MESSAGE -> DLQ ---");
    console.log("Expected DB: 0 | Actual DB:", storage.getNotifications().length);
    console.log("Expected DLQ: 1 | Actual DLQ:", dlqCount);
    console.log("Logs:", consumer.logs);

    assert.equal(storage.getNotifications().length, 0);
    assert.equal(dlqCount, 1);
  });
});