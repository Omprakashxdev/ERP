import { describe, it, expect, vi, beforeEach } from "vitest";
import * as XLSX from "xlsx";
import { importModule, previewBulkImport } from "@/lib/actions/export-import";
import { importRequestSchema } from "@/lib/schemas/export-import";
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  MAX_IMPORT_DATA_CHARS,
  countXlsxDataRows,
} from "@/lib/export-import";
import { prisma } from "@/lib/prisma";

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

vi.mock("@/lib/tada-visibility", () => ({
  resolveTadaScope: vi.fn(async () => null),
}));

vi.mock("@/lib/in-out-visibility", () => ({
  buildInOutVisibilityWhere: vi.fn(async () => ({})),
}));

function csvWithRows(n: number): string {
  const rows = Array.from({ length: n }, (_, i) => `Ahmedabad,RMC,Proj ${i}`);
  return `region,client,name\n${rows.join("\n")}`;
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(prisma.project, "findMany").mockResolvedValue([] as any);
  vi.spyOn(prisma.project, "upsert").mockResolvedValue({ id: "proj-1" } as any);
});

describe("Import size caps (xlsx unpatched upstream)", () => {
  it("export constants match the audit limits", () => {
    expect(MAX_IMPORT_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_IMPORT_ROWS).toBe(5_000);
    expect(MAX_IMPORT_DATA_CHARS).toBe(15 * 1024 * 1024);
  });

  it("importModule rejects more than 5,000 data rows", async () => {
    const res = await importModule({
      module: "projects",
      format: "csv",
      data: csvWithRows(MAX_IMPORT_ROWS + 1),
    });
    expect(res.success).toBe(false);
    expect(res.error).toContain("5,000");
    expect(prisma.project.upsert).not.toHaveBeenCalled();
  });

  it("previewBulkImport rejects more than 5,000 data rows", async () => {
    const res = await previewBulkImport({
      module: "projects",
      format: "csv",
      data: csvWithRows(MAX_IMPORT_ROWS + 1),
    });
    expect(res.success).toBe(false);
    expect(res.error).toContain("5,000");
  });

  it("importRequestSchema rejects payloads beyond MAX_IMPORT_DATA_CHARS", () => {
    const big = "a".repeat(MAX_IMPORT_DATA_CHARS + 1);
    const res = importRequestSchema.safeParse({ module: "projects", format: "csv", data: big });
    expect(res.success).toBe(false);
  });

  it("importRequestSchema accepts a payload at the limit", () => {
    const atLimit = "a".repeat(MAX_IMPORT_DATA_CHARS);
    const res = importRequestSchema.safeParse({ module: "projects", format: "csv", data: atLimit });
    expect(res.success).toBe(true);
  });
});

describe("countXlsxDataRows", () => {
  it("counts data rows excluding the header", () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ["h1", "h2"],
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(countXlsxDataRows(ws)).toBe(2);
  });

  it("returns 0 for a header-only sheet", () => {
    const ws = XLSX.utils.aoa_to_sheet([["h1", "h2"]]);
    expect(countXlsxDataRows(ws)).toBe(0);
  });

  it("returns 0 for a sheet without !ref", () => {
    expect(countXlsxDataRows({} as XLSX.WorkSheet)).toBe(0);
  });

  it("detects a sheet exceeding the row cap", () => {
    const aoa = [["h1", "h2"], ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [`r${i}`, "v"])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    expect(countXlsxDataRows(ws)).toBeGreaterThan(MAX_IMPORT_ROWS);
  });
});
