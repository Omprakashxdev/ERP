import { describe, it, expect, vi, beforeEach } from "vitest";
import { importModule } from "@/lib/actions/export-import";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/actions/task-linking", () => ({ createInOutRegisterLinkedTasks: vi.fn() }));

beforeEach(() => {
  vi.spyOn(prisma.staff, "findMany").mockResolvedValue([
    { id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001" } as never,
  ]);
  vi.spyOn(prisma.user, "findMany").mockResolvedValue([]);
});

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

// FY of "now" for expectations (issuance uses server clock, IST)
function currentFy(): string {
  const now = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })
  );
  const fyStart =
    now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${fyStart}-${String((fyStart + 1) % 100).padStart(2, "0")}`;
}

describe("In-Out Register Bulk Import with Linked Inward/Outward", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Route $transaction(cb) through the mocked prisma as the tx handle,
    // and stub the raw issuance queries (real behavior covered by the
    // integration suite on a disposable DB).
    (vi.spyOn(prisma, "$transaction") as any).mockImplementation(
      async (fn: any) => fn(prisma)
    );
    // $queryRaw returns the post-increment counter value (issuance)
    (vi.spyOn(prisma, "$queryRaw") as any).mockResolvedValue([
      { lastSeq: 6 },
    ]);
    (vi.spyOn(prisma, "$executeRaw") as any).mockResolvedValue(1);
  });

  it("imports inward records and automatically links outward replies via parentInwardRefNo", async () => {
    const csvData = [
      "direction,documentDate,receivedDate,documentRefNo,details,client,department,actionSuggestedStaff,inwardType,receivedByPersonName,replyDueDate,parentInwardRefNo",
      "INWARD,2026-10-01,2026-10-02,INW/TEST/2026/001,Site drawing approval,GSPHC,Engineering,Amit Desai,ACTION_REQUIRED,Ramesh,2026-10-20,",
      "OUTWARD,2026-10-10,2026-10-10,OUT/TEST/2026/001,Dispatching vetted approval drawing,GSPHC,Engineering,Amit Desai,,,,INW/TEST/2026/001",
    ].join("\n");

    const createdRecords: any[] = [];

    // Mock prisma queries
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "client-gsphc-id", name: "GSPHC", abbreviation: "GSPHC" } as any);
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue({ id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001" } as any);
    (vi.spyOn(prisma.inOutRegister, "findFirst") as any).mockImplementation(async (args: any) => {
      const orList = args?.where?.OR || [args?.where];
      for (const clause of orList) {
        const target = clause?.serialNo?.equals || clause?.documentRefNo?.equals;
        if (target) {
          const found = createdRecords.find(
            (r) => r.serialNo === target || r.documentRefNo === target
          );
          if (found) return found;
        }
      }
      return null;
    });

    (vi.spyOn(prisma.inOutRegister, "create") as any).mockImplementation(async (args: any) => {
      const rec = { id: `id-${createdRecords.length + 1}`, ...args.data };
      createdRecords.push(rec);
      return rec;
    });

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: csvData,
    });

    expect(res.success).toBe(true);
    if (res.success && res.data) {
      expect(res.data.imported).toBe(2);
    }

    expect(createdRecords).toHaveLength(2);

    // Verify Inward record
    const inwardRec = createdRecords[0];
    expect(inwardRec.direction).toBe("INWARD");
    expect(inwardRec.documentRefNo).toBe("INW/TEST/2026/001");
    expect(inwardRec.clientId).toBe("client-gsphc-id");
    expect(inwardRec.actionSuggestedStaffId).toBe("staff-amit-id");
    expect(inwardRec.replyDueDate).toBeDefined();

    // Verify Outward reply record
    const outwardRec = createdRecords[1];
    expect(outwardRec.direction).toBe("OUTWARD");
    expect(outwardRec.documentRefNo).toBe("OUT/TEST/2026/001");
    expect(outwardRec.replyDueDate).toBeNull(); // Outward must not have reply deadline
    expect(outwardRec.actionSuggestedStaffId).toBe("staff-amit-id"); // Customer requirement: mandatory for Outward too
    expect(outwardRec.parentInwardId).toBe("id-1"); // Successfully linked to parent inward record!
  });

  it("auto-generates standard sequential INW/YYYY-YY/XXX serialNo for a valid inward row", async () => {
    const csvData = [
      "direction,documentDate,receivedDate,documentRefNo,details,client,department,actionSuggestedStaff,inwardType,receivedByPersonName,replyDueDate,parentInwardRefNo",
      "INWARD,2026-10-01,2026-10-02,GMB/XEN/C/440,Blank ref no letter,GSPHC,Engineering,Amit Desai,ACTION_REQUIRED,Ramesh,2026-10-20,",
    ].join("\n");

    const createdRecords: any[] = [];

    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "client-gsphc-id", name: "GSPHC", abbreviation: "GSPHC" } as any);
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue({ id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001" } as any);
    (vi.spyOn(prisma.inOutRegister, "findMany") as any).mockResolvedValue([
      { documentRefNo: "INW/2026-27/005" },
    ]);
    (vi.spyOn(prisma.inOutRegister, "create") as any).mockImplementation(async (args: any) => {
      const rec = { id: `id-${createdRecords.length + 1}`, ...args.data };
      createdRecords.push(rec);
      return rec;
    });

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: csvData,
    });

    expect(res.success).toBe(true);
    expect(createdRecords).toHaveLength(1);
    // Counter at 5 (mocked $queryRaw) → issued INW/<currentFY>/006
    expect(createdRecords[0].serialNo).toBe(`INW/${currentFy()}/006`);
  });

  it("imports an inward row with a blank documentRefNo using the serial as fallback", async () => {
    const csvData = [
      "direction,documentDate,receivedDate,documentRefNo,details,client,department,actionSuggestedStaff,inwardType,receivedByPersonName,replyDueDate,parentInwardRefNo",
      "INWARD,2026-10-01,2026-10-02,,Blank ref no letter,GSPHC,Engineering,Amit Desai,ACTION_REQUIRED,Ramesh,2026-10-20,",
    ].join("\n");

    const createdRecords: any[] = [];

    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "client-gsphc-id", name: "GSPHC", abbreviation: "GSPHC" } as any);
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue({ id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001" } as any);
    (vi.spyOn(prisma.inOutRegister, "create") as any).mockImplementation(async (args: any) => {
      const rec = { id: `id-${createdRecords.length + 1}`, ...args.data };
      createdRecords.push(rec);
      return rec;
    });

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: csvData,
    });

    expect(res.success).toBe(true);
    if (res.success && res.data) {
      expect(res.data.imported).toBe(1);
      expect(res.data.corrections.join(" ")).toContain("blank documentRefNo");
    }
    expect(createdRecords).toHaveLength(1);
    expect(createdRecords[0].documentRefNo).toBe(createdRecords[0].serialNo);
  });

  it("imports an inward row with a blank actionSuggestedStaff with a warning", async () => {
    const csvData = [
      "direction,documentDate,receivedDate,documentRefNo,details,client,department,actionSuggestedStaff,inwardType,receivedByPersonName,replyDueDate,parentInwardRefNo",
      "INWARD,2026-10-01,2026-10-02,GMB/XEN/C/441,No staff letter,GSPHC,Engineering,,ACTION_REQUIRED,Ramesh,2026-10-20,",
    ].join("\n");

    const createdRecords: any[] = [];

    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "client-gsphc-id", name: "GSPHC", abbreviation: "GSPHC" } as any);
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue({ id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001" } as any);
    (vi.spyOn(prisma.inOutRegister, "create") as any).mockImplementation(async (args: any) => {
      const rec = { id: `id-${createdRecords.length + 1}`, ...args.data };
      createdRecords.push(rec);
      return rec;
    });

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: csvData,
    });

    expect(res.success).toBe(true);
    if (res.success && res.data) {
      expect(res.data.imported).toBe(1);
      expect(res.data.corrections.join(" ")).toContain("blank actionSuggestedStaff");
    }
    expect(createdRecords).toHaveLength(1);
    expect(createdRecords[0].actionSuggestedStaffId).toBeUndefined();
  });

  it("auto-heals when parentInwardRefNo is placed in replyDueDate column on outward row", async () => {
    // Blank inwardType/receivedBy columns place INW/2026-27/001 into replyDueDate column
    const csvData = [
      "direction,documentDate,receivedDate,documentRefNo,details,client,department,actionSuggestedStaff,inwardType,receivedByPersonName,replyDueDate,parentInwardRefNo",
      "INWARD,2026-10-01,2026-10-02,INW/2026-27/001,Site drawing approval,GSPHC,Engineering,Amit Desai,ACTION_REQUIRED,Ramesh,2026-10-20,",
      "OUTWARD,2026-10-10,2026-10-10,OUT/2026-27/001,Dispatching vetted approval drawing,GSPHC,Engineering,Amit Desai,,,INW/2026-27/001",
    ].join("\n");

    const createdRecords: any[] = [];

    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({ id: "client-gsphc-id", name: "GSPHC", abbreviation: "GSPHC" } as any);
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue({ id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001" } as any);
    (vi.spyOn(prisma.inOutRegister, "findFirst") as any).mockImplementation(async (args: any) => {
      const orList = args?.where?.OR || [args?.where];
      for (const clause of orList) {
        const target = clause?.serialNo?.equals || clause?.documentRefNo?.equals;
        if (target) {
          const found = createdRecords.find(
            (r) => r.serialNo === target || r.documentRefNo === target
          );
          if (found) return found;
        }
      }
      return null;
    });

    (vi.spyOn(prisma.inOutRegister, "create") as any).mockImplementation(async (args: any) => {
      const rec = { id: `id-${createdRecords.length + 1}`, ...args.data };
      createdRecords.push(rec);
      return rec;
    });

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: csvData,
    });

    expect(res.success).toBe(true);
    expect(createdRecords).toHaveLength(2);
    // Verified that it didn't crash on invalid date, and linked to parent inward record id-1!
    expect(createdRecords[1].parentInwardId).toBe("id-1");
    expect(createdRecords[1].replyDueDate).toBeNull();
  });
});

describe("In-Out Register Bulk Import — Mode + Letter pad", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (vi.spyOn(prisma, "$transaction") as any).mockImplementation(
      async (fn: any) => fn(prisma)
    );
    (vi.spyOn(prisma, "$queryRaw") as any).mockResolvedValue([{ lastSeq: 6 }]);
    (vi.spyOn(prisma, "$executeRaw") as any).mockResolvedValue(1);
    vi.spyOn(prisma.client, "findFirst").mockResolvedValue({
      id: "client-gsphc-id", name: "GSPHC", abbreviation: "GSPHC",
    } as any);
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue({
      id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001",
    } as any);
    (vi.spyOn(prisma.inOutRegister, "findFirst") as any).mockResolvedValue(null);
  });

  const header =
    "direction,documentDate,receivedDate,documentRefNo,details,client,department,actionSuggestedStaff,mode,letterPad";

  function collect() {
    const createdRecords: any[] = [];
    (vi.spyOn(prisma.inOutRegister, "create") as any).mockImplementation(
      async (args: any) => {
        const rec = { id: `id-${createdRecords.length + 1}`, ...args.data };
        createdRecords.push(rec);
        return rec;
      }
    );
    return createdRecords;
  }

  it("resolves an active mode name and ignores the removed letterPad column", async () => {
    const createdRecords = collect();
    vi.spyOn(prisma.modeMaster, "findFirst").mockResolvedValue({
      id: "mode-bypost-id", name: "By Post", isActive: true,
    } as any);
    vi.spyOn(prisma.modeMaster, "findUnique").mockResolvedValue({
      id: "mode-bypost-id", isActive: true,
    } as any);

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        header,
        `INWARD,2026-10-01,2026-10-02,INW/MODE/001,Site letter,GSPHC,Eng,Amit Desai,By Post,ગુજરાતી પેડ`,
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(createdRecords).toHaveLength(1);
    expect(createdRecords[0].modeId).toBe("mode-bypost-id");
    expect(createdRecords[0].letterPad).toBeUndefined();
  });

  it("imports an inactive mode name with a warning", async () => {
    collect();
    vi.spyOn(prisma.modeMaster, "findFirst").mockResolvedValue({
      id: "mode-fax-id", name: "Fax", isActive: false,
    } as any);

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        header,
        "INWARD,2026-10-01,2026-10-02,INW/MODE/002,Site letter,GSPHC,Eng,Amit Desai,Fax,pad",
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.corrections.join(" ")).toMatch(/inactive/i);
  });

  it("imports an unknown mode name with a warning", async () => {
    collect();
    vi.spyOn(prisma.modeMaster, "findFirst").mockResolvedValue(null);

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        header,
        "INWARD,2026-10-01,2026-10-02,INW/MODE/003,Site letter,GSPHC,Eng,Amit Desai,Teleport,pad",
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.corrections.join(" ")).toMatch(/Mode Master.*not found|not found/i);
  });

  it("imports a legacy-style row with no mode and no letter pad", async () => {
    const createdRecords = collect();
    const modeSpy = vi.spyOn(prisma.modeMaster, "findFirst").mockResolvedValue(null);

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        "direction,documentDate,receivedDate,documentRefNo,details,client,department,actionSuggestedStaff",
        "INWARD,2026-10-01,2026-10-02,INW/MODE/004,Site letter,GSPHC,Eng,Amit Desai",
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(createdRecords).toHaveLength(1);
    expect(createdRecords[0].modeId).toBeUndefined();
    expect(createdRecords[0].letterPad).toBeUndefined();
    expect(modeSpy).not.toHaveBeenCalled();
  });
});

describe("In-Out Register Bulk Import — Related Project resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (vi.spyOn(prisma, "$transaction") as any).mockImplementation(
      async (fn: any) => fn(prisma)
    );
    (vi.spyOn(prisma, "$queryRaw") as any).mockResolvedValue([{ lastSeq: 6 }]);
    (vi.spyOn(prisma, "$executeRaw") as any).mockResolvedValue(1);
    (vi.spyOn(prisma.client, "findFirst") as any).mockImplementation(
      async (args: any) => {
        const name = args?.where?.OR?.[0]?.name?.equals;
        if (name === "GSPHC") {
          return { id: "client-gsphc-id", name: "GSPHC" };
        }
        if (name === "OtherCo") {
          return { id: "client-other-id", name: "OtherCo" };
        }
        return null;
      }
    );
    vi.spyOn(prisma.staff, "findFirst").mockResolvedValue({
      id: "staff-amit-id", name: "Amit Desai", employeeCode: "EMP001",
    } as any);
    (vi.spyOn(prisma.inOutRegister, "findFirst") as any).mockResolvedValue(null);
    // Project resolver is global (no client rule): "Site Project" exists under GSPHC.
    (vi.spyOn(prisma.project, "findMany") as any).mockImplementation(
      async (args: any) => {
        const nameMatch =
          args?.where?.OR?.[0]?.name?.equals ?? args?.where?.name?.contains;
        if (/site project/i.test(nameMatch ?? "")) {
          return [{ id: "proj-site-1" }] as any;
        }
        return [] as any;
      }
    );
    (vi.spyOn(prisma.project, "findUnique") as any).mockImplementation(
      async (args: any) =>
        args?.where?.id === "proj-site-1"
          ? { id: "proj-site-1", clientId: "client-gsphc-id" }
          : null
    );
  });

  const header =
    "direction,documentDate,receivedDate,documentRefNo,details,client,project,department,actionSuggestedStaff";

  function collect() {
    const createdRecords: any[] = [];
    (vi.spyOn(prisma.inOutRegister, "create") as any).mockImplementation(
      async (args: any) => {
        const rec = { id: `id-${createdRecords.length + 1}`, ...args.data };
        createdRecords.push(rec);
        return rec;
      }
    );
    return createdRecords;
  }

  it("resolves a project name within the row's client and persists projectId", async () => {
    const createdRecords = collect();
    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        header,
        "INWARD,2026-10-01,2026-10-02,INW/PRJ/001,Site letter,GSPHC,Site Project,Eng,Amit Desai",
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(createdRecords).toHaveLength(1);
    expect(createdRecords[0].projectId).toBe("proj-site-1");
  });

  it("resolves a project regardless of the row's client — never auto-creates", async () => {
    const createdRecords = collect();
    const projectCreate = vi.spyOn(prisma.project, "create");
    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        header,
        "INWARD,2026-10-01,2026-10-02,INW/PRJ/002,Letter,OtherCo,Site Project,Eng,Amit Desai",
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(createdRecords).toHaveLength(1);
    expect(createdRecords[0].projectId).toBe("proj-site-1");
    expect(projectCreate).not.toHaveBeenCalled();
  });

  it("imports an ambiguous project match with a warning", async () => {
    collect();
    (vi.spyOn(prisma.project, "findMany") as any).mockResolvedValue([
      { id: "p1" },
      { id: "p2" },
    ] as any);

    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        header,
        "INWARD,2026-10-01,2026-10-02,INW/PRJ/003,Letter,GSPHC,Site,Eng,Amit Desai",
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.corrections.join(" ")).toMatch(/multiple|ambiguous/i);
  });

  it("outward rows never receive a projectId even if the column is filled", async () => {
    const createdRecords = collect();
    const res = await importModule({
      module: "inOutRegister",
      format: "csv",
      data: [
        header,
        "OUTWARD,2026-10-01,2026-10-02,OUT/PRJ/001,Dispatch,GSPHC,Site Project,Eng,Amit Desai",
      ].join("\n"),
    });

    expect(res.success).toBe(true);
    expect(createdRecords).toHaveLength(1);
    expect(createdRecords[0].projectId).toBeNull();
  });
});
