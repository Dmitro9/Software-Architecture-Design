import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { createApiServer } from "../api/server.js";
import { BookingsApiClient } from "../api/client.js";
import { InMemoryBookingRepository } from "../infrastructure/in-memory-booking-repository.js";

describe("CampusRoom REST API (Adapter to Domain Core)", () => {
  const repo = new InMemoryBookingRepository();
  const server = createApiServer(repo);
  let baseUrl = "";

  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("1. Успішний клієнтський сценарій: create (201) -> get (200) -> cancel (200)", async () => {
    const client = new BookingsApiClient(baseUrl);

    const created = await client.createBooking({
      id: "bk-api-1",
      roomId: "room-101",
      userId: "user-1",
      start: "2026-12-10T10:00:00.000Z",
      end: "2026-12-10T11:30:00.000Z",
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "CONFIRMED");
    assert.equal(created.body.durationMinutes, 90);

    const fetched = await client.getBooking("bk-api-1");
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.id, "bk-api-1");

    const cancelled = await client.cancelBooking("bk-api-1", "2026-12-10T09:00:00.000Z");
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "CANCELLED");
  });

  it("2. Некоректні дані (end <= start) повертають 400 Bad Request", async () => {
    const client = new BookingsApiClient(baseUrl);
    const res = await client.createBooking({
      id: "bk-bad-1",
      roomId: "room-101",
      userId: "user-1",
      start: "2026-12-10T12:00:00.000Z",
      end: "2026-12-10T11:00:00.000Z",
    });
    assert.equal(res.status, 400);
  });

  it("3. Відсутній ресурс повертає 404 Not Found", async () => {
    const client = new BookingsApiClient(baseUrl);
    const res = await client.getBooking("non-existent-id");
    assert.equal(res.status, 404);
  });

  it("4. Заборонений перехід стану (повторне скасування) повертає 409 Conflict", async () => {
    const client = new BookingsApiClient(baseUrl);
    const res = await client.cancelBooking("bk-api-1", "2026-12-10T09:10:00.000Z");
    assert.equal(res.status, 409);
  });
});