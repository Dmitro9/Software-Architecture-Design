import http from "node:http";

export interface StubConfig {
  delayMs: number;
  failNextCount: number;
  alwaysFailStatus: number | null; // наприклад, 503
}

export class RoomSensorStub {
  public config: StubConfig = {
    delayMs: 0,
    failNextCount: 0,
    alwaysFailStatus: null,
  };
  public callCount = 0;
  public receivedRequestIds: string[] = [];

  public reset(): void {
    this.config = { delayMs: 0, failNextCount: 0, alwaysFailStatus: null };
    this.callCount = 0;
    this.receivedRequestIds = [];
  }

  public createServer(): http.Server {
    return http.createServer(async (req, res) => {
      this.callCount += 1;
      const reqId = String(req.headers["x-request-id"] ?? "none");
      this.receivedRequestIds.push(reqId);

      if (this.config.delayMs > 0) {
        await new Promise((r) => setTimeout(r, this.config.delayMs));
      }

      if (this.config.alwaysFailStatus !== null) {
        res.writeHead(this.config.alwaysFailStatus, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "DependencyDown" }));
        return;
      }

      if (this.config.failNextCount > 0) {
        this.config.failNextCount -= 1;
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "TemporaryUnavailable" }));
        return;
      }

      const url = new URL(req.url ?? "/", "http://localhost");
      const match = url.pathname.match(/^\/internal\/rooms\/([^/]+)\/status$/);
      const roomId = match ? match[1] : "unknown";

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ roomId, available: true, source: "RoomSensorStub" }));
    });
  }
}