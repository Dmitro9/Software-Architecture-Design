import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BookingSagaOrchestrator } from "../saga/orchestrator.js";
import { NotificationParticipant, RoomSlotParticipant } from "../saga/participants.js";

describe("CampusRoom Saga Orchestrator", () => {
  it("1. Успішний процес (ReserveRoomSlot -> ScheduleConfirmation -> COMPLETED)", () => {
    const room = new RoomSlotParticipant();
    const notif = new NotificationParticipant();
    const orchestrator = new BookingSagaOrchestrator(room, notif);

    const initialState = { rooms: room.getSnapshot(), notifications: notif.getSnapshot() };
    const result = orchestrator.execute({
      saga_id: "saga-1",
      bookingId: "bk-100",
      roomId: "room-101",
      userId: "user-1",
      slot: "2026-12-05T10:00/11:00",
    });
    const finalState = { rooms: room.getSnapshot(), notifications: notif.getSnapshot() };

    console.log("\n--- TEST 1: SUCCESS ---");
    console.log("Initial:", JSON.stringify(initialState));
    console.log("Final:  ", JSON.stringify(finalState));
    console.log("Logs:   ", orchestrator.getLogs());

    assert.equal(result.status, "COMPLETED");
    assert.equal(finalState.rooms.length, 1);
    assert.equal(finalState.rooms[0].status, "RESERVED");
    assert.equal(finalState.notifications.length, 1);
  });

  it("2. Відмова другого кроку з компенсацією (COMPENSATED)", () => {
    const room = new RoomSlotParticipant();
    const notif = new NotificationParticipant();
    notif.failNextSchedule = true;
    const orchestrator = new BookingSagaOrchestrator(room, notif);

    const initialState = { rooms: room.getSnapshot(), notifications: notif.getSnapshot() };
    const result = orchestrator.execute({
      saga_id: "saga-2",
      bookingId: "bk-200",
      roomId: "room-102",
      userId: "user-2",
      slot: "2026-12-05T12:00/13:00",
    });
    const finalState = { rooms: room.getSnapshot(), notifications: notif.getSnapshot() };

    console.log("\n--- TEST 2: STEP 2 FAIL + COMPENSATION ---");
    console.log("Initial:", JSON.stringify(initialState));
    console.log("Final:  ", JSON.stringify(finalState));
    console.log("Logs:   ", orchestrator.getLogs());

    assert.equal(result.status, "COMPENSATED");
    assert.equal(finalState.rooms[0].status, "RELEASED");
    assert.equal(finalState.notifications.length, 0);
  });

  it("3. Повтор команд (ідемпотентність без повторного ефекту)", () => {
    const room = new RoomSlotParticipant();
    const notif = new NotificationParticipant();

    const reserveCmd = {
      type: "ReserveRoomSlot" as const,
      saga_id: "saga-3",
      operation_id: "op-reserve-3",
      payload: {
        bookingId: "bk-300",
        roomId: "room-103",
        userId: "user-3",
        slot: "2026-12-05T14:00/15:00",
      },
    };
    const notifyCmd = {
      type: "ScheduleConfirmation" as const,
      saga_id: "saga-3",
      operation_id: "op-notify-3",
      payload: { bookingId: "bk-300", roomId: "room-103", userId: "user-3" },
    };

    const r1First = room.reserve(reserveCmd);
    const r1Retry = room.reserve(reserveCmd);
    const r2First = notif.schedule(notifyCmd);
    const r2Retry = notif.schedule(notifyCmd);

    console.log("\n--- TEST 3: IDEMPOTENCY ---");
    console.log("Reserve first/retry:", r1First, r1Retry);
    console.log("Notify  first/retry:", r2First, r2Retry);
    console.log("Final rooms:", JSON.stringify(room.getSnapshot()));
    console.log("Final notifications:", JSON.stringify(notif.getSnapshot()));

    assert.equal(r1First.ok, true);
    assert.equal(r1Retry.ok, true);
    assert.equal(r1Retry.duplicate, true);
    assert.equal(r2Retry.duplicate, true);
    assert.equal(room.getSnapshot().length, 1);
    assert.equal(notif.getSnapshot().length, 1);
  });

  it("4. Помилка компенсації (COMPENSATION_PENDING) з подальшим успішним повтором", () => {
    const room = new RoomSlotParticipant();
    const notif = new NotificationParticipant();
    notif.failNextSchedule = true;
    room.failNextRelease = true;
    const orchestrator = new BookingSagaOrchestrator(room, notif);

    const initialState = { rooms: room.getSnapshot(), notifications: notif.getSnapshot() };
    const afterFirstTry = orchestrator.execute({
      saga_id: "saga-4",
      bookingId: "bk-400",
      roomId: "room-104",
      userId: "user-4",
      slot: "2026-12-05T16:00/17:00",
    });

    assert.equal(afterFirstTry.status, "COMPENSATION_PENDING");
    assert.equal(room.getSnapshot()[0].status, "RESERVED");

    // Повторна спроба компенсації після відновлення сховища
    const afterRetry = orchestrator.retryCompensation("saga-4");
    const finalState = { rooms: room.getSnapshot(), notifications: notif.getSnapshot() };

    console.log("\n--- TEST 4: COMPENSATION FAIL + RETRY ---");
    console.log("Initial:", JSON.stringify(initialState));
    console.log("After fail:", afterFirstTry.status);
    console.log("Final:  ", JSON.stringify(finalState));
    console.log("Logs:   ", orchestrator.getLogs());

    assert.equal(afterRetry.status, "COMPENSATED");
    assert.equal(finalState.rooms[0].status, "RELEASED");
    assert.equal(finalState.notifications.length, 0);
  });
});