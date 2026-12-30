import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { previewBulkImport, importModule } from "@/lib/actions/export-import";
import { createProject, updateProject } from "@/lib/actions/project";
import {
  matchTypeMasterName,
  normalizeServiceTypeName,
  seedServiceTypes,
  DEFAULT_SERVICE_TYPES,
} from "@/lib/service-type";

vi.mock("@/lib/authz", () => ({ hasPermissionWithOverrides: async () => true }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("@/lib/actions/wrapper", () => ({
  withAuth: async (fn: (user: { id: string; role: string }) => Promise<unknown>) => {
    try {
      const data = await fn({ id: "test-admin", role: "ADMIN" });
      return { success: true, data };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },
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

const TYPE_NAMES = [...DEFAULT_SERVICE_TYPES];

const HEADER =
  "region,client,name,abbreviation,address,status,workType,serviceType,workOrderDate,agreementDate,timeLimitMonths,estimatedCost,totalFee,contractor";

function mockLookups() {
  vi.spyOn(prisma.region, "findFirst").mockResolvedValue({ id: "region-1", name: "Mumbai Region" } as any);
  vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "client-1", name: "ABC Corp" } as any);
  vi.spyOn(prisma.contractor, "findFirst").mockResolvedValue({ id: "contractor-1", name: "ABC Contractors" } as any);
  vi.spyOn(prisma.project, "findMany").mockResolvedValue([] as any);
  vi.spyOn(prisma.project, "upsert").mockResolvedValue({ id: "proj-new" } as any);
  vi.spyOn(prisma.fundFlow, "upsert").mockResolvedValue({ id: "ff-new" } as any);
  vi.spyOn(prisma.typeMaster, "findMany").mockResolvedValue(
    TYPE_NAMES.map((name) => ({ id: `tm-${name}`, name })) as any
  );
}

function row(serviceType: string, name = "Project Alpha") {
  return `Mumbai Region,ABC Corp,${name},PA,123 Site Road,ACTIVE,BUILDING,${serviceType},2025-02-01,2025-01-15,12,5000000,500000,ABC Contractors`;
}

beforeEach(() => {
  vi.restoreAllMocks();
  mockLookups();
});

describe("matchTypeMasterName", () => {
  it("matches case-insensitively and returns canonical casing", () => {
    expect(matchTypeMasterName("pmc", TYPE_NAMES)).toBe("PMC");
    expect(matchTypeMasterName("CONSULTANCY", TYPE_NAMES)).toBe("Consultancy");
    expect(matchTypeMasterName(" tpi ", TYPE_NAMES)).toBe("TPI");
  });

  it("returns null for unknown and blank values", () => {
    expect(matchTypeMasterName("AUTO", TYPE_NAMES)).toBeNull();
    expect(matchTypeMasterName("PMC, TPI", TYPE_NAMES)).toBeNull();
    expect(matchTypeMasterName("", TYPE_NAMES)).toBeNull();
  });
});

describe("normalizeServiceTypeName", () => {
  it("canonicalizes known values and preserves unknown legacy values", async () => {
    expect(await normalizeServiceTypeName("pmc")).toBe("PMC");
    expect(await normalizeServiceTypeName("CONSULTANCY")).toBe("Consultancy");
    expect(await normalizeServiceTypeName("AUTO")).toBe("AUTO");
    expect(await normalizeServiceTypeName("Custom Legacy Type")).toBe("Custom Legacy Type");
  });
});

describe("seedServiceTypes", () => {
  it("is idempotent — upserts on name with empty update, never overwrites", async () => {
    const upsert = vi.spyOn(prisma.typeMaster, "upsert").mockResolvedValue({} as any);
    await seedServiceTypes();
    await seedServiceTypes();
    expect(upsert).toHaveBeenCalledTimes(DEFAULT_SERVICE_TYPES.length * 2);
    for (const name of DEFAULT_SERVICE_TYPES) {
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({ where: { name }, create: { name }, update: {} })
      );
    }
  });
});

describe("project create/update — serviceType normalization", () => {
  const baseInput = {
    regionId: "clregion00000000000001",
    clientId: "clclient00000000000001",
    name: "New Project",
    workOrderDate: new Date("2025-02-01"),
    timeLimitMonths: 12,
    workType: "BUILDING",
  };

  beforeEach(() => {
    vi.spyOn(prisma, "$transaction").mockImplementation(((fn: any) => fn(prisma)) as any);
    vi.spyOn(prisma.project, "create").mockResolvedValue({ id: "proj-1" } as any);
    vi.spyOn(prisma.project, "findUnique").mockResolvedValue({
      id: "clproj0000000000000001",
      workOrderDate: new Date("2025-02-01"),
      timeLimitMonths: 12,
      additionalTimeMonths: 6,
      stipulatedCompletionDate: null,
      targetCompletionDate: null,
    } as any);
    vi.spyOn(prisma.project, "update").mockResolvedValue({ id: "clproj0000000000000001" } as any);
  });

  it("create stores canonical TypeMaster casing", async () => {
    const res = await createProject({ ...baseInput, serviceType: "pmc" } as any);
    expect(res.success).toBe(true);
    const data = (vi.spyOn(prisma.project, "create").mock.calls[0][0] as any).data;
    expect(data.serviceType).toBe("PMC");
  });

  it("create keeps unknown values verbatim", async () => {
    const res = await createProject({ ...baseInput, serviceType: "AUTO" } as any);
    expect(res.success).toBe(true);
    const data = (vi.spyOn(prisma.project, "create").mock.calls[0][0] as any).data;
    expect(data.serviceType).toBe("AUTO");
  });

  it("update normalizes casing and preserves legacy values", async () => {
    const res1 = await updateProject({
      id: "clproj0000000000000001",
      serviceType: "consultancy",
    } as any);
    expect(res1.success).toBe(true);
    const d1 = (vi.spyOn(prisma.project, "update").mock.calls[0][0] as any).data;
    expect(d1.serviceType).toBe("Consultancy");

    const res2 = await updateProject({
      id: "clproj0000000000000001",
      serviceType: "AUTO",
    } as any);
    expect(res2.success).toBe(true);
    const d2 = (vi.spyOn(prisma.project, "update").mock.calls[1][0] as any).data;
    expect(d2.serviceType).toBe("AUTO");
  });
});

describe("projects bulk import — serviceType is never blocking", () => {
  it("blank serviceType imports as AUTO with a warning, not an error", async () => {
    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `${HEADER}\n${row("")}`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.errorRows).toBe(0);
    expect(res.data!.previewRows[0].error).toBeUndefined();
    const warnings = res.data!.previewRows[0].warnings.join(" ");
    expect(warnings).toContain('blank serviceType → "AUTO"');
  });

  it("case-insensitive match normalizes to TypeMaster casing", async () => {
    const res = await importModule({
      module: "projects",
      format: "csv",
      data: `${HEADER}\n${row("pmc")}`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(create.serviceType).toBe("PMC");
  });

  it("unrecognized serviceType warns but imports verbatim — never blocks", async () => {
    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `${HEADER}\n${row("Legacy Type X")}`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.errorRows).toBe(0);
    const warnings = res.data!.previewRows[0].warnings.join(" ");
    expect(warnings).toContain('Unrecognized service type "Legacy Type X"');
    expect(warnings).toContain("Masters → Type Master");

    const commit = await importModule({
      module: "projects",
      format: "csv",
      data: `${HEADER}\n${row("Legacy Type X", "Project Beta")}`,
    });
    expect(commit.success).toBe(true);
    expect(commit.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(create.serviceType).toBe("Legacy Type X");
  });

  it("missing name warns (not blocks) — only fully-blank rows are skipped", async () => {
    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `region,client,name,serviceType\nMumbai Region,ABC Corp,,PMC\n,,,`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.errorRows).toBe(0);
    expect(res.data!.validRows).toBe(1);
    const warnRow = res.data!.previewRows[0];
    expect(warnRow.error).toBeUndefined();
    expect(warnRow.warnings.join(" ")).toContain("blank name");
    if (res.data!.previewRows[1]) {
      expect(res.data!.previewRows[1].error).toBeUndefined();
      expect(res.data!.previewRows[1].warnings.join(" ")).toContain("blank row");
    }
  });
});

describe("contractors/tenders bulk import — non-blocking serviceType warning", () => {
  it("contractors: unrecognized serviceType warns, row stays valid", async () => {
    vi.spyOn(prisma.contractor, "findMany").mockResolvedValue([] as any);
    vi.spyOn(prisma.contractor, "upsert").mockResolvedValue({ id: "con-1" } as any);
    const res = await previewBulkImport({
      module: "contractors",
      format: "csv",
      data: `name,serviceType\nABC Contractors,Weird Type`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.errorRows).toBe(0);
    expect(res.data!.previewRows[0].warnings.join(" ")).toContain(
      'Unrecognized service type "Weird Type"'
    );
  });

  it("other modules: stray serviceType column gets no serviceType warning", async () => {
    vi.spyOn(prisma.staff, "findMany").mockResolvedValue([] as any);
    vi.spyOn(prisma.staff, "upsert").mockResolvedValue({ id: "st-1" } as any);
    const res = await previewBulkImport({
      module: "staff",
      format: "csv",
      data: `name,email,serviceType\nJohn,john@x.test,AUTO`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.previewRows[0]?.warnings.join(" ") ?? "").not.toContain(
      "Unrecognized service type"
    );
  });

  it("tenders: recognized serviceType normalizes without warning", async () => {
    vi.spyOn(prisma.tender, "findMany").mockResolvedValue([] as any);
    vi.spyOn(prisma.tender, "upsert").mockResolvedValue({ id: "ten-1" } as any);
    const res = await previewBulkImport({
      module: "tenders",
      format: "csv",
      data: `name,serviceType\nBig Tender,pmc`,
    });
    expect(res.success).toBe(true);
    expect(res.data!.errorRows).toBe(0);
    const warnings = res.data!.previewRows[0].warnings.join(" ");
    expect(warnings).toContain('serviceType "pmc" → "PMC"');
    expect(warnings).not.toContain("Unrecognized service type");
  });
});
