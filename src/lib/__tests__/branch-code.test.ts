import { describe, it, expect, vi } from "vitest";
import { buildOutwardDefaultRefNo } from "../register-serial";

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
  withAuth: async (fn: () => unknown) => {
    try {
      return { success: true, data: await fn() };
    } catch (e) {
      return { success: false, error: (e as Error).message };
    }
  },
  checkRateLimit: async () => {},
  audit: async () => {},
  sanitizeForAudit: async (v: unknown) => v,
}));

const branchFindFirst = vi.fn();
const branchCreate = vi.fn();
const branchUpdate = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    branchCode: {
      findFirst: branchFindFirst,
      create: branchCreate,
      update: branchUpdate,
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}));

describe("buildOutwardDefaultRefNo", () => {
  it("builds CODE/OUT/DDMMYYYY/seq with a branch code", () => {
    expect(
      buildOutwardDefaultRefNo("RJT", "2026-11-20", "RJT/OUT/2026-27/011")
    ).toBe("RJT/OUT/20112026/011");
  });

  it("builds OUT/DDMMYYYY/seq without a branch code", () => {
    expect(
      buildOutwardDefaultRefNo(null, "2026-11-20", "OUT/2026-27/011")
    ).toBe("OUT/20112026/011");
  });

  it("extracts the seq tail even without a branch prefix on the serial", () => {
    expect(
      buildOutwardDefaultRefNo("AMD", "2026-04-01", "OUT/2026-27/005")
    ).toBe("AMD/OUT/01042026/005");
  });

  it("returns empty string for missing inputs or malformed serial", () => {
    expect(buildOutwardDefaultRefNo("RJT", "2026-11-20", "")).toBe("");
    expect(buildOutwardDefaultRefNo("RJT", "", "OUT/2026-27/011")).toBe("");
    expect(buildOutwardDefaultRefNo("RJT", "2026-11-20", "no-slash-digits")).toBe("");
    expect(buildOutwardDefaultRefNo("RJT", "not-a-date", "OUT/2026-27/011")).toBe("");
  });
});

describe("createMaster/updateMaster — branchCode", () => {
  it("normalizes code to uppercase and rejects invalid formats", async () => {
    const { createMaster } = await import("../actions/masters");
    branchFindFirst.mockResolvedValue(null);
    branchCreate.mockResolvedValue({ id: "b1" });

    const res = await createMaster("branchCode", {
      code: " rjt ",
      name: "Rajkot Head Office",
    });
    expect(res.success).toBe(true);
    expect(branchCreate.mock.calls[0][0].data.code).toBe("RJT");

    const bad = await createMaster("branchCode", {
      code: "rj t!",
      name: "Bad",
    });
    expect(bad.success).toBe(false);
    expect(bad.error).toContain("Branch code");

    const tooLong = await createMaster("branchCode", {
      code: "ABCDEFGHIJKLMNOP",
      name: "Long",
    });
    expect(tooLong.success).toBe(false);
  });

  it("rejects duplicate code and name (case-insensitive)", async () => {
    const { createMaster } = await import("../actions/masters");
    branchFindFirst.mockResolvedValue({ id: "x", code: "RJT" });
    const res = await createMaster("branchCode", {
      code: "rjt",
      name: "Other",
    });
    expect(res.success).toBe(false);
    expect(res.error).toContain("already exists");
  });

  it("update re-normalizes the code and enforces uniqueness excluding self", async () => {
    const { updateMaster } = await import("../actions/masters");
    branchFindFirst.mockResolvedValue(null);
    branchUpdate.mockResolvedValue({ id: "b1" });

    const res = await updateMaster("branchCode", {
      id: "cbid000000000000000000001",
      code: "amd",
    });
    expect(res.success).toBe(true);
    expect(branchUpdate.mock.calls[0][0].data.code).toBe("AMD");

    branchFindFirst.mockResolvedValue({ id: "other", code: "HO" });
    const dup = await updateMaster("branchCode", {
      id: "cbid000000000000000000001",
      code: "ho",
    });
    expect(dup.success).toBe(false);
    expect(dup.error).toContain("already exists");
  });
});
