/**
 * Bill Certificate Copy — Agency Bills (due-bills) attachment helpers.
 *
 * Plain (non-"use server") module: shared constants, item types, and the
 * legacy + multi-attachment unification helper for display. Files are
 * uploaded through POST /api/upload under the "contractor-bill-attachment" module
 * (persistent public/uploads/ root — never inside .next/). Persisted rows
 * are ContractorBillAttachment records linked to the bill and served back through
 * the permission-checked /api/contractor-bill-documents route.
 */

import { ATTACHMENT_COPY_EXTENSIONS } from "@/lib/tender-attachment-copy";

/** Upload module for Bill Certificate Copy files. */
export const CONTRACTOR_BILL_ATTACHMENT_MODULE = "contractor-bill-attachment";

/** Same extension whitelist enforced server-side by /api/upload. */
export const CONTRACTOR_BILL_ATTACHMENT_ACCEPT = ATTACHMENT_COPY_EXTENSIONS.join(",");

/** A persisted ContractorBillAttachment row as handed to the client. */
export interface ContractorBillAttachmentItem {
  id: string;
  path: string;
  fileName: string;
  fileSize: number | null;
  label: string | null;
}

/** A Bill Certificate Copy as shown in the UI — either the legacy
 *  single-file billCopyPath or a saved ContractorBillAttachment row. */
export interface ConsultancyBillCertificateCopyItem {
  /** Stable key for React lists: attachment id, or "legacy:" + path. */
  key: string;
  path: string;
  fileName: string;
  fileSize: number | null;
  source: "legacy" | "attachment";
  /** Set only when source === "attachment". */
  attachmentId?: string;
}

function legacyDisplayName(storedPath: string): string {
  const base = decodeURIComponent(storedPath.split(/[\\/]/).pop() ?? storedPath);
  return base.replace(/^\d{9,}_/, "");
}

/**
 * Unifies the legacy single-file `billCopyPath` column with saved
 * `ContractorBillAttachment` rows into one display list — the legacy file first,
 * then attachments in upload order. If a migration ever copies the legacy
 * path into an attachment row, the duplicate path is emitted only once
 * (the attachment row wins so remove/actions keep working).
 */
export function combineConsultancyBillCertificateCopies(
  billCopyPath: string | null | undefined,
  attachments: Pick<
    ContractorBillAttachmentItem,
    "id" | "path" | "fileName" | "fileSize" | "label"
  >[] | null | undefined
): ConsultancyBillCertificateCopyItem[] {
  const items: ConsultancyBillCertificateCopyItem[] = [];
  const legacyPath = billCopyPath?.trim() || null;
  const rows = attachments ?? [];
  const legacyCovered = legacyPath !== null && rows.some((a) => a.path === legacyPath);

  if (legacyPath && !legacyCovered) {
    items.push({
      key: `legacy:${legacyPath}`,
      path: legacyPath,
      fileName: legacyDisplayName(legacyPath),
      fileSize: null,
      source: "legacy",
    });
  }

  for (const a of rows) {
    items.push({
      key: a.id,
      path: a.path,
      fileName: a.label?.trim() || a.fileName,
      fileSize: a.fileSize ?? null,
      source: "attachment",
      attachmentId: a.id,
    });
  }

  return items;
}
