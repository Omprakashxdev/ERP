import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import {
  getProgressRoomById,
  getRoomActivityHistory,
  getScopeProgress,
} from "@/lib/actions/progress-activity";
import { getProgressPhotos } from "@/lib/actions/progress-photos";
import { serialize } from "@/lib/utils";
import { ProgressActivityStatus } from "@prisma/client";
import { RollupLike } from "../../progress-bar";
import { ActivityData } from "./room-checklist-panel";
import { RoomWorkspace } from "@/components/progress-workspace/room-workspace";

export const metadata = {
  title: "Room — Progress App — SAEC ERP",
};

interface RoomDetailPageProps {
  params: Promise<{ roomId: string }>;
}

export default async function RoomDetailPage({ params }: RoomDetailPageProps) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "progressApp",
      "read",
      session.user.id
    ))
  ) {
    redirect("/dashboard");
  }

  const { roomId } = await params;
  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const [roomResult, progressResult, photosResult, historyResult] =
    await Promise.all([
      getProgressRoomById(roomId),
      getScopeProgress({ roomId }),
      getProgressPhotos({ roomId }),
      getRoomActivityHistory(roomId),
    ]);

  if (!roomResult.success || !roomResult.data) {
    notFound();
  }

  const room = roomResult.data as {
    id: string;
    roomName: string;
    roomType?: string | null;
    displayOrder: number;
    isActive: boolean;
    flat: {
      id: string;
      flatNumber: string;
      flatType?: string | null;
      floor: {
        id: string;
        floorIdentifier: string;
        displayName?: string | null;
        wing: {
          id: string;
          code: string;
          name: string;
          site: { id: string; siteCode: string; siteName: string };
        };
      };
    };
    checklists: {
      id: string;
      templateVersion: number;
      assignedAt: string | Date;
      template: { id: string; name: string; version: number };
      assignedBy: { name: string | null; email: string };
      activities: {
        id: string;
        activityNameSnapshot: string;
        descriptionSnapshot: string | null;
        displayOrder: number;
        status: ProgressActivityStatus;
        revision: number;
        isLockedForUser?: boolean;
        editableUntil?: string | null;
        lockReason?: string | null;
        quantity: { toString(): string } | null;
        unit: string | null;
        startDate: string | Date | null;
        endDate: string | Date | null;
        updatedAt: string | Date;
        isActive: boolean;
        history: {
          newStatus: ProgressActivityStatus;
          notes: string | null;
          createdAt: string | Date;
        }[];
        checkItems: {
          id: string;
          title: string;
          sortOrder: number;
          isChecked: boolean;
          checkedAt: string | Date | null;
          remarks: string | null;
          checkedBy: { name: string | null } | null;
        }[];
        _count: { history: number };
      }[];
    }[];
  };

  const rollup = (
    progressResult.success ? progressResult.data : null
  ) as RollupLike | null;
  const checklist = room.checklists[0] ?? null;

  return (
    <RoomWorkspace
      room={
        serialize({
          id: room.id,
          roomName: room.roomName,
          roomType: room.roomType,
          displayOrder: room.displayOrder,
          isActive: room.isActive,
          flat: room.flat,
        }) as never
      }
      checklist={
        checklist
          ? {
              template: { name: checklist.template.name },
              templateVersion: checklist.templateVersion,
              assignedAt: new Date(checklist.assignedAt).toISOString(),
            }
          : null
      }
      activities={
        (checklist?.activities ?? []).map(
          (a): ActivityData => ({
            id: a.id,
            activityNameSnapshot: a.activityNameSnapshot,
            descriptionSnapshot: a.descriptionSnapshot,
            displayOrder: a.displayOrder,
            status: a.status,
            revision: a.revision,
            isLockedForUser: a.isLockedForUser,
            editableUntil: a.editableUntil,
            lockReason: a.lockReason,
            quantity: a.quantity?.toString() ?? null,
            unit: a.unit,
            startDate: a.startDate ? new Date(a.startDate).toISOString() : null,
            endDate: a.endDate ? new Date(a.endDate).toISOString() : null,
            isActive: a.isActive,
            holdReason:
              a.status === "ON_HOLD" && a.history?.[0]?.newStatus === "ON_HOLD"
                ? a.history[0].notes
                : null,
            checkItems: a.checkItems.map((ci) => ({
              id: ci.id,
              title: ci.title,
              sortOrder: ci.sortOrder,
              isChecked: ci.isChecked,
              checkedAt: ci.checkedAt
                ? new Date(ci.checkedAt).toISOString()
                : null,
              remarks: ci.remarks,
              checkedByName: ci.checkedBy?.name ?? null,
            })),
          })
        ) as never
      }
      rollup={rollup as never}
      photos={serialize(photosResult.success ? photosResult.data : []) as never}
      history={
        serialize(
          historyResult.success ? historyResult.data ?? [] : []
        ) as never
      }
      canManage={canManage}
    />
  );
}
