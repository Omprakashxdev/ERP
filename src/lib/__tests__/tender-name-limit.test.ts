import { describe, it, expect } from "vitest";
import { tenderCreateSchema, tenderUpdateSchema } from "@/lib/schemas/tender";
import { projectCreateSchema, projectUpdateSchema } from "@/lib/schemas/project";

const NAME_500 = "A".repeat(500);
const NAME_1000 = "B".repeat(1000);
const NAME_1001 = "C".repeat(1001);

const VALID_CUID = "cmwlz8m94000ds1gela9a56sa";

describe("Tender name — 1000 char limit", () => {
  it("accepts a 500-character name on create", () => {
    const res = tenderCreateSchema.safeParse({ name: NAME_500 });
    expect(res.success).toBe(true);
    expect(res.success && res.data.name).toBe(NAME_500);
  });

  it("accepts a 1000-character name on create and on partial update", () => {
    const create = tenderCreateSchema.safeParse({ name: NAME_1000 });
    expect(create.success).toBe(true);

    const update = tenderUpdateSchema.safeParse({ id: VALID_CUID, name: NAME_1000 });
    expect(update.success).toBe(true);
    expect(update.success && update.data.name).toBe(NAME_1000);
  });

  it("rejects a 1001-character name", () => {
    const res = tenderCreateSchema.safeParse({ name: NAME_1001 });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toContain("1000");
    }
  });

  it("trims and still rejects blank / whitespace-only names", () => {
    expect(tenderCreateSchema.safeParse({ name: "" }).success).toBe(false);
    expect(tenderCreateSchema.safeParse({ name: "   " }).success).toBe(false);
    const padded = tenderCreateSchema.safeParse({ name: `  ${NAME_500}  ` });
    expect(padded.success).toBe(true);
    expect(padded.success && padded.data.name).toBe(NAME_500);
  });
});

describe("Tender -> Project conversion — project name cap aligned", () => {
  const projectBase = {
    regionId: VALID_CUID,
    clientId: VALID_CUID,
    workOrderDate: "2026-01-15",
    timeLimitMonths: 12,
    workType: "BUILDING",
    serviceType: "CONSULTANCY",
  };

  it("projectCreateSchema accepts a 1000-character name", () => {
    const res = projectCreateSchema.safeParse({ ...projectBase, name: NAME_1000 });
    expect(res.success).toBe(true);
    expect(res.success && res.data.name).toBe(NAME_1000);
  });

  it("projectUpdateSchema accepts a 1000-character name so converted projects stay editable", () => {
    const res = projectUpdateSchema.safeParse({ id: VALID_CUID, name: NAME_1000 });
    expect(res.success).toBe(true);
  });

  it("projectCreateSchema still rejects over-limit names", () => {
    const res = projectCreateSchema.safeParse({ ...projectBase, name: NAME_1001 });
    expect(res.success).toBe(false);
  });
});
