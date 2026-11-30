import { AddressInfo } from "node:net";
import { createApiServer } from "../api/server.js";
import { InMemoryBookingRepository } from "../infrastructure/in-memory-booking-repository.js";
import { RoomSensorStub } from "./dependency-stub.js";
import { createGateway } from "./gateway-server.js";

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function runSeries(label: string, url: string, count: number, stub: RoomSensorStub) {
  stub.callCount = 0;
  let successes = 0;
  let failures = 0;
  const durations: number[] = [];

  for (let i = 0; i < count; i++) {
    const t0 = Date.now();
    try {
      const res = await fetch(url, { headers: { "x-client-id": "bench-client" } });
      if (res.status >= 200 && res.status < 300) successes++;
      else failures++;
    } catch {
      failures++;
    }
    durations.push(Date.now() - t0);
  }

  return {
    Scenario: label,
    Requests: count,
    Successes: successes,
    Failures: failures,
    DependencyCalls: stub.callCount,
    MedianMs: Number(median(durations).toFixed(1)),
    MaxMs: Math.max(...durations),
  };
}

async function main() {
  const apiServer = createApiServer(new InMemoryBookingRepository());
  const stub = new RoomSensorStub();
  const stubServer = stub.createServer();

  await new Promise<void>((r) => apiServer.listen(0, r));
  await new Promise<void>((r) => stubServer.listen(0, r));
  const apiPort = (apiServer.address() as AddressInfo).port;
  const stubPort = (stubServer.address() as AddressInfo).port;
  const stubUrl = `http://127.0.0.1:${stubPort}`;

  const gw = createGateway({
    bookingsApiUrl: `http://127.0.0.1:${apiPort}`,
    sensorStubUrl: stubUrl,
    retry: { timeoutMs: 120, deadlineMs: 300, maxAttempts: 2, baseBackoffMs: 25, maxJitterMs: 15 },
    breakerFailureThreshold: 3,
    breakerOpenTimeoutMs: 5000,
    rateLimitMax: 1000,
    rateLimitWindowMs: 10000,
  });
  await new Promise<void>((r) => gw.server.listen(0, r));
  const gwUrl = `http://127.0.0.1:${(gw.server.address() as AddressInfo).port}`;

  // Однакова задана відмова: залежність зависає на 350 мс і повертає 503
  stub.config.delayMs = 350;
  stub.config.alwaysFailStatus = 503;

  const before = await runSeries(
    "BEFORE (Direct to Stub)",
    `${stubUrl}/internal/rooms/room-101/status`,
    30,
    stub
  );
  const after = await runSeries(
    "AFTER (Gateway + CB + Timeout)",
    `${gwUrl}/gw/rooms/room-101/availability`,
    30,
    stub
  );

  console.log("\n=== 30 Requests Comparison (Fault: 350ms delay + HTTP 503) ===");
  console.table([before, after]);

  gw.server.close();
  stubServer.close();
  apiServer.close();
}

main();