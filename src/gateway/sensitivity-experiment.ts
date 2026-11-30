import { AddressInfo } from "node:net";
import { createApiServer } from "../api/server.js";
import { InMemoryBookingRepository } from "../infrastructure/in-memory-booking-repository.js";
import { RoomSensorStub } from "./dependency-stub.js";
import { createGateway } from "./gateway-server.js";

async function runWithTimeout(label: string, timeoutMs: number, deadlineMs: number) {
  const apiServer = createApiServer(new InMemoryBookingRepository());
  const stub = new RoomSensorStub();
  const stubServer = stub.createServer();

  await new Promise<void>((r) => apiServer.listen(0, "127.0.0.1", r));
  await new Promise<void>((r) => stubServer.listen(0, "127.0.0.1", r));

  // Повільна, але робоча залежність (250 мс, HTTP 200)
  stub.config.delayMs = 250;

  const gw = createGateway({
    bookingsApiUrl: `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`,
    sensorStubUrl: `http://127.0.0.1:${(stubServer.address() as AddressInfo).port}`,
    retry: { timeoutMs, deadlineMs, maxAttempts: 2, baseBackoffMs: 25, maxJitterMs: 10 },
    breakerFailureThreshold: 3,
    breakerOpenTimeoutMs: 5000,
    rateLimitMax: 100,
    rateLimitWindowMs: 10000,
  });
  await new Promise<void>((r) => gw.server.listen(0, "127.0.0.1", r));
  const gwUrl = `http://127.0.0.1:${(gw.server.address() as AddressInfo).port}`;

  let successes = 0;
  let failures = 0;
  const t0 = Date.now();
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`${gwUrl}/gw/rooms/room-101/availability`);
    if (res.status === 200) successes++;
    else failures++;
  }
  const totalMs = Date.now() - t0;

  gw.server.close();
  stubServer.close();
  apiServer.close();

  return {
    Config: label,
    TimeoutMs: timeoutMs,
    Successes: successes,
    Failures: failures,
    BreakerEndState: gw.breaker.getState(),
    TotalTimeMs: totalMs,
  };
}

async function main() {
  const r1 = await runWithTimeout("ADR-0006 (timeout=120ms)", 120, 300);
  const r2 = await runWithTimeout("ADR-0008 (timeout=400ms)", 400, 900);
  console.log("\n=== Sensitivity Experiment (Dependency delay = 250ms, HTTP 200) ===");
  console.table([r1, r2]);
}

main();