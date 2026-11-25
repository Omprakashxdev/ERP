import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  combineBillCertificateCopies,
  DUE_BILL_ATTACHMENT_MODULE,
} from "@/lib/due-bill-attachments";
import {
  queueAttachmentCopies,
  validateAttachmentCopy,
} from "@/lib/tender-attachment-copy";

const ROOT = path.resolve(__dirname, "..", "..", "..");
function readSrc(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const attachment = (
  id: string,
  p: string,
  name = "scan.pdf",
  size: number | null = 1024,
  label: string | null = null
) => ({ id, path: p, fileName: name, fileSize: size, label });

describe("combineBillCertificateCopies — legacy + multi-file unification", () => {
  it("returns an empty list when no files exist", () => {
    expect(combineBillCertificateCopies(null, [])).toEqual([]);
    expect(combineBillCertificateCopies(undefined, null)).toEqual([]);
    expect(combineBillCertificateCopies("  ", [])).toEqual([]);
  });

  it("returns the legacy billCopyPath alone, with a display basename", () => {
    const items = combineBillCertificateCopies(
      "/uploads/due-bills/1700000000_Certificate.pdf",
      []
    );
    expect(items).toHaveLength(1);
    expect(items[0].source).toBe("legacy");
    expect(items[0].fileName).toBe("Certificate.pdf");
    expect(items[0].attachmentId).toBeUndefined();
  });

  it("returns attachment rows alone (multi-file)", () => {
    const items = combineBillCertificateCopies(null, [
      attachment("a1", "/uploads/due-bill-attachment/1_a.pdf"),
      attachment("a2", "/uploads/due-bill-attachment/2_b.pdf"),
    ]);
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.source)).toEqual(["attachment", "attachment"]);
    expect(items[0].attachmentId).toBe("a1");
  });

  it("combines legacy + attachments, legacy first, without path duplicates", () => {
    const items = combineBillCertificateCopies("/uploads/due-bills/old.pdf", [
      attachment("a1", "/uploads/due-bill-attachment/1_a.pdf"),
      attachment("a2", "/uploads/due-bill-attachment/2_b.pdf"),
    ]);
    expect(items).toHaveLength(3);
    expect(items[0].source).toBe("legacy");

    // If a legacy path was ever migrated into an attachment row, it appears once
    const deduped = combineBillCertificateCopies("/uploads/due-bills/old.pdf", [
      attachment("a9", "/uploads/due-bills/old.pdf"),
    ]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].source).toBe("attachment");
  });

  it("prefers attachment label over fileName for display", () => {
    const items = combineBillCertificateCopies(null, [
      attachment("a1", "/uploads/due-bill-attachment/1_x.pdf", "x.pdf", 10, "Signed copy"),
    ]);
    expect(items[0].fileName).toBe("Signed copy");
  });
});

describe("certificate copy validation & queue (reused tender helpers)", () => {
  it("rejects empty, oversized, and unsupported files", () => {
    expect(validateAttachmentCopy("a.pdf", 0)).toMatch(/empty/);
    expect(validateAttachmentCopy("a.pdf", 11 * 1024 * 1024)).toMatch(/10 MB/);
    expect(validateAttachmentCopy("a.exe", 100)).toMatch(/not a supported/);
    expect(validateAttachmentCopy("a.pdf", 100)).toBeNull();
  });

  it("queues multiple files and dedupes repeat picks", () => {
    const queue = queueAttachmentCopies([], [
      { name: "a.pdf", size: 10 },
      { name: "b.pdf", size: 20 },
    ]);
    expect(queue.accepted).toHaveLength(2);

    const again = queueAttachmentCopies(queue.accepted, [
      { name: "a.pdf", size: 10 },
      { name: "c.pdf", size: 30 },
    ]);
    expect(again.accepted.map((f) => f.name)).toEqual(["c.pdf"]);
    expect(again.rejected[0].reason).toBe("already queued");
  });
});

describe('safe path constraints & "use server" guardrail', () => {
  it("upload module is a valid slug under the public uploads root", () => {
    expect(DUE_BILL_ATTACHMENT_MODULE).toBe("due-bill-attachment");
    expect(DUE_BILL_ATTACHMENT_MODULE).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
  });

  it("actions file exports only async functions (no non-async exports)", () => {
    const src = readSrc("src/lib/actions/due-bill-attachments.ts");
    const exports_ = src.match(/^export\s+[^\n]+/gm) ?? [];
    expect(exports_.length).toBeGreaterThan(0);
    for (const e of exports_) {
      expect(e).toMatch(/^export async function/);
    }
  });

  it("serve route enforces dueBills read + bill/attachment linkage + containment", () => {
    const src = readSrc("src/app/api/due-bill-documents/route.ts");
    expect(src).toContain('"dueBills"');
    expect(src).toContain("billCopyPath");
    expect(src).toContain("attachments: { some: { path: storedPath } }");
    expect(src).toContain('storedPath.startsWith("/uploads/")');
    expect(src).toContain("startsWith(path.resolve(UPLOADS_DIR) + path.sep)");
  });
});

describe("UI rename & multi-file wiring", () => {
  it('form uses "Bill Certificate Copy" with multi-select + Add More', () => {
    const src = readSrc("src/app/dashboard/due-bills/due-bill-form.tsx");
    expect(src).toContain("Bill Certificate Copy");
    expect(src).toContain("+ Add More");
    expect(src).toContain("multiple");
    expect(src).not.toContain("Bill copy / document");
    expect(src).not.toContain('label="Bill copy');
  });

  it("schema keeps legacy billCopyPath and adds DueBillAttachment (non-destructive)", () => {
    const schema = readSrc("prisma/schema.prisma");
    expect(schema).toContain("billCopyPath");
    expect(schema).toContain("model DueBillAttachment");
    expect(schema).toContain("attachments DueBillAttachment[]");
  });

  it("table shows a Bill Cert. Copy column wired to the unification helper", () => {
    const src = readSrc("src/app/dashboard/due-bills/due-bills-table.tsx");
    expect(src).toContain('key: "billCert"');
    expect(src).toContain("Bill Cert. Copy");
    expect(src).toContain("combineBillCertificateCopies");
  });
});
