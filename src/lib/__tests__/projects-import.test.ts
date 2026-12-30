import { describe, it, expect, vi, beforeEach } from "vitest";
import { importModule, getModuleTemplate } from "@/lib/actions/export-import";
import { prisma } from "@/lib/prisma";
import { MODULE_EXPORT_CONFIGS } from "@/lib/export-import";
import { readFileSync } from "fs";
import { join } from "path";

vi.mock("@/lib/authz", () => ({ hasPermissionWithOverrides: async () => true }));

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

const HEADER =
  "region,client,name,abbreviation,address,status,workType,serviceType,workOrderDate,agreementDate,timeLimitMonths,estimatedCost,totalFee,contractor";
const ROW =
  "Mumbai Region,ABC Corp,Project Alpha,PA,123 Site Road,ACTIVE,BUILDING,PMC,2025-02-01,2025-01-15,12,5000000,500000,ABC Contractors";

function mockLookups(existingProjects: any[] = []) {
  vi.spyOn(prisma.region, "findFirst").mockResolvedValue({ id: "region-1", name: "Mumbai Region" } as any);
  vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "client-1", name: "ABC Corp" } as any);
  vi.spyOn(prisma.contractor, "findFirst").mockResolvedValue({ id: "contractor-1", name: "ABC Contractors" } as any);
  vi.spyOn(prisma.project, "findMany").mockResolvedValue(existingProjects as any);
  vi.spyOn(prisma.project, "upsert").mockResolvedValue({ id: "proj-new" } as any);
  vi.spyOn(prisma.fundFlow, "upsert").mockResolvedValue({ id: "ff-new" } as any);
}

describe("Projects bulk import — MODULE_EXPORT_CONFIGS", () => {
  it("registers a projects module config", () => {
    const cfg = MODULE_EXPORT_CONFIGS.projects;
    expect(cfg).toBeDefined();
    expect(cfg.label).toBe("Projects");
    expect(cfg.model).toBe("project");
    expect(cfg.relationFields).toEqual(["region", "client", "contractor"]);
    expect(cfg.enumFields.status).toEqual(["ACTIVE", "COMPLETED", "ON_HOLD", "CANCELLED"]);
    expect(cfg.dateFields).toEqual(
      expect.arrayContaining(["workOrderDate", "agreementDate", "stipulatedCompletionDate", "targetCompletionDate"])
    );
    expect(cfg.decimalFields).toEqual(
      expect.arrayContaining(["timeLimitMonths", "estimatedCost", "totalFee", "totalConsultancyFeeApproved"])
    );
  });
});

describe("Projects bulk import — template", () => {
  it("emits a template with region, client, and all project fields plus a sample row", async () => {
    const res = await getModuleTemplate("projects");
    expect(res.success).toBe(true);
    const content = res.data!.content;
    const lines = content.replace(/^﻿/, "").trim().split("\n");
    const header = lines[0].split(",");
    expect(header).toContain("region");
    expect(header).toContain("client");
    expect(header).toContain("name");
    expect(header).toContain("workOrderDate");
    expect(header).toContain("contractor");
    // sample row present and column-aligned
    expect(lines.length).toBe(2);
    expect(lines[1].split(",").length).toBe(header.length);
    expect(res.data!.filename).toContain("projects");
  });
});

