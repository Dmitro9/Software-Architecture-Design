export type BreakerState = "CLOSED" | "OPEN" | "HALF_OPEN";

export class CircuitBreaker {
  private state: BreakerState = "CLOSED";
  private consecutiveFailures = 0;
  private openedAt = 0;
  private halfOpenProbeInFlight = false;

  constructor(
    private readonly failureThreshold: number,
    private readonly openTimeoutMs: number,
    private readonly log: (msg: string) => void
  ) {}

  public getState(): BreakerState {
    if (this.state === "OPEN" && Date.now() - this.openedAt >= this.openTimeoutMs) {
      this.transition("HALF_OPEN");
    }
    return this.state;
  }

  public canExecute(): boolean {
    const current = this.getState();
    if (current === "CLOSED") return true;
    if (current === "OPEN") return false;
    // HALF_OPEN: дозволяємо лише 1 пробний запит
    if (!this.halfOpenProbeInFlight) {
      this.halfOpenProbeInFlight = true;
      return true;
    }
    return false;
  }

  public recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.halfOpenProbeInFlight = false;
    if (this.state !== "CLOSED") {
      this.transition("CLOSED");
    }
  }

  public recordFailure(): void {
    this.halfOpenProbeInFlight = false;
    if (this.state === "HALF_OPEN") {
      this.openedAt = Date.now();
      this.transition("OPEN");
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.openedAt = Date.now();
      this.transition("OPEN");
    }
  }

  public reset(): void {
    this.state = "CLOSED";
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.halfOpenProbeInFlight = false;
  }

  private transition(next: BreakerState): void {
    this.log(`[CircuitBreaker] ${this.state} -> ${next}`);
    this.state = next;
  }
}

export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    public maxRequests: number,
    private readonly windowMs: number
  ) {}

  public allow(clientKey: string): boolean {
    const now = Date.now();
    const entry = this.windows.get(clientKey);
    if (!entry || now >= entry.resetAt) {
      this.windows.set(clientKey, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (entry.count >= this.maxRequests) {
      return false;
    }
    entry.count += 1;
    return true;
  }

  public reset(): void {
    this.windows.clear();
  }
}

export interface RetryOptions {
  timeoutMs: number;
  deadlineMs: number;
  maxAttempts: number;
  baseBackoffMs: number;
  maxJitterMs: number;
}

const RETRYABLE_STATUSES = new Set([502, 503, 504]);

export async function fetchWithResilience(
  url: string,
  requestId: string,
  opts: RetryOptions,
  log: (msg: string) => void
): Promise<{ status: number; body: string }> {
  const deadlineAt = Date.now() + opts.deadlineMs;
  let lastError = "Unknown error";

  for (let attempt = 1; attempt <= opts.maxAttempts; attempt++) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 0) {
      log(`[req:${requestId}] DEADLINE_EXCEEDED before attempt ${attempt}`);
      throw new Error("DeadlineExceeded");
    }

    const attemptTimeout = Math.min(opts.timeoutMs, remaining);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeout);

    try {
      log(`[req:${requestId}] attempt=${attempt} timeout=${attemptTimeout}ms`);
      const res = await fetch(url, {
        method: "GET",
        headers: { "x-request-id": requestId },
        signal: controller.signal,
      });
      clearTimeout(timer);

      const body = await res.text();
      if (RETRYABLE_STATUSES.has(res.status)) {
        lastError = `HTTP ${res.status}`;
        log(`[req:${requestId}] attempt=${attempt} retryable_status=${res.status}`);
      } else {
        // 2xx або 4xx (не повторюємо клієнтські помилки)
        return { status: res.status, body };
      }
    } catch (err) {
      clearTimeout(timer);
      lastError = (err as Error).name === "AbortError" ? "Timeout" : (err as Error).message;
      log(`[req:${requestId}] attempt=${attempt} error=${lastError}`);
    }

    if (attempt < opts.maxAttempts) {
      const expDelay = opts.baseBackoffMs * Math.pow(2, attempt - 1);
      const jitter = Math.floor(Math.random() * (opts.maxJitterMs + 1));
      const sleepMs = Math.min(expDelay + jitter, Math.max(0, deadlineAt - Date.now()));
      if (sleepMs <= 0) {
        throw new Error("DeadlineExceeded");
      }
      await new Promise((r) => setTimeout(r, sleepMs));
    }
  }

  throw new Error(lastError);
}