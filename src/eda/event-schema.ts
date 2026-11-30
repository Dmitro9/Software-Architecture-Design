export interface BookingCreatedEventMessage {
  event_id: string;
  type: "BookingCreated";
  schema_version: "1.0";
  occurred_at: string;
  booking_id: string;
  payload: {
    room_id: string;
    user_id: string;
    start: string;
    end: string;
  };
}

export function validateBookingCreatedEvent(raw: unknown): BookingCreatedEventMessage {
  if (!raw || typeof raw !== "object") {
    throw new Error("Повідомлення має бути JSON-об'єктом.");
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.event_id !== "string" || !obj.event_id.trim()) {
    throw new Error("Відсутній або порожній event_id.");
  }
  if (obj.type !== "BookingCreated") {
    throw new Error(`Невідомий тип події: ${String(obj.type)}`);
  }
  if (obj.schema_version !== "1.0") {
    throw new Error(`Непідтримувана версія схеми: ${String(obj.schema_version)}`);
  }
  if (typeof obj.occurred_at !== "string" || Number.isNaN(Date.parse(obj.occurred_at))) {
    throw new Error("Некоректний формат occurred_at.");
  }
  if (typeof obj.booking_id !== "string" || !obj.booking_id.trim()) {
    throw new Error("Відсутній booking_id.");
  }

  const p = obj.payload as Record<string, unknown> | undefined;
  if (
    !p ||
    typeof p.room_id !== "string" ||
    typeof p.user_id !== "string" ||
    typeof p.start !== "string" ||
    typeof p.end !== "string"
  ) {
    throw new Error("Некоректний payload події BookingCreated.");
  }

  return obj as unknown as BookingCreatedEventMessage;
}