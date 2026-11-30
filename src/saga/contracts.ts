export interface BaseCommand {
  readonly type: string;
  readonly saga_id: string;
  readonly operation_id: string;
}

export interface ReserveRoomSlotCommand extends BaseCommand {
  readonly type: "ReserveRoomSlot";
  readonly payload: {
    readonly bookingId: string;
    readonly roomId: string;
    readonly userId: string;
    readonly slot: string;
  };
}

export interface ReleaseRoomSlotCommand extends BaseCommand {
  readonly type: "ReleaseRoomSlot";
  readonly payload: {
    readonly bookingId: string;
  };
}

export interface ScheduleConfirmationCommand extends BaseCommand {
  readonly type: "ScheduleConfirmation";
  readonly payload: {
    readonly bookingId: string;
    readonly roomId: string;
    readonly userId: string;
  };
}

export interface CommandResult {
  readonly ok: boolean;
  readonly duplicate?: boolean;
  readonly error?: string;
}

export type SagaStatus =
  | "STARTED"
  | "COMPLETED"
  | "COMPENSATING"
  | "COMPENSATED"
  | "COMPENSATION_PENDING";