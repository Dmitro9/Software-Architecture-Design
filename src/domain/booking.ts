import { InvalidStateTransitionError, InvariantViolationError } from "./errors.js";
import { BookingCancelledEvent, BookingCreatedEvent, DomainEvent } from "./events.js";
import { TimeSlot } from "./time-slot.js";

export type BookingStatus = "CONFIRMED" | "CANCELLED" | "COMPLETED";

const CANCELLATION_DEADLINE_MINUTES = 15;

export class Booking {
  private _status: BookingStatus;
  private _events: DomainEvent[] = [];

  private constructor(
    public readonly id: string,
    public readonly roomId: string,
    public readonly userId: string,
    public readonly timeSlot: TimeSlot,
    status: BookingStatus
  ) {
    this._status = status;
  }

  public static create(params: {
    id: string;
    roomId: string;
    userId: string;
    timeSlot: TimeSlot;
    now?: Date;
  }): Booking {
    if (!params.id.trim()) {
      throw new InvariantViolationError("Ідентифікатор бронювання не може бути порожнім.");
    }
    if (!params.roomId.trim()) {
      throw new InvariantViolationError("Ідентифікатор кімнати не може бути порожнім.");
    }
    if (!params.userId.trim()) {
      throw new InvariantViolationError("Ідентифікатор користувача не може бути порожнім.");
    }

    const booking = new Booking(
      params.id,
      params.roomId,
      params.userId,
      params.timeSlot,
      "CONFIRMED"
    );

    const event: BookingCreatedEvent = {
      type: "BookingCreated",
      bookingId: booking.id,
      roomId: booking.roomId,
      userId: booking.userId,
      start: booking.timeSlot.start,
      end: booking.timeSlot.end,
      occurredAt: params.now ?? new Date(),
    };
    booking._events.push(event);

    return booking;
  }

  public get status(): BookingStatus {
    return this._status;
  }

  public cancel(now: Date = new Date()): void {
    if (this._status !== "CONFIRMED") {
      throw new InvalidStateTransitionError(
        `Неможливо скасувати бронювання у статусі ${this._status}.`
      );
    }

    const minutesBeforeStart = (this.timeSlot.start.getTime() - now.getTime()) / 60_000;
    if (minutesBeforeStart < CANCELLATION_DEADLINE_MINUTES) {
      throw new InvariantViolationError(
        `Скасування дозволене не пізніше ніж за ${CANCELLATION_DEADLINE_MINUTES} хвилин до початку.`
      );
    }

    this._status = "CANCELLED";

    const event: BookingCancelledEvent = {
      type: "BookingCancelled",
      bookingId: this.id,
      roomId: this.roomId,
      userId: this.userId,
      occurredAt: now,
    };
    this._events.push(event);
  }

  public complete(now: Date = new Date()): void {
    if (this._status !== "CONFIRMED") {
      throw new InvalidStateTransitionError(
        `Неможливо завершити бронювання у статусі ${this._status}.`
      );
    }
    if (now.getTime() < this.timeSlot.end.getTime()) {
      throw new InvariantViolationError("Неможливо завершити бронювання до закінчення слоту.");
    }

    this._status = "COMPLETED";
  }

  public pullDomainEvents(): DomainEvent[] {
    const events = [...this._events];
    this._events = [];
    return events;
  }
}