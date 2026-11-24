import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import { tenderCreateSchema, tenderUpdateSchema } from "../schemas/tender";
import { buildTenderWhere } from "../queries/tender";
import { runReport } from "../reports";
import { createTenderLinkedTasks, deleteLinkedTasks } from "../actions/task-linking";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tender: {
      create: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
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

vi.mock("../actions/task-linking", () => ({
  createTenderLinkedTasks: vi.fn().mockResolvedValue(undefined),
  deleteLinkedTasks: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prismaMock = prisma as any;
const FIELDS = [
  "tenderFeeInstrumentNumber",
  "emdInstrumentNumber",
  "securityDepositInstrumentNumber",
] as const;
const base = { name: "Water Supply Tender" };

describe("instrument number validation", () => {
  it.each(FIELDS)("%s is optional and accepts null", (field) => {
    expect((tenderCreateSchema.parse(base) as any)[field]).toBeUndefined();
    expect((tenderCreateSchema.parse({ ...base, [field]: null }) as any)[field]).toBeNull();
  });

  it.each(FIELDS)("%s is trimmed", (field) => {
    const parsed = tenderCreateSchema.parse({ ...base, [field]: "  DD-458721  " }) as any;
    expect(parsed[field]).toBe("DD-458721");
  });

  it.each(FIELDS)("%s enforces a 100-character limit", (field) => {
    expect(() => tenderCreateSchema.parse({ ...base, [field]: "x".repeat(100) })).not.toThrow();
    expect(() => tenderCreateSchema.parse({ ...base, [field]: "x".repeat(101) })).toThrow();
  });

  it("update schema accepts the fields on their own", () => {
    const parsed = tenderUpdateSchema.parse({
      id: "ctender000000000000000001",
      emdInstrumentNumber: " BG-102938 ",
    }) as any;
    expect(parsed.emdInstrumentNumber).toBe("BG-102938");
  });
});

describe("search by instrument number", () => {
  it("matches all three instrument fields case-insensitively", () => {
    const where = buildTenderWhere({ search: "BG-102938" } as any) as any;
    const ors = JSON.stringify(where);
    for (const field of FIELDS) {
      expect(ors).toContain(`"${field}":{"contains":"BG-102938","mode":"insensitive"}`);
    }
  });
});

describe("persistence", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(createTenderLinkedTasks).mockResolvedValue(undefined as never);
    vi.mocked(deleteLinkedTasks).mockResolvedValue(undefined as never);
    vi.mocked(withPermission).mockImplementation(async (_r: any, _a: any, fn: any) => {
      try {
        return { success: true, data: await fn({ id: "u1", role: "ADMIN" }) };
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "failed" };
      }
    });
  });

  it("createTender persists all three instrument numbers", async () => {
    prismaMock.tender.create.mockResolvedValue({ id: "t1" });
    const { createTender } = await import("../actions/tender");
    const res = await createTender({
      ...base,
      tenderFeeInstrumentNumber: "DD-1",
      emdInstrumentNumber: "BG-2",
      securityDepositInstrumentNumber: "FDR-3",
    } as any);
    expect(res.success).toBe(true);
    expect(prismaMock.tender.create.mock.calls[0][0].data).toMatchObject({
      tenderFeeInstrumentNumber: "DD-1",
      emdInstrumentNumber: "BG-2",
      securityDepositInstrumentNumber: "FDR-3",
    });
  });

  it("updateTender persists instrument numbers without touching L1–L3 fields", async () => {
    prismaMock.tender.findUnique.mockResolvedValue({ id: "ctender000000000000000001", status: "SUBMITTED" });
    prismaMock.tender.update.mockResolvedValue({ id: "ctender000000000000000001", status: "SUBMITTED" });
    const { updateTender } = await import("../actions/tender");
    const res = await updateTender({
      id: "ctender000000000000000001",
      securityDepositInstrumentNumber: "FDR-9",
    } as any);
    expect(res.success).toBe(true);
    const data = prismaMock.tender.update.mock.calls[0][0].data;
    expect(data.securityDepositInstrumentNumber).toBe("FDR-9");
    expect(Object.keys(data).some((k) => /^l[123]/.test(k))).toBe(false);
  });
});

describe("tender reports", () => {
  const row = {
    tenderDate: new Date("2026-01-10"),
    name: "Water Supply Tender",
    tenderId: "TND-1",
    client: { name: "GWSSB" },
    status: "SUBMITTED",
    tenderFeeAmount: 5000,
    tenderFeeMode: "DD",
    tenderFeeInstrumentNumber: "DD-458721",
    emdAmount: 25000,
    emdMode: "BG",
    emdInstrumentNumber: "BG-102938",
    securityDepositAmount: 50000,
    securityDepositMode: "FDR",
    securityDepositInstrumentNumber: "FDR-776655",
  };

  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.tender.findMany.mockResolvedValue([row]);
  });

  it.each(["tender-applied", "tender-fee-emd"])("%s emits all three instrument numbers", async (reportId) => {
    const result = await runReport(reportId);
    expect(result.columns).toEqual(
      expect.arrayContaining([
        "Tender Fee Instrument Number",
        "EMD Instrument Number",
        "Security Deposit Instrument Number",
      ])
    );
    expect(result.rows[0]).toMatchObject({
      "Tender Fee Instrument Number": "DD-458721",
      "EMD Instrument Number": "BG-102938",
      "Security Deposit Instrument Number": "FDR-776655",
    });
  });

  it("blank instrument numbers render as an em dash", async () => {
    prismaMock.tender.findMany.mockResolvedValue([
      { ...row, tenderFeeInstrumentNumber: null, emdInstrumentNumber: null, securityDepositInstrumentNumber: null },
    ]);
    const result = await runReport("tender-fee-emd");
    expect(result.rows[0]["EMD Instrument Number"]).toBe("—");
  });
});
