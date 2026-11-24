import { describe, it, expect, vi, beforeEach } from "vitest";
import { withAuth, withPermission } from "../actions/wrapper";
import { uploadAttachmentCopies } from "../tender-attachment-copy";
import {
  addTenderAttachments,
  listTenderAttachments,
} from "../actions/tender-attachments";

const mockPerm = vi.fn(async (..._a: any[]) => true as any);
const mockCreateMany = vi.fn(async (..._a: any[]) => ({ count: 1 }) as any);
const mockFindMany = vi.fn(async (..._a: any[]) => [] as any);
const mockTenderFindUnique = vi.fn(async (..._a: any[]) => ({ id: "t1" }) as any);

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tender: {
      findUnique: (...a: unknown[]) => mockTenderFindUnique(...a),
    },
    tenderAttachment: {
      createMany: (...a: unknown[]) => mockCreateMany(...a),
      findMany: (...a: unknown[]) => mockFindMany(...a),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("@/lib/authz", () => ({
  hasPermissionWithOverrides: (...args: unknown[]) => mockPerm(...args),
}));

vi.mock("../actions/wrapper", () => ({
  withAuth: vi.fn(),
  withPermission: vi.fn(),
  checkRateLimit: vi.fn().mockResolvedValue(undefined),
  audit: vi.fn().mockResolvedValue(undefined),
  sanitizeForAudit: vi.fn(async (v: any) => v),
}));

const USER = { id: "u1", email: "a@b.c", role: "ADMIN" } as any;

const toResult = async (fn: any) => {
  try {
    return { success: true, data: await fn(USER) } as any;
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : "Error",
    } as any;
  }
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(withAuth).mockImplementation(toResult);
  vi.mocked(withPermission).mockImplementation(
    async (_r: any, _a: any, fn: any) => toResult(fn)
  );
  mockPerm.mockResolvedValue(true);
  mockTenderFindUnique.mockResolvedValue({ id: "t1" });
});

describe("addTenderAttachments — DOCUMENT category", () => {
  const docRow = {
    path: "/uploads/tender-document/1700000000000_corrigendum.pdf",
    fileName: "corrigendum.pdf",
    fileSize: 2048,
    category: "DOCUMENT" as const,
    label: "Corrigendum 1",
  };

  it("persists category and label for document uploads", async () => {
    const res = await addTenderAttachments("t1", [docRow]);
    expect(res).toEqual({ success: true, data: { added: 1 } });
    expect(mockCreateMany).toHaveBeenCalledWith({
      data: [
        {
          tenderId: "t1",
          path: docRow.path,
          fileName: "corrigendum.pdf",
          fileSize: 2048,
          category: "DOCUMENT",
          label: "Corrigendum 1",
        },
      ],
    });
  });

  it("defaults missing category to ATTACHMENT_COPY and nulls blank labels", async () => {
    const res = await addTenderAttachments("t1", [
      {
        path: "/uploads/tender-attachment/1700000000001_a.pdf",
        fileName: "a.pdf",
        label: "   ",
      },
    ]);
    expect(res.success).toBe(true);
    expect(mockCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          category: "ATTACHMENT_COPY",
          label: null,
        }),
      ],
    });
  });

  it("trims labels and caps them at 120 characters", async () => {
    const res = await addTenderAttachments("t1", [
      { ...docRow, label: "  Technical Bid  " },
    ]);
    expect(res.success).toBe(true);
    expect(mockCreateMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ label: "Technical Bid" })],
    });

    const tooLong = await addTenderAttachments("t1", [
      { ...docRow, label: "x".repeat(121) },
    ]);
    expect(tooLong.success).toBe(false);
  });

  it("accepts a tender-document path only for DOCUMENT rows and vice versa", async () => {
    // document path + DOCUMENT category: ok
    expect(
      (await addTenderAttachments("t1", [docRow])).success
    ).toBe(true);

    // document path but attachment-copy category: rejected
    expect(
      (
        await addTenderAttachments("t1", [
          { ...docRow, category: "ATTACHMENT_COPY" as const },
        ])
      ).success
    ).toBe(false);

    // attachment path but DOCUMENT category: rejected
    expect(
      (
        await addTenderAttachments("t1", [
          {
            ...docRow,
            path: "/uploads/tender-attachment/1700000000001_a.pdf",
          },
        ])
      ).success
    ).toBe(false);
  });

  it("still rejects traversal, wrong module, and non-uploads paths", async () => {
    for (const path of [
      "/uploads/tender-document/../secret.pdf",
      "/uploads/evil-module/1_a.pdf",
      "/uploads/tender-document/sub/dir/a.pdf",
      "uploads/tender-document/1_a.pdf",
      "/private_uploads/x.pdf",
    ]) {
      const res = await addTenderAttachments("t1", [{ ...docRow, path }]);
      expect(res.success).toBe(false);
      expect(mockCreateMany).not.toHaveBeenCalled();
    }
  });
});

describe("listTenderAttachments — category separation", () => {
  it("filters by DOCUMENT category when asked", async () => {
    await listTenderAttachments("t1", "DOCUMENT");
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenderId: "t1", category: "DOCUMENT" },
      })
    );
  });

  it("filters by ATTACHMENT_COPY category when asked", async () => {
    await listTenderAttachments("t1", "ATTACHMENT_COPY");
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenderId: "t1", category: "ATTACHMENT_COPY" },
      })
    );
  });

  it("lists everything when no category is given", async () => {
    await listTenderAttachments("t1");
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenderId: "t1" } })
    );
  });
});

describe("uploadAttachmentCopies — document labels flow through", () => {
  it("carries each file's label into the link rows", async () => {
    const files = [
      { key: "k1", name: "a.pdf", size: 10, file: {} as File, label: " Corrigendum 1 " },
      { key: "k2", name: "b.pdf", size: 20, file: {} as File },
    ];
    const link = vi.fn(async () => ({ success: true }));
    const out = await uploadAttachmentCopies("t1", files, {
      upload: async (f) => ({
        path: `/uploads/tender-document/1_${f.name}`,
        filename: f.name,
      }),
      link,
    });
    expect(out.uploaded).toBe(2);
    expect(link).toHaveBeenCalledWith("t1", [
      expect.objectContaining({ fileName: "a.pdf", label: "Corrigendum 1" }),
      expect.objectContaining({ fileName: "b.pdf", label: null }),
    ]);
  });

  it("partial upload failures still name the failed files", async () => {
    const out = await uploadAttachmentCopies(
      "t1",
      [
        { key: "k1", name: "ok.pdf", size: 10, file: {} as File },
        { key: "k2", name: "down.pdf", size: 10, file: {} as File },
      ],
      {
        upload: async (f) => {
          if (f.name === "down.pdf") throw new Error("network down");
          return { path: `/uploads/tender-document/1_${f.name}` };
        },
        link: async () => ({ success: true }),
      }
    );
    expect(out.uploaded).toBe(1);
    expect(out.failed).toEqual([{ name: "down.pdf", error: "network down" }]);
  });
});
