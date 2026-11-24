import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import {
  resolveTadaScope,
  withTadaScope,
  canAccessTadaClaim,
  TADA_UNLINKED_STAFF_MESSAGE,
} from "../tada-visibility";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    staff: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    tadaClaim: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    user: { findFirst: vi.fn(), findMany: vi.fn() },
    notification: { create: vi.fn() },
    forwardRecord: { create: vi.fn() },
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
const OWN_STAFF = "cstaffown0000000000000001";
const OTHER_STAFF = "cstaffother00000000000001";
const CLAIM_ID = "cclaim0000000000000000001";

const staffUser = { id: "u-staff", email: "own@saec.com", name: "Own", role: "STAFF" };
const managerUser = { id: "u-mgr", email: "mgr@saec.com", name: "Mgr", role: "MANAGER" };
const adminUser = { id: "u-admin", email: "admin@saec.com", name: "Admin", role: "ADMIN" };

function mockSession(user: Record<string, unknown>) {
  vi.mocked(withPermission).mockImplementation(async (_r: any, _a: any, fn: any) => {
    try {
      return { success: true, data: await fn(user) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Action failed" };
    }
  });
}

function linkStaff(id: string | null) {
  prismaMock.staff.findFirst.mockResolvedValue(id ? { id, name: "Own", isActive: true } : null);
}

const claimPayload = {
  staffId: OTHER_STAFF,
  tourPurpose: "Site visit",
  fromDate: "2026-01-10",
  toDate: "2026-01-12",
  location: "Rajkot",
  travelExpense: "100",
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("TADA scope resolution", () => {
  it("ADMIN is unrestricted", async () => {
    expect(await resolveTadaScope(adminUser as any)).toBeNull();
    const where = { status: "DRAFT" };
    expect(withTadaScope(where, null)).toBe(where);
    expect(prismaMock.staff.findFirst).not.toHaveBeenCalled();
  });

  it("non-admin (STAFF and MANAGER) is restricted to the linked staff record", async () => {
    linkStaff(OWN_STAFF);
    for (const u of [staffUser, managerUser]) {
      const scope = await resolveTadaScope(u as any);
      expect(scope).toEqual({ staffId: OWN_STAFF, teamStaffIds: [] });
      expect(withTadaScope({ status: "DRAFT" }, scope)).toEqual({
        AND: [{ status: "DRAFT" }, { staffId: OWN_STAFF }],
      });
    }
  });

  it("unlinked non-admin matches no rows instead of leaking all", async () => {
    linkStaff(null);
    const scope = await resolveTadaScope(staffUser as any);
    expect(scope).toEqual({ staffId: null, teamStaffIds: [] });
    const where = withTadaScope(undefined, scope) as { staffId: string };
    expect(where.staffId).toBeTruthy();
    expect(where.staffId).not.toBe(OWN_STAFF);
    expect(canAccessTadaClaim(scope, { staffId: OWN_STAFF })).toBe(false);
  });
});

describe("getTadaClaims list scoping", () => {
  it("non-admin list is forced to own staffId even when filtering by another employee", async () => {
    mockSession(staffUser);
    linkStaff(OWN_STAFF);
    prismaMock.tadaClaim.findMany.mockResolvedValue([]);
    prismaMock.tadaClaim.count.mockResolvedValue(0);
    const { getTadaClaims } = await import("../actions/tada-bills");

    const res = await getTadaClaims({ staffId: OTHER_STAFF } as any);
    expect(res.success).toBe(true);
    const where = prismaMock.tadaClaim.findMany.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({ staffId: OWN_STAFF });
    expect(prismaMock.tadaClaim.count.mock.calls[0][0].where).toEqual(where);
  });

  it("ADMIN list has no staff restriction", async () => {
    mockSession(adminUser);
    prismaMock.tadaClaim.findMany.mockResolvedValue([]);
    prismaMock.tadaClaim.count.mockResolvedValue(0);
    const { getTadaClaims } = await import("../actions/tada-bills");

    await getTadaClaims();
    expect(prismaMock.tadaClaim.findMany.mock.calls[0][0].where).toEqual({});
  });
});

describe("create / update / read / delete enforcement", () => {
  it("non-admin create forces own staffId over a client-supplied one", async () => {
    mockSession(staffUser);
    linkStaff(OWN_STAFF);
    prismaMock.staff.findUnique.mockResolvedValue({ isActive: true, reportingManagerId: null });
    prismaMock.tadaClaim.create.mockResolvedValue({ id: CLAIM_ID });
    const { createTadaClaim } = await import("../actions/tada-bills");

    const res = await createTadaClaim(claimPayload as any);
    expect(res.success).toBe(true);
    expect(prismaMock.tadaClaim.create.mock.calls[0][0].data.staffId).toBe(OWN_STAFF);
  });

  it("unlinked non-admin create is rejected cleanly", async () => {
    mockSession(staffUser);
    linkStaff(null);
    const { createTadaClaim } = await import("../actions/tada-bills");

    const res = await createTadaClaim(claimPayload as any);
    expect(res.success).toBe(false);
    expect(res.error).toBe(TADA_UNLINKED_STAFF_MESSAGE);
    expect(prismaMock.tadaClaim.create).not.toHaveBeenCalled();
  });

  it("ADMIN create keeps the selected employee", async () => {
    mockSession(adminUser);
    prismaMock.staff.findUnique.mockResolvedValue({ isActive: true, reportingManagerId: null });
    prismaMock.tadaClaim.create.mockResolvedValue({ id: CLAIM_ID });
    const { createTadaClaim } = await import("../actions/tada-bills");

    await createTadaClaim(claimPayload as any);
    expect(prismaMock.tadaClaim.create.mock.calls[0][0].data.staffId).toBe(OTHER_STAFF);
  });

  it("non-admin update of own claim cannot reassign the employee", async () => {
    mockSession(staffUser);
    linkStaff(OWN_STAFF);
    prismaMock.tadaClaim.findUnique.mockResolvedValue({ id: CLAIM_ID, staffId: OWN_STAFF, status: "DRAFT" });
    prismaMock.tadaClaim.update.mockResolvedValue({ id: CLAIM_ID });
    const { updateTadaClaim } = await import("../actions/tada-bills");

    const res = await updateTadaClaim({ id: CLAIM_ID, staffId: OTHER_STAFF, location: "Surat" } as any);
    expect(res.success).toBe(true);
    expect(prismaMock.tadaClaim.update.mock.calls[0][0].data.staffId).toBe(OWN_STAFF);
  });

  it("non-admin cannot update, read, submit or delete another employee's claim", async () => {
    mockSession(staffUser);
    linkStaff(OWN_STAFF);
    prismaMock.tadaClaim.findUnique.mockResolvedValue({
      id: CLAIM_ID,
      staffId: OTHER_STAFF,
      status: "DRAFT",
      staff: { reportingManagerId: null },
    });
    const { updateTadaClaim, getTadaClaimById, submitTadaClaim, deleteTadaClaim } =
      await import("../actions/tada-bills");

    for (const res of [
      await updateTadaClaim({ id: CLAIM_ID, location: "Surat" } as any),
      await getTadaClaimById(CLAIM_ID),
      await submitTadaClaim(CLAIM_ID),
      await deleteTadaClaim(CLAIM_ID),
    ]) {
      expect(res.success).toBe(false);
      expect(res.error).toBe("TADA claim not found");
    }
    expect(prismaMock.tadaClaim.update).not.toHaveBeenCalled();
    expect(prismaMock.tadaClaim.delete).not.toHaveBeenCalled();
  });

  it("ADMIN can read any employee's claim", async () => {
    mockSession(adminUser);
    prismaMock.tadaClaim.findUnique.mockResolvedValue({ id: CLAIM_ID, staffId: OTHER_STAFF });
    const { getTadaClaimById } = await import("../actions/tada-bills");

    const res = await getTadaClaimById(CLAIM_ID);
    expect(res.success).toBe(true);
  });
});

describe("TADA reports scoping", () => {
  it("scoped report queries only the user's own claims; ADMIN report is unscoped", async () => {
    prismaMock.tadaClaim.findMany.mockResolvedValue([]);
    const { runReport } = await import("../reports");

    await runReport("tada-claim", {}, { tada: { staffId: OWN_STAFF } });
    expect(prismaMock.tadaClaim.findMany.mock.calls[0][0].where).toEqual({ staffId: OWN_STAFF });

    await runReport("tada-expense", {}, { tada: { staffId: OWN_STAFF } });
    expect(prismaMock.tadaClaim.findMany.mock.calls[1][0].where).toEqual({ staffId: OWN_STAFF });

    await runReport("tada-claim", {}, { tada: null });
    expect(prismaMock.tadaClaim.findMany.mock.calls[2][0].where).toEqual({});
  });
});
