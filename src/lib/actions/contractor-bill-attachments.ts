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
  CONTRACTOR_BILL_ATTACHMENT_MODULE,
  ContractorBillAttachmentItem,
} from "@/lib/contractor-bill-attachments";
import { ATTACHMENT_COPY_MAX_BYTES } from "@/lib/tender-attachment-copy";

// Paths come straight from POST /api/upload:
// "/uploads/<module>/<timestamp>_<sanitized-name>". New certificate copies
// are pinned to the contractor-bill-attachment module directory so a row can never
// point at another module's file.
const attachmentRowSchema = z.object({
  path: z
    .string()
    .max(500)
    .regex(
      new RegExp(
        `^/uploads/${CONTRACTOR_BILL_ATTACHMENT_MODULE}/[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$`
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
async function canWriteContractorBillAttachments(user: SessionUser) {
  return (
    (await hasPermissionWithOverrides(
      user.role,
      "contractorBills",
      "create",
      user.id
    )) ||
    (await hasPermissionWithOverrides(
      user.role,
      "contractorBills",
      "update",
      user.id
    ))
  );
}

export async function addContractorBillAttachments(
  contractorBillId: string,
  rows: {
    path: string;
    fileName: string;
    fileSize?: number | null;
    label?: string | null;
  }[]
): Promise<ActionResult<{ added: number }>> {
  return withAuth(async (user) => {
    if (!(await canWriteContractorBillAttachments(user))) {
      throw new Error("Forbidden");
    }
    await checkRateLimit(user.id);
    const parsed = attachmentRowsSchema.parse(rows);

    const bill = await prisma.contractorBill.findUnique({
      where: { id: contractorBillId },
      select: { id: true },
    });
    if (!bill) {
      throw new Error("Consultancy bill not found");
    }

    await prisma.contractorBillAttachment.createMany({
      data: parsed.map((r) => ({
        contractorBillId,
        path: r.path,
        fileName: r.fileName,
        fileSize: r.fileSize ?? null,
        label: r.label || null,
      })),
    });
    await audit(user.id, "create", "ContractorBillAttachment", contractorBillId, {
      files: parsed.map((r) => r.fileName),
    });
    return { added: parsed.length };
  });
}

export async function removeContractorBillAttachment(
  attachmentId: string
): Promise<ActionResult<null>> {
  return withPermission("contractorBills", "update", async (user) => {
    const existing = await prisma.contractorBillAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!existing) {
      throw new Error("Attachment not found");
    }
    await prisma.contractorBillAttachment.delete({ where: { id: attachmentId } });
    await audit(user.id, "delete", "ContractorBillAttachment", attachmentId, {
      contractorBillId: existing.contractorBillId,
      fileName: existing.fileName,
    });
    return null;
  });
}

export async function listContractorBillAttachments(
  contractorBillId: string
): Promise<ActionResult<{ attachments: ContractorBillAttachmentItem[] }>> {
  return withPermission("contractorBills", "read", async () => {
    const attachments = await prisma.contractorBillAttachment.findMany({
      where: { contractorBillId },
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
