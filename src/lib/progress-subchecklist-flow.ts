import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { ProgressActivityStatus } from "@prisma/client";
import {
  actorKind,
  computeEditLock,
  lockAnchor,
  lockStampsForCheckItem,
  lockStampsForTransition,
  type LockActor,
} from "@/lib/progress-edit-lock";
import {
  ProgressTransitionError,
  assertActivityChainActive,
  chainSelect,
} from "@/lib/progress-transition";

/**
 * Shared sub-checklist state machine (FLOW.xlsx Sheet 1/3): a QA
 * checkpoint toggle can move the parent work item on its own —
 *
 *  - Auto-Start:    NOT_STARTED + first tick  → IN_PROGRESS, startDate=now
 *  - Auto-Complete: last tick (checked = total, total > 0)
 *                 → COMPLETED, endDate=now, startDate ??= now,
 *                   editWindowAnchorAt ??= now, history note
 *  - Auto-Revert:   COMPLETED + untick → IN_PROGRESS, endDate=null
 *                   (original startDate kept)
 *
 * This is the ONLY write path for check items — used by the mobile
 * PATCH route and the ERP server action. Both callers authenticate and
 * authorize scope first; this service enforces the edit lock and the
 * parent transition inside a single transaction so the check item and
 * the derived parent status can never disagree.
 */

export type SubchecklistTransition =
  | "NONE"
  | "AUTO_START"
  | "AUTO_COMPLETE"
  | "AUTO_REVERT";

/**
 * Pure decision — which parent transition (if any) a check-item toggle
 * implies. Separated from the writer so the mobile app can mirror it and
 * unit tests can pin it without a database.
 */
export function evaluateSubchecklistTransition(
  status: ProgressActivityStatus,
  checkedCount: number,
  totalCheckItems: number
): SubchecklistTransition {
  if (totalCheckItems <= 0) return "NONE";
  if (checkedCount === totalCheckItems) {
    return status === ProgressActivityStatus.COMPLETED
      ? "NONE"
      : "AUTO_COMPLETE";
  }
  if (status === ProgressActivityStatus.COMPLETED) return "AUTO_REVERT";
  if (status === ProgressActivityStatus.NOT_STARTED && checkedCount > 0) {
    return "AUTO_START";
  }
  return "NONE";
}

export interface CheckItemToggleInput {
  activityId: string;
  checkItemId: string;
  isChecked: boolean;
  remarks?: string | null;
}

export interface CheckItemToggleOutcome {
  item: {
    id: string;
    activityId: string;
    title: string;
    sortOrder: number;
    isChecked: boolean;
    checkedAt: Date | null;
    remarks: string | null;
  };
  activity: {
    id: string;
    status: ProgressActivityStatus;
    revision: number;
    startDate: Date | null;
    endDate: Date | null;
    checkedCount: number;
    totalCheckItems: number;
    transition: SubchecklistTransition;
    autoCompleted: boolean;
    isLockedForUser: boolean;
    editableUntil: string | null;
    lockReason: string | null;
  };
  roomId: string;
  siteId: string;
}

