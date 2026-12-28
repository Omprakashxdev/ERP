import { NextRequest } from "next/server";
import { z } from "zod";
import {
  apiError,
  apiOk,
  parseJson,
  requireMobileUser,
  requireSiteScope,
  siteIdOf,
} from "@/lib/mobile/api";
import { mobileCheckItemUpdateSchema } from "@/lib/schemas/mobile";
import { logAuditEvent } from "@/lib/audit";
import { mobileLockActor } from "@/lib/progress-access";
import {
  applyCheckItemToggle,
} from "@/lib/progress-subchecklist-flow";
import { ProgressTransitionError } from "@/lib/progress-transition";

const paramsSchema = z.object({
  activityId: z.string().min(1),
  checkItemId: z.string().min(1),
});

/**
 * PATCH /api/mobile/v1/activities/:activityId/check-items/:checkItemId
 * { isChecked, remarks? }
 *
 * Site-engineer QA checkpoint toggle (FLOW.xlsx rule). All validation —
 * ancestor-active chain, IST next-day edit lock, Client View-Only — plus
 * the derived parent transition (auto-start / auto-100%-complete /
 * auto-revert) run inside one transaction in progress-subchecklist-flow.
 * The response carries the updated parent activity so the app can flip
 * room/flat/floor/wing badges without another round-trip.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ activityId: string; checkItemId: string }> }
) {
  const auth = await requireMobileUser(req);
  if (!auth.ok) return auth.res;
  const { user } = auth;

  const { activityId, checkItemId } = paramsSchema.parse(await params);
  const siteId = await siteIdOf("activity", activityId);
  if (!siteId) return apiError(404, "NOT_FOUND", "Activity not found.");

  const scope = await requireSiteScope(user.id, siteId, { write: true });
  if (!scope.ok) return scope.res;

  const parsed = await parseJson(req, mobileCheckItemUpdateSchema);
  if (!parsed.ok) return parsed.res;
  const { isChecked, remarks } = parsed.data;

  try {
    const result = await applyCheckItemToggle(
      user.id,
      { activityId, checkItemId, isChecked, remarks },
      mobileLockActor(user.role, scope.assignment)
    );

    await logAuditEvent({
      userId: user.id,
      action: "mobile-check-item-toggle",
      entity: "ProgressActivityCheckItem",
      entityId: result.item.id,
      metadata: {
        activityId,
        isChecked,
        siteId,
        transition: result.activity.transition,
      },
      ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
      userAgent: req.headers.get("user-agent") ?? undefined,
    });

    return apiOk({
      id: result.item.id,
      activityId: result.item.activityId,
      title: result.item.title,
      sortOrder: result.item.sortOrder,
      isChecked: result.item.isChecked,
      checkedAt: result.item.checkedAt?.toISOString() ?? null,
      remarks: result.item.remarks,
      activity: {
        status: result.activity.status,
        revision: result.activity.revision,
        startDate: result.activity.startDate?.toISOString() ?? null,
        endDate: result.activity.endDate?.toISOString() ?? null,
        checkedCount: result.activity.checkedCount,
        totalCheckItems: result.activity.totalCheckItems,
        autoCompleted: result.activity.autoCompleted,
        transition: result.activity.transition,
        isLockedForUser: result.activity.isLockedForUser,
        editableUntil: result.activity.editableUntil,
        lockReason: result.activity.lockReason,
      },
    });
  } catch (e) {
    if (e instanceof ProgressTransitionError) {
      if (e.code === "EDIT_WINDOW_EXPIRED") {
        return apiError(423, e.code, e.message, {
          editableUntil: e.details?.editableUntil ?? null,
        });
      }
      if (e.code === "VIEW_ONLY") {
        return apiError(403, e.code, e.message);
      }
      if (e.code === "INACTIVE") {
        return apiError(403, e.code, e.message);
      }
      if (e.code === "STALE") {
        return apiError(409, e.code, e.message);
      }
      return apiError(404, "NOT_FOUND", e.message);
    }
    throw e;
  }
}
