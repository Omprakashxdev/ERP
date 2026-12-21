import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  apiError,
  apiOk,
  parseJson,
  requireMobileUser,
  requireSiteScope,
  siteIdOf,
} from "@/lib/mobile/api";
import { mobileCheckItemUpdateSchema } from "@/lib/schemas/mobile";
import { ProgressActivityStatus } from "@prisma/client";
import { logAuditEvent } from "@/lib/audit";
import { mobileLockActor } from "@/lib/progress-access";
import {
  actorKind,
  computeEditLock,
  lockStampsForCheckItem,
} from "@/lib/progress-edit-lock";

const paramsSchema = z.object({
  activityId: z.string().min(1),
  checkItemId: z.string().min(1),
});

/**
 * PATCH /api/mobile/v1/activities/:activityId/check-items/:checkItemId
 * { isChecked, remarks? }
 *
 * Site-engineer QA checkpoint toggle (FLOW.xlsx rule): checkpoints unlock
 * once the parent work item leaves NOT_STARTED — the API blocks toggles
 * before that with a plain-wording 400. Check-off stamps checkedAt +
 * checkedBy; unchecking clears them. Audited like status changes.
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
  const actor = mobileLockActor(user.role, scope.assignment);

  const result = await prisma.$transaction(async (tx) => {
    const item = await tx.progressActivityCheckItem.findUnique({
      where: { id: checkItemId },
      select: {
        id: true,
        activityId: true,
        activity: {
          select: {
            id: true,
            status: true,
            isActive: true,
            endDate: true,
            editWindowAnchorAt: true,
            lastFieldUpdatedAt: true,
            updatedAt: true,
            roomChecklist: { select: { isActive: true } },
          },
        },
      },
    });
    if (!item || item.activityId !== activityId) {
      return { error: "NOT_FOUND" as const };
    }
    if (!item.activity.isActive || !item.activity.roomChecklist.isActive) {
      return { error: "INACTIVE" as const };
    }
    if (item.activity.status === ProgressActivityStatus.NOT_STARTED) {
      return { error: "NOT_STARTED" as const };
    }
    const now = new Date();
    const lock = computeEditLock(item.activity, actor, now);
    if (lock.isLockedForUser) {
      return { error: "LOCKED" as const, lock };
    }
    const stamps = lockStampsForCheckItem(item.activity, actorKind(actor), user.id, now);
    if (Object.keys(stamps).length > 0) {
      await tx.progressRoomActivity.update({
        where: { id: item.activity.id },
        data: stamps,
      });
    }

    const updated = await tx.progressActivityCheckItem.update({
      where: { id: item.id },
      data: {
        isChecked,
        checkedAt: isChecked ? now : null,
        checkedById: isChecked ? user.id : null,
        ...(remarks !== undefined ? { remarks } : {}),
      },
      select: {
        id: true,
        activityId: true,
        title: true,
        sortOrder: true,
        isChecked: true,
        checkedAt: true,
        remarks: true,
      },
    });
    return { item: updated };
  });

  if ("error" in result) {
    if (result.error === "LOCKED") {
      const { lock } = result;
      return lock.lockCode === "EDIT_WINDOW_EXPIRED"
        ? apiError(423, "EDIT_WINDOW_EXPIRED", lock.lockReason ?? "Locked.", {
            editableUntil: lock.editableUntil,
          })
        : apiError(403, "VIEW_ONLY", lock.lockReason ?? "View only.");
    }
    if (result.error === "NOT_FOUND") {
      return apiError(404, "NOT_FOUND", "Check item not found.");
    }
    if (result.error === "INACTIVE") {
      return apiError(
        403,
        "INACTIVE",
        "This checklist item is no longer active."
      );
    }
    return apiError(
      400,
      "NOT_STARTED",
      "Start the item first before filling its checklist."
    );
  }

  await logAuditEvent({
    userId: user.id,
    action: "mobile-check-item-toggle",
    entity: "ProgressActivityCheckItem",
    entityId: result.item.id,
    metadata: { activityId, isChecked, siteId },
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
  });
}