export async function applyCheckItemToggle(
  userId: string,
  input: CheckItemToggleInput,
  actor: LockActor
): Promise<CheckItemToggleOutcome> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.progressActivityCheckItem.findUnique({
      where: { id: input.checkItemId },
      select: {
        id: true,
        activityId: true,
        activity: { select: chainSelect },
      },
    });
    if (!row || row.activityId !== input.activityId) {
      throw new ProgressTransitionError("NOT_FOUND", "Check item not found.");
    }
    const activity = row.activity;
    assertActivityChainActive(activity);

    const now = new Date();
    const kind = actorKind(actor);
    const lock = computeEditLock(activity, actor, now);
    if (lock.isLockedForUser && lock.lockCode) {
      throw new ProgressTransitionError(
        lock.lockCode,
        lock.lockReason ?? "Locked.",
        { editableUntil: lock.editableUntil }
      );
    }

    const updated = await tx.progressActivityCheckItem.update({
      where: { id: row.id },
      data: {
        isChecked: input.isChecked,
        checkedAt: input.isChecked ? now : null,
        checkedById: input.isChecked ? userId : null,
        ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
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

    const siblings = await tx.progressActivityCheckItem.findMany({
      where: { activityId: activity.id },
      select: { isChecked: true },
    });
    const totalCheckItems = siblings.length;
    const checkedCount = siblings.filter((c) => c.isChecked).length;
    const transition = evaluateSubchecklistTransition(
      activity.status,
      checkedCount,
      totalCheckItems
    );

    let status = activity.status;
    let revision = activity.revision;
    let startDate = activity.startDate;
    let endDate = activity.endDate;
    let anchorAfter = lockAnchor(activity);

    const stamps = lockStampsForCheckItem(activity, kind, userId, now);
    if (transition !== "NONE") {
      const nextStatus =
        transition === "AUTO_COMPLETE"
          ? ProgressActivityStatus.COMPLETED
          : ProgressActivityStatus.IN_PROGRESS;
      const written = await tx.progressRoomActivity.updateMany({
        where: { id: activity.id, revision: activity.revision },
        data: {
          status: nextStatus,
          revision: { increment: 1 },
          updatedById: userId,
          ...stamps,
          ...lockStampsForTransition(
            activity.status,
            nextStatus,
            kind,
            userId,
            now,
            anchorAfter
          ),
          // Auto-start keeps an existing startDate; auto-complete
          // backfills one so end < start can never occur.
          ...(nextStatus === ProgressActivityStatus.IN_PROGRESS &&
          transition !== "AUTO_REVERT" &&
          !activity.startDate
            ? { startDate: now }
            : {}),
          ...(nextStatus === ProgressActivityStatus.COMPLETED
            ? { startDate: activity.startDate ?? now, endDate: now }
            : {}),
          ...(transition === "AUTO_REVERT" ? { endDate: null } : {}),
        },
      });
      if (written.count !== 1) {
        throw new ProgressTransitionError(
          "STALE",
          "Activity was updated by someone else — refresh and try again."
        );
      }
      status = nextStatus;
      revision += 1;
      if (nextStatus === ProgressActivityStatus.COMPLETED) {
        startDate = activity.startDate ?? now;
        endDate = now;
        anchorAfter = anchorAfter ?? now;
      } else if (transition === "AUTO_REVERT") {
        endDate = null;
        anchorAfter = null;
      } else {
        if (!startDate) startDate = now;
        anchorAfter = null;
      }
      await tx.progressActivityHistory.create({
        data: {
          roomActivityId: activity.id,
          eventId: `subcheck-${randomUUID()}`,
          previousStatus: activity.status,
          newStatus: nextStatus,
          changedById: userId,
          notes:
            transition === "AUTO_COMPLETE"
              ? `Auto-completed — all ${totalCheckItems} sub-checklist items ticked.`
              : transition === "AUTO_REVERT"
                ? `Reopened — a sub-checklist item was unticked (${checkedCount}/${totalCheckItems} ticked).`
                : `Auto-started — first sub-checklist item ticked (${checkedCount}/${totalCheckItems}).`,
        },
      });
    } else if (Object.keys(stamps).length > 0) {
      await tx.progressRoomActivity.update({
        where: { id: activity.id },
        data: stamps,
      });
    }

    // Post-write lock state for the same actor — auto-completion opens
    // the next-day IST window, so the response carries its deadline.
    const postLock = computeEditLock(
      {
        status,
        editWindowAnchorAt: anchorAfter,
        endDate,
        lastFieldUpdatedAt:
          kind === "SITE_ENGINEER" ? now : activity.lastFieldUpdatedAt,
        updatedAt: now,
      },
      actor,
      now
    );

    return {
      item: updated,
      activity: {
        id: activity.id,
        status,
        revision,
        startDate,
        endDate,
        checkedCount,
        totalCheckItems,
        transition,
        autoCompleted: transition === "AUTO_COMPLETE",
        isLockedForUser: postLock.isLockedForUser,
        editableUntil: postLock.editableUntil,
        lockReason: postLock.lockReason,
      },
      roomId: activity.roomChecklist.roomId,
      siteId: activity.roomChecklist.room.flat.floor.wing.siteId,
    };
  });
}
