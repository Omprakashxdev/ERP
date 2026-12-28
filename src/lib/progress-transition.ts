import { prisma } from "@/lib/prisma";
import { Prisma, ProgressActivityStatus, ProgressSiteStatus } from "@prisma/client";
import { z } from "zod";
import { progressActivityTransitionSchema } from "@/lib/schemas/progress-activity";
import {
  actorKind,
  computeEditLock,
  lockAnchor,
  lockStampsForTransition,
  type LockActor,
} from "@/lib/progress-edit-lock";

/**
 * Shared server-authoritative activity status transition service.
 *
 * This is the ONLY write path for activity progress — used by the ERP
 * server action (session-authenticated) and the mobile API (bearer-token
 * authenticated, per-site assignment checked). Both callers authenticate
 * the user and authorize scope before calling; this service enforces the
 * data-level invariants inside a single transaction:
 *
 *  - every ancestor must be active (room/flat/floor/wing isActive,
 *    site not ARCHIVED, checklist and activity active)
 *  - optimistic revision check (expectedRevision) with an atomic
 *    conditional updateMany, so a concurrent write can never be lost
 *  - status update + history insert commit atomically
 *  - eventId idempotency: replays return the recorded result without
 *    double-applying, and a reused eventId carrying different contents
 *    (different activity, user or target status) is rejected
 */

export type TransitionErrorCode =
  | "NOT_FOUND"
  | "INACTIVE"
  | "STALE"
  | "EVENT_CONFLICT"
  | "VIEW_ONLY"
  | "EDIT_WINDOW_EXPIRED"
  | "SUBCHECK_INCOMPLETE";

export class ProgressTransitionError extends Error {
  constructor(
    public readonly code: TransitionErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ProgressTransitionError";
  }
}

export interface TransitionOutcome {
  id: string;
  status: ProgressActivityStatus;
  revision: number;
  alreadyApplied: boolean;
  roomId: string;
  siteId: string;
  startDate: Date | null;
  endDate: Date | null;
}

export type ParsedTransition = z.infer<typeof progressActivityTransitionSchema>;

export const chainSelect = {
  id: true,
  status: true,
  revision: true,
  isActive: true,
  startDate: true,
  endDate: true,
  editWindowAnchorAt: true,
  lastFieldUpdatedAt: true,
  updatedAt: true,
  roomChecklist: {
    select: {
      isActive: true,
      roomId: true,
      room: {
        select: {
          isActive: true,
          flat: {
            select: {
              isActive: true,
              floor: {
                select: {
                  isActive: true,
                  wing: {
                    select: {
                      isActive: true,
                      siteId: true,
                      site: { select: { status: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

type ActivityChain = Prisma.ProgressRoomActivityGetPayload<{
  select: typeof chainSelect;
}>;

/** Every ancestor must be active for a progress mutation to proceed. */
export function assertActivityChainActive(chain: ActivityChain) {
  const cl = chain.roomChecklist;
  const room = cl.room;
  const { flat } = room;
  const { floor } = flat;
  const { wing } = floor;
  if (!chain.isActive) {
    throw new ProgressTransitionError(
      "INACTIVE",
      "This activity has been deactivated."
    );
  }
  if (!cl.isActive) {
    throw new ProgressTransitionError(
      "INACTIVE",
      "This room's checklist is no longer active."
    );
  }
  if (!room.isActive) {
    throw new ProgressTransitionError(
      "INACTIVE",
      "This room has been deactivated."
    );
  }
  if (!flat.isActive) {
    throw new ProgressTransitionError(
      "INACTIVE",
      "The parent flat has been deactivated."
    );
  }
  if (!floor.isActive) {
    throw new ProgressTransitionError(
      "INACTIVE",
      "The parent floor has been deactivated."
    );
  }
  if (!wing.isActive) {
    throw new ProgressTransitionError(
      "INACTIVE",
      "The parent wing has been deactivated."
    );
  }
  if (wing.site.status === ProgressSiteStatus.ARCHIVED) {
    throw new ProgressTransitionError(
      "INACTIVE",
      "The site has been archived."
    );
  }
}

/**
 * `actor` enables the next-day edit lock (see progress-edit-lock.ts).
 * Callers that omit it are treated as supervisors — no lock, no field
 * stamps — which keeps internal/back-office callers unchanged.
 */
export async function applyActivityStatusTransition(
  userId: string,
  parsed: ParsedTransition,
  actor?: LockActor
): Promise<TransitionOutcome> {
  return prisma.$transaction(async (tx) => {
    const activity = await tx.progressRoomActivity.findUnique({
      where: { id: parsed.roomActivityId },
      select: chainSelect,
    });
    if (!activity) {
      throw new ProgressTransitionError("NOT_FOUND", "Activity not found.");
    }
    const siteId = activity.roomChecklist.room.flat.floor.wing.siteId;

    // Idempotent replay — the same event was already recorded. The event
    // id must be bound to the same activity, the same user and the same
    // requested status; a recycled eventId with different contents is a
    // conflict, not a silent success.
    const seen = await tx.progressActivityHistory.findUnique({
      where: { eventId: parsed.eventId },
      select: {
        roomActivityId: true,
        changedById: true,
        newStatus: true,
      },
    });
    if (seen) {
      const bound =
        seen.roomActivityId === activity.id &&
        seen.changedById === userId &&
        seen.newStatus === parsed.status;
      if (!bound) {
        throw new ProgressTransitionError(
          "EVENT_CONFLICT",
          "eventId was already used with different request contents.",
          {
            roomActivityId: seen.roomActivityId,
            newStatus: seen.newStatus,
          }
        );
      }
      return {
        id: activity.id,
        status: activity.status,
        revision: activity.revision,
        alreadyApplied: true,
        roomId: activity.roomChecklist.roomId,
        siteId,
        startDate: activity.startDate,
        endDate: activity.endDate,
      };
    }

    assertActivityChainActive(activity);

    const now = new Date();
    if (actor) {
      const lock = computeEditLock(activity, actor, now);
      if (lock.isLockedForUser && lock.lockCode) {
        throw new ProgressTransitionError(lock.lockCode, lock.lockReason ?? "Locked.", {
          editableUntil: lock.editableUntil,
        });
      }
    }

    if (activity.revision !== parsed.expectedRevision) {
      throw new ProgressTransitionError(
        "STALE",
        `Stale revision — activity was updated by someone else. ` +
          `Expected revision ${parsed.expectedRevision}, current is ${activity.revision}.`,
        {
          currentRevision: activity.revision,
          currentStatus: activity.status,
        }
      );
    }

    // Site Engineers cannot bypass a sub-checklist: with QA points on the
    // item, 100% is reached by ticking them all (which auto-completes the
    // activity), never by a direct COMPLETED write. PMs/Admins keep the
    // manual override.
    if (
      parsed.status === ProgressActivityStatus.COMPLETED &&
      actor &&
      actorKind(actor) === "SITE_ENGINEER"
    ) {
      const pendingChecks = await tx.progressActivityCheckItem.count({
        where: { activityId: activity.id, isChecked: false },
      });
      if (pendingChecks > 0) {
        throw new ProgressTransitionError(
          "SUBCHECK_INCOMPLETE",
          `Complete all ${pendingChecks} sub-checklist item${pendingChecks === 1 ? "" : "s"} to mark this work 100% completed.`,
          { pendingChecks }
        );
      }
    }

    // Atomic conditional write — fails if revision moved between the read
    // and the write inside this transaction. Schedule stamps follow the
    // FLOW.xlsx rule: first IN_PROGRESS stamps startDate (kept if already
    // set), COMPLETED stamps endDate, and reopening clears it.
    const writeData: Prisma.ProgressRoomActivityUncheckedUpdateManyInput = {
      status: parsed.status,
      revision: { increment: 1 },
      updatedById: userId,
      ...lockStampsForTransition(
        activity.status,
        parsed.status,
        actor ? actorKind(actor) : "SUPERVISOR",
        userId,
        now,
        lockAnchor(activity)
      ),
    };
    if (parsed.status === "IN_PROGRESS" && !activity.startDate) {
      writeData.startDate = now;
    }
    if (parsed.status === "COMPLETED") {
      writeData.endDate = now;
    } else if (activity.status === "COMPLETED") {
      writeData.endDate = null;
    }
    const written = await tx.progressRoomActivity.updateMany({
      where: { id: activity.id, revision: parsed.expectedRevision },
      data: writeData,
    });
    if (written.count !== 1) {
      const cur = await tx.progressRoomActivity.findUnique({
        where: { id: activity.id },
        select: { revision: true, status: true },
      });
      throw new ProgressTransitionError(
        "STALE",
        `Stale revision — activity was updated by someone else. ` +
          `Expected revision ${parsed.expectedRevision}, current is ${cur?.revision ?? "unknown"}.`,
        { currentRevision: cur?.revision, currentStatus: cur?.status }
      );
    }

    await tx.progressActivityHistory.create({
      data: {
        roomActivityId: activity.id,
        eventId: parsed.eventId,
        previousStatus: activity.status,
        newStatus: parsed.status,
        changedById: userId,
        notes: parsed.notes ?? null,
      },
    });

    return {
      id: activity.id,
      status: parsed.status,
      revision: activity.revision + 1,
      alreadyApplied: false,
      roomId: activity.roomChecklist.roomId,
      siteId,
      startDate:
        parsed.status === "IN_PROGRESS"
          ? (activity.startDate ?? now)
          : activity.startDate,
      endDate:
        parsed.status === "COMPLETED"
          ? now
          : activity.status === "COMPLETED"
            ? null
            : activity.endDate,
    };
  });
}
