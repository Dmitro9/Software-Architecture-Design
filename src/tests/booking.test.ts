import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Booking } from "../domain/booking.js";
import { TimeSlot } from "../domain/time-slot.js";
import {
  InvalidStateTransitionError,
  InvalidValueError,
  InvariantViolationError,
} from "../domain/errors.js";
import { InMemoryBookingRepository } from "../infrastructure/in-memory-booking-repository.js";

describe("CampusRoom Domain Core & InMemory Adapter", () => {
  const start = new Date("2026-12-01T10:00:00Z");
  const end = new Date("2026-12-01T11:30:00Z");

  it("1. Коректне створення агрегату та генерація події BookingCreated", () => {
    const slot = TimeSlot.create(start, end);
    const booking = Booking.create({
      id: "bk-1",
      roomId: "room-101",
      userId: "user-42",
      timeSlot: slot,
    });

    assert.equal(booking.status, "CONFIRMED");
    assert.equal(booking.timeSlot.durationMinutes(), 90);

    const events = booking.pullDomainEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "BookingCreated");
  });

  it("2. Недопустиме значення TimeSlot (end <= start та перевищення тривалості)", () => {
    assert.throws(
      () => TimeSlot.create(end, start),
      InvalidValueError
    );

    const tooLongEnd = new Date("2026-12-01T16:00:00Z"); // 6 годин > 240 хв
    assert.throws(
      () => TimeSlot.create(start, tooLongEnd),
      InvalidValueError
    );
  });

  it("3. Порушення інваріанта (скасування менш ніж за 15 хв до початку)", () => {
    const slot = TimeSlot.create(start, end);
    const booking = Booking.create({
      id: "bk-2",
      roomId: "room-101",
      userId: "user-42",
      timeSlot: slot,
    });

    const tooLate = new Date("2026-12-01T09:50:00Z"); // за 10 хв до початку
    assert.throws(
      () => booking.cancel(tooLate),
      InvariantViolationError
    );
  });

  it("4. Заборонений перехід стану (повторне скасування вже скасованого бронювання)", () => {
    const slot = TimeSlot.create(start, end);
    const booking = Booking.create({
      id: "bk-3",
      roomId: "room-101",
      userId: "user-42",
      timeSlot: slot,
    });
    booking.pullDomainEvents();

    const validCancelTime = new Date("2026-12-01T09:00:00Z");
    booking.cancel(validCancelTime);
    assert.equal(booking.status, "CANCELLED");

    const cancelEvents = booking.pullDomainEvents();
    assert.equal(cancelEvents.length, 1);
    assert.equal(cancelEvents[0].type, "BookingCancelled");

    assert.throws(
      () => booking.cancel(validCancelTime),
      InvalidStateTransitionError
    );
  });

  it("5. Збереження та отримання агрегату через InMemoryBookingRepository", async () => {
    const repo = new InMemoryBookingRepository();
    const slot = TimeSlot.create(start, end);
    const booking = Booking.create({
      id: "bk-4",
      roomId: "room-202",
      userId: "user-7",
      timeSlot: slot,
    });

    await repo.save(booking);
    const found = await repo.findById("bk-4");

    assert.ok(found);
    assert.equal(found.id, "bk-4");
    assert.equal(found.roomId, "room-202");
    assert.ok(found.timeSlot.equals(slot));

    const activeInRoom = await repo.findActiveByRoomId("room-202");
    assert.equal(activeInRoom.length, 1);
  });
});