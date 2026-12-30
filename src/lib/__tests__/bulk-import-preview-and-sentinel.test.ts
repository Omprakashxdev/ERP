import { describe, it, expect, vi, beforeEach } from "vitest";
import { importModule, previewBulkImport } from "@/lib/actions/export-import";
import { prisma } from "@/lib/prisma";
import {
  UNASSIGNED_REGION_NAME,
  UNASSIGNED_CLIENT_NAME,
} from "@/lib/export-import";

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

const SPARSE_HEADER = "region,client,name,status,workType";
const SPARSE_ROW = ",,Sparse Project,Open,design & pmc";

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(prisma.project, "findMany").mockResolvedValue([] as any);
  vi.spyOn(prisma.project, "upsert").mockResolvedValue({ id: "proj-1" } as any);
  vi.spyOn(prisma.fundFlow, "upsert").mockResolvedValue({ id: "ff-1" } as any);
});

describe("Unassigned sentinel — projects import", () => {
  it("resolves blank region/client to dedicated Unassigned records, never findFirst()", async () => {
    const regionFindFirst = vi
      .spyOn(prisma.region, "findFirst")
      // Existing sentinel found by name — no unfiltered call allowed
      .mockImplementation(((args: any) => {
        expect(args?.where?.name?.equals).toBe(UNASSIGNED_REGION_NAME);
        expect(args?.where?.name?.mode).toBe("insensitive");
        return Promise.resolve({ id: "region-unassigned", name: UNASSIGNED_REGION_NAME });
      }) as any);
    const clientFindFirst = vi
      .spyOn(prisma.client, "findFirst")
      .mockImplementation(((args: any) => {
        expect(args?.where?.name?.equals).toBe(UNASSIGNED_CLIENT_NAME);
        return Promise.resolve({ id: "client-unassigned", name: UNASSIGNED_CLIENT_NAME });
      }) as any);
    const regionCreate = vi.spyOn(prisma.region, "create");
    const clientCreate = vi.spyOn(prisma.client, "create");

    const res = await importModule({
      module: "projects",
      format: "csv",
      data: `${SPARSE_HEADER}\n${SPARSE_ROW}`,
    });

    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    const create = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(create.regionId).toBe("region-unassigned");
    expect(create.clientId).toBe("client-unassigned");
    // Sentinel already exists → no create needed
    expect(regionCreate).not.toHaveBeenCalled();
    expect(clientCreate).not.toHaveBeenCalled();
    expect(res.data!.corrections.some((c: string) => c.includes(`"${UNASSIGNED_REGION_NAME}"`))).toBe(true);
    expect(res.data!.corrections.some((c: string) => c.includes(`"${UNASSIGNED_CLIENT_NAME}"`))).toBe(true);
  });

  it("creates the Unassigned records by name when they do not exist yet", async () => {
    vi.spyOn(prisma.region, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue(null);
    const regionCreate = vi
      .spyOn(prisma.region, "create")
      .mockResolvedValue({ id: "region-new", name: UNASSIGNED_REGION_NAME } as any);
    const clientCreate = vi
      .spyOn(prisma.client, "create")
      .mockResolvedValue({ id: "client-new", name: UNASSIGNED_CLIENT_NAME } as any);

    const res = await importModule({
      module: "projects",
      format: "csv",
      data: `${SPARSE_HEADER}\n${SPARSE_ROW}`,
    });

    expect(res.success).toBe(true);
    expect(regionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: UNASSIGNED_REGION_NAME } })
    );
    expect(clientCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: UNASSIGNED_CLIENT_NAME } })
    );
    const create = (vi.spyOn(prisma.project, "upsert").mock.calls[0][0] as any).create;
    expect(create.regionId).toBe("region-new");
    expect(create.clientId).toBe("client-new");
  });

  it("never calls unfiltered findFirst() on region/client for blank cells", async () => {
    const calls: any[] = [];
    vi.spyOn(prisma.region, "findFirst").mockImplementation(((args: any) => {
      calls.push({ model: "region", args });
      return Promise.resolve({ id: "region-unassigned", name: UNASSIGNED_REGION_NAME });
    }) as any);
    vi.spyOn(prisma.client, "findFirst").mockImplementation(((args: any) => {
      calls.push({ model: "client", args });
      return Promise.resolve({ id: "client-unassigned", name: UNASSIGNED_CLIENT_NAME });
    }) as any);

    await importModule({
      module: "projects",
      format: "csv",
      data: `${SPARSE_HEADER}\n${SPARSE_ROW}`,
    });

    for (const c of calls) {
      expect(c.args, `${c.model} findFirst must always pass a where clause`).toBeDefined();
      expect(c.args.where, `${c.model} findFirst must filter by name`).toBeDefined();
    }
  });
});

