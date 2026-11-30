import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { AddressInfo } from "node:net";
import { createApiServer } from "../api/server.js";
import { InMemoryBookingRepository } from "../infrastructure/in-memory-booking-repository.js";

describe("Contract Test — Provider Verification", () => {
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

  it("Реальний провайдер відповідає всім очікуванням із contracts/booking-contract.json", async () => {
    const contractPath = path.resolve("contracts/booking-contract.json");
    const contract = JSON.parse(fs.readFileSync(contractPath, "utf-8"));

    for (const interaction of contract.interactions) {
      const res = await fetch(`${baseUrl}${interaction.request.path}`, {
        method: interaction.request.method,
        headers: interaction.request.body ? { "Content-Type": "application/json" } : undefined,
        body: interaction.request.body ? JSON.stringify(interaction.request.body) : undefined,
      });

      assert.equal(
        res.status,
        interaction.expectedResponse.status,
        `[${interaction.description}] Очікувався статус ${interaction.expectedResponse.status}, отримано ${res.status}`
      );

      const body = (await res.json()) as Record<string, unknown>;

      for (const [field, expectedType] of Object.entries(
        interaction.expectedResponse.requiredFields
      )) {
        assert.equal(
          typeof body[field],
          expectedType,
          `[${interaction.description}] Поле "${field}" має мати тип ${expectedType}, отримано ${typeof body[field]}`
        );
      }

      for (const [field, expectedValue] of Object.entries(
        interaction.expectedResponse.exactValues
      )) {
        assert.equal(
          body[field],
          expectedValue,
          `[${interaction.description}] Поле "${field}" має дорівнювати ${expectedValue}, отримано ${body[field]}`
        );
      }
    }
  });
});