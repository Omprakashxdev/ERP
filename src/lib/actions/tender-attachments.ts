"use server";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasPermissionWithOverrides } from "@/lib/authz";
import {
  withAuth,
  withPermission,
  checkRateLimit,
  audit,
  SessionUser,
  ActionResult,
} from "./wrapper";
import {
  ATTACHMENT_COPY_MAX_BYTES,
  TenderAttachmentItem,
} from "@/lib/tender-attachment-copy";

// Paths come straight from POST /api/upload:
// "/uploads/<module>/<timestamp>_<sanitized-name>". Each category maps to
// exactly one upload module, and the path is cross-checked against the
// row's category so a "DOCUMENT" row can never point at an
// ATTACHMENT_COPY file (or any other module's directory).
export const ATTACHMENT_CATEGORY = z.enum(["ATTACHMENT_COPY", "DOCUMENT"]);

const MODULE_BY_CATEGORY: Record<z.infer<typeof ATTACHMENT_CATEGORY>, string> = {
  ATTACHMENT_COPY: "tender-attachment",
  DOCUMENT: "tender-document",
};

const attachmentRowSchema = z
  .object({
    path: z
      .string()
      .max(500)
      .regex(
        /^\/uploads\/(tender-attachment|tender-document)\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/,
        "Invalid attachment path"
      )
      .refine((p) => !p.includes(".."), "Invalid attachment path"),
    fileName: z.string().trim().min(1).max(255),
    fileSize: z
      .number()
      .int()
      .min(0)
      .max(ATTACHMENT_COPY_MAX_BYTES)
      .nullish(),
    category: ATTACHMENT_CATEGORY.default("ATTACHMENT_COPY"),
    label: z.string().trim().max(120).nullish(),
  })
  .refine(
    (r) => r.path.startsWith("/uploads/" + MODULE_BY_CATEGORY[r.category] + "/"),
    { message: "Attachment path does not match its category" }
  );

const attachmentRowsSchema = z.array(attachmentRowSchema).min(1).max(20);

// Attachments can be added right after creating a tender ("create"
// permission) or while editing one ("update" permission) — accept either.
async function canWriteTenderAttachments(user: SessionUser) {
  return (
    (await hasPermissionWithOverrides(
      user.role,
      "tenders",
      "create",
      user.id
    )) ||
    (await hasPermissionWithOverrides(
      user.role,
      "tenders",
      "update",
      user.id
    ))
  );
}

export async function addTenderAttachments(
  tenderId: string,
  rows: {
    path: string;
    fileName: string;
    fileSize?: number | null;
    category?: "ATTACHMENT_COPY" | "DOCUMENT";
    label?: string | null;
  }[]
): Promise<ActionResult<{ added: number }>> {
  return withAuth(async (user) => {
    if (!(await canWriteTenderAttachments(user))) {
      throw new Error("Forbidden");
    }
    await checkRateLimit(user.id);
    const parsed = attachmentRowsSchema.parse(rows);

    const tender = await prisma.tender.findUnique({
      where: { id: tenderId },
      select: { id: true },
    });
    if (!tender) {
      throw new Error("Tender not found");
    }

    await prisma.tenderAttachment.createMany({
      data: parsed.map((r) => ({
        tenderId,
        path: r.path,
        fileName: r.fileName,
        fileSize: r.fileSize ?? null,
        category: r.category,
        label: r.label || null,
      })),
    });
    await audit(user.id, "create", "TenderAttachment", tenderId, {
      files: parsed.map((r) => r.fileName),
    });
    return { added: parsed.length };
  });
}

export async function removeTenderAttachment(
  attachmentId: string
): Promise<ActionResult<null>> {
  return withPermission("tenders", "update", async (user) => {
    const existing = await prisma.tenderAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!existing) {
      throw new Error("Attachment not found");
    }
    await prisma.tenderAttachment.delete({ where: { id: attachmentId } });
    await audit(user.id, "delete", "TenderAttachment", attachmentId, {
      tenderId: existing.tenderId,
      fileName: existing.fileName,
    });
    return null;
  });
}

export async function listTenderAttachments(
  tenderId: string,
  category?: "ATTACHMENT_COPY" | "DOCUMENT"
): Promise<ActionResult<{ attachments: TenderAttachmentItem[] }>> {
  return withPermission("tenders", "read", async () => {
    const parsedCategory = ATTACHMENT_CATEGORY.optional().parse(category);
    const attachments = await prisma.tenderAttachment.findMany({
      where: parsedCategory
        ? { tenderId, category: parsedCategory }
        : { tenderId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        path: true,
        fileName: true,
        fileSize: true,
        label: true,
        category: true,
      },
    });
    return { attachments };
  });
}
