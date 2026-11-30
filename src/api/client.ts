export interface BookingDTO {
  id: string;
  roomId: string;
  userId: string;
  start: string;
  end: string;
  durationMinutes: number;
  status: string;
}

export class BookingsApiClient {
  constructor(private readonly baseUrl: string) {}

  public async createBooking(payload: {
    id: string;
    roomId: string;
    userId: string;
    start: string;
    end: string;
  }): Promise<{ status: number; body: BookingDTO }> {
    const res = await fetch(`${this.baseUrl}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: res.status, body: (await res.json()) as BookingDTO };
  }

  public async getBooking(id: string): Promise<{ status: number; body: BookingDTO }> {
    const res = await fetch(`${this.baseUrl}/api/bookings/${id}`);
    return { status: res.status, body: (await res.json()) as BookingDTO };
  }

  public async cancelBooking(
    id: string,
    now?: string
  ): Promise<{ status: number; body: BookingDTO }> {
    const res = await fetch(`${this.baseUrl}/api/bookings/${id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(now ? { now } : {}),
    });
    return { status: res.status, body: (await res.json()) as BookingDTO };
  }
}