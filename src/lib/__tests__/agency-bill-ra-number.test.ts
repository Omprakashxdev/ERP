import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import { dueBillCreateSchema } from "../schemas/due-bill";
import { buildDueBillsWhere } from "../queries/due-bills";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    dueBill: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("../actions/wrapper", () => ({
  withPermission: vi.fn(),
  checkRateLimit: vi.fn().mockResolvedValue(undefined),
  audit: vi.fn().mockResolvedValue(undefined),
  sanitizeForAudit: vi.fn(async (v: any) => v),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prismaMock = prisma as any;
const PROJECT_ID = "cprj000000000000000000001";

function mockSession() {
  vi.mocked(withPermission).mockImplementation(
    async (_r: any, _a: any, fn: any) => {
      try {
        return { success: true, data: await fn({ id: "u1", role: "ADMIN" }) };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Action failed",
        };
      }
    }
  );
}

describe("raBillNumber schema validation", () => {
  it("is optional and accepts null/omitted", () => {
    expect(
      dueBillCreateSchema.parse({ projectId: PROJECT_ID, scheme: "S1" })
        .raBillNumber
    ).toBeUndefined();
    expect(
      dueBillCreateSchema.parse({
        projectId: PROJECT_ID,
        scheme: "S1",
        raBillNumber: null,
      }).raBillNumber
    ).toBeNull();
  });

  it("trims and accepts values up to 100 chars", () => {
    const parsed = dueBillCreateSchema.parse({
      projectId: PROJECT_ID,
      scheme: "S1",
      raBillNumber: "  RA-01  ",
    });
    expect(parsed.raBillNumber).toBe("RA-01");

    expect(() =>
      dueBillCreateSchema.parse({
        projectId: PROJECT_ID,
        scheme: "S1",
        raBillNumber: "x".repeat(101),
      })
    ).toThrow();
  });
});

describe("buildDueBillsWhere search covers raBillNumber", () => {
  it("includes raBillNumber in the search OR", () => {
    const where = buildDueBillsWhere({ search: "RA-09" } as any) as any;
    expect(where.AND).toHaveLength(1);
    const ors = where.AND[0].OR;
    expect(
      ors.some(
        (c: any) =>
          c.raBillNumber?.contains === "RA-09" &&
          c.raBillNumber?.mode === "insensitive"
      )
    ).toBe(true);
    // project name/abbreviation search preserved
    expect(ors.some((c: any) => c.project?.name)).toBe(true);
    expect(ors.some((c: any) => c.project?.abbreviation)).toBe(true);
  });
});

describe("agency bill actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockSession();
  });

  it("createDueBill persists raBillNumber", async () => {
    prismaMock.dueBill.create.mockResolvedValue({ id: "cb1" });
    const { createDueBill } = await import("../actions/due-bill");

    const res = await createDueBill({
      projectId: PROJECT_ID,
      scheme: "S1",
      raBillNumber: "RA-01",
    } as any);
    expect(res.success).toBe(true);
    expect(prismaMock.dueBill.create.mock.calls[0][0].data.raBillNumber).toBe(
      "RA-01"
    );
  });

  it("getDistinctAgencyRaBillNumbers dedupes, trims, drops blanks, sorts", async () => {
    prismaMock.dueBill.findMany.mockResolvedValue([
      { raBillNumber: "RA-10" },
      { raBillNumber: " RA-02 " },
      { raBillNumber: "RA-02" },
      { raBillNumber: "  " },
      { raBillNumber: "RA-10" },
    ]);
    const { getDistinctAgencyRaBillNumbers } = await import(
      "../actions/due-bill"
    );

    const res = await getDistinctAgencyRaBillNumbers();
    expect(res.success).toBe(true);
    expect(res.data).toEqual(["RA-02", "RA-10"]);
  });
});
