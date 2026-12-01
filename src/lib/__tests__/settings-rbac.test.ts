import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mocks ────────────────────────────────────────────────────────────
const rolePermissionFindMany = vi.fn(async () => [] as { resource: string; role: string; allowedActions: string[] }[]);
const userModulePermissionFindMany = vi.fn(async () => [] as { userId: string; resource: string; allowedActions: string[] }[]);
const staffUpdate = vi.fn(async () => ({ id: "staff-1" }));
const staffFindUnique = vi.fn(async (): Promise<{ reportingManagerId: string | null } | null> => null);

vi.mock("@/lib/prisma", () => ({
  prisma: {
    rolePermission: { findMany: (...a: unknown[]) => rolePermissionFindMany(...(a as [])) },
    userModulePermission: { findMany: (...a: unknown[]) => userModulePermissionFindMany(...(a as [])) },
    staff: {
      findMany: vi.fn(async () => []),
      findUnique: (...a: unknown[]) => staffFindUnique(...(a as [])),
      update: (...a: unknown[]) => staffUpdate(...(a as [])),
    },
  },
}));

const authMock = vi.fn(async () => ({ user: { id: "u1", email: "u@x.com", name: "U", role: "ADMIN" } }));
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));

vi.mock("next/navigation", () => ({
  redirect: (p: string) => { throw new Error(`REDIRECT:${p}`); },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Map()) }));
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn(async () => {}) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitActions: vi.fn(async () => ({ success: true })) }));
vi.mock("@/lib/employee-code", () => ({ issueEmployeeCode: vi.fn(async () => "EMP001") }));

import {
  hasPermission,
  hasPermissionWithOverrides,
  getUserModuleAccess,
  invalidatePermissionCache,
} from "@/lib/authz";
import { filterNavGroups, allNavItems } from "@/lib/nav";
import { updateReportingManager, getReportingHierarchy } from "@/lib/actions/staff";
import { Role } from "@/types/auth";

const NON_ADMIN_ROLES = [Role.MANAGER, Role.STAFF, Role.AUDITOR];

beforeEach(() => {
  invalidatePermissionCache();
  rolePermissionFindMany.mockResolvedValue([]);
  userModulePermissionFindMany.mockResolvedValue([]);
  staffUpdate.mockClear();
  authMock.mockResolvedValue({ user: { id: "u1", email: "a@x.com", name: "Admin", role: "ADMIN" } });
});

describe("settings permission matrix defaults", () => {
  it("grants ADMIN all five settings actions", () => {
    for (const action of ["create", "read", "update", "delete", "admin"]) {
      expect(hasPermission(Role.ADMIN, "settings", action)).toBe(true);
    }
  });

  it("denies settings entirely for every non-admin role", () => {
    for (const role of NON_ADMIN_ROLES) {
      for (const action of ["create", "read", "update", "delete", "admin"]) {
        expect(hasPermission(role, "settings", action)).toBe(false);
      }
    }
  });

  it("getUserModuleAccess reports settings:[] for staff and full for admin", async () => {
    const staffAccess = await getUserModuleAccess("u-staff", Role.STAFF);
    expect(staffAccess.settings).toEqual([]);

    const adminAccess = await getUserModuleAccess("u-admin", Role.ADMIN);
    expect(adminAccess.settings).toEqual(["create", "read", "update", "delete", "admin"]);
  });
});

describe("settings per-user / role overrides", () => {
  it("user override can explicitly grant settings read to STAFF", async () => {
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-staff", resource: "settings", allowedActions: ["read"] },
    ]);
    expect(
      await hasPermissionWithOverrides(Role.STAFF, "settings", "read", "u-staff")
    ).toBe(true);
    expect(
      await hasPermissionWithOverrides(Role.STAFF, "settings", "update", "u-staff")
    ).toBe(false);
  });

  it("user override can explicitly deny (empty list wins over role default)", async () => {
    rolePermissionFindMany.mockResolvedValue([
      { resource: "settings", role: "MANAGER", allowedActions: ["read", "update"] },
    ]);
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-mgr", resource: "settings", allowedActions: [] },
    ]);
    expect(
      await hasPermissionWithOverrides(Role.MANAGER, "settings", "read", "u-mgr")
    ).toBe(false);
    expect(
      await hasPermissionWithOverrides(Role.MANAGER, "settings", "read", "other-mgr")
    ).toBe(true);
  });

  it("notifications override still gates the Notifications tab independently", async () => {
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-mgr", resource: "settings", allowedActions: ["read"] },
      { userId: "u-mgr", resource: "notifications", allowedActions: [] },
    ]);
    expect(
      await hasPermissionWithOverrides(Role.MANAGER, "settings", "read", "u-mgr")
    ).toBe(true);
    expect(
      await hasPermissionWithOverrides(Role.MANAGER, "notifications", "read", "u-mgr")
    ).toBe(false);
  });
});

describe("sidebar navigation gating", () => {
  it("hides Settings when settings read is absent from access map", () => {
    const groups = filterNavGroups({ fundFlow: ["read"] });
    const flat = groups.flatMap((g) => g.items);
    expect(flat.some((i) => i.href === "/dashboard/settings")).toBe(false);
  });

  it("shows Settings when access map contains settings:read", () => {
    const groups = filterNavGroups({ settings: ["read"] });
    const flat = groups.flatMap((g) => g.items);
    expect(flat.some((i) => i.href === "/dashboard/settings")).toBe(true);
  });

  it("Settings nav item carries the settings resource tag", () => {
    const item = allNavItems.find((i) => i.href === "/dashboard/settings");
    expect(item?.resource).toBe("settings");
  });
});

describe("org-chart server actions enforce settings permission", () => {
  it("rejects updateReportingManager for STAFF without settings:update", async () => {
    authMock.mockResolvedValue({ user: { id: "u-staff", email: "s@x.com", name: "S", role: "STAFF" } });
    const res = await updateReportingManager("staff-1", "staff-2");
    expect(res.success).toBe(false);
    expect(res.error).toBe("Forbidden");
    expect(staffUpdate).not.toHaveBeenCalled();
  });

  it("rejects getReportingHierarchy for STAFF without settings:read", async () => {
    authMock.mockResolvedValue({ user: { id: "u-staff", email: "s@x.com", name: "S", role: "STAFF" } });
    const res = await getReportingHierarchy();
    expect(res.success).toBe(false);
    expect(res.error).toBe("Forbidden");
  });

  it("allows updateReportingManager for a user granted settings:update override", async () => {
    authMock.mockResolvedValue({ user: { id: "u-mgr", email: "m@x.com", name: "M", role: "MANAGER" } });
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-mgr", resource: "settings", allowedActions: ["read", "update"] },
    ]);
    staffFindUnique.mockResolvedValue({ reportingManagerId: null });
    const res = await updateReportingManager("staff-1", "staff-2");
    expect(res.success).toBe(true);
    expect(staffUpdate).toHaveBeenCalled();
  });

  it("allows updateReportingManager for ADMIN (bypass)", async () => {
    staffFindUnique.mockResolvedValue({ reportingManagerId: null });
    const res = await updateReportingManager("staff-1", "staff-2");
    expect(res.success).toBe(true);
  });
});
