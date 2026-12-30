import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { previewBulkImport, importModule } from "@/lib/actions/export-import";

vi.mock("@/lib/authz", () => ({ hasPermissionWithOverrides: async () => true }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("@/lib/actions/wrapper", () => ({
  withPermission: async (_res: string, _act: string, fn: (user: { id: string }) => Promise<unknown>) => {
    try {
      const data = await fn({ id: "test-admin" });
      return { success: true, data };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },
  checkRateLimit: async () => {},
  audit: async () => {},
  sanitizeForAudit: async (x: unknown) => x,
}));

vi.mock("@/lib/register-serial", () => ({
  issueRegisterSerialNo: vi.fn(async () => "INW/MOCK/001"),
  bumpRegisterSerialCounter: vi.fn(async () => {}),
}));

vi.mock("@/lib/employee-code", () => ({
  issueEmployeeCode: vi.fn(async () => "EMP999"),
}));

vi.mock("@/lib/tada-visibility", () => ({
  resolveTadaScope: vi.fn(async () => null),
  tadaScopeWhere: vi.fn(() => ({})),
  requireLinkedStaff: vi.fn(async () => null),
}));

vi.mock("@/lib/in-out-visibility", () => ({
  buildInOutVisibilityWhere: vi.fn(async () => ({})),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  // Blank-slate lookups: nothing resolves, so every relation/name is missing.
  for (const model of [
    "project", "client", "region", "contractor", "staff", "tender",
    "modeMaster", "typeMaster", "asset", "dueBill", "contractorBill",
    "fundFlow", "workInProgress", "vehicle", "tadaClaim", "task",
    "department", "paymentSchedule", "inOutRegister", "platform",
  ] as const) {
    const m = (prisma as any)[model];
    if (!m) continue;
    if (m.findFirst) vi.spyOn(m, "findFirst").mockResolvedValue(null);
    if (m.findMany) vi.spyOn(m, "findMany").mockResolvedValue([]);
    if (m.findUnique) vi.spyOn(m, "findUnique").mockResolvedValue(null);
    if (m.upsert) vi.spyOn(m, "upsert").mockResolvedValue({ id: `${model}-1` } as any);
    if (m.create) vi.spyOn(m, "create").mockResolvedValue({ id: `${model}-1` } as any);
  }
  vi.spyOn(prisma, "$transaction").mockImplementation(((fn: any) => fn(prisma)) as any);
});

describe("non-blocking bulk import — sparse rows", () => {
  it("contractors: blank name + garbage numbers still import", async () => {
    const res = await importModule({
      module: "contractors",
      format: "csv",
      data: `name,contractAmount,agreementDate\n,not-a-number,not-a-date`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.errors).toHaveLength(0);
    const create = (vi.spyOn(prisma.contractor, "create").mock.calls[0][0] as any).data;
    expect(create.name).toBe("Imported Contractor 1");
    expect(res.data!.corrections.join(" ")).toContain("Invalid number");
    expect(res.data!.corrections.join(" ")).toContain("Invalid date");
  });

  it("tenders: blank name + invalid enum still import", async () => {
    const res = await importModule({
      module: "tenders",
      format: "csv",
      data: `name,status\n,BADSTATUS`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.tender, "create").mock.calls[0][0] as any).data;
    expect(create.name).toBe("Imported Tender 1");
    expect(res.data!.corrections.join(" ")).toContain("Unrecognized status");
  });

  it("tadaBills: completely sparse row falls back to Unassigned staff + defaults", async () => {
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.staff, "create").mockResolvedValue({ id: "staff-unassigned" } as any);
    const res = await importModule({
      module: "tadaBills",
      format: "csv",
      data: `tourPurpose,travelExpense\nSite visit,500`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.tadaClaim, "create").mock.calls[0][0] as any).data;
    expect(create.staffId).toBe("staff-unassigned");
    expect(create.location).toBe("Unspecified");
    expect(create.fromDate).toBeInstanceOf(Date);
  });

  it("tasks: blank title + assignee import with generated defaults", async () => {
    const res = await importModule({
      module: "tasks",
      format: "csv",
      data: `title,assignedTo\n,Nobody`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.task, "create").mock.calls[0][0] as any).data;
    expect(create.title).toBe("Imported Task 1");
    expect(res.data!.corrections.join(" ")).toContain("not found");
  });

  it("fundFlow: blank project cell falls back to Unassigned Project", async () => {
    vi.spyOn(prisma.project, "findFirst").mockResolvedValue({ id: "proj-unassigned" } as any);
    const res = await importModule({
      module: "fundFlow",
      format: "csv",
      data: `project,totalProjectCost\n,100000`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const upsert = (vi.spyOn(prisma.fundFlow, "upsert").mock.calls[0][0] as any);
    expect(upsert.create.projectId).toBe("proj-unassigned");
    expect(res.data!.corrections.join(" ")).toContain("Unassigned Project");
  });

  it("masters_platform: blank name gets a generated name", async () => {
    vi.spyOn(prisma.platform, "findFirst").mockResolvedValue(null);
    const res = await importModule({
      module: "masters_platform",
      format: "csv",
      data: `name,url\n,https://example.com`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.platform, "create").mock.calls[0][0] as any).data;
    expect(create.name).toBe("Imported platform 1");
  });

  it("preview: sparse rows produce warnings, zero errors; blank rows skipped", async () => {
    const res = await previewBulkImport({
      module: "contractors",
      format: "csv",
      data: `name,contractAmount\n,xyz\n,`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.errorRows).toBe(0);
    const first = res.data!.previewRows[0];
    expect(first.error).toBeUndefined();
    expect(first.warnings.length).toBeGreaterThan(0);
  });

  it("Sprint 1 caps still reject: >5000 rows", async () => {
    const big = `name\n` + Array.from({ length: 5001 }, (_, i) => `R${i}`).join("\n");
    const res = await previewBulkImport({ module: "clients", format: "csv", data: big });
    expect(res.success).toBe(false);
    expect(res.error).toContain("5,000");
  });
});
