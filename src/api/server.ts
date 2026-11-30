import http, { IncomingMessage, ServerResponse } from "node:http";
import { Booking } from "../domain/booking.js";
import { BookingRepository } from "../domain/booking-repository.js";
import {
  InvalidStateTransitionError,
  InvalidValueError,
  InvariantViolationError,
} from "../domain/errors.js";
import { TimeSlot } from "../domain/time-slot.js";

function serializeBooking(booking: Booking) {
  return {
    id: booking.id,
    roomId: booking.roomId,
    userId: booking.userId,
    start: booking.timeSlot.start.toISOString(),
    end: booking.timeSlot.end.toISOString(),
    durationMinutes: booking.timeSlot.durationMinutes(),
    status: booking.status,
  };
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

export function createApiServer(repo: BookingRepository): http.Server {
  return http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://localhost");
      const pathname = url.pathname;

      // POST /api/bookings
      if (method === "POST" && pathname === "/api/bookings") {
        const body = await readJsonBody(req);
        if (
          typeof body.id !== "string" ||
          typeof body.roomId !== "string" ||
          typeof body.userId !== "string" ||
          typeof body.start !== "string" ||
          typeof body.end !== "string"
        ) {
          sendJson(res, 400, {
            error: "ValidationError",
            message: "Поля id, roomId, userId, start, end є обов'язковими рядками.",
          });
          return;
        }

        const slot = TimeSlot.create(new Date(body.start), new Date(body.end));
        const booking = Booking.create({
          id: body.id,
          roomId: body.roomId,
          userId: body.userId,
          timeSlot: slot,
        });

        await repo.save(booking);
        sendJson(res, 201, serializeBooking(booking));
        return;
      }

      // GET /api/bookings/:id
      const getMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/);
      if (method === "GET" && getMatch) {
        const booking = await repo.findById(getMatch[1]);
        if (!booking) {
          sendJson(res, 404, { error: "NotFoundError", message: "Бронювання не знайдено." });
          return;
        }
        sendJson(res, 200, serializeBooking(booking));
        return;
      }

      // POST /api/bookings/:id/cancel
      const cancelMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/cancel$/);
      if (method === "POST" && cancelMatch) {
        const booking = await repo.findById(cancelMatch[1]);
        if (!booking) {
          sendJson(res, 404, { error: "NotFoundError", message: "Бронювання не знайдено." });
          return;
        }
        const body = await readJsonBody(req);
        const now = typeof body.now === "string" ? new Date(body.now) : new Date();
        booking.cancel(now);
        await repo.save(booking);
        sendJson(res, 200, serializeBooking(booking));
        return;
      }

      sendJson(res, 404, { error: "NotFoundError", message: "Маршрут не знайдено." });
    } catch (err) {
      if (err instanceof InvalidValueError || err instanceof SyntaxError) {
        sendJson(res, 400, { error: err.name, message: err.message });
      } else if (
        err instanceof InvalidStateTransitionError ||
        err instanceof InvariantViolationError
      ) {
        sendJson(res, 409, { error: err.name, message: err.message });
      } else {
        sendJson(res, 500, { error: "InternalServerError", message: "Внутрішня помилка сервера." });
      }
    }
  });
}