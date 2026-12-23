import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import { requireAuth } from "@/lib/authz";
import { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tadaClaim: {
      create: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      delete: vi.fn(),
    },
    staff: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    forwardRecord: { create: vi.fn() },
    notification: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("../actions/wrapper", () => ({
  withPermission: vi.fn(),
  checkRateLimit: vi.fn().mockResolvedValue(undefined),
  audit: vi.fn().mockResolvedValue(undefined),
  sanitizeForAudit: vi.fn(async (v: any) => v),
  requireAuth: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({
  requireAuth: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prismaMock = prisma as any;
const CLAIM_ID = "cclm000000000000000000001";

const dec = (n: number | string) => new Prisma.Decimal(String(n));

function mockAdmin() {
  vi.mocked(requireAuth).mockResolvedValue({
    id: "user-1",
    role: "ADMIN",
    email: "admin@saec.com",
  } as any);
}

function mockOwnerAction() {
  vi.mocked(withPermission).mockImplementation(async (_r: any, _a: any, fn: any) => {
    try {
      return { success: true, data: await fn({ id: "user-1", role: "ADMIN" }) };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "failed",
      };
    }
  });
}

function claimRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CLAIM_ID,
    status: "SUBMITTED",
    staffId: "cemp000000000000000000001",
    totalClaimAmount: dec(40),
    advanceAmount: null,
    approvedAmount: null,
    travelExpense: dec(40),
    accommodationExp: dec(0),
    foodExpense: dec(0),
    localConveyance: dec(0),
    otherExpense: dec(0),
    staff: { reportingManagerId: "cmgr000000000000000000001" },
    ...overrides,
  };
}

describe("TADA Amount Approved workflow", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.tadaClaim.update.mockResolvedValue({ id: CLAIM_ID, status: "X" });
    mockAdmin();
  });

  it("manager_approve defaults approvedAmount to the full claimed amount", async () => {
    const { processTadaApproval } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({ status: "SUBMITTED", totalClaimAmount: dec(40), advanceAmount: dec(10) })
    );
    const res = await processTadaApproval({ id: CLAIM_ID, action: "manager_approve" } as any);
    expect(res.success).toBe(true);
    const data = prismaMock.tadaClaim.update.mock.calls[0][0].data;
    expect(Number(data.approvedAmount)).toBe(40);
    // balance = advance - approved = 10 - 40 = -30 (Net Payable to Employee)
    expect(Number(data.balanceAmount)).toBe(-30);
  });

  it("partial approval: ₹40 claimed, ₹25 approved, ₹100 advance → +75 refundable", async () => {
    const { processTadaApproval } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({ status: "SUBMITTED", totalClaimAmount: dec(40), advanceAmount: dec(100) })
    );
    const res = await processTadaApproval({
      id: CLAIM_ID,
      action: "manager_approve",
      approvedAmount: 25,
    } as any);
    expect(res.success).toBe(true);
    const data = prismaMock.tadaClaim.update.mock.calls[0][0].data;
    expect(Number(data.approvedAmount)).toBe(25);
    // balance = 100 - 25 = +75 → Refundable to Company
    expect(Number(data.balanceAmount)).toBe(75);
  });

  it("accounts_verify may revise the approved amount downward", async () => {
    const { processTadaApproval } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({
        status: "MANAGER_APPROVED",
        totalClaimAmount: dec(40),
        approvedAmount: dec(40),
      })
    );
    const res = await processTadaApproval({
      id: CLAIM_ID,
      action: "accounts_verify",
      approvedAmount: 30,
    } as any);
    expect(res.success).toBe(true);
    const data = prismaMock.tadaClaim.update.mock.calls[0][0].data;
    expect(Number(data.approvedAmount)).toBe(30);
  });

  it("rejects approvedAmount below 0 or above the claimed amount", async () => {
    const { processTadaApproval } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({ status: "SUBMITTED", totalClaimAmount: dec(40) })
    );
    const under = await processTadaApproval({
      id: CLAIM_ID,
      action: "manager_approve",
      approvedAmount: -5,
    } as any);
    expect(under.success).toBe(false);
    const over = await processTadaApproval({
      id: CLAIM_ID,
      action: "manager_approve",
      approvedAmount: 50,
    } as any);
    expect(over.success).toBe(false);
    expect(over.error).toContain("claimed");
    expect(prismaMock.tadaClaim.update).not.toHaveBeenCalled();
  });

  it("manager_reject clears the approved amount and reverts balance to claimed basis", async () => {
    const { processTadaApproval } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({
        status: "SUBMITTED",
        totalClaimAmount: dec(40),
        advanceAmount: dec(100),
      })
    );
    const res = await processTadaApproval({
      id: CLAIM_ID,
      action: "manager_reject",
      remarks: "fix bills",
    } as any);
    expect(res.success).toBe(true);
    const data = prismaMock.tadaClaim.update.mock.calls[0][0].data;
    expect(data.approvedAmount).toBeNull();
    // balance = 100 - 40 = +60 (back to claimed basis)
    expect(Number(data.balanceAmount)).toBe(60);
  });
});

