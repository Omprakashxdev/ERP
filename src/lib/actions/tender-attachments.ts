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

// Paths come straight from POST /api/upload with module
// "tender-attachment": "/uploads/<module>/<timestamp>_<sanitized-name>".
// The strict shape keeps this action from ever being used to attach
// arbitrary server paths to a tender.
const attachmentRowSchema = z.object({
  path: z
    .string()
    .max(500)
    .regex(
      /^\/uploads\/tender-attachment\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/,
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
});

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
  rows: { path: string; fileName: string; fileSize?: number | null }[]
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
  tenderId: string
): Promise<ActionResult<{ attachments: TenderAttachmentItem[] }>> {
  return withPermission("tenders", "read", async () => {
    const attachments = await prisma.tenderAttachment.findMany({
      where: { tenderId },
      orderBy: { createdAt: "asc" },
      select: { id: true, path: true, fileName: true, fileSize: true },
    });
    return { attachments };
  });
}
