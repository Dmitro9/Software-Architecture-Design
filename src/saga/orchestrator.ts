import {
  ReleaseRoomSlotCommand,
  ReserveRoomSlotCommand,
  SagaStatus,
  ScheduleConfirmationCommand,
} from "./contracts.js";
import { NotificationParticipant, RoomSlotParticipant } from "./participants.js";

export interface SagaRecord {
  saga_id: string;
  bookingId: string;
  status: SagaStatus;
  compensationOpId: string;
}

export class BookingSagaOrchestrator {
  private readonly sagas = new Map<string, SagaRecord>();
  private readonly logs: string[] = [];

  constructor(
    private readonly roomParticipant: RoomSlotParticipant,
    private readonly notificationParticipant: NotificationParticipant
  ) {}

  private log(sagaId: string, message: string): void {
    this.logs.push(`[saga:${sagaId}] ${message}`);
  }

  public execute(params: {
    saga_id: string;
    bookingId: string;
    roomId: string;
    userId: string;
    slot: string;
  }): SagaRecord {
    const reserveOpId = `${params.saga_id}:reserve`;
    const notifyOpId = `${params.saga_id}:notify`;
    const releaseOpId = `${params.saga_id}:release`;

    const record: SagaRecord = {
      saga_id: params.saga_id,
      bookingId: params.bookingId,
      status: "STARTED",
      compensationOpId: releaseOpId,
    };
    this.sagas.set(params.saga_id, record);
    this.log(params.saga_id, "STARTED");

    // Крок 1: Резервування слоту
    const reserveCmd: ReserveRoomSlotCommand = {
      type: "ReserveRoomSlot",
      saga_id: params.saga_id,
      operation_id: reserveOpId,
      payload: {
        bookingId: params.bookingId,
        roomId: params.roomId,
        userId: params.userId,
        slot: params.slot,
      },
    };
    const r1 = this.roomParticipant.reserve(reserveCmd);
    this.log(params.saga_id, `Step 1 ReserveRoomSlot -> ok=${r1.ok}`);

    if (!r1.ok) {
      record.status = "COMPENSATED";
      this.log(params.saga_id, `Aborted on Step 1: ${r1.error}`);
      return { ...record };
    }

    // Крок 2: Планування сповіщення
    const notifyCmd: ScheduleConfirmationCommand = {
      type: "ScheduleConfirmation",
      saga_id: params.saga_id,
      operation_id: notifyOpId,
      payload: {
        bookingId: params.bookingId,
        roomId: params.roomId,
        userId: params.userId,
      },
    };
    const r2 = this.notificationParticipant.schedule(notifyCmd);
    this.log(params.saga_id, `Step 2 ScheduleConfirmation -> ok=${r2.ok}`);

    if (r2.ok) {
      record.status = "COMPLETED";
      this.log(params.saga_id, "COMPLETED");
      return { ...record };
    }

    // Компенсація кроку 1
    record.status = "COMPENSATING";
    this.log(params.saga_id, `Step 2 failed (${r2.error}) -> COMPENSATING`);
    return this.runCompensation(record);
  }

  public retryCompensation(sagaId: string): SagaRecord {
    const record = this.sagas.get(sagaId);
    if (!record) {
      throw new Error(`Saga ${sagaId} не знайдено.`);
    }
    if (record.status !== "COMPENSATION_PENDING") {
      return { ...record };
    }
    this.log(sagaId, "RETRY_COMPENSATION");
    return this.runCompensation(record);
  }

  private runCompensation(record: SagaRecord): SagaRecord {
    const releaseCmd: ReleaseRoomSlotCommand = {
      type: "ReleaseRoomSlot",
      saga_id: record.saga_id,
      operation_id: record.compensationOpId,
      payload: { bookingId: record.bookingId },
    };
    const compRes = this.roomParticipant.release(releaseCmd);
    this.log(record.saga_id, `Compensation ReleaseRoomSlot -> ok=${compRes.ok}`);

    if (compRes.ok) {
      record.status = "COMPENSATED";
      this.log(record.saga_id, "COMPENSATED");
    } else {
      record.status = "COMPENSATION_PENDING";
      this.log(record.saga_id, `COMPENSATION_PENDING (${compRes.error})`);
    }

    return { ...record };
  }

  public getLogs(): string[] {
    return [...this.logs];
  }
}