import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import { contractorBillCreateSchema } from "../schemas/contractor-bill";
import {
  buildContractorBillsWhere,
  buildContractorRaBillOptions,
} from "../queries/contractor-bills";
import { runReport } from "../reports";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    contractorBill: {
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

describe("contractorBillCreateSchema validation", () => {
  it("accepts optional/null raBillNumber and trims it", () => {
    expect(
      contractorBillCreateSchema.parse({ projectId: PROJECT_ID, scheme: "S1" })
        .raBillNumber
    ).toBeUndefined();
    expect(
      contractorBillCreateSchema.parse({
        projectId: PROJECT_ID,
        scheme: "S1",
        raBillNumber: null,
      }).raBillNumber
    ).toBeNull();
    expect(
      contractorBillCreateSchema.parse({
        projectId: PROJECT_ID,
        scheme: "S1",
        raBillNumber: "  RA-01  ",
      }).raBillNumber
    ).toBe("RA-01");
    expect(() =>
      contractorBillCreateSchema.parse({
        projectId: PROJECT_ID,
        scheme: "S1",
        raBillNumber: "x".repeat(101),
      })
    ).toThrow();
  });

  it("rejects negative money fields, accepts zero and positive", () => {
    const base = { projectId: PROJECT_ID, scheme: "S1" };
    expect(() =>
      contractorBillCreateSchema.parse({ ...base, grossAmount: -100 })
    ).toThrow();
    expect(() =>
      contractorBillCreateSchema.parse({ ...base, sd: -0.01 })
    ).toThrow();
    const zero = contractorBillCreateSchema.parse({
      ...base,
      grossAmount: 0,
    });
    expect(zero.grossAmount?.toString()).toBe("0");
    const pos = contractorBillCreateSchema.parse({
      ...base,
      grossAmount: 1234.5,
    });
    expect(Number(pos.grossAmount ?? 0)).toBeCloseTo(1234.5);
  });
});

describe("buildContractorBillsWhere", () => {
  it("search covers raBillNumber plus project name/abbreviation", () => {
    const where = buildContractorBillsWhere({ search: "RA-09" } as any) as any;
    const ors = where.AND[0].OR;
    expect(
      ors.some(
        (c: any) =>
          c.raBillNumber?.contains === "RA-09" &&
          c.raBillNumber?.mode === "insensitive"
      )
    ).toBe(true);
    expect(ors.some((c: any) => c.project?.name)).toBe(true);
    expect(ors.some((c: any) => c.project?.abbreviation)).toBe(true);
  });

  it("applies client, project, status, scheme, and date filters", () => {
    const where = buildContractorBillsWhere({
      clientId: "c1",
      projectId: "p1",
      status: "PENDING",
      scheme: "RA",
      billDateFrom: new Date("2026-01-01"),
      billDateTo: new Date("2026-01-31"),
    } as any) as any;
    expect(where.projectId).toBe("p1");
    expect(where.status).toBe("PENDING");
    expect(where.scheme.contains).toBe("RA");
    expect(where.billDate.gte).toEqual(new Date("2026-01-01"));
    expect(where.billDate.lte).toEqual(new Date("2026-01-31"));
    expect(where.project.clientId).toBe("c1");
  });
});

describe("buildContractorRaBillOptions", () => {
  it("lists None plus every agency RA number", () => {
    const opts = buildContractorRaBillOptions(["RA-01", "RA-02"]);
    expect(opts.map((o) => o.value)).toEqual(["__none", "RA-01", "RA-02"]);
    expect(opts[0].label).toBe("None");
  });

  it("shows a disabled hint when agency bills have no RA numbers", () => {
    const opts = buildContractorRaBillOptions([]);
    expect(opts).toHaveLength(2);
    expect(opts[1].label).toContain("No RA Bill numbers in Agency Bills yet");
    expect(opts[1].disabled).toBe(true);
  });

  it("preserves an obsolete saved value as a disabled option", () => {
    const opts = buildContractorRaBillOptions(["RA-02"], "RA-OLD");
    const preserved = opts.find((o) => o.value === "RA-OLD");
    expect(preserved).toBeDefined();
    expect(preserved!.disabled).toBe(true);
    expect(preserved!.label).toBe("RA-OLD (preserved)");
  });

  it("does not duplicate a current value still present in agency bills", () => {
    const opts = buildContractorRaBillOptions(["RA-02"], "RA-02");
    expect(opts.filter((o) => o.value === "RA-02")).toHaveLength(1);
    expect(opts.find((o) => o.value === "RA-02")!.disabled).toBeUndefined();
  });
});

describe("contractor bill actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockSession();
  });

  it("createContractorBill persists raBillNumber and checks contractorBills permission", async () => {
    prismaMock.contractorBill.create.mockResolvedValue({ id: "cb1" });
    const { createContractorBill } = await import("../actions/contractor-bill");

    const res = await createContractorBill({
      projectId: PROJECT_ID,
      scheme: "S1",
      raBillNumber: "RA-01",
    } as any);
    expect(res.success).toBe(true);
    expect(
      prismaMock.contractorBill.create.mock.calls[0][0].data.raBillNumber
    ).toBe("RA-01");
    expect(vi.mocked(withPermission).mock.calls[0][0]).toBe("contractorBills");
  });
});

describe("contractor bills report", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("contractorbills-submission report includes Consultancy Bill Number", async () => {
    prismaMock.contractorBill.findMany.mockResolvedValue([
      {
        billDate: new Date("2026-01-15"),
        scheme: "1st RA",
        raBillNumber: "RA-07",
        grossAmount: 100,
        billAmount: 118,
        status: "PENDING",
        project: { name: "Proj A", client: { name: "Client X" } },
      },
    ]);

    const res = await runReport("contractorbills-submission", {} as any);
    expect(res.columns).toContain("Consultancy Bill Number");
    expect(res.rows[0]["Consultancy Bill Number"]).toBe("RA-07");
  });
});
