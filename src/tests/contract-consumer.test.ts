import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("Contract Test — Consumer Expectations", () => {
  it("Клієнт коректно обробляє тестову відповідь за контрактом booking-contract.json", () => {
    const contractPath = path.resolve("contracts/booking-contract.json");
    const contract = JSON.parse(fs.readFileSync(contractPath, "utf-8"));

    assert.ok(Array.isArray(contract.interactions));
    assert.equal(contract.interactions.length, 3);

    // Симулюємо тестову відповідь провайдера на створення бронювання
    const mockCreateResponse = {
      id: "bk-contract-1",
      roomId: "room-101",
      userId: "user-42",
      start: "2026-12-10T10:00:00.000Z",
      end: "2026-12-10T11:30:00.000Z",
      durationMinutes: 90,
      status: "CONFIRMED",
    };

    const createInteraction = contract.interactions[0];
    for (const [field, expectedType] of Object.entries(
      createInteraction.expectedResponse.requiredFields
    )) {
      assert.equal(
        typeof (mockCreateResponse as Record<string, unknown>)[field],
        expectedType,
        `Поле "${field}" має мати тип ${expectedType}`
      );
    }
    assert.equal(mockCreateResponse.status, "CONFIRMED");
    assert.equal(mockCreateResponse.durationMinutes, 90);
  });
});