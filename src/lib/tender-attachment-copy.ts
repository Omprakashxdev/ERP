/**
 * "Attachment Copy" multi-file support for the New/Edit Tender form.
 *
 * Bytes go through the shared POST /api/upload endpoint (module
 * "tender-attachment"), which writes under the persistent
 * public/uploads/ root — never inside .next/. Persisted rows are
 * TenderAttachment records linked to the tender and served back through
 * the permission-checked /api/tender-documents route.
 */

export const ATTACHMENT_COPY_MODULE = "tender-attachment";

/** Upload module for Documents-tab "Additional Documents" files. */
export const TENDER_DOCUMENT_MODULE = "tender-document";

/** Same limit enforced server-side by /api/upload. */
export const ATTACHMENT_COPY_MAX_BYTES = 10 * 1024 * 1024;

/** Same extension whitelist enforced server-side by /api/upload. */
export const ATTACHMENT_COPY_EXTENSIONS = [
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
] as const;

export const ATTACHMENT_COPY_ACCEPT = ATTACHMENT_COPY_EXTENSIONS.join(",");

/** A file picked in the form but not yet uploaded. */
export interface QueuedAttachmentCopy {
  key: string;
  name: string;
  size: number;
  file: File;
  /** Optional display label (Additional Documents only). */
  label?: string;
}

/** A persisted TenderAttachment row as handed to the client. */
export interface TenderAttachmentItem {
  id: string;
  path: string;
  fileName: string;
  fileSize: number | null;
  label: string | null;
  category: string;
}

let queueCounter = 0;

/** Wraps a picked File with a stable queue key. */
export function toQueuedAttachment(file: File): QueuedAttachmentCopy {
  return {
    key: `${Date.now().toString(36)}-${queueCounter++}`,
    name: file.name,
    size: file.size,
    file,
  };
}

/**
 * Client-side mirror of the /api/upload checks so invalid picks are
 * rejected immediately. Returns an error message, or null when valid.
 */
export function validateAttachmentCopy(
  name: string,
  size: number
): string | null {
  if (size <= 0) return `\"${name}\" is empty.`;
  if (size > ATTACHMENT_COPY_MAX_BYTES)
    return `\"${name}\" exceeds the 10 MB limit.`;
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
  if (!(ATTACHMENT_COPY_EXTENSIONS as readonly string[]).includes(ext))
    return `\"${name}\" is not a supported file type.`;
  return null;
}

const dedupeKey = (f: { name: string; size: number }) =>
  `${f.name}::${f.size}`;

/**
 * Validates a new batch of picks against the existing queue and returns
 * the accepted files (to append) plus per-file rejection reasons.
 * Previously queued files are never dropped, and a file already queued
 * (same name + size) is reported instead of duplicated — so repeated
 * clicks on "Add Attachment Copy" keep appending.
 */
export function queueAttachmentCopies<T extends { name: string; size: number }>(
  queue: { name: string; size: number }[],
  incoming: T[]
): { accepted: T[]; rejected: { name: string; reason: string }[] } {
  const seen = new Set(queue.map(dedupeKey));
  const accepted: T[] = [];
  const rejected: { name: string; reason: string }[] = [];
  for (const f of incoming) {
    const reason = validateAttachmentCopy(f.name, f.size);
    if (reason) {
      rejected.push({ name: f.name, reason });
      continue;
    }
    const key = dedupeKey(f);
    if (seen.has(key)) {
      rejected.push({ name: f.name, reason: "already queued" });
      continue;
    }
    seen.add(key);
    accepted.push(f);
  }
  return { accepted, rejected };
}

export interface AttachmentCopyUploadOutcome {
  uploaded: number;
  failed: { name: string; error: string }[];
}

/**
 * Post-save orchestration: uploads every queued file, then links all
 * stored paths to the tender in one call. A failure for one file never
 * blocks the others; if linking fails, every uploaded-but-unlinked file
 * is reported by name. The caller has already saved the tender — this
 * helper never rolls it back.
 */
export async function uploadAttachmentCopies<
  T extends { name: string; size: number; label?: string }
>(
  tenderId: string,
  files: T[],
  deps: {
    upload: (file: T) => Promise<{ path: string; filename?: string }>;
    link: (
      tenderId: string,
      rows: {
        path: string;
        fileName: string;
        fileSize: number | null;
        label: string | null;
      }[]
    ) => Promise<{ success: boolean; error?: string }>;
  }
): Promise<AttachmentCopyUploadOutcome> {
  const uploadedRows: {
    path: string;
    fileName: string;
    fileSize: number | null;
    label: string | null;
  }[] = [];
  const failed: { name: string; error: string }[] = [];

  for (const f of files) {
    try {
      const res = await deps.upload(f);
      uploadedRows.push({
        path: res.path,
        fileName: res.filename ?? f.name,
        fileSize: f.size ?? null,
        label: f.label?.trim() || null,
      });
    } catch (err) {
      failed.push({
        name: f.name,
        error: err instanceof Error ? err.message : "Upload failed",
      });
    }
  }

  if (uploadedRows.length > 0) {
    try {
      const res = await deps.link(tenderId, uploadedRows);
      if (!res.success) {
        return {
          uploaded: 0,
          failed: failed.concat(
            uploadedRows.map((r) => ({
              name: r.fileName,
              error: res.error ?? "Could not save attachment",
            }))
          ),
        };
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save attachment";
      return {
        uploaded: 0,
        failed: failed.concat(
          uploadedRows.map((r) => ({ name: r.fileName, error: message }))
        ),
      };
    }
  }

  return { uploaded: uploadedRows.length, failed };
}
