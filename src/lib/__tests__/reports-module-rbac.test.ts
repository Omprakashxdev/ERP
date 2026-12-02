import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mocks ────────────────────────────────────────────────────────────
const rolePermissionFindMany = vi.fn(async () => [] as { resource: string; role: string; allowedActions: string[] }[]);
const userModulePermissionFindMany = vi.fn(async () => [] as { userId: string; resource: string; allowedActions: string[] }[]);
const inOutRegisterFindMany = vi.fn(async () => [] as unknown[]);

vi.mock("@/lib/prisma", () => ({
  prisma: {
    rolePermission: { findMany: (...a: unknown[]) => rolePermissionFindMany(...(a as [])) },
    userModulePermission: { findMany: (...a: unknown[]) => userModulePermissionFindMany(...(a as [])) },
    inOutRegister: { findMany: (...a: unknown[]) => inOutRegisterFindMany(...(a as [])) },
    tender: { findMany: vi.fn(async () => []) },
    staff: { findMany: vi.fn(async () => []) },
  },
}));

const authMock = vi.fn(async () => ({ user: { id: "u1", email: "a@x.com", name: "A", role: "ADMIN" } }));
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));

vi.mock("next/navigation", () => ({
  redirect: (p: string) => { throw new Error(`REDIRECT:${p}`); },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Map()) }));
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn(async () => {}) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitActions: vi.fn(async () => ({ success: true })) }));
vi.mock("@/lib/tada-visibility", () => ({ resolveTadaScope: vi.fn(async () => null) }));

import {
  REPORT_CATEGORIES,
  REPORT_CATEGORY_RESOURCES,
  REPORT_DEFINITIONS,
  allowedReportCategories,
  resourceForReportId,
} from "@/lib/reports";
import { runReportAction } from "@/lib/actions/reports";
import {
  getUserModuleAccess,
  hasPermissionWithOverrides,
  invalidatePermissionCache,
} from "@/lib/authz";
import { Role } from "@/types/auth";

beforeEach(() => {
  invalidatePermissionCache();
  rolePermissionFindMany.mockResolvedValue([]);
  userModulePermissionFindMany.mockResolvedValue([]);
  inOutRegisterFindMany.mockResolvedValue([]);
  authMock.mockResolvedValue({ user: { id: "u1", email: "a@x.com", name: "A", role: "ADMIN" } });
});

describe("report category → RBAC resource mapping", () => {
  it("covers all 11 report categories with real resource keys", () => {
    expect(REPORT_CATEGORIES).toHaveLength(11);
    for (const cat of REPORT_CATEGORIES) {
      expect(REPORT_CATEGORY_RESOURCES[cat.id]).toBeTruthy();
    }
    expect(REPORT_CATEGORY_RESOURCES["in-out-register"]).toBe("inOutRegister");
    expect(REPORT_CATEGORY_RESOURCES["payment-schedules"]).toBe("paymentSchedules");
    expect(REPORT_CATEGORY_RESOURCES["tasks"]).toBe("taskManagement");
  });

  it("resourceForReportId resolves a report to its gating resource", () => {
    expect(resourceForReportId("inout-general")).toBe("inOutRegister");
    expect(resourceForReportId("pmt-by-type")).toBe("paymentSchedules");
    expect(resourceForReportId("tada-claim")).toBe("tadaBills");
    expect(resourceForReportId("nonexistent-report")).toBeNull();
  });

  it("every report definition maps to a category that has a resource", () => {
    for (const def of REPORT_DEFINITIONS) {
      expect(REPORT_CATEGORY_RESOURCES[def.category]).toBeTruthy();
      expect(resourceForReportId(def.id)).toBe(REPORT_CATEGORY_RESOURCES[def.category]);
    }
  });
});

describe("allowedReportCategories filtering", () => {
  it("ADMIN sees all 11 report modules", async () => {
    const access = await getUserModuleAccess("u-admin", Role.ADMIN);
    const cats = allowedReportCategories(access);
    expect(cats).toHaveLength(11);
    expect(cats.map((c) => c.id)).toEqual(REPORT_CATEGORIES.map((c) => c.id));
  });

  it("STAFF with only inOutRegister:read sees only In-Out Register", () => {
    const access = { reports: ["read"], inOutRegister: ["read"] };
    const cats = allowedReportCategories(access);
    expect(cats).toHaveLength(1);
    expect(cats[0].id).toBe("in-out-register");
    expect(cats[0].label).toBe("In-Out Register");
  });

  it("empty access map yields zero report modules", () => {
    expect(allowedReportCategories({})).toHaveLength(0);
  });

  it("per-user deny override removes that module from the effective list", async () => {
    // STAFF matrix default grants dueBills read; explicit user override [] denies it.
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-staff", resource: "dueBills", allowedActions: [] },
    ]);
    expect(
      await hasPermissionWithOverrides(Role.STAFF, "dueBills", "read", "u-staff")
    ).toBe(false);

    const access = await getUserModuleAccess("u-staff", Role.STAFF);
    const cats = allowedReportCategories(access);
    expect(cats.map((c) => c.id)).not.toContain("due-bills");
  });
});

describe("runReportAction server-side enforcement", () => {
  it("rejects a report for a module the user is denied", async () => {
    authMock.mockResolvedValue({ user: { id: "u-staff", email: "s@x.com", name: "S", role: "STAFF" } });
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-staff", resource: "paymentSchedules", allowedActions: [] },
      { userId: "u-staff", resource: "inOutRegister", allowedActions: ["read"] },
    ]);
    const res = await runReportAction("pmt-by-type", {});
    expect(res.success).toBe(false);
    expect(res.error).toBe("Forbidden");
  });

  it("rejects an unknown report id", async () => {
    authMock.mockResolvedValue({ user: { id: "u-staff", email: "s@x.com", name: "S", role: "STAFF" } });
    const res = await runReportAction("no-such-report", {});
    expect(res.success).toBe(false);
    expect(res.error).toBe("Unknown report");
  });

  it("allows a report for an assigned module", async () => {
    authMock.mockResolvedValue({ user: { id: "u-staff", email: "s@x.com", name: "S", role: "STAFF" } });
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-staff", resource: "paymentSchedules", allowedActions: [] },
      { userId: "u-staff", resource: "inOutRegister", allowedActions: ["read"] },
    ]);
    const res = await runReportAction("inout-general", {});
    expect(res.success).toBe(true);
    expect(res.data?.columns).toBeDefined();
    expect(res.data?.rows).toEqual([]);
  });

  it("rejects when reports:read itself is denied", async () => {
    authMock.mockResolvedValue({ user: { id: "u-staff", email: "s@x.com", name: "S", role: "STAFF" } });
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "u-staff", resource: "reports", allowedActions: [] },
      { userId: "u-staff", resource: "inOutRegister", allowedActions: ["read"] },
    ]);
    const res = await runReportAction("inout-general", {});
    expect(res.success).toBe(false);
    expect(res.error).toBe("Forbidden");
  });

  it("allows ADMIN for any report module (bypass)", async () => {
    const res = await runReportAction("inout-general", {});
    expect(res.success).toBe(true);
  });
});
