import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { AddressInfo } from "node:net";
import { InMemoryBookingRepository } from "../infrastructure/in-memory-booking-repository.js";
import { issueTestToken, JwtConfig } from "../auth/jwt.js";
import { createSecureApiServer } from "../auth/secure-server.js";

describe("Lab 8: JWT Authentication, RBAC & Object Ownership", () => {
  const repo = new InMemoryBookingRepository();
  // Локально згенерований навчальний секрет (не зберігається в Git)
  const secretBytes = process.env.JWT_SECRET
    ? new TextEncoder().encode(process.env.JWT_SECRET)
    : crypto.randomBytes(32);

  const jwtConfig: JwtConfig = {
    secret: secretBytes,
    issuer: "campusroom-auth",
    audience: "campusroom-api",
  };

  const server = createSecureApiServer(repo, jwtConfig);
  let baseUrl = "";
  let student1Token = "";
  let student2Token = "";
  let adminToken = "";

  before(async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    student1Token = await issueTestToken({ sub: "student-1", role: "student" }, jwtConfig);
    student2Token = await issueTestToken({ sub: "student-2", role: "student" }, jwtConfig);
    adminToken = await issueTestToken({ sub: "admin-1", role: "admin" }, jwtConfig);
  });

  after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("1. Дозволений доступ: student-1 створює й читає власне бронювання (201, 200)", async () => {
    const createRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${student1Token}`,
      },
      body: JSON.stringify({
        id: "bk-sec-1",
        roomId: "room-101",
        start: "2026-12-15T10:00:00.000Z",
        end: "2026-12-15T11:30:00.000Z",
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { userId: string; status: string };
    assert.equal(created.userId, "student-1");
    assert.equal(created.status, "CONFIRMED");

    const getRes = await fetch(`${baseUrl}/api/bookings/bk-sec-1`, {
      headers: { Authorization: `Bearer ${student1Token}` },
    });
    assert.equal(getRes.status, 200);
  });

  it("2. Відсутній токен -> 401 Unauthorized", async () => {
    const res = await fetch(`${baseUrl}/api/bookings/bk-sec-1`);
    assert.equal(res.status, 401);
  });

  it("3. Змінений підпис токена -> 401 Unauthorized", async () => {
    const tampered = student1Token.slice(0, -4) + "AAAA";
    const res = await fetch(`${baseUrl}/api/bookings/bk-sec-1`, {
      headers: { Authorization: `Bearer ${tampered}` },
    });
    assert.equal(res.status, 401);
  });

  it("4. Прострочений токен (exp у минулому) -> 401 Unauthorized", async () => {
    const expiredToken = await issueTestToken({ sub: "student-1", role: "student" }, jwtConfig, {
      expiresIn: Math.floor(Date.now() / 1000) - 60,
    });
    const res = await fetch(`${baseUrl}/api/bookings/bk-sec-1`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(res.status, 401);
  });

  it("5. Неправильна аудиторія (aud) -> 401 Unauthorized", async () => {
    const wrongAud = await issueTestToken({ sub: "student-1", role: "student" }, jwtConfig, {
      audience: "other-service",
    });
    const res = await fetch(`${baseUrl}/api/bookings/bk-sec-1`, {
      headers: { Authorization: `Bearer ${wrongAud}` },
    });
    assert.equal(res.status, 401);
  });

  it("6. Неправильний емітент (iss) -> 401 Unauthorized", async () => {
    const wrongIss = await issueTestToken({ sub: "student-1", role: "student" }, jwtConfig, {
      issuer: "evil-issuer",
    });
    const res = await fetch(`${baseUrl}/api/bookings/bk-sec-1`, {
      headers: { Authorization: `Bearer ${wrongIss}` },
    });
    assert.equal(res.status, 401);
  });

  it("7. Заборонена роль (student на /api/admin/bookings) -> 403 Forbidden (admin -> 200)", async () => {
    const forbidden = await fetch(`${baseUrl}/api/admin/bookings`, {
      headers: { Authorization: `Bearer ${student1Token}` },
    });
    assert.equal(forbidden.status, 403);

    const allowed = await fetch(`${baseUrl}/api/admin/bookings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(allowed.status, 200);
  });

  it("8. Доступ до чужого об'єкта під тією ж роллю (student-2 -> bk-sec-1) -> 403 і стан не змінився", async () => {
    const readOther = await fetch(`${baseUrl}/api/bookings/bk-sec-1`, {
      headers: { Authorization: `Bearer ${student2Token}` },
    });
    assert.equal(readOther.status, 403);

    const cancelOther = await fetch(`${baseUrl}/api/bookings/bk-sec-1/cancel`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${student2Token}`,
      },
      body: JSON.stringify({ now: "2026-12-15T09:00:00.000Z" }),
    });
    assert.equal(cancelOther.status, 403);

    // Перевіряємо, що захищений стан НЕ змінився (залишився CONFIRMED)
    const afterCheck = await repo.findById("bk-sec-1");
    assert.equal(afterCheck?.status, "CONFIRMED");
  });
});