"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { Prisma, ProgressActivityStatus } from "@prisma/client";
import {
  progressInlineChecklistCreateSchema,
  progressRoomWorkItemCreateSchema,
  progressRoomActivityPlanUpdateSchema,
  progressCheckItemCreateSchema,
  progressCheckItemUpdateSchema,
  progressCheckItemToggleSchema,
  progressCopyChecklistSchema,
  ProgressInlineChecklistCreateInput,
  ProgressRoomWorkItemCreateInput,
  ProgressRoomActivityPlanUpdateInput,
  ProgressCheckItemCreateInput,
  ProgressCheckItemUpdateInput,
  ProgressCheckItemToggleInput,
  ProgressCopyChecklistInput,
} from "@/lib/schemas/progress-activity";
import { cuid } from "@/lib/schemas/shared";
import { defaultCheckTitles } from "@/lib/progress-checkitems";
import { applyCheckItemToggle } from "@/lib/progress-subchecklist-flow";
import { webLockActor } from "@/lib/progress-access";
import { siteIdOf } from "@/lib/mobile/api";
import {
  withPermission,
  checkRateLimit,
  audit,
  sanitizeForAudit,
  ActionResult,
} from "./wrapper";
import { withProgressPermission } from "./progress-guard";

const RESOURCE = "progressApp";
const BASE = "/dashboard/progress-app";

/* Every ancestor must be active before a room checklist is touched —
 * identical invariant to assignRoomChecklist. */
