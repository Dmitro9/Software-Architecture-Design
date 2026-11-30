import { Booking } from "./booking.js";

export interface BookingRepository {
  save(booking: Booking): Promise<void>;
  findById(id: string): Promise<Booking | null>;
  findActiveByRoomId(roomId: string): Promise<Booking[]>;
}