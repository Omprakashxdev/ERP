import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { rollupRooms } from "@/lib/progress-rollup";
import { roomsInScope } from "@/lib/progress-scopes";
import {
  apiError,
  apiOk,
  requireMobileUser,
  requireSiteScope,
  siteIdOf,
} from "@/lib/mobile/api";
import { z } from "zod";
import { mobileLockActor } from "@/lib/progress-access";
import { computeEditLock } from "@/lib/progress-edit-lock";

const paramsSchema = z.object({ roomId: z.string().min(1) });

/**
 * GET /api/mobile/v1/rooms/:roomId/activities — active checklist snapshot
 * with status + revision for every activity (revision is the concurrency
 * token required by the status PATCH).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireMobileUser(req);
  if (!auth.ok) return auth.res;

  const { roomId } = paramsSchema.parse(await params);
  const siteId = await siteIdOf("room", roomId);
  if (!siteId) return apiError(404, "NOT_FOUND", "Room not found.");
  const scope = await requireSiteScope(auth.user.id, siteId);
  if (!scope.ok) return scope.res;

  const room = await prisma.progressRoom.findUnique({
    where: { id: roomId },
    select: {
      id: true,
      roomName: true,
      roomType: true,
      isActive: true,
      checklists: {
        where: { isActive: true },
        take: 1,
        select: {
          id: true,
          templateVersion: true,
          assignedAt: true,
          template: { select: { name: true } },
          activities: {
            where: { isActive: true },
            orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
            select: {
              id: true,
              activityNameSnapshot: true,
              descriptionSnapshot: true,
              displayOrder: true,
              status: true,
              revision: true,
              quantity: true,
              unit: true,
              startDate: true,
              endDate: true,
              updatedAt: true,
              editWindowAnchorAt: true,
              lastFieldUpdatedAt: true,
              checkItems: {
                orderBy: { sortOrder: "asc" },
                select: {
                  id: true,
                  title: true,
                  sortOrder: true,
                  isChecked: true,
                  checkedAt: true,
                  remarks: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!room) return apiError(404, "NOT_FOUND", "Room not found.");

  const checklist = room.checklists[0] ?? null;
  const progress = rollupRooms(await roomsInScope({ roomId }));
  const actor = mobileLockActor(auth.user.role, scope.assignment);
  const now = new Date();

  return apiOk({
    room: {
      id: room.id,
      roomName: room.roomName,
      roomType: room.roomType,
      isActive: room.isActive,
    },
    checklist: checklist
      ? {
          id: checklist.id,
          templateName: checklist.template.name,
          snapshotVersion: checklist.templateVersion,
          assignedAt: checklist.assignedAt.toISOString(),
        }
      : null,
    progress,
    permissions: scope.assignment,
    activities: (checklist?.activities ?? []).map((a) => ({
      // Next-day edit lock, computed for THIS caller — the app disables
      // editing up front instead of failing on submit.
      ...(({ isLockedForUser, editableUntil, lockReason }) => ({
        isLockedForUser,
        editableUntil,
        lockReason,
      }))(computeEditLock(a, actor, now)),
      id: a.id,
      name: a.activityNameSnapshot,
      description: a.descriptionSnapshot,
      displayOrder: a.displayOrder,
      status: a.status,
      revision: a.revision,
      // BOQ is read-only on mobile — back office owns planned data.
      quantity: a.quantity?.toString() ?? null,
      unit: a.unit,
      startDate: a.startDate?.toISOString() ?? null,
      endDate: a.endDate?.toISOString() ?? null,
      checkItems: a.checkItems.map((ci) => ({
        id: ci.id,
        title: ci.title,
        sortOrder: ci.sortOrder,
        isChecked: ci.isChecked,
        checkedAt: ci.checkedAt?.toISOString() ?? null,
        remarks: ci.remarks,
      })),
      updatedAt: a.updatedAt.toISOString(),
    })),
  });
}
