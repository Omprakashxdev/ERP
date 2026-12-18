import { describe, it, expect } from "vitest";
import { journeyLogUpdateSchema } from "../schemas/vehicle-log-book";

describe("journeyLogUpdateSchema", () => {
  it("preserves vehicleId — changing vehicle on edit must not be silently dropped", () => {
    const parsed = journeyLogUpdateSchema.parse({
      id: "caaaaaaaaa",
      vehicleId: "cvvvvvvvvv",
    });
    expect(parsed.vehicleId).toBe("cvvvvvvvvv");
  });
});
