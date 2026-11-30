import { Booking } from "../domain/booking.js";
import { BookingRepository } from "../domain/booking-repository.js";

export class InMemoryBookingRepository implements BookingRepository {
  private readonly storage = new Map<string, Booking>();

  public async save(booking: Booking): Promise<void> {
    this.storage.set(booking.id, booking);
  }

  public async findById(id: string): Promise<Booking | null> {
    return this.storage.get(id) ?? null;
  }

  public async findActiveByRoomId(roomId: string): Promise<Booking[]> {
    return Array.from(this.storage.values()).filter(
      (b) => b.roomId === roomId && b.status === "CONFIRMED"
    );
  }
}