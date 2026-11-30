export interface DomainEvent {
  readonly type: string;
  readonly occurredAt: Date;
}

export interface BookingCreatedEvent extends DomainEvent {
  readonly type: "BookingCreated";
  readonly bookingId: string;
  readonly roomId: string;
  readonly userId: string;
  readonly start: Date;
  readonly end: Date;
}

export interface BookingCancelledEvent extends DomainEvent {
  readonly type: "BookingCancelled";
  readonly bookingId: string;
  readonly roomId: string;
  readonly userId: string;
}