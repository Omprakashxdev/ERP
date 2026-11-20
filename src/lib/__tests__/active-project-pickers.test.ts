import { describe, it, expect, vi, beforeEach } from "vitest";

const { projectFindMany } = vi.hoisted(() => ({ projectFindMany: vi.fn() }));

vi.mock("@/lib/authz", () => ({ hasPermissionWithOverrides: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../actions/wrapper", () => ({
  withPermission: async (_r: string, _a: string, fn: (u: { id: string }) => unknown) => {
    try {
      return { success: true, data: await fn({ id: "u1" }) };
    } catch (e) {
      return { success: false, error: (e as Error).message };
    }
  },
  withAuth: async (fn: (u: { id: string }) => unknown) => {
    try {
      return { success: true, data: await fn({ id: "u1" }) };
    } catch (e) {
      return { success: false, error: (e as Error).message };
    }
  },
  checkRateLimit: async () => {},
  audit: async () => {},
  sanitizeForAudit: async (v: unknown) => v,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findMany: projectFindMany },
  },
}));

vi.mock("@/lib/progress-photos", () => ({
  MAX_COVER_BYTES: 0,
  sniffImageType: async () => null,
  stripImageMetadata: async (b: unknown) => b,
  newStorageKey: () => "k",
  writePhotoFile: async () => {},
  deletePhotoFile: async () => {},
}));

import { getActiveProjectsForSelect, getUnlinkedProjects } from "../actions/project";
import { getProgressAppProjects } from "../actions/progress-site";
import { resolveClientAfterProjectPick } from "../project-picker";
import { formatMoney } from "../format-money";

beforeEach(() => {
  projectFindMany.mockReset();
  projectFindMany.mockResolvedValue([]);
});

describe("getActiveProjectsForSelect", () => {
  it("queries only ACTIVE projects, uncapped, ordered by name", async () => {
    const res = await getActiveProjectsForSelect();
    expect(res.success).toBe(true);
    const arg = projectFindMany.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.where).toEqual({ status: "ACTIVE" });
    expect(arg.orderBy).toEqual({ name: "asc" });
    expect(arg.skip).toBeUndefined();
    expect(arg.take).toBeUndefined();
    const select = arg.select as Record<string, boolean>;
    for (const f of ["id", "name", "abbreviation", "clientId", "estimatedCost", "status"]) {
      expect(select[f]).toBe(true);
    }
  });
});

describe("getUnlinkedProjects", () => {
  it("excludes CANCELLED/ON_HOLD/COMPLETED projects", async () => {
    await getUnlinkedProjects("c1");
    const arg = projectFindMany.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.where).toEqual({ contractorId: null, status: "ACTIVE" });
  });
});

describe("getProgressAppProjects", () => {
  it("excludes non-ACTIVE projects from the site-assignment picker", async () => {
    await getProgressAppProjects();
    const arg = projectFindMany.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.where).toEqual({ status: "ACTIVE" });
  });
});

describe("resolveClientAfterProjectPick", () => {
  it("adopts the project's client when no client is selected (All clients)", () => {
    expect(resolveClientAfterProjectPick("", "c1")).toBe("c1");
  });

  it("never overrides an explicitly chosen client", () => {
    expect(resolveClientAfterProjectPick("c2", "c1")).toBe("c2");
  });

  it("keeps empty state when the project has no client", () => {
    expect(resolveClientAfterProjectPick("", null)).toBe("");
    expect(resolveClientAfterProjectPick("", undefined)).toBe("");
  });
});

describe("formatMoney — project estimatedCost display", () => {
  it("formats a valid Decimal-like string with ₹ and en-IN grouping", () => {
    expect(formatMoney("146202.5")).toBe("₹1,46,202.50");
    expect(formatMoney("22000")).toBe("₹22,000.00");
  });

  it("renders 0 estimated cost as ₹0.00", () => {
    expect(formatMoney("0")).toBe("₹0.00");
    expect(formatMoney("0.00")).toBe("₹0.00");
  });

  it("renders null/undefined (no project / no cost) as —", () => {
    expect(formatMoney(null)).toBe("—");
    expect(formatMoney(undefined)).toBe("—");
  });
});
