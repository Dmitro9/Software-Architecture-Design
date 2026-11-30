import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { createApiServer } from "../api/server.js";
import { InMemoryBookingRepository } from "../infrastructure/in-memory-booking-repository.js";
import { RoomSensorStub } from "../gateway/dependency-stub.js";
import { createGateway } from "../gateway/gateway-server.js";

describe("Lab 7: API Gateway & Resilience Patterns", () => {
  const repo = new InMemoryBookingRepository();
  const apiServer = createApiServer(repo);
  const stub = new RoomSensorStub();
  const stubServer = stub.createServer();

  let gw: ReturnType<typeof createGateway>;
  let gwUrl = "";

  before(async () => {
    await new Promise<void>((r) => apiServer.listen(0, r));
    await new Promise<void>((r) => stubServer.listen(0, r));
    const apiPort = (apiServer.address() as AddressInfo).port;
    const stubPort = (stubServer.address() as AddressInfo).port;

    gw = createGateway({
      bookingsApiUrl: `http://127.0.0.1:${apiPort}`,
      sensorStubUrl: `http://127.0.0.1:${stubPort}`,
      retry: {
        timeoutMs: 150,
        deadlineMs: 420,
        maxAttempts: 3,
        baseBackoffMs: 30,
        maxJitterMs: 20,
      },
      breakerFailureThreshold: 3,
      breakerOpenTimeoutMs: 300,
      rateLimitMax: 100, // високий ліміт, щоб не заважав тесту breaker
      rateLimitWindowMs: 1000,
    });

    await new Promise<void>((r) => gw.server.listen(0, r));
    gwUrl = `http://127.0.0.1:${(gw.server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    stub.reset();
    gw.breaker.reset();
    gw.rateLimiter.reset();
    gw.rateLimiter.maxRequests = 100;
    gw.logs.length = 0;
  });

  after(async () => {
    await new Promise<void>((r) => gw.server.close(() => r()));
    await new Promise<void>((r) => stubServer.close(() => r()));
    await new Promise<void>((r) => apiServer.close(() => r()));
  });

  it("1. Нормальна відповідь (200 OK, 1 виклик залежності, прокидання x-request-id)", async () => {
    const t0 = Date.now();
    const res = await fetch(`${gwUrl}/gw/rooms/room-101/availability`, {
      headers: { "x-request-id": "req-ok-1" },
    });
    const dur = Date.now() - t0;

    console.log(`[1. NORMAL] status=${res.status}, duration=${dur}ms, depCalls=${stub.callCount}`);
    assert.equal(res.status, 200);
    assert.equal(stub.callCount, 1);
    assert.ok(stub.receivedRequestIds.includes("req-ok-1"));
  });

  it("2. Зависання в межах deadline (504 Gateway Timeout)", async () => {
    stub.config.delayMs = 300; // більше за timeoutMs (150ms)
    const t0 = Date.now();
    const res = await fetch(`${gwUrl}/gw/rooms/room-101/availability`, {
      headers: { "x-request-id": "req-hang-2" },
    });
    const dur = Date.now() - t0;

    console.log(`[2. HANG] status=${res.status}, duration=${dur}ms, depCalls=${stub.callCount}`);
    assert.equal(res.status, 504);
    assert.ok(dur < 650, `Запит перевищив очікуваний deadline: ${dur}ms`);
    assert.ok(stub.callCount >= 2 && stub.callCount <= 3);
  });

  it("3. Тимчасова помилка 503 з успішним повтором (200 OK після 2 спроб)", async () => {
    stub.config.failNextCount = 1;
    const t0 = Date.now();
    const res = await fetch(`${gwUrl}/gw/rooms/room-101/availability`, {
      headers: { "x-request-id": "req-retry-3" },
    });
    const dur = Date.now() - t0;

    console.log(`[3. RETRY] status=${res.status}, duration=${dur}ms, depCalls=${stub.callCount}`);
    assert.equal(res.status, 200);
    assert.equal(stub.callCount, 2);
  });

  it("4. Відкриття Circuit Breaker (без викликів залежності) + відновлення через HALF_OPEN", async () => {
    stub.config.alwaysFailStatus = 503;

    // 3 невдалі запити відкривають breaker
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${gwUrl}/gw/rooms/room-101/availability`);
      assert.equal(r.status, 503);
    }
    assert.equal(gw.breaker.getState(), "OPEN");

    const callsWhenOpened = stub.callCount;
    const t0 = Date.now();
    const fastFail = await fetch(`${gwUrl}/gw/rooms/room-101/availability`);
    const fastDur = Date.now() - t0;

    assert.equal(fastFail.status, 503);
    assert.equal(stub.callCount, callsWhenOpened, "У стані OPEN залежність не має викликатися");

    // Відновлюємо залежність і чекаємо openTimeoutMs (300ms) -> HALF_OPEN -> CLOSED
    stub.config.alwaysFailStatus = null;
    await new Promise((r) => setTimeout(r, 320));

    const recovered = await fetch(`${gwUrl}/gw/rooms/room-101/availability`);
    console.log(
      `[4. BREAKER] fastFail=${fastFail.status} (${fastDur}ms, +0 depCalls), recovered=${recovered.status}, state=${gw.breaker.getState()}`
    );
    assert.equal(recovered.status, 200);
    assert.equal(gw.breaker.getState(), "CLOSED");
  });

  it("5. Перевищення Rate Limit -> 429 Too Many Requests", async () => {
    gw.rateLimiter.maxRequests = 3;
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${gwUrl}/gw/rooms/room-101/availability`, {
        headers: { "x-client-id": "student-42" },
      });
      statuses.push(r.status);
    }
    console.log(`[5. RATE_LIMIT] statuses=${JSON.stringify(statuses)}, depCalls=${stub.callCount}`);
    assert.deepEqual(statuses, [200, 200, 200, 429]);
    assert.equal(stub.callCount, 3);
  });

  it("6. Операція зміни стану (POST /gw/bookings) НЕ повторюється автоматично", async () => {
    // Відправляємо невалідний запит (або звичайний POST) — Gateway робить рівно 1 спробу
    const res = await fetch(`${gwUrl}/gw/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-request-id": "req-post-6" },
      body: JSON.stringify({
        id: "bk-gw-1",
        roomId: "room-101",
        userId: "user-1",
        start: "2026-12-10T10:00:00.000Z",
        end: "2026-12-10T11:30:00.000Z",
      }),
    });
    assert.equal(res.status, 201);
    const proxyLogs = gw.logs.filter((l) => l.includes("req-post-6"));
    console.log(`[6. POST_NO_RETRY] status=${res.status}, logs=${JSON.stringify(proxyLogs)}`);
    assert.equal(proxyLogs.length, 1);
  });
});