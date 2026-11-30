import http from "node:http";
import crypto from "node:crypto";
import {
  CircuitBreaker,
  fetchWithResilience,
  FixedWindowRateLimiter,
  RetryOptions,
} from "./resilience.js";

export interface GatewayConfig {
  bookingsApiUrl: string;
  sensorStubUrl: string;
  retry: RetryOptions;
  breakerFailureThreshold: number;
  breakerOpenTimeoutMs: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
}

export function createGateway(config: GatewayConfig) {
  const logs: string[] = [];
  const log = (msg: string) => logs.push(msg);

  const breaker = new CircuitBreaker(
    config.breakerFailureThreshold,
    config.breakerOpenTimeoutMs,
    log
  );
  const rateLimiter = new FixedWindowRateLimiter(config.rateLimitMax, config.rateLimitWindowMs);

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const requestId = String(req.headers["x-request-id"] ?? crypto.randomUUID());
    const clientKey = String(req.headers["x-client-id"] ?? "anonymous");

    res.setHeader("x-request-id", requestId);

    // 1. Rate Limiting
    if (!rateLimiter.allow(clientKey)) {
      log(`[req:${requestId}] RATE_LIMITED client=${clientKey}`);
      res.writeHead(429, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "TooManyRequests", requestId }));
      return;
    }

    // 2. GET /gw/rooms/:id/availability -> RoomSensorStub (із захистом)
    const roomMatch = url.pathname.match(/^\/gw\/rooms\/([^/]+)\/availability$/);
    if (method === "GET" && roomMatch) {
      if (!breaker.canExecute()) {
        log(`[req:${requestId}] BREAKER_OPEN fast_fail`);
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "CircuitBreakerOpen", requestId }));
        return;
      }

      try {
        const targetUrl = `${config.sensorStubUrl}/internal/rooms/${roomMatch[1]}/status`;
        const upstream = await fetchWithResilience(targetUrl, requestId, config.retry, log);
        breaker.recordSuccess();
        res.writeHead(upstream.status, { "Content-Type": "application/json" });
        res.end(upstream.body);
      } catch (err) {
        breaker.recordFailure();
        const isTimeout = (err as Error).message.includes("Deadline") || (err as Error).message.includes("Timeout");
        res.writeHead(isTimeout ? 504 : 503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: (err as Error).message, requestId }));
      }
      return;
    }

    // 3. /gw/bookings* -> Bookings API (ЛР 5) БЕЗ автоматичного retry для POST
    if (url.pathname.startsWith("/gw/bookings")) {
      const targetPath = url.pathname.replace(/^\/gw/, "/api");
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const bodyBuf = Buffer.concat(chunks);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.retry.timeoutMs);
      try {
        log(`[req:${requestId}] proxy ${method} ${targetPath} (no-retry)`);
        const upstream = await fetch(`${config.bookingsApiUrl}${targetPath}`, {
          method,
          headers: {
            "Content-Type": "application/json",
            "x-request-id": requestId,
          },
          body: method === "GET" ? undefined : bodyBuf,
          signal: controller.signal,
        });
        clearTimeout(timer);
        const text = await upstream.text();
        res.writeHead(upstream.status, { "Content-Type": "application/json" });
        res.end(text);
      } catch {
        clearTimeout(timer);
        res.writeHead(504, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "UpstreamTimeout", requestId }));
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "NotFound" }));
  });

  return { server, breaker, rateLimiter, logs };
}