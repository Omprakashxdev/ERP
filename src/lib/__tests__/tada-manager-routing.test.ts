import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import { requireAuth } from "@/lib/authz";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    staff: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    user: { findFirst: vi.fn(), findMany: vi.fn() },
    notification: { create: vi.fn() },
    forwardRecord: { create: vi.fn() },
    tadaClaim: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("@/lib/authz", () => ({
  hasPermissionWithOverrides: vi.fn().mockResolvedValue(false),
  requireAuth: vi.fn(),
}));

vi.mock("../actions/wrapper", () => ({
  withPermission: vi.fn(),
  checkRateLimit: vi.fn().mockResolvedValue(undefined),
  audit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prismaMock = prisma as any;

const MGR = "cstaffmgr0000000000000001";
const REPORT = "cstaffreport0000000000001";
const OTHER_MGR = "cstaffothermgr00000000001";
const OTHER_REPORT = "cstaffotherrep00000000001";
const CLAIM_ID = "cclaim0000000000000000001";

const users = {
  report: { id: "u-report", email: "report@saec.com", name: "Report", role: "STAFF" },
  mgr: { id: "u-mgr", email: "mgr@saec.com", name: "Mgr", role: "MANAGER" },
  otherMgr: { id: "u-omgr", email: "omgr@saec.com", name: "Other Mgr", role: "MANAGER" },
  admin: { id: "u-admin", email: "admin@saec.com", name: "Admin", role: "ADMIN" },
};

// Staff master: email -> staff id, and manager -> direct reports.
const staffByEmail: Record<string, string> = {
  "report@saec.com": REPORT,
  "mgr@saec.com": MGR,
  "omgr@saec.com": OTHER_MGR,
};
const teams: Record<string, string[]> = {
  [MGR]: [REPORT],
  [OTHER_MGR]: [OTHER_REPORT],
};

function wireStaffMaster() {
  prismaMock.staff.findFirst.mockImplementation(async (args: any) => {
    const email = args?.where?.email?.equals?.toLowerCase();
    const id = email ? staffByEmail[email] : undefined;
    return id ? { id, name: email, isActive: true } : null;
  });
  prismaMock.staff.findMany.mockImplementation(async (args: any) =>
    (teams[args?.where?.reportingManagerId] ?? []).map((id) => ({ id }))
  );
}

function actAs(user: Record<string, unknown>) {
  vi.mocked(withPermission).mockImplementation(async (_r: any, _a: any, fn: any) => {
    try {
      return { success: true, data: await fn(user) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Action failed" };
    }
  });
  vi.mocked(requireAuth).mockResolvedValue(user as any);
}

function submittedClaim(staffId: string, reportingManagerId: string | null, status = "SUBMITTED") {
  return { id: CLAIM_ID, status, staffId, staff: { reportingManagerId } };
}

beforeEach(() => {
  vi.resetAllMocks();
  wireStaffMaster();
  prismaMock.tadaClaim.findMany.mockResolvedValue([]);
  prismaMock.tadaClaim.count.mockResolvedValue(0);
  prismaMock.tadaClaim.update.mockImplementation(async (args: any) => ({ id: CLAIM_ID, ...args.data }));
});

async function listWhere(user: Record<string, unknown>) {
  actAs(user);
  const { getTadaClaims } = await import("../actions/tada-bills");
  await getTadaClaims();
  return prismaMock.tadaClaim.findMany.mock.calls.at(-1)[0].where;
}

describe("regular staff (no direct reports)", () => {
  it("sees only own claims", async () => {
    expect(await listWhere(users.report)).toEqual({ staffId: REPORT });
  });

  it("cannot approve or reject any claim", async () => {
    actAs(users.report);
    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(OTHER_REPORT, MGR));
    const { processTadaApproval } = await import("../actions/tada-bills");

    for (const action of ["manager_approve", "manager_reject"] as const) {
      const res = await processTadaApproval({ id: CLAIM_ID, action });
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/not authorized/);
    }
    expect(prismaMock.tadaClaim.update).not.toHaveBeenCalled();
  });
});

describe("reporting manager", () => {
  it("sees own claims plus direct reports' non-draft claims", async () => {
    expect(await listWhere(users.mgr)).toEqual({
      OR: [{ staffId: MGR }, { staffId: { in: [REPORT] }, status: { not: "DRAFT" } }],
    });
  });

  it("can approve and reject a direct report's submitted claim", async () => {
    actAs(users.mgr);
    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(REPORT, MGR));
    const { processTadaApproval } = await import("../actions/tada-bills");

    const approved = await processTadaApproval({ id: CLAIM_ID, action: "manager_approve" });
    expect(approved).toMatchObject({ success: true, data: { status: "MANAGER_APPROVED" } });

    const rejected = await processTadaApproval({ id: CLAIM_ID, action: "manager_reject", remarks: "Missing bills" });
    expect(rejected).toMatchObject({ success: true, data: { status: "MANAGER_REJECTED" } });
  });

  it("cannot self-approve their own claim", async () => {
    actAs(users.mgr);
    // Even a misconfigured self-reporting record must not allow self-approval.
    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(MGR, MGR));
    const { processTadaApproval } = await import("../actions/tada-bills");

    const res = await processTadaApproval({ id: CLAIM_ID, action: "manager_approve" });
    expect(res.success).toBe(false);
    expect(prismaMock.tadaClaim.update).not.toHaveBeenCalled();
  });

  it("cannot run accounts/finance stages", async () => {
    actAs(users.mgr);
    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(REPORT, MGR, "MANAGER_APPROVED"));
    const { processTadaApproval } = await import("../actions/tada-bills");

    const res = await processTadaApproval({ id: CLAIM_ID, action: "accounts_verify" });
    expect(res.success).toBe(false);
  });

  it("cannot file a claim under a direct report's staffId", async () => {
    actAs(users.mgr);
    prismaMock.staff.findUnique.mockResolvedValue({ isActive: true, reportingManagerId: null });
    prismaMock.tadaClaim.create.mockResolvedValue({ id: CLAIM_ID });
    const { createTadaClaim } = await import("../actions/tada-bills");

    const res = await createTadaClaim({
      staffId: REPORT,
      tourPurpose: "Site visit",
      fromDate: "2026-01-10",
      toDate: "2026-01-12",
      location: "Rajkot",
    } as any);
    expect(res.success).toBe(true);
    expect(prismaMock.tadaClaim.create.mock.calls[0][0].data.staffId).toBe(MGR);
  });

  it("can view but not edit/delete a direct report's claim, and never their drafts", async () => {
    actAs(users.mgr);
    const { getTadaClaimById, updateTadaClaim, deleteTadaClaim } = await import("../actions/tada-bills");

    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(REPORT, MGR));
    expect((await getTadaClaimById(CLAIM_ID)).success).toBe(true);
    expect((await updateTadaClaim({ id: CLAIM_ID, location: "Surat" } as any)).error).toBe("TADA claim not found");
    expect((await deleteTadaClaim(CLAIM_ID)).error).toBe("TADA claim not found");

    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(REPORT, MGR, "DRAFT"));
    expect((await getTadaClaimById(CLAIM_ID)).error).toBe("TADA claim not found");

    expect(prismaMock.tadaClaim.update).not.toHaveBeenCalled();
    expect(prismaMock.tadaClaim.delete).not.toHaveBeenCalled();
  });
});

describe("unrelated manager", () => {
  it("cannot see another team's claims", async () => {
    const where = await listWhere(users.otherMgr);
    expect(JSON.stringify(where)).not.toContain(REPORT);
    actAs(users.otherMgr);
    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(REPORT, MGR));
    const { getTadaClaimById } = await import("../actions/tada-bills");
    expect((await getTadaClaimById(CLAIM_ID)).error).toBe("TADA claim not found");
  });

  it("cannot approve another team's claim", async () => {
    actAs(users.otherMgr);
    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(REPORT, MGR));
    const { processTadaApproval } = await import("../actions/tada-bills");

    const res = await processTadaApproval({ id: CLAIM_ID, action: "manager_approve" });
    expect(res.success).toBe(false);
    expect(prismaMock.tadaClaim.update).not.toHaveBeenCalled();
  });

  it("ADMIN can approve any claim", async () => {
    actAs(users.admin);
    prismaMock.tadaClaim.findUnique.mockResolvedValue(submittedClaim(REPORT, MGR));
    const { processTadaApproval } = await import("../actions/tada-bills");
    expect((await processTadaApproval({ id: CLAIM_ID, action: "manager_approve" })).success).toBe(true);
  });
});

describe("submit routing & notification", () => {
  function primeSubmit(reportingManager: { id: string; name: string; email: string } | null) {
    prismaMock.tadaClaim.findUnique
      .mockResolvedValueOnce({ status: "DRAFT", staffId: REPORT, staff: { reportingManagerId: reportingManager?.id ?? null } })
      .mockResolvedValueOnce({
        id: CLAIM_ID,
        fromDate: new Date("2026-01-10"),
        toDate: new Date("2026-01-12"),
        totalClaimAmount: 4500,
        staff: { name: "Report", reportingManager },
      });
  }

  it("notifies the claimant's reporting manager", async () => {
    actAs(users.report);
    primeSubmit({ id: MGR, name: "Mgr", email: "mgr@saec.com" });
    prismaMock.user.findFirst.mockResolvedValue({ id: "u-mgr" });
    const { submitTadaClaim } = await import("../actions/tada-bills");

    const res = await submitTadaClaim(CLAIM_ID);
    expect(res.success).toBe(true);
    expect(res.data?.warning).toBeUndefined();
    expect(prismaMock.notification.create).toHaveBeenCalledTimes(1);
    const data = prismaMock.notification.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ userId: "u-mgr", module: "tadaBills", entityId: CLAIM_ID });
    expect(data.message).toContain("Report");
    expect(data.message).toContain("/dashboard/tada-bills");
    expect(prismaMock.forwardRecord.create.mock.calls[0][0].data.toStaffId).toBe(MGR);
  });

  it("falls back to every active ADMIN when no manager is assigned", async () => {
    actAs(users.report);
    primeSubmit(null);
    prismaMock.user.findMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }]);
    const { submitTadaClaim } = await import("../actions/tada-bills");

    const res = await submitTadaClaim(CLAIM_ID);
    expect(res.success).toBe(true);
    expect(res.data?.warning).toMatch(/No reporting manager/);
    expect(prismaMock.user.findMany.mock.calls[0][0].where).toEqual({ role: "ADMIN", isActive: true });
    expect(prismaMock.notification.create.mock.calls.map((c: any) => c[0].data.userId)).toEqual(["a1", "a2"]);
  });

  it("falls back to ADMIN when the manager has no active login", async () => {
    actAs(users.report);
    primeSubmit({ id: MGR, name: "Mgr", email: "mgr@saec.com" });
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.findMany.mockResolvedValue([{ id: "a1" }]);
    const { submitTadaClaim } = await import("../actions/tada-bills");

    const res = await submitTadaClaim(CLAIM_ID);
    expect(res.data?.warning).toMatch(/Mgr has no active login/);
    expect(prismaMock.notification.create.mock.calls[0][0].data.userId).toBe("a1");
  });

  it("a notification failure never rolls back the submit", async () => {
    actAs(users.report);
    primeSubmit({ id: MGR, name: "Mgr", email: "mgr@saec.com" });
    prismaMock.user.findFirst.mockResolvedValue({ id: "u-mgr" });
    prismaMock.notification.create.mockRejectedValue(new Error("db down"));
    const { submitTadaClaim } = await import("../actions/tada-bills");

    const res = await submitTadaClaim(CLAIM_ID);
    expect(res).toMatchObject({ success: true, data: { status: "SUBMITTED" } });
    expect(res.data?.warning).toMatch(/notification could not be delivered/);
  });
});
