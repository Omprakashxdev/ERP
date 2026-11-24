import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma as prismaMock } from "@/lib/prisma";
import { withAuth, withPermission } from "../actions/wrapper";
import {
  ATTACHMENT_COPY_MAX_BYTES,
  queueAttachmentCopies,
  toQueuedAttachment,
  uploadAttachmentCopies,
  validateAttachmentCopy,
} from "../tender-attachment-copy";
import {
  addTenderAttachments,
  listTenderAttachments,
  removeTenderAttachment,
} from "../actions/tender-attachments";

const mockPerm = vi.fn(async (..._a: any[]) => true as any);
const mockCreateMany = vi.fn(async (..._a: any[]) => ({ count: 1 }) as any);
const mockFindMany = vi.fn(async (..._a: any[]) => [] as any);
const mockFindUnique = vi.fn(async (..._a: any[]) => null as any);
const mockDelete = vi.fn(async (..._a: any[]) => ({}) as any);
const mockTenderFindUnique = vi.fn(async (..._a: any[]) => ({ id: "t1" }) as any);

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tender: {
      findUnique: (...a: unknown[]) => mockTenderFindUnique(...a),
    },
    tenderAttachment: {
      createMany: (...a: unknown[]) => mockCreateMany(...a),
      findMany: (...a: unknown[]) => mockFindMany(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      delete: (...a: unknown[]) => mockDelete(...a),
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

function mockSession() {
  vi.mocked(withAuth).mockImplementation(toResult);
  vi.mocked(withPermission).mockImplementation(
    async (_r: any, _a: any, fn: any) => toResult(fn)
  );
}

const file = (name: string, size = 1024) => ({ name, size }) as File;
const queued = (name: string, size = 1024) =>
  ({ key: `k-${name}`, name, size, file: file(name, size) });

describe("validateAttachmentCopy", () => {
  it("accepts every whitelisted extension within 10 MB", () => {
    for (const ext of [".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx", ".xls", ".xlsx"]) {
      expect(validateAttachmentCopy(`scan${ext}`, 5 * 1024 * 1024)).toBeNull();
    }
  });

  it("rejects disallowed extensions and missing extension", () => {
    expect(validateAttachmentCopy("evil.exe", 100)).toMatch(/not a supported/);
    expect(validateAttachmentCopy("vector.svg", 100)).toMatch(/not a supported/);
    expect(validateAttachmentCopy("noext", 100)).toMatch(/not a supported/);
  });

  it("rejects oversized and empty files", () => {
    expect(
      validateAttachmentCopy("big.pdf", ATTACHMENT_COPY_MAX_BYTES + 1)
    ).toMatch(/10 MB/);
    expect(validateAttachmentCopy("empty.pdf", 0)).toMatch(/empty/);
  });
});

describe("queueAttachmentCopies", () => {
  it("appends successive batches without overwriting earlier picks", () => {
    let queue: { name: string; size: number }[] = [];
    const first = queueAttachmentCopies(queue, [file("a.pdf"), file("b.pdf")]);
    queue = [...queue, ...first.accepted];
    const second = queueAttachmentCopies(queue, [file("c.pdf")]);
    queue = [...queue, ...second.accepted];
    expect(first.accepted).toHaveLength(2);
    expect(second.accepted).toHaveLength(1);
    expect(queue.map((f) => f.name)).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
  });

  it("rejects an already-queued file (same name and size)", () => {
    const queue = [queued("dup.pdf", 500)];
    const { accepted, rejected } = queueAttachmentCopies(queue, [
      file("dup.pdf", 500),
    ]);
    expect(accepted).toHaveLength(0);
    expect(rejected[0].reason).toBe("already queued");
  });

  it("keeps valid picks while reporting invalid ones", () => {
    const { accepted, rejected } = queueAttachmentCopies([], [
      file("good.pdf"),
      file("bad.exe"),
      file("huge.pdf", ATTACHMENT_COPY_MAX_BYTES + 1),
    ]);
    expect(accepted.map((f) => f.name)).toEqual(["good.pdf"]);
    expect(rejected.map((f) => f.name)).toEqual(["bad.exe", "huge.pdf"]);
  });

  it("toQueuedAttachment gives each pick a unique removable key", () => {
    const a = toQueuedAttachment(file("x.pdf"));
    const b = toQueuedAttachment(file("x.pdf"));
    expect(a.key).not.toBe(b.key);
  });
});

describe("uploadAttachmentCopies orchestration", () => {
  const okUpload = vi.fn(async (f: { name: string }) => ({
    path: `/uploads/tender-attachment/1_${f.name}`,
    filename: f.name,
  }));
  const okLink = vi.fn(async () => ({ success: true }));

  it("uploads every queued file and links them to the new tender id", async () => {
    const files = [queued("a.pdf"), queued("b.pdf"), queued("c.pdf")];
    const out = await uploadAttachmentCopies("t-new", files, {
      upload: okUpload,
      link: okLink,
    });
    expect(out).toEqual({ uploaded: 3, failed: [] });
    expect(okLink).toHaveBeenCalledWith(
      "t-new",
      expect.arrayContaining([
        expect.objectContaining({ fileName: "a.pdf" }),
        expect.objectContaining({ fileName: "b.pdf" }),
        expect.objectContaining({ fileName: "c.pdf" }),
      ])
    );
  });

  it("reports partial upload failures by name and still links the rest", async () => {
    const upload = vi.fn(async (f: { name: string }) => {
      if (f.name === "bad.pdf") throw new Error("network down");
      return { path: `/uploads/tender-attachment/1_${f.name}`, filename: f.name };
    });
    const link = vi.fn(async () => ({ success: true }));
    const out = await uploadAttachmentCopies("t1", [queued("ok.pdf"), queued("bad.pdf")], {
      upload,
      link,
    });
    expect(out.uploaded).toBe(1);
    expect(out.failed).toEqual([{ name: "bad.pdf", error: "network down" }]);
    expect(link).toHaveBeenCalledWith(
      "t1",
      [expect.objectContaining({ fileName: "ok.pdf" })]
    );
  });

  it("reports all files when linking fails — the tender stays saved", async () => {
    const link = vi.fn(async () => ({
      success: false,
      error: "permission denied",
    }));
    const out = await uploadAttachmentCopies("t1", [queued("a.pdf"), queued("b.pdf")], {
      upload: okUpload,
      link,
    });
    expect(out.uploaded).toBe(0);
    expect(out.failed).toEqual([
      { name: "a.pdf", error: "permission denied" },
      { name: "b.pdf", error: "permission denied" },
    ]);
  });
});

describe("addTenderAttachments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession();
    mockPerm.mockResolvedValue(true);
    mockTenderFindUnique.mockResolvedValue({ id: "t1" });
  });

  const row = {
    path: "/uploads/tender-attachment/1700000000000_a.pdf",
    fileName: "a.pdf",
    fileSize: 1024,
  };

  it("persists rows linked to the tender", async () => {
    const res = await addTenderAttachments("t1", [row]);
    expect(res).toEqual({ success: true, data: { added: 1 } });
    expect(mockCreateMany).toHaveBeenCalledWith({
      data: [
        {
          tenderId: "t1",
          path: row.path,
          fileName: "a.pdf",
          fileSize: 1024,
          category: "ATTACHMENT_COPY",
          label: null,
        },
      ],
    });
  });

  it("allows a user holding only the tenders create permission", async () => {
    mockPerm.mockImplementation(
      async (_r: any, _m: any, action: string) => action === "create"
    );
    const res = await addTenderAttachments("t1", [row]);
    expect(res.success).toBe(true);
  });

  it("rejects callers with neither create nor update permission", async () => {
    mockPerm.mockResolvedValue(false);
    const res = await addTenderAttachments("t1", [row]);
    expect(res.success).toBe(false);
    expect(res.error).toBe("Forbidden");
    expect(mockCreateMany).not.toHaveBeenCalled();
  });

  it("rejects paths outside the tender-attachment upload module", async () => {
    for (const path of [
      "/uploads/evil-module/1_a.pdf",
      "/uploads/tender-attachment/../secret.pdf",
      "/etc/passwd",
      "uploads/tender-attachment/1_a.pdf",
      "/uploads/tender-attachment/sub/dir/a.pdf",
    ]) {
      const res = await addTenderAttachments("t1", [{ ...row, path }]);
      expect(res.success).toBe(false);
      expect(mockCreateMany).not.toHaveBeenCalled();
    }
  });

  it("rejects an empty batch and unknown tenders", async () => {
    expect((await addTenderAttachments("t1", [])).success).toBe(false);
    mockTenderFindUnique.mockResolvedValue(null);
    const res = await addTenderAttachments("missing", [row]);
    expect(res).toEqual({ success: false, error: "Tender not found" });
  });
});

describe("listTenderAttachments / removeTenderAttachment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession();
  });

  it("lists attachments for the tender", async () => {
    mockFindMany.mockResolvedValue([
      { id: "a1", path: "/uploads/tender-attachment/1_a.pdf", fileName: "a.pdf", fileSize: 10 },
    ]);
    const res = await listTenderAttachments("t1");
    expect(res.success).toBe(true);
    expect(res.data?.attachments).toHaveLength(1);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenderId: "t1" } })
    );
  });

  it("deletes an existing attachment", async () => {
    mockFindUnique.mockResolvedValue({ id: "a1", tenderId: "t1", fileName: "a.pdf" });
    const res = await removeTenderAttachment("a1");
    expect(res.success).toBe(true);
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "a1" } });
  });

  it("errors when the attachment does not exist", async () => {
    mockFindUnique.mockResolvedValue(null);
    const res = await removeTenderAttachment("nope");
    expect(res).toEqual({ success: false, error: "Attachment not found" });
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