describe("previewBulkImport — dry-run gate", () => {
  it("returns preview rows without performing any DB writes", async () => {
    vi.spyOn(prisma.region, "findFirst").mockResolvedValue({ id: "r1", name: "Ahmedabad" } as any);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "c1", name: "RMC" } as any);
    const regionCreate = vi.spyOn(prisma.region, "create");
    const clientCreate = vi.spyOn(prisma.client, "create");
    const projectUpsert = vi.spyOn(prisma.project, "upsert");
    const ffUpsert = vi.spyOn(prisma.fundFlow, "upsert");

    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `region,client,name\nAhmedabad,RMC,Preview Project`,
    });

    expect(res.success).toBe(true);
    expect(res.data!.totalRows).toBe(1);
    expect(res.data!.validRows).toBe(1);
    expect(res.data!.errorRows).toBe(0);
    expect(res.data!.previewRows).toHaveLength(1);
    // Zero writes
    expect(regionCreate).not.toHaveBeenCalled();
    expect(clientCreate).not.toHaveBeenCalled();
    expect(projectUpsert).not.toHaveBeenCalled();
    expect(ffUpsert).not.toHaveBeenCalled();
  });

  it("lists unrecognized/ignored columns", async () => {
    vi.spyOn(prisma.region, "findFirst").mockResolvedValue({ id: "r1" } as any);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "c1" } as any);

    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `region,client,name,work_type_wrong_header,junk\nAhmedabad,RMC,P1,pmc,xyz`,
    });

    expect(res.success).toBe(true);
    expect(res.data!.unrecognizedColumns).toEqual(
      expect.arrayContaining(["work_type_wrong_header", "junk"])
    );
  });

  it("reports default-fill warnings for blank fields", async () => {
    vi.spyOn(prisma.region, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue(null);

    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `${SPARSE_HEADER}\n${SPARSE_ROW}`,
    });

    expect(res.success).toBe(true);
    const warnings = res.data!.defaultFillWarnings.join("\n");
    expect(warnings).toContain(`blank Region → "${UNASSIGNED_REGION_NAME}"`);
    expect(warnings).toContain(`blank Client → "${UNASSIGNED_CLIENT_NAME}"`);
    expect(warnings).toContain("workOrderDate");
    expect(warnings).toContain("AUTO");
    // Row shows resolved Unassigned value, not a real master
    const row = res.data!.previewRows[0];
    expect(row.data.region).toBe(UNASSIGNED_REGION_NAME);
    expect(row.data.client).toBe(UNASSIGNED_CLIENT_NAME);
    expect(row.warnings.some((w) => w.includes("Unassigned"))).toBe(true);
  });

  it("caps previewRows at 20 while counting all rows", async () => {
    vi.spyOn(prisma.region, "findFirst").mockResolvedValue({ id: "r1" } as any);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "c1" } as any);

    const rows = Array.from({ length: 30 }, (_, i) => `Ahmedabad,RMC,Proj ${i}`);
    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `region,client,name\n${rows.join("\n")}`,
    });

    expect(res.success).toBe(true);
    expect(res.data!.totalRows).toBe(30);
    expect(res.data!.previewRows.length).toBeLessThanOrEqual(20);
  });

  it("missing-name rows warn (not error) and stay importable", async () => {
    vi.spyOn(prisma.region, "findFirst").mockResolvedValue({ id: "r1" } as any);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "c1" } as any);

    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `region,client,name\nAhmedabad,RMC,\nAhmedabad,RMC,Good One`,
    });

    expect(res.success).toBe(true);
    expect(res.data!.errorRows).toBe(0);
    expect(res.data!.validRows).toBe(2);
    const warnRow = res.data!.previewRows[0];
    expect(warnRow.error).toBeUndefined();
    expect(warnRow.warnings.join(" ")).toContain("blank name");
    expect(warnRow.data.name).toBe("Imported Row 1");
  });

  it("keeps status aliases visible in preview warnings", async () => {
    vi.spyOn(prisma.region, "findFirst").mockResolvedValue({ id: "r1" } as any);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "c1" } as any);

    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: `region,client,name,status\nAhmedabad,RMC,Legacy One,Open`,
    });

    expect(res.success).toBe(true);
    const row = res.data!.previewRows[0];
    expect(row.warnings.some((w) => w.includes('status "Open" → "ACTIVE"'))).toBe(true);
    expect(row.data.status).toBe("ACTIVE");
  });
});
