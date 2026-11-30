import http, { IncomingMessage, ServerResponse } from "node:http";
import { Booking } from "../domain/booking.js";
import { BookingRepository } from "../domain/booking-repository.js";
import {
  InvalidStateTransitionError,
  InvalidValueError,
  InvariantViolationError,
} from "../domain/errors.js";
import { TimeSlot } from "../domain/time-slot.js";
import { AuthPrincipal, JwtConfig, verifyAccessToken } from "./jwt.js";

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

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

export function createSecureApiServer(repo: BookingRepository, jwtConfig: JwtConfig): http.Server {
  return http.createServer(async (req, res) => {
    // 1. Автентифікація (401 при відсутньому або невалідному JWT)
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      sendJson(res, 401, { error: "Unauthorized", message: "Відсутній Bearer-токен." });
      return;
    }

    let principal: AuthPrincipal;
    try {
      const token = authHeader.slice("Bearer ".length).trim();
      principal = await verifyAccessToken(token, jwtConfig);
    } catch {
      sendJson(res, 401, { error: "Unauthorized", message: "Невалідний або прострочений токен." });
      return;
    }

    // 2. Авторизація та обробка маршрутів
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;

      // GET /api/admin/bookings — тільки admin
      if (method === "GET" && pathname === "/api/admin/bookings") {
        if (principal.role !== "admin") {
          sendJson(res, 403, { error: "Forbidden", message: "Потрібна роль admin." });
          return;
        }
        sendJson(res, 200, { scope: "admin", message: "Доступ адміністратора підтверджено." });
        return;
      }

      // POST /api/bookings — власник береться ТІЛЬКИ з token.sub
      if (method === "POST" && pathname === "/api/bookings") {
        const body = await readJsonBody(req);
        const slot = TimeSlot.create(new Date(String(body.start)), new Date(String(body.end)));
        const booking = Booking.create({
          id: String(body.id ?? ""),
          roomId: String(body.roomId ?? ""),
          userId: principal.sub, // Ігноруємо будь-який userId із тіла запиту!
          timeSlot: slot,
        });
        await repo.save(booking);
        sendJson(res, 201, serializeBooking(booking));
        return;
      }

      // GET /api/bookings/:id — власник або admin
      const getMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/);
      if (method === "GET" && getMatch) {
        const booking = await repo.findById(getMatch[1]);
        if (!booking) {
          sendJson(res, 404, { error: "NotFoundError", message: "Бронювання не знайдено." });
          return;
        }
        if (principal.role !== "admin" && booking.userId !== principal.sub) {
          sendJson(res, 403, { error: "Forbidden", message: "Немає доступу до чужого бронювання." });
          return;
        }
        sendJson(res, 200, serializeBooking(booking));
        return;
      }

      // POST /api/bookings/:id/cancel — власник або admin
      const cancelMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/cancel$/);
      if (method === "POST" && cancelMatch) {
        const booking = await repo.findById(cancelMatch[1]);
        if (!booking) {
          sendJson(res, 404, { error: "NotFoundError", message: "Бронювання не знайдено." });
          return;
        }
        if (principal.role !== "admin" && booking.userId !== principal.sub) {
          sendJson(res, 403, { error: "Forbidden", message: "Заборонено скасовувати чуже бронювання." });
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
        sendJson(res, 500, { error: "InternalServerError", message: "Внутрішня помилка." });
      }
    }
  });
}