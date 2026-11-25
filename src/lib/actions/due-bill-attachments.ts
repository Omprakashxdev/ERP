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
  DUE_BILL_ATTACHMENT_MODULE,
  DueBillAttachmentItem,
} from "@/lib/due-bill-attachments";
import { ATTACHMENT_COPY_MAX_BYTES } from "@/lib/tender-attachment-copy";

// Paths come straight from POST /api/upload:
// "/uploads/<module>/<timestamp>_<sanitized-name>". New certificate copies
// are pinned to the due-bill-attachment module directory so a row can never
// point at another module's file.
const attachmentRowSchema = z.object({
  path: z
    .string()
    .max(500)
    .regex(
      new RegExp(
        `^/uploads/${DUE_BILL_ATTACHMENT_MODULE}/[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$`
      ),
      "Invalid attachment path"
    )
    .refine((p) => !p.includes(".."), "Invalid attachment path"),
  fileName: z.string().trim().min(1).max(255),
  fileSize: z.number().int().min(0).max(ATTACHMENT_COPY_MAX_BYTES).nullish(),
  label: z.string().trim().max(120).nullish(),
});

const attachmentRowsSchema = z.array(attachmentRowSchema).min(1).max(20);

// Certificate copies can be added right after creating a bill ("create"
// permission) or while editing one ("update" permission) — accept either.
async function canWriteDueBillAttachments(user: SessionUser) {
  return (
    (await hasPermissionWithOverrides(
      user.role,
      "dueBills",
      "create",
      user.id
    )) ||
    (await hasPermissionWithOverrides(
      user.role,
      "dueBills",
      "update",
      user.id
    ))
  );
}

export async function addDueBillAttachments(
  dueBillId: string,
  rows: {
    path: string;
    fileName: string;
    fileSize?: number | null;
    label?: string | null;
  }[]
): Promise<ActionResult<{ added: number }>> {
  return withAuth(async (user) => {
    if (!(await canWriteDueBillAttachments(user))) {
      throw new Error("Forbidden");
    }
    await checkRateLimit(user.id);
    const parsed = attachmentRowsSchema.parse(rows);

    const bill = await prisma.dueBill.findUnique({
      where: { id: dueBillId },
      select: { id: true },
    });
    if (!bill) {
      throw new Error("Due bill not found");
    }

    await prisma.dueBillAttachment.createMany({
      data: parsed.map((r) => ({
        dueBillId,
        path: r.path,
        fileName: r.fileName,
        fileSize: r.fileSize ?? null,
        label: r.label || null,
      })),
    });
    await audit(user.id, "create", "DueBillAttachment", dueBillId, {
      files: parsed.map((r) => r.fileName),
    });
    return { added: parsed.length };
  });
}

export async function removeDueBillAttachment(
  attachmentId: string
): Promise<ActionResult<null>> {
  return withPermission("dueBills", "update", async (user) => {
    const existing = await prisma.dueBillAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!existing) {
      throw new Error("Attachment not found");
    }
    await prisma.dueBillAttachment.delete({ where: { id: attachmentId } });
    await audit(user.id, "delete", "DueBillAttachment", attachmentId, {
      dueBillId: existing.dueBillId,
      fileName: existing.fileName,
    });
    return null;
  });
}

export async function listDueBillAttachments(
  dueBillId: string
): Promise<ActionResult<{ attachments: DueBillAttachmentItem[] }>> {
  return withPermission("dueBills", "read", async () => {
    const attachments = await prisma.dueBillAttachment.findMany({
      where: { dueBillId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        path: true,
        fileName: true,
        fileSize: true,
        label: true,
      },
    });
    return { attachments };
  });
}
