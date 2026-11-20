import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { prisma as prismaMock } from "@/lib/prisma";
import { withPermission } from "@/lib/actions/wrapper";
import { createTender, updateTender } from "@/lib/actions/tender";

const mockAuth = vi.fn(async (..._a: any[]) => null as any);
const mockPerm = vi.fn(async (..._a: any[]) => false as any);
const mockReadFile = vi.fn(async (..._a: any[]) => Buffer.alloc(0));
const mockTenderFindFirst = vi.fn(async (..._a: any[]) => null as any);

vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/authz", () => ({
  hasPermissionWithOverrides: (...args: unknown[]) => mockPerm(...args),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tender: {
      findFirst: (...a: unknown[]) => mockTenderFindFirst(...a),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    region: { findFirst: vi.fn(), create: vi.fn() },
    client: { findFirst: vi.fn(), create: vi.fn() },
    project: { findFirst: vi.fn(), create: vi.fn() },
    fundFlow: { create: vi.fn() },
    task: { findMany: vi.fn(async () => []), count: vi.fn(async () => 0) },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock("fs/promises", () => ({
  readFile: (...args: unknown[]) => mockReadFile(...args),
}));
vi.mock("@/lib/actions/wrapper", () => ({
  withPermission: vi.fn(),
  checkRateLimit: vi.fn().mockResolvedValue(undefined),
  audit: vi.fn().mockResolvedValue(undefined),
  sanitizeForAudit: vi.fn(async (v: any) => v),
}));
vi.mock("@/lib/actions/task-linking", () => ({
  createTenderLinkedTasks: vi.fn().mockResolvedValue(undefined),
  deleteLinkedTasks: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET } from "@/app/api/tender-documents/route";

const SESSION = { user: { id: "u1", email: "a@b.c", role: "ADMIN" } };
const L1_PATH = "/uploads/tender-l1-document/1700000000000_l1.pdf";
const L2_PATH = "/uploads/tender-l2-document/1700000000001_l2.pdf";
const L3_PATH = "/uploads/tender-l3-document/1700000000002_l3.pdf";

function req(url: string) {
  return new NextRequest(`http://localhost:3000/api/tender-documents${url}`);
}

function mockSession() {
  vi.mocked(withPermission).mockImplementation(
    async (_r: any, _a: any, fn: any) =>
      ({ success: true, data: await fn({ id: "u1", role: "ADMIN" }) }) as any
  );
}

const BASE_TENDER = { name: "Tender A" };

describe("/api/tender-documents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(SESSION);
    mockPerm.mockResolvedValue(true);
    mockTenderFindFirst.mockResolvedValue({ id: "t1" });
    mockReadFile.mockResolvedValue(Buffer.from("%PDF-1.4"));
  });

  it("serves a linked l1DocumentPath inline for an authorized reader", async () => {
    const res = await GET(req(`?path=${encodeURIComponent(L1_PATH)}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(/^inline/);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(mockTenderFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { l1DocumentPath: L1_PATH },
            { l2DocumentPath: L1_PATH },
            { l3DocumentPath: L1_PATH },
          ]),
        }),
      })
    );
  });

  it("serves linked l2/l3 document paths", async () => {
    for (const p of [L2_PATH, L3_PATH]) {
      const res = await GET(req(`?path=${encodeURIComponent(p)}`));
      expect(res.status).toBe(200);
    }
  });

  it("serves office documents as attachment with nosniff", async () => {
    const docx = "/uploads/tender-l1-document/1700000000000_l1.docx";
    const res = await GET(req(`?path=${encodeURIComponent(docx)}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment/);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("rejects unauthenticated requests", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await GET(req(`?path=${encodeURIComponent(L1_PATH)}`));
    expect(res.status).toBe(401);
  });

  it("rejects users without tenders read permission", async () => {
    mockPerm.mockResolvedValue(false);
    const res = await GET(req(`?path=${encodeURIComponent(L1_PATH)}`));
    expect(res.status).toBe(403);
  });

  it("rejects paths not linked to any Tender record", async () => {
    mockTenderFindFirst.mockResolvedValue(null);
    const res = await GET(req(`?path=${encodeURIComponent(L1_PATH)}`));
    expect(res.status).toBe(403);
  });

  it("rejects non-/uploads/ paths outright", async () => {
    const res = await GET(req(`?path=${encodeURIComponent("inout-priv/x.pdf")}`));
    expect(res.status).toBe(400);
    expect(mockTenderFindFirst).not.toHaveBeenCalled();
  });
});

describe("tender stage document persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession();
    vi.mocked(prismaMock.tender.create).mockResolvedValue({ id: "t1" } as any);
    vi.mocked(prismaMock.tender.findUnique).mockResolvedValue({
      id: "t1",
      status: "UNDER_PREPARATION",
      l1ContractorName: "Legacy Co",
      l1City: "Rajkot",
      l1Amount: "1000",
    } as any);
    vi.mocked(prismaMock.tender.update).mockResolvedValue({ id: "t1" } as any);
  });

  it("creates a tender with all three document paths", async () => {
    await createTender({
      ...BASE_TENDER,
      l1DocumentPath: L1_PATH,
      l2DocumentPath: L2_PATH,
      l3DocumentPath: L3_PATH,
    } as any);
    expect(prismaMock.tender.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          l1DocumentPath: L1_PATH,
          l2DocumentPath: L2_PATH,
          l3DocumentPath: L3_PATH,
        }),
      })
    );
  });

  it("updates document paths without touching legacy l* scalars", async () => {
    await updateTender({
      id: "ct1".padEnd(25, "0"),
      l1DocumentPath: L1_PATH,
      l2DocumentPath: L2_PATH,
      l3DocumentPath: L3_PATH,
    } as any);
    const data = vi.mocked(prismaMock.tender.update).mock.calls[0][0].data as any;
    expect(data.l1DocumentPath).toBe(L1_PATH);
    expect(data.l2DocumentPath).toBe(L2_PATH);
    expect(data.l3DocumentPath).toBe(L3_PATH);
    // Legacy scalar columns are not edited by the form — they must not
    // appear in the update payload at all so existing values survive.
    for (const legacy of [
      "l1ContractorName", "l1City", "l1Amount",
      "l2ContractorName", "l2City", "l2Amount",
      "l3ContractorName", "l3City", "l3Amount",
    ]) {
      expect(data).not.toHaveProperty(legacy);
    }
  });

  it("clears a stage document when the path is nulled", async () => {
    await updateTender({
      id: "ct1".padEnd(25, "0"),
      l1DocumentPath: null,
    } as any);
    const data = vi.mocked(prismaMock.tender.update).mock.calls[0][0].data as any;
    expect(data.l1DocumentPath).toBeNull();
  });
});