describe("Projects bulk import — importModule", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("upserts a project with resolved relation ids and derived schedule fields", async () => {
    mockLookups();
    const res = await importModule({ module: "projects", format: "csv", data: `${HEADER}\n${ROW}` });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.errors).toHaveLength(0);

    const upsertSpy = vi.spyOn(prisma.project, "upsert");
    expect(upsertSpy).toHaveBeenCalledTimes(1);
    const args = upsertSpy.mock.calls[0][0] as any;
    expect(args.where.clientId_name).toEqual({ clientId: "client-1", name: "Project Alpha" });
    const create = args.create;
    expect(create.regionId).toBe("region-1");
    expect(create.clientId).toBe("client-1");
    expect(create.contractorId).toBe("contractor-1");
    expect(create.status).toBe("ACTIVE");
    // Derived like the project form: additional = 50%, target = base + additional
    expect(Number(create.additionalTimeMonths)).toBeCloseTo(6);
    expect(Number(create.targetTimeLimitMonths)).toBeCloseTo(18);
    expect(create.stipulatedCompletionDate).toBeInstanceOf(Date);
    expect(create.targetCompletionDate).toBeInstanceOf(Date);

    // Fund Flow is seeded so the imported project shows up in that module
    const ff = vi.spyOn(prisma.fundFlow, "upsert");
    expect(ff).toHaveBeenCalledTimes(1);
    expect((ff.mock.calls[0][0] as any).where.projectId).toBe("proj-new");
    expect((ff.mock.calls[0][0] as any).update).toEqual({});
  });

  it("auto-creates a missing client and links it", async () => {
    mockLookups();
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue(null);
    const createSpy = vi.spyOn(prisma.client, "create").mockResolvedValue({ id: "client-new" } as any);
    const res = await importModule({ module: "projects", format: "csv", data: `${HEADER}\n${ROW}` });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(createSpy).toHaveBeenCalled();
    const args = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(args.clientId).toBe("client-new");
    expect(res.data!.corrections.some((c: string) => c.includes("Auto-created Client master"))).toBe(true);
  });

  it("imports a blank-name row with a generated fallback name", async () => {
    mockLookups();
    const res = await importModule({
      module: "projects",
      format: "csv",
      data: "region,client,name\nMumbai Region,ABC Corp,",
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.corrections.some((c: string) => c.includes("blank name"))).toBe(true);
    const create = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(create.name).toBe("Imported Row 1");
  });

  it("maps legacy status names onto the ProjectStatus enum", async () => {
    mockLookups();
    const legacy = ROW.replace(",ACTIVE,", ",Open,");
    const res = await importModule({ module: "projects", format: "csv", data: `${HEADER}\n${legacy}` });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(create.status).toBe("ACTIVE");
    expect(
      res.data!.corrections.some((c: string) => c.includes('Auto-corrected status "Open" → "ACTIVE"'))
    ).toBe(true);
  });

  it("falls back to default region, client, and schedule fields for sparse legacy rows", async () => {
    mockLookups();
    const res = await importModule({
      module: "projects",
      format: "csv",
      data: "region,client,name,status,workType\n,,Design & PMC - Surendranagar BLC,Open,design & pmc",
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(create.regionId).toBe("region-1");
    expect(create.clientId).toBe("client-1");
    expect(create.status).toBe("ACTIVE");
    expect(create.workOrderDate).toBeInstanceOf(Date);
    expect(Number(create.timeLimitMonths)).toBe(12);
    expect(create.serviceType).toBe("AUTO");
    expect(create.stipulatedCompletionDate).toBeInstanceOf(Date);
    expect(res.data!.corrections.some((c: string) => c.includes("No region specified"))).toBe(true);
    expect(res.data!.corrections.some((c: string) => c.includes("No client specified"))).toBe(true);
  });

  it("skips a project that already exists for the same client + name", async () => {
    mockLookups([{ clientId: "client-1", name: "Project Alpha" }]);
    const res = await importModule({ module: "projects", format: "csv", data: `${HEADER}\n${ROW}` });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(0);
    expect(vi.spyOn(prisma.project, "upsert")).not.toHaveBeenCalled();
    expect(res.data!.corrections.some((c: string) => c.includes("Skipped existing record"))).toBe(true);
  });

  it("collapses in-file duplicate project rows", async () => {
    mockLookups();
    const res = await importModule({ module: "projects", format: "csv", data: `${HEADER}\n${ROW}\n${ROW}` });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.corrections.some((c: string) => c.includes("in-file duplicate"))).toBe(true);
  });
});

describe("Projects bulk import — source assertions", () => {
  const root = join(__dirname, "../../..");

  it("wires a BulkImportDialog into the projects table toolbar", () => {
    const src = readFileSync(join(root, "src/components/masters/projects-table.tsx"), "utf8");
    expect(src).toContain('module="projects"');
    expect(src).toContain("BulkImportDialog");
  });

  it("keeps all relation resolution inside the shared resolver map", () => {
    const src = readFileSync(join(root, "src/lib/actions/export-import.ts"), "utf8");
    expect(src).toContain('case "projects"');
    expect(src).toContain('masterLabel: "Contractor master"');
  });
});