async function assertRoomUsable(
  tx: Prisma.TransactionClient,
  roomId: string
) {
  const room = await tx.progressRoom.findUnique({
    where: { id: roomId },
    select: {
      id: true,
      roomName: true,
      isActive: true,
      flat: {
        select: {
          flatNumber: true,
          isActive: true,
          floor: {
            select: {
              isActive: true,
              wing: {
                select: {
                  isActive: true,
                  site: { select: { status: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!room) throw new Error("Room not found.");
  if (!room.isActive) throw new Error("This room has been deactivated.");
  if (!room.flat.isActive) throw new Error("The parent flat has been deactivated.");
  if (!room.flat.floor.isActive) throw new Error("The parent floor has been deactivated.");
  if (!room.flat.floor.wing.isActive) throw new Error("The parent wing has been deactivated.");
  if (room.flat.floor.wing.site.status === "ARCHIVED") {
    throw new Error("The site has been archived.");
  }
  return room;
}

async function activeChecklistOrThrow(
  tx: Prisma.TransactionClient,
  roomId: string
) {
  const checklist = await tx.progressRoomChecklist.findFirst({
    where: { roomId, isActive: true },
    select: { id: true, roomId: true },
  });
  if (!checklist) throw new Error("This room has no active checklist.");
  return checklist;
}

/* ─────────────────── Inline checklist builder ──────────────────── */

/**
 * "Create Checklist Here" on the room page: builds a backing template
 * (always — ProgressRoomChecklist.templateId is required), snapshots the
 * items with BOQ fields and QA sub-checkpoints, and activates the
 * checklist atomically.
 */
export async function createInlineRoomChecklist(
  input: ProgressInlineChecklistCreateInput
): Promise<ActionResult<{ id: string }>> {
  return withProgressPermission("create", async (user) => {
    const parsed = progressInlineChecklistCreateSchema.parse(input);

    const checklist = await prisma.$transaction(async (tx) => {
      const room = await assertRoomUsable(tx, parsed.roomId);

      const template = await tx.progressActivityTemplate.create({
        data: {
          name:
            parsed.saveAsTemplate && parsed.templateName
              ? parsed.templateName
              : `Custom — ${room.roomName} (Flat ${room.flat.flatNumber})`,
          description: parsed.saveAsTemplate
            ? "Reusable template created from the room page."
            : `Auto-created for ${room.roomName} — Flat ${room.flat.flatNumber}.`,
          createdById: user.id,
          items: {
            create: parsed.items.map((item, idx) => ({
              activityName: item.name,
              displayOrder: idx,
              defaultCheckItems:
                item.checkItems.length > 0 ? item.checkItems : undefined,
            })),
          },
        },
        select: {
          id: true,
          version: true,
          items: {
            orderBy: { displayOrder: "asc" },
            select: { id: true, defaultCheckItems: true },
          },
        },
      });

      await tx.progressRoomChecklist.updateMany({
        where: { roomId: parsed.roomId, isActive: true },
        data: { isActive: false },
      });

      const created = await tx.progressRoomChecklist.create({
        data: {
          roomId: parsed.roomId,
          templateId: template.id,
          templateVersion: template.version,
          assignedById: user.id,
        },
        select: { id: true },
      });

      for (const [idx, item] of parsed.items.entries()) {
        const templateItem = template.items[idx];
        await tx.progressRoomActivity.create({
          data: {
            roomChecklistId: created.id,
            sourceTemplateItemId: templateItem?.id ?? null,
            activityNameSnapshot: item.name,
            displayOrder: idx,
            status: ProgressActivityStatus.NOT_STARTED,
            quantity: item.quantity ?? null,
            unit: item.unit ?? null,
            checkItems: item.checkItems.length
              ? {
                  create: item.checkItems.map((title, i) => ({
                    title,
                    sortOrder: i,
                  })),
                }
              : undefined,
          },
        });
      }
      return created;
    });

    await audit(user.id, "create", "ProgressRoomChecklist", checklist.id, {
      input: await sanitizeForAudit(parsed as Record<string, unknown>),
    });
    revalidatePath(`${BASE}/rooms/${parsed.roomId}`);
    if (parsed.saveAsTemplate) revalidatePath(`${BASE}/templates`);
    return checklist;
  });
}

/** "+ Add Work Item" — appends an activity (with optional QA points)
 *  to the room's active checklist. */
export async function addRoomWorkItem(
  input: ProgressRoomWorkItemCreateInput
): Promise<ActionResult<{ id: string }>> {
  return withProgressPermission("create", async (user) => {
    const parsed = progressRoomWorkItemCreateSchema.parse(input);

    const activity = await prisma.$transaction(async (tx) => {
      await assertRoomUsable(tx, parsed.roomId);
      const checklist = await activeChecklistOrThrow(tx, parsed.roomId);
      const last = await tx.progressRoomActivity.findFirst({
        where: { roomChecklistId: checklist.id },
        orderBy: { displayOrder: "desc" },
        select: { displayOrder: true },
      });
      return tx.progressRoomActivity.create({
        data: {
          roomChecklistId: checklist.id,
          activityNameSnapshot: parsed.name,
          displayOrder: (last?.displayOrder ?? -1) + 1,
          status: ProgressActivityStatus.NOT_STARTED,
          quantity: parsed.quantity ?? null,
          unit: parsed.unit ?? null,
          checkItems: parsed.checkItems.length
            ? {
                create: parsed.checkItems.map((title, i) => ({
                  title,
                  sortOrder: i,
                })),
              }
            : undefined,
        },
        select: { id: true },
      });
    });

    await audit(user.id, "create", "ProgressRoomActivity", activity.id, {
      input: await sanitizeForAudit(parsed as Record<string, unknown>),
    });
    revalidatePath(`${BASE}/rooms/${parsed.roomId}`);
    return activity;
  });
}

/** Admin/PM edits to planned BOQ + schedule on a room activity. */
export async function updateRoomActivityPlan(
  input: ProgressRoomActivityPlanUpdateInput
): Promise<ActionResult<{ id: string }>> {
  return withProgressPermission("update", async (user) => {
    const parsed = progressRoomActivityPlanUpdateSchema.parse(input);
    const { activityId, ...fields } = parsed;

    const data: Prisma.ProgressRoomActivityUpdateInput = {};
    if (fields.quantity !== undefined) data.quantity = fields.quantity;
    if (fields.unit !== undefined) data.unit = fields.unit;
    if (fields.startDate !== undefined) data.startDate = fields.startDate;
    if (fields.endDate !== undefined) data.endDate = fields.endDate;
    if (Object.keys(data).length === 0) return { id: activityId };

    const existing = await prisma.progressRoomActivity.findUnique({
      where: { id: activityId },
      select: {
        id: true,
        roomChecklist: { select: { roomId: true, isActive: true } },
      },
    });
    if (!existing) throw new Error("Activity not found.");
    if (!existing.roomChecklist.isActive) {
      throw new Error("This room's checklist is no longer active.");
    }

    await prisma.progressRoomActivity.update({
      where: { id: activityId },
      data,
    });

    await audit(user.id, "update", "ProgressRoomActivity", activityId, {
      input: await sanitizeForAudit(parsed as Record<string, unknown>),
    });
    revalidatePath(`${BASE}/rooms/${existing.roomChecklist.roomId}`);
    return { id: activityId };
  });
}

/* ─────────────────────── QA check items (admin) ──────────────────── */

export async function addActivityCheckItem(
  input: ProgressCheckItemCreateInput
): Promise<ActionResult<{ id: string }>> {
  return withProgressPermission("update", async (user) => {
    const parsed = progressCheckItemCreateSchema.parse(input);
    const created = await prisma.$transaction(async (tx) => {
      const activity = await tx.progressRoomActivity.findUnique({
        where: { id: parsed.activityId },
        select: {
          id: true,
          roomChecklist: { select: { roomId: true, isActive: true } },
        },
      });
      if (!activity) throw new Error("Activity not found.");
      if (!activity.roomChecklist.isActive) {
        throw new Error("This room's checklist is no longer active.");
      }
      const last = await tx.progressActivityCheckItem.findFirst({
        where: { activityId: parsed.activityId },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      return tx.progressActivityCheckItem.create({
        data: {
          activityId: parsed.activityId,
          title: parsed.title,
          sortOrder: (last?.sortOrder ?? -1) + 1,
        },
        select: { id: true },
      });
    });
    await audit(user.id, "create", "ProgressActivityCheckItem", created.id, {
      input: await sanitizeForAudit(parsed as Record<string, unknown>),
    });
    revalidatePath(`${BASE}`);
    return created;
  });
}

export async function updateActivityCheckItem(
  input: ProgressCheckItemUpdateInput
): Promise<ActionResult<{ id: string }>> {
  return withProgressPermission("update", async (user) => {
    const parsed = progressCheckItemUpdateSchema.parse(input);
    const { id, ...fields } = parsed;
    const data: Prisma.ProgressActivityCheckItemUpdateInput = {};
    if (fields.title !== undefined) data.title = fields.title;
    if (fields.remarks !== undefined) data.remarks = fields.remarks;
    if (Object.keys(data).length === 0) return { id };
    const existing = await prisma.progressActivityCheckItem.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) throw new Error("Check item not found.");
    await prisma.progressActivityCheckItem.update({ where: { id }, data });
    await audit(user.id, "update", "ProgressActivityCheckItem", id, {
      input: await sanitizeForAudit(parsed as Record<string, unknown>),
    });
    return { id };
  });
}

/**
 * Web twin of the mobile check-item PATCH — same shared state machine:
 * first tick auto-starts NOT_STARTED work, ticking every checkpoint
 * auto-completes it, unticking a completed item reopens it. Field-staff
 * lock rules apply to the signed-in web user exactly as on mobile.
 */
export async function toggleActivityCheckItem(
  input: ProgressCheckItemToggleInput
): Promise<ActionResult<unknown>> {
  return withProgressPermission("update", async (user) => {
    const parsed = progressCheckItemToggleSchema.parse(input);
    await checkRateLimit(user.id);
    const siteId = await siteIdOf("activity", parsed.activityId);
    if (!siteId) throw new Error("Activity not found.");
    const result = await applyCheckItemToggle(
      user.id,
      parsed,
      await webLockActor(user, siteId)
    );
    await audit(
      user.id,
      "check-item-toggle",
      "ProgressActivityCheckItem",
      result.item.id,
      {
        activityId: parsed.activityId,
        isChecked: parsed.isChecked,
        transition: result.activity.transition,
      }
    );
    revalidatePath(`${BASE}/rooms`);
    return {
      item: {
        id: result.item.id,
        isChecked: result.item.isChecked,
        checkedAt: result.item.checkedAt?.toISOString() ?? null,
      },
      activity: {
        id: result.activity.id,
        status: result.activity.status,
        startDate: result.activity.startDate?.toISOString() ?? null,
        endDate: result.activity.endDate?.toISOString() ?? null,
        checkedCount: result.activity.checkedCount,
        totalCheckItems: result.activity.totalCheckItems,
        autoCompleted: result.activity.autoCompleted,
        transition: result.activity.transition,
        isLockedForUser: result.activity.isLockedForUser,
        editableUntil: result.activity.editableUntil,
      },
    };
  });
}

export async function removeActivityCheckItem(
  id: string
): Promise<ActionResult<{ id: string }>> {
  return withProgressPermission("update", async (user) => {
    const parsedId = cuid.parse(id);
    const existing = await prisma.progressActivityCheckItem.findUnique({
      where: { id: parsedId },
      select: { id: true, isChecked: true },
    });
    if (!existing) throw new Error("Check item not found.");
    if (existing.isChecked) {
      throw new Error(
        "This checkpoint is already ticked by the site engineer — it can't be removed."
      );
    }
    await prisma.progressActivityCheckItem.delete({
      where: { id: parsedId },
    });
    await audit(user.id, "delete", "ProgressActivityCheckItem", parsedId, {});
    return { id: parsedId };
  });
}

/* ───────────────── Copy checklist to sibling rooms ───────────────── */

export interface CopyTarget {
  roomId: string;
  roomName: string;
  flatNumber: string;
  floorIdentifier: string;
  wingCode: string;
  hasChecklist: boolean;
  startedActivities: number;
  totalActivities: number;
}

/** Rooms in the same site sharing the source room's name — copy candidates
 *  flagged with whether they already hold an active checklist/progress. */
export async function getChecklistCopyTargets(
  roomId: string
): Promise<ActionResult<{ targets: CopyTarget[] }>> {
  return withPermission(RESOURCE, "read", async () => {
    const parsedId = cuid.parse(roomId);
    const source = await prisma.progressRoom.findUnique({
      where: { id: parsedId },
      select: {
        roomName: true,
        flat: { select: { floor: { select: { wing: { select: { siteId: true } } } } } },
      },
    });
    if (!source) throw new Error("Room not found.");
    const siteId = source.flat.floor.wing.siteId;

    const rooms = await prisma.progressRoom.findMany({
      where: {
        isActive: true,
        id: { not: parsedId },
        roomName: { equals: source.roomName, mode: "insensitive" },
        flat: {
          isActive: true,
          floor: { isActive: true, wing: { isActive: true, siteId } },
        },
      },
      select: {
        id: true,
        roomName: true,
        flat: {
          select: {
            flatNumber: true,
            floor: {
              select: {
                floorIdentifier: true,
                wing: { select: { code: true } },
              },
            },
          },
        },
        checklists: {
          where: { isActive: true },
          select: {
            _count: { select: { activities: { where: { isActive: true } } } },
            activities: {
              where: {
                isActive: true,
                status: { not: ProgressActivityStatus.NOT_STARTED },
              },
              select: { id: true },
            },
          },
          take: 1,
        },
      },
      orderBy: [
        { flat: { floor: { wing: { code: "asc" } } } },
        { flat: { floor: { floorIdentifier: "asc" } } },
        { flat: { flatNumber: "asc" } },
      ],
    });

    return {
      targets: rooms.map((r) => {
        const cl = r.checklists[0];
        return {
          roomId: r.id,
          roomName: r.roomName,
          flatNumber: r.flat.flatNumber,
          floorIdentifier: r.flat.floor.floorIdentifier,
          wingCode: r.flat.floor.wing.code,
          hasChecklist: cl != null,
          startedActivities: cl?.activities.length ?? 0,
          totalActivities: cl?._count.activities ?? 0,
        };
      }),
    };
  });
}

/** Copies the source room's active checklist (items, BOQ, QA points) into
 *  the given sibling rooms. Rooms that already recorded progress are
 *  skipped unless overwrite=true; their old checklist stays preserved
 *  (deactivated, never deleted). */
export async function copyRoomChecklistToRooms(
  input: ProgressCopyChecklistInput
): Promise<
  ActionResult<{ copied: number; skipped: { roomId: string; reason: string }[] }>
> {
  return withProgressPermission("create", async (user) => {
    const parsed = progressCopyChecklistSchema.parse(input);

    const result = await prisma.$transaction(async (tx) => {
      const sourceChecklist = await tx.progressRoomChecklist.findFirst({
        where: { roomId: parsed.sourceRoomId, isActive: true },
        include: {
          activities: {
            where: { isActive: true },
            orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
            include: {
              checkItems: { orderBy: { sortOrder: "asc" } },
            },
          },
        },
      });
      if (!sourceChecklist) {
        throw new Error("This room has no active checklist to copy.");
      }

      const skipped: { roomId: string; reason: string }[] = [];
      let copied = 0;

      for (const targetRoomId of parsed.targetRoomIds) {
        if (targetRoomId === parsed.sourceRoomId) continue;
        await assertRoomUsable(tx, targetRoomId);

        const existing = await tx.progressRoomChecklist.findFirst({
          where: { roomId: targetRoomId, isActive: true },
          select: {
            id: true,
            activities: {
              where: {
                isActive: true,
                status: { not: ProgressActivityStatus.NOT_STARTED },
              },
              select: { id: true },
            },
          },
        });
        if (existing && existing.activities.length > 0 && !parsed.overwrite) {
          skipped.push({
            roomId: targetRoomId,
            reason: "already has progress recorded",
          });
          continue;
        }

        await tx.progressRoomChecklist.updateMany({
          where: { roomId: targetRoomId, isActive: true },
          data: { isActive: false },
        });
        const created = await tx.progressRoomChecklist.create({
          data: {
            roomId: targetRoomId,
            templateId: sourceChecklist.templateId,
            templateVersion: sourceChecklist.templateVersion,
            assignedById: user.id,
          },
          select: { id: true },
        });
        for (const act of sourceChecklist.activities) {
          await tx.progressRoomActivity.create({
            data: {
              roomChecklistId: created.id,
              sourceTemplateItemId: act.sourceTemplateItemId,
              activityNameSnapshot: act.activityNameSnapshot,
              descriptionSnapshot: act.descriptionSnapshot,
              displayOrder: act.displayOrder,
              status: ProgressActivityStatus.NOT_STARTED,
              quantity: act.quantity,
              unit: act.unit,
              checkItems: act.checkItems.length
                ? {
                    create: act.checkItems.map((ci, i) => ({
                      title: ci.title,
                      sortOrder: i,
                    })),
                  }
                : undefined,
            },
          });
        }
        copied++;
      }
      return { copied, skipped };
    });

    await audit(user.id, "copy", "ProgressRoomChecklist", parsed.sourceRoomId, {
      input: {
        targetRoomIds: parsed.targetRoomIds,
        overwrite: parsed.overwrite,
        copied: result.copied,
        skipped: result.skipped.length,
      },
    });
    for (const target of parsed.targetRoomIds) {
      revalidatePath(`${BASE}/rooms/${target}`);
    }
    return result;
  });
}
