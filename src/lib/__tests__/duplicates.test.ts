import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  findTenderDuplicates,
  findInOutRegisterDuplicates,
  findDueBillDuplicates,
  findTaskDuplicates,
  findClientDuplicates,
  findJourneyLogDuplicates,
} from "../actions/duplicates";
import { prisma } from "@/lib/prisma";
import { withAuth } from "../actions/wrapper";
import {
  normalizeDupText,
  dupDayKey,
  dupAmountKey,
} from "@/lib/duplicate-check";

vi.mock("../actions/wrapper", () => ({
  withAuth: vi.fn(),
  checkRateLimit: vi.fn(),
  audit: vi.fn(),
  sanitizeForAudit: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({
  hasPermissionWithOverrides: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tender: { findMany: vi.fn() },
    inOutRegister: { findMany: vi.fn() },
    dueBill: { findMany: vi.fn() },
    contractorBill: { findMany: vi.fn() },
    task: { findMany: vi.fn() },
    client: { findMany: vi.fn() },
    journeyLog: { findMany: vi.fn() },
  },
}));

function mockWithAuth() {
  vi.mocked(withAuth).mockImplementation(async (fn) => {
    try {
      return {
        success: true,
        data: await fn({ id: "user-1", role: "ADMIN" } as never),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Action failed",
      };
    }
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockWithAuth();
});

describe("duplicate-check helpers", () => {
  it("normalizes text for comparison", () => {
    expect(normalizeDupText("  ABC   Corp ")).toBe("abc corp");
    expect(normalizeDupText(null)).toBe("");
    expect(normalizeDupText(undefined)).toBe("");
  });

  it("produces a stable day key from strings and dates", () => {
    expect(dupDayKey("2026-11-25")).toBe("2026-11-25");
    expect(dupDayKey("2026-11-25T00:00:00.000Z")).toBe("2026-11-25");
    expect(dupDayKey(new Date("2026-11-25T00:00:00.000Z"))).toBe("2026-11-25");
    expect(dupDayKey("not-a-date")).toBeNull();
    expect(dupDayKey("")).toBeNull();
    expect(dupDayKey(null)).toBeNull();
  });

  it("normalizes amounts", () => {
    expect(dupAmountKey("1234.50")).toBe(1234.5);
    expect(dupAmountKey(100)).toBe(100);
    expect(dupAmountKey("")).toBeNull();
    expect(dupAmountKey("abc")).toBeNull();
  });
});

describe("findTenderDuplicates", () => {
  it("flags same normalized name", async () => {
    vi.mocked(prisma.tender.findMany).mockResolvedValue([
      {
        id: "t1",
        name: "  TPI for compound WALL  ",
        tenderId: "TPI/001",
        department: "PWD",
        tenderDate: new Date("2026-11-25"),
      },
    ] as never);

    const res = await findTenderDuplicates({ name: "TPI for Compound Wall" });
    expect(res.success).toBe(true);
    expect(res.data?.matches).toHaveLength(1);
    expect(res.data?.matches[0].summary).toContain("TPI for compound WALL");
  });

  it("flags same tenderId even with different name", async () => {
    vi.mocked(prisma.tender.findMany).mockResolvedValue([
      {
        id: "t1",
        name: "Completely different",
        tenderId: "TPI-2026-001",
        department: null,
        tenderDate: new Date("2026-11-25"),
      },
    ] as never);

    const res = await findTenderDuplicates({
      name: "Another name",
      tenderId: "tpi-2026-001",
    });
    expect(res.data?.matches).toHaveLength(1);
  });

  it("returns empty for a genuinely new tender", async () => {
    vi.mocked(prisma.tender.findMany).mockResolvedValue([
      {
        id: "t1",
        name: "Some other tender",
        tenderId: "OTHER-1",
        department: null,
        tenderDate: new Date("2026-11-25"),
      },
    ] as never);

    const res = await findTenderDuplicates({ name: "Fresh tender", tenderId: "NEW-9" });
    expect(res.data?.matches).toHaveLength(0);
  });
});

describe("findInOutRegisterDuplicates", () => {
  it("flags same direction + client + document date", async () => {
    vi.mocked(prisma.inOutRegister.findMany).mockResolvedValue([
      {
        id: "e1",
        serialNo: "INW/2026-27/035",
        documentRefNo: "REF/1",
        documentDate: new Date("2026-12-15T00:00:00.000Z"),
        client: { name: "ABC Corp" },
      },
    ] as never);

    const res = await findInOutRegisterDuplicates({
      direction: "INWARD",
      clientId: "c1",
      documentDate: "2026-12-15",
    });
    expect(res.data?.matches).toHaveLength(1);
    expect(res.data?.matches[0].summary).toContain("INW/2026-27/035");
    expect(res.data?.matches[0].summary).toContain("ABC Corp");
  });

  it("does not flag a different document date", async () => {
    vi.mocked(prisma.inOutRegister.findMany).mockResolvedValue([
      {
        id: "e1",
        serialNo: "INW/2026-27/035",
        documentRefNo: "REF/1",
        documentDate: new Date("2026-12-16T00:00:00.000Z"),
        client: { name: "ABC Corp" },
      },
    ] as never);

    const res = await findInOutRegisterDuplicates({
      direction: "INWARD",
      clientId: "c1",
      documentDate: "2026-12-15",
    });
    expect(res.data?.matches).toHaveLength(0);
  });

  it("skips the check when client or date is missing", async () => {
    const res = await findInOutRegisterDuplicates({
      direction: "INWARD",
      clientId: null,
      documentDate: "2026-12-15",
    });
    expect(res.data?.matches).toHaveLength(0);
    expect(prisma.inOutRegister.findMany).not.toHaveBeenCalled();
  });
});

describe("findDueBillDuplicates", () => {
  it("flags same project + RA bill number", async () => {
    vi.mocked(prisma.dueBill.findMany).mockResolvedValue([
      {
        id: "b1",
        raBillNumber: "RA-7",
        billDate: new Date("2026-01-10"),
        grossAmount: "1000.00",
        totalBillAmount: "1000.00",
        project: { name: "Project X" },
      },
    ] as never);

    const res = await findDueBillDuplicates({
      projectId: "p1",
      raBillNumber: " ra-7 ",
    });
    expect(res.data?.matches).toHaveLength(1);
  });

  it("flags same project + bill date + amount without RA number", async () => {
    vi.mocked(prisma.dueBill.findMany).mockResolvedValue([
      {
        id: "b1",
        raBillNumber: null,
        billDate: new Date("2026-01-10T00:00:00.000Z"),
        grossAmount: "500.00",
        totalBillAmount: "500.00",
        project: { name: "Project X" },
      },
    ] as never);

    const res = await findDueBillDuplicates({
      projectId: "p1",
      billDate: "2026-01-10",
      totalBillAmount: "500",
    });
    expect(res.data?.matches).toHaveLength(1);
  });
});

describe("findTaskDuplicates", () => {
  it("flags same title on the same due date", async () => {
    vi.mocked(prisma.task.findMany).mockResolvedValue([
      {
        id: "k1",
        title: "Call client",
        dueDate: new Date("2026-12-20T00:00:00.000Z"),
        status: "OPEN",
        assignedTo: { name: "Ram" },
      },
    ] as never);

    const res = await findTaskDuplicates({
      title: "call CLIENT",
      dueDate: "2026-12-20",
    });
    expect(res.data?.matches).toHaveLength(1);
  });

  it("ignores same title on a different due date", async () => {
    vi.mocked(prisma.task.findMany).mockResolvedValue([
      {
        id: "k1",
        title: "Call client",
        dueDate: new Date("2026-12-21T00:00:00.000Z"),
        status: "OPEN",
        assignedTo: { name: "Ram" },
      },
    ] as never);

    const res = await findTaskDuplicates({
      title: "Call client",
      dueDate: "2026-12-20",
    });
    expect(res.data?.matches).toHaveLength(0);
  });
});

describe("findClientDuplicates", () => {
  it("flags same normalized client name", async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValue([
      { id: "c1", name: "ABC Corp", abbreviation: "ABC" },
    ] as never);

    const res = await findClientDuplicates({ name: "  abc corp " });
    expect(res.data?.matches).toHaveLength(1);
    expect(res.data?.matches[0].summary).toContain("ABC Corp");
  });
});

describe("findJourneyLogDuplicates", () => {
  it("flags same vehicle + date + route", async () => {
    vi.mocked(prisma.journeyLog.findMany).mockResolvedValue([
      {
        id: "j1",
        journeyDate: new Date("2026-12-10T00:00:00.000Z"),
        fromLocation: "Rajkot",
        toLocation: "Jamnagar",
        totalKm: "95.00",
        vehicle: { registrationNumber: "GJ10AB1234" },
      },
    ] as never);

    const res = await findJourneyLogDuplicates({
      vehicleId: "v1",
      journeyDate: "2026-12-10",
      fromLocation: "rajkot",
      toLocation: "JAMNAGAR",
    });
    expect(res.data?.matches).toHaveLength(1);
    expect(res.data?.matches[0].summary).toContain("GJ10AB1234");
  });
});
