import { z } from "zod";
import { cuid } from "./shared";
import { ACCESS_ROLES } from "@/lib/progress-edit-lock";

/* ─────────────────── Site-staff assignments (Brick 4) ────────────────── */

const userIdSchema = z.string().min(1).max(80);

// canUpdate implies canView — a user who may post progress must be able to
// read the site first.
// accessRole: PROJECT_MANAGER (no next-day lock) | SITE_ENGINEER (field
// edits, next-day lock) | CLIENT (always view-only — the actions force
// canUpdate=false regardless of the flags sent).
const scopeFields = z
  .object({
    canView: z.boolean(),
    canUpdate: z.boolean(),
    // Omitted on scope updates = keep the stored role.
    accessRole: z.enum(ACCESS_ROLES).optional(),
  })
  .refine((d) => !d.canUpdate || d.canView, {
    message: "Update permission requires view permission.",
    path: ["canUpdate"],
  });

export const siteAssignmentGrantSchema = z
  .object({
    siteId: cuid,
    userId: userIdSchema,
  })
  .and(scopeFields);

export const siteAssignmentScopeSchema = z
  .object({
    assignmentId: cuid,
  })
  .and(scopeFields);

export type SiteAssignmentGrantInput = z.input<
  typeof siteAssignmentGrantSchema
>;
export type SiteAssignmentScopeInput = z.input<
  typeof siteAssignmentScopeSchema
>;