describe("TADA post-approval edit/delete lock", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockOwnerAction();
  });

  it.each(["MANAGER_APPROVED", "ACCOUNTS_VERIFIED", "FINANCE_APPROVED", "PAID"])(
    "updateTadaClaim refuses to edit a %s claim",
    async (status) => {
      const { updateTadaClaim } = await import("../actions/tada-bills");
      prismaMock.tadaClaim.findUnique.mockResolvedValue(
        claimRow({ status })
      );
      const res = await updateTadaClaim({ id: CLAIM_ID, tourPurpose: "x" } as any);
      expect(res.success).toBe(false);
      expect(res.error).toContain("can no longer be edited");
      expect(prismaMock.tadaClaim.update).not.toHaveBeenCalled();
    }
  );

  it.each(["MANAGER_APPROVED", "ACCOUNTS_VERIFIED", "FINANCE_APPROVED", "PAID"])(
    "deleteTadaClaim refuses to delete a %s claim",
    async (status) => {
      const { deleteTadaClaim } = await import("../actions/tada-bills");
      prismaMock.tadaClaim.findUnique.mockResolvedValue(
        claimRow({ status })
      );
      const res = await deleteTadaClaim(CLAIM_ID);
      expect(res.success).toBe(false);
      expect(res.error).toContain("can no longer be deleted");
      expect(prismaMock.tadaClaim.delete).not.toHaveBeenCalled();
    }
  );

  it("deleting a DRAFT claim still works", async () => {
    const { deleteTadaClaim } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({ status: "DRAFT" })
    );
    prismaMock.tadaClaim.delete.mockResolvedValue({ id: CLAIM_ID });
    const res = await deleteTadaClaim(CLAIM_ID);
    expect(res.success).toBe(true);
  });

  it("editing a DRAFT recomputes balanceAmount from the new total", async () => {
    const { updateTadaClaim } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({
        status: "DRAFT",
        totalClaimAmount: dec(40),
        advanceAmount: dec(100),
      })
    );
    prismaMock.tadaClaim.update.mockResolvedValue({ id: CLAIM_ID });
    const res = await updateTadaClaim({
      id: CLAIM_ID,
      travelExpense: 60,
    } as any);
    expect(res.success).toBe(true);
    const data = prismaMock.tadaClaim.update.mock.calls[0][0].data;
    // new total = 60 → balance = 100 - 60 = +40
    expect(Number(data.totalClaimAmount)).toBe(60);
    expect(Number(data.balanceAmount)).toBe(40);
  });

  it("editing a returned claim resets approvedAmount and resubmits", async () => {
    const { updateTadaClaim } = await import("../actions/tada-bills");
    prismaMock.tadaClaim.findUnique.mockResolvedValue(
      claimRow({
        status: "MANAGER_REJECTED",
        totalClaimAmount: dec(40),
        approvedAmount: dec(25),
      })
    );
    prismaMock.tadaClaim.update.mockResolvedValue({ id: CLAIM_ID });
    const res = await updateTadaClaim({
      id: CLAIM_ID,
      tourPurpose: "corrected",
    } as any);
    expect(res.success).toBe(true);
    const data = prismaMock.tadaClaim.update.mock.calls[0][0].data;
    expect(data.status).toBe("SUBMITTED");
    expect(data.approvedAmount).toBeNull();
  });
});

describe("TADA reports use approved amounts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const staff = { name: "Amit Desai", designation: "Engineer" };

  it("tada-approved reports Claimed ₹ and Approved ₹ separately", async () => {
    const { runReport } = await import("../reports");
    prismaMock.tadaClaim.findMany.mockResolvedValue([
      {
        status: "MANAGER_APPROVED",
        totalClaimAmount: dec(40),
        approvedAmount: dec(25),
        managerApprovedAt: new Date("2026-12-01"),
        tourPurpose: "Site visit",
        staff,
      },
      {
        status: "PAID",
        totalClaimAmount: dec(60),
        approvedAmount: null,
        managerApprovedAt: new Date("2026-12-02"),
        tourPurpose: "Audit",
        staff,
      },
    ]);
    const res = await runReport("tada-approved");
    expect(res.columns).toContain("Claimed ₹");
    expect(res.columns).toContain("Approved ₹");
    expect(res.rows[0]["Claimed ₹"]).toBe(40);
    expect(res.rows[0]["Approved ₹"]).toBe(25);
    // Legacy row without approvedAmount falls back to claimed
    expect(res.rows[1]["Approved ₹"]).toBe(60);
    expect(res.summary?.["Total claimed"]).toBe(100);
    expect(res.summary?.["Total approved"]).toBe(85);
  });

  it("tada-payment totals paid claims by approved amount", async () => {
    const { runReport } = await import("../reports");
    prismaMock.tadaClaim.findMany.mockResolvedValue([
      {
        status: "PAID",
        paidAt: new Date("2026-12-05"),
        totalClaimAmount: dec(40),
        approvedAmount: dec(25),
        paymentMode: "Bank",
        tourPurpose: "Site visit",
        staff,
      },
    ]);
    const res = await runReport("tada-payment");
    expect(res.rows[0]["Approved ₹"]).toBe(25);
    expect(res.summary?.["Total paid"]).toBe(25);
  });

  it("tada-employee-ledger shows claimed vs approved vs paid", async () => {
    const { runReport } = await import("../reports");
    prismaMock.tadaClaim.findMany.mockResolvedValue([
      {
        status: "SUBMITTED",
        totalClaimAmount: dec(100),
        approvedAmount: null,
        staff,
      },
      {
        status: "PAID",
        totalClaimAmount: dec(40),
        approvedAmount: dec(25),
        staff,
      },
    ]);
    const res = await runReport("tada-employee-ledger");
    const row = res.rows[0];
    expect(row["Claimed"]).toBe(140);
    expect(row["Approved"]).toBe(25);
    expect(row["Paid"]).toBe(25);
    expect(row["Balance"]).toBe(0);
  });
});
