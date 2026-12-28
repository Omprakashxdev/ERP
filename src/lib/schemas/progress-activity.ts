import { z } from "zod";
import { ProgressActivityStatus } from "@prisma/client";
import { cleanedString, cuid } from "./shared";

/* ─────────────────────────── Templates ─────────────────────────── */

export const progressTemplateCreateSchema = z.object({
  name: cleanedString(120),
  description: cleanedString(500).optional().nullable(),
});

export const progressTemplateUpdateSchema = progressTemplateCreateSchema
  .partial()
  .extend({ id: cuid });

const displayOrderSchema = z
  .union([z.number(), z.string()])
  .transform((value) => (value === "" ? 0 : Number(value)))
  .pipe(z.number().int("Display order must be a whole number").min(0).max(9999))
  .default(0);

/* ─────────────────────── BOQ (FLOW.xlsx Sheet2) ──────────────────── */

export const BOQ_UNITS = ["SQM", "CUM", "RMT", "LIT", "NOS", "KG", "MT"] as const;
export type BoqUnit = (typeof BOQ_UNITS)[number];
export const boqUnitSchema = z.enum(BOQ_UNITS);

/** Form quantity — "" / null → null, otherwise a bounded positive number. */
const quantitySchema = z
  .union([z.number(), z.string(), z.null()])
  .transform((v) => (v === "" || v === null ? null : Number(v)))
  .pipe(z.number().min(0).max(999999999).nullable());

/** Date input — "" / null → null, otherwise a real Date. */
const nullableDateSchema = z
  .union([z.string(), z.date(), z.null()])
  .transform((v) => (v === "" || v === null ? null : new Date(v)))
  .pipe(
    z
      .date()
      .nullable()
      .refine(
        (d) => d === null || !Number.isNaN(d.getTime()),
        "Invalid date"
      )
  );

/* ───────────────────────── Template items ──────────────────────── */

export const progressTemplateItemCreateSchema = z.object({
  templateId: cuid,
  activityName: cleanedString(120),
  description: cleanedString(300).optional().nullable(),
  displayOrder: displayOrderSchema,
  // Optional default QA checkpoint titles seeded onto room activities.
  defaultCheckItems: z.array(cleanedString(160)).max(40).optional().nullable(),
});

export const progressTemplateItemUpdateSchema =
  progressTemplateItemCreateSchema
    .omit({ templateId: true })
    .partial()
    .extend({ id: cuid });

/* ─────────────────────── Checklist assignment ──────────────────── */

export const progressChecklistAssignSchema = z.object({
  roomId: cuid,
  templateId: cuid,
});

/* ─────────────── Inline room checklist builder (FLOW.xlsx) ────────── */

export const progressChecklistItemInputSchema = z.object({
  name: cleanedString(120),
  quantity: quantitySchema.optional(),
  unit: boqUnitSchema.optional().nullable(),
  checkItems: z.array(cleanedString(160)).max(40).default([]),
});

export const progressInlineChecklistCreateSchema = z.object({
  roomId: cuid,
  items: z.array(progressChecklistItemInputSchema).min(1).max(80),
  saveAsTemplate: z.boolean().default(false),
  templateName: cleanedString(120).optional().nullable(),
});

export const progressRoomWorkItemCreateSchema = z.object({
  roomId: cuid,
  name: cleanedString(120),
  quantity: quantitySchema.optional(),
  unit: boqUnitSchema.optional().nullable(),
  checkItems: z.array(cleanedString(160)).max(40).default([]),
});

/** Planned BOQ + schedule edits — only provided fields are written. */
export const progressRoomActivityPlanUpdateSchema = z.object({
  activityId: cuid,
  quantity: quantitySchema.optional(),
  unit: boqUnitSchema.nullable().optional(),
  startDate: nullableDateSchema.optional(),
  endDate: nullableDateSchema.optional(),
});

/* ─────────────────────── QA check items ────────────────────────── */

export const progressCheckItemCreateSchema = z.object({
  activityId: cuid,
  title: cleanedString(160),
});

export const progressCheckItemUpdateSchema = z.object({
  id: cuid,
  title: cleanedString(160).optional(),
  remarks: cleanedString(300).optional().nullable(),
});

/** Site-style tick/untick of a QA checkpoint — same contract as the
 * mobile PATCH (parent auto-start / auto-complete / auto-revert). */
export const progressCheckItemToggleSchema = z.object({
  activityId: cuid,
  checkItemId: cuid,
  isChecked: z.boolean(),
  remarks: cleanedString(300).optional().nullable(),
});

/* ─────────────────── Copy checklist to sibling rooms ─────────────── */

export const progressCopyChecklistSchema = z.object({
  sourceRoomId: cuid,
  targetRoomIds: z.array(cuid).min(1).max(200),
  // Explicit confirmation required to replace rooms that already have
  // recorded progress — without it they are skipped, never overwritten.
  overwrite: z.boolean().default(false),
});

/* ─────────────────────── Status transitions ────────────────────── */

export const progressActivityTransitionSchema = z.object({
  roomActivityId: cuid,
  status: z.nativeEnum(ProgressActivityStatus),
  // Optimistic concurrency token — caller must supply the revision they
  // last observed; the server rejects the write if it has moved on.
  expectedRevision: z.number().int().min(0),
  // Idempotency key — replays of the same eventId return success without
  // double-applying the transition.
  eventId: z.string().min(8).max(80),
  notes: cleanedString(500).optional().nullable(),
});

export type ProgressTemplateCreateInput = z.input<
  typeof progressTemplateCreateSchema
>;
export type ProgressTemplateUpdateInput = z.input<
  typeof progressTemplateUpdateSchema
>;
export type ProgressTemplateItemCreateInput = z.input<
  typeof progressTemplateItemCreateSchema
>;
export type ProgressTemplateItemUpdateInput = z.input<
  typeof progressTemplateItemUpdateSchema
>;
export type ProgressChecklistAssignInput = z.input<
  typeof progressChecklistAssignSchema
>;
export type ProgressActivityTransitionInput = z.input<
  typeof progressActivityTransitionSchema
>;
export type ProgressInlineChecklistCreateInput = z.input<
  typeof progressInlineChecklistCreateSchema
>;
export type ProgressRoomWorkItemCreateInput = z.input<
  typeof progressRoomWorkItemCreateSchema
>;
export type ProgressRoomActivityPlanUpdateInput = z.input<
  typeof progressRoomActivityPlanUpdateSchema
>;
export type ProgressCheckItemCreateInput = z.input<
  typeof progressCheckItemCreateSchema
>;
export type ProgressCheckItemUpdateInput = z.input<
  typeof progressCheckItemUpdateSchema
>;
export type ProgressCheckItemToggleInput = z.input<
  typeof progressCheckItemToggleSchema
>;
export type ProgressCopyChecklistInput = z.input<
  typeof progressCopyChecklistSchema
>;
