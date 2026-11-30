import { InvalidValueError } from "./errors.js";

const MIN_DURATION_MINUTES = 30;
const MAX_DURATION_MINUTES = 240;

export class TimeSlot {
  public readonly start: Date;
  public readonly end: Date;

  private constructor(start: Date, end: Date) {
    this.start = new Date(start.getTime());
    this.end = new Date(end.getTime());
  }

  public static create(start: Date, end: Date): TimeSlot {
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new InvalidValueError("Дати початку та завершення мають бути коректними.");
    }
    if (end.getTime() <= start.getTime()) {
      throw new InvalidValueError("Час завершення слоту має бути пізніше за час початку.");
    }

    const durationMinutes = (end.getTime() - start.getTime()) / 60_000;
    if (durationMinutes < MIN_DURATION_MINUTES || durationMinutes > MAX_DURATION_MINUTES) {
      throw new InvalidValueError(
        `Тривалість слоту має бути від ${MIN_DURATION_MINUTES} до ${MAX_DURATION_MINUTES} хвилин.`
      );
    }

    return new TimeSlot(start, end);
  }

  public durationMinutes(): number {
    return (this.end.getTime() - this.start.getTime()) / 60_000;
  }

  public equals(other: TimeSlot): boolean {
    return (
      this.start.getTime() === other.start.getTime() &&
      this.end.getTime() === other.end.getTime()
    );
  }

  public overlapsWith(other: TimeSlot): boolean {
    return this.start < other.end && other.start < this.end;
  }
}