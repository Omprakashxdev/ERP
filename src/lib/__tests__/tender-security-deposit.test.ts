import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import { tenderCreateSchema, tenderUpdateSchema } from "../schemas/tender";
import { runReport } from "../reports";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tender: {
      create: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    task: {
      findFirst: vi.fn(),
      create: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn(() => Promise.resolve({ count: 1 })),
    },
    region: { findFirst: vi.fn(), create: vi.fn() },
    client: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    project: { findFirst: vi.fn(), create: vi.fn() },
    fundFlow: { create: vi.fn() },
    staff: { findFirst: vi.fn() },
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
const CLIENT_ID = "ccl0000000000000000000001";
const TENDER_ID = "cten00000000000000000001";

function mockSession(role = "ADMIN") {
  vi.mocked(withPermission).mockImplementation(
    async (_r: any, _a: any, fn: any) => {
      try {
        return { success: true, data: await fn({ id: "user-1", role }) };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Action failed",
        };
      }
    }
  );
}

const sdPayload = {
  name: "SD Tender",
  clientId: CLIENT_ID,
  securityDepositAmount: "15000.50",
  securityDepositDate: "2026-11-10",
  securityDepositMode: "BG",
  securityDepositAmountDate: "2026-11-12",
};

describe("tender security deposit schema", () => {
  it("rejects a negative securityDepositAmount", () => {
    expect(() =>
      tenderCreateSchema.parse({ name: "T", securityDepositAmount: "-5" })
    ).toThrow(/non-negative/i);
    expect(() =>
      tenderCreateSchema.parse({ name: "T", securityDepositAmount: -1 })
    ).toThrow(/non-negative/i);
  });

  it("accepts 0 and positive amounts plus all 4 SD fields and clientId", () => {
    const zero = tenderCreateSchema.parse({
      name: "T",
      securityDepositAmount: "0",
    });
    expect(Number(zero.securityDepositAmount?.toString())).toBe(0);

    const parsed = tenderCreateSchema.parse(sdPayload);
    expect(parsed.clientId).toBe(CLIENT_ID);
    expect(Number(parsed.securityDepositAmount?.toString())).toBe(15000.5);
    expect(parsed.securityDepositMode).toBe("BG");
    expect(parsed.securityDepositDate).toBeInstanceOf(Date);
    expect(parsed.securityDepositAmountDate).toBeInstanceOf(Date);
  });
});

describe("tender actions persist security deposit + clientId", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    prismaMock.task.findMany.mockResolvedValue([]);
    prismaMock.task.count.mockResolvedValue(0);
    const tl = await import("../actions/task-linking");
    vi.mocked(tl.createTenderLinkedTasks).mockResolvedValue(undefined);
    vi.mocked(tl.deleteLinkedTasks).mockResolvedValue(undefined);
    mockSession();
  });

  it("createTender persists clientId and all 4 SD fields", async () => {
    prismaMock.tender.create.mockResolvedValue({ id: TENDER_ID });
    const { createTender } = await import("../actions/tender");

    const res = await createTender(sdPayload as any);
    expect(res.success).toBe(true);

    const data = prismaMock.tender.create.mock.calls[0][0].data;
    expect(data.clientId).toBe(CLIENT_ID);
    expect(Number(data.securityDepositAmount?.toString())).toBe(15000.5);
    expect(data.securityDepositMode).toBe("BG");
    expect(data.securityDepositDate).toBeInstanceOf(Date);
    expect(data.securityDepositAmountDate).toBeInstanceOf(Date);
  });

  it("updateTender persists SD fields without touching L1–L3 scalars", async () => {
    prismaMock.tender.findUnique.mockResolvedValue({
      id: TENDER_ID,
      status: "UNDER_PREPARATION",
      clientId: null,
    });
    prismaMock.tender.update.mockResolvedValue({ id: TENDER_ID });
    const { updateTender } = await import("../actions/tender");

    const res = await updateTender({
      id: TENDER_ID,
      securityDepositAmount: "200",
      securityDepositMode: "FDR",
    } as any);
    if (!res.success) console.log("UPDATE_ERR:", res.error);
    expect(res.success).toBe(true);

    const data = prismaMock.tender.update.mock.calls[0][0].data;
    expect(Number(data.securityDepositAmount?.toString())).toBe(200);
    expect(data.securityDepositMode).toBe("FDR");
    expect(data).not.toHaveProperty("l1Amount");
    expect(data).not.toHaveProperty("l2Amount");
    expect(data).not.toHaveProperty("l3Amount");
    expect(data).not.toHaveProperty("l1ContractorName");
  });
});

describe("tender reports include client + security deposit columns", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const reportRow = {
    tenderDate: new Date("2026-11-01"),
    name: "SD Tender",
    tenderId: "TND-1",
    department: "PWD",
    state: "MH",
    city: "Pune",
    platform: "eTender",
    workType: "BUILDING",
    status: "SUBMITTED",
    tenderFeeAmount: null,
    tenderFeeMode: null,
    emdAmount: null,
    emdMode: null,
    emdDate: null,
    emdReturnCollectionDate: null,
    securityDepositAmount: "5000" as any,
    securityDepositDate: new Date("2026-11-05"),
    securityDepositMode: "DD",
    securityDepositAmountDate: new Date("2026-11-06"),
    client: { id: CLIENT_ID, name: "Acme Corp", abbreviation: "AC" },
  };

  it("tender-applied report exposes Client and all 4 SD columns", async () => {
    prismaMock.tender.findMany.mockResolvedValueOnce([reportRow]);
    const result = await runReport("tender-applied");

    expect(result.columns).toContain("Client");
    expect(result.columns).toContain("Security Deposit Amount (₹)");
    expect(result.columns).toContain("Security Deposit Date");
    expect(result.columns).toContain("Security Deposit Mode");
    expect(result.columns).toContain("Security Deposit EMD Return & Collection Date");

    const row = result.rows[0];
    expect(row["Client"]).toBe("Acme Corp");
    expect(row["Security Deposit Amount (₹)"]).toBe(5000);
    expect(row["Security Deposit Mode"]).toBe("DD");
  });

  it("tender-fee-emd report exposes Client and all 4 SD columns", async () => {
    prismaMock.tender.findMany.mockResolvedValueOnce([reportRow]);
    const result = await runReport("tender-fee-emd");

    expect(result.columns).toContain("Client");
    expect(result.columns).toContain("Security Deposit Amount (₹)");
    expect(result.columns).toContain("Security Deposit Date");
    expect(result.columns).toContain("Security Deposit Mode");
    expect(result.columns).toContain("Security Deposit EMD Return & Collection Date");

    const row = result.rows[0];
    expect(row["Client"]).toBe("Acme Corp");
    expect(row["Security Deposit Amount (₹)"]).toBe(5000);
    expect(result.summary?.["Total security deposits"]).toBe(5000);
  });
});
