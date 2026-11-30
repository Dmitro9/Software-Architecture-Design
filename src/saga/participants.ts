import {
  CommandResult,
  ReleaseRoomSlotCommand,
  ReserveRoomSlotCommand,
  ScheduleConfirmationCommand,
} from "./contracts.js";

export interface RoomReservation {
  bookingId: string;
  roomId: string;
  userId: string;
  slot: string;
  status: "RESERVED" | "RELEASED";
}

export class RoomSlotParticipant {
  private readonly reservations = new Map<string, RoomReservation>();
  private readonly processedOperations = new Map<string, CommandResult>();
  public failNextRelease = false;

  public reserve(cmd: ReserveRoomSlotCommand): CommandResult {
    const cached = this.processedOperations.get(cmd.operation_id);
    if (cached) {
      return { ...cached, duplicate: true };
    }

    const conflict = Array.from(this.reservations.values()).find(
      (r) => r.roomId === cmd.payload.roomId && r.slot === cmd.payload.slot && r.status === "RESERVED"
    );
    if (conflict) {
      const res: CommandResult = { ok: false, error: "Слот уже зарезервовано." };
      this.processedOperations.set(cmd.operation_id, res);
      return res;
    }

    this.reservations.set(cmd.payload.bookingId, {
      ...cmd.payload,
      status: "RESERVED",
    });

    const res: CommandResult = { ok: true };
    this.processedOperations.set(cmd.operation_id, res);
    return res;
  }

  public release(cmd: ReleaseRoomSlotCommand): CommandResult {
    const cached = this.processedOperations.get(cmd.operation_id);
    if (cached) {
      return { ...cached, duplicate: true };
    }

    if (this.failNextRelease) {
      this.failNextRelease = false;
      // Тимчасова помилка не кешується як фінальний успіх, щоб дозволити retry
      return { ok: false, error: "Тимчасовий збій сховища при звільненні слоту." };
    }

    const existing = this.reservations.get(cmd.payload.bookingId);
    if (existing) {
      existing.status = "RELEASED";
    }

    const res: CommandResult = { ok: true };
    this.processedOperations.set(cmd.operation_id, res);
    return res;
  }

  public getSnapshot(): RoomReservation[] {
    return Array.from(this.reservations.values()).map((r) => ({ ...r }));
  }
}

export interface ScheduledNotification {
  bookingId: string;
  roomId: string;
  userId: string;
}

export class NotificationParticipant {
  private readonly notifications: ScheduledNotification[] = [];
  private readonly processedOperations = new Map<string, CommandResult>();
  public failNextSchedule = false;

  public schedule(cmd: ScheduleConfirmationCommand): CommandResult {
    const cached = this.processedOperations.get(cmd.operation_id);
    if (cached) {
      return { ...cached, duplicate: true };
    }

    if (this.failNextSchedule) {
      this.failNextSchedule = false;
      const res: CommandResult = { ok: false, error: "Сервіс сповіщень недоступний." };
      this.processedOperations.set(cmd.operation_id, res);
      return res;
    }

    this.notifications.push({ ...cmd.payload });
    const res: CommandResult = { ok: true };
    this.processedOperations.set(cmd.operation_id, res);
    return res;
  }

  public getSnapshot(): ScheduledNotification[] {
    return this.notifications.map((n) => ({ ...n }));
  }
}