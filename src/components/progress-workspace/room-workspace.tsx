"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Copy, History, Pencil, Plus } from "lucide-react";
import {
  ROOM_TABS,
  activityStatusLabel,
  historyTransitionLabel,
  resolveTab,
  splitRoomActivities,
} from "@/lib/progress-workspace";
import { updateProgressRoom } from "@/lib/actions/progress-hierarchy";
import {
  EditorDrawer,
  MoreMenu,
  ProgressBar,
  WorkspaceHeader,
  WorkspaceTabs,
} from "./ui";
import {
  RoomChecklistPanel,
  type ActivityData,
} from "@/app/dashboard/progress-app/rooms/[roomId]/room-checklist-panel";
import { AssignChecklist } from "@/app/dashboard/progress-app/rooms/[roomId]/assign-checklist";
import { CreateChecklistButton } from "@/app/dashboard/progress-app/rooms/[roomId]/inline-checklist-builder";
import { PhotoGalleryWorkspace } from "./photo-gallery-workspace";
import { floorDisplayLabel } from "@/lib/progress-floor-gen";
import { flatDisplayLabel, wingDisplayLabel } from "@/lib/progress-labels";

export interface RoomHistoryEntry {
  id: string;
  previousStatus: string;
  newStatus: string;
  notes: string | null;
  createdAt: string;
  roomActivity: { activityNameSnapshot: string };
  changedBy: { name: string | null; email: string };
}

interface RoomData {
  id: string;
  roomName: string;
  roomType?: string | null;
  displayOrder: number;
  isActive: boolean;
  flat: {
    id: string;
    flatNumber: string;
    floor: {
      id: string;
      floorIdentifier: string;
      displayName?: string | null;
      wing: {
        id: string;
        code: string;
        site: { id: string; siteName: string };
      };
    };
  };
}

interface Props {
  room: RoomData;
  checklist: {
    template: { name: string };
    templateVersion: number;
    assignedAt: string;
  } | null;
  activities: ActivityData[];
  rollup: { percent: number | null; completedActivities: number; totalActivities: number } | null;
  photos: unknown[];
  history: RoomHistoryEntry[];
  canManage: boolean;
}

export function RoomWorkspace({
  room,
  checklist,
  activities,
  rollup,
  photos,
  history,
  canManage,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = resolveTab(searchParams.get("tab"), ROOM_TABS, "activities");

  const addRef = useRef<(() => void) | null>(null);
  const [copyOpen, setCopyOpen] = useState<(() => void) | null>(null);
  const [wantAdd, setWantAdd] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({ roomName: "", roomType: "", displayOrder: "0" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const { flat } = room;
  const { floor } = flat;
  const { wing } = floor;
  const { site } = wing;
  const { archived } = splitRoomActivities(activities);
  const pct = rollup?.percent ?? null;
  const floorLabel = floorDisplayLabel(floor.floorIdentifier, floor.displayName);

  function setTab(t: string) {
    router.push(`${pathname}?tab=${t}`);
  }

  function onAddWorkItem() {
    if (tab !== "activities") {
      setWantAdd(true);
      setTab("activities");
    } else addRef.current?.();
  }

  function onCopyChecklist() {
    copyOpen?.();
  }

  function openEdit() {
    setForm({
      roomName: room.roomName,
      roomType: room.roomType ?? "",
      displayOrder: String(room.displayOrder),
    });
    setErr(null);
    setEditOpen(true);
  }

  async function saveRoom() {
    setSaving(true);
    setErr(null);
    const res = await updateProgressRoom({
      id: room.id,
      roomType: form.roomType.trim() || null,
      displayOrder: Number(form.displayOrder) || 0,
    });
    setSaving(false);
    if (!res.success) {
      setErr(res.error ?? "Failed to save room.");
      return;
    }
    toast.success("Room updated.");
    setEditOpen(false);
    router.refresh();
  }

  const menuItems = [
    ...(canManage
      ? [
          {
            label: "Copy checklist to other rooms",
            icon: <Copy className="h-4 w-4" />,
            onSelect: onCopyChecklist,
          },
          {
            label: checklist ? "Replace checklist" : "Assign checklist",
            icon: <History className="h-4 w-4" />,
            onSelect: () => setAssignOpen(true),
          },
        ]
      : []),
    ...(archived.length > 0
      ? [
          {
            label: showArchived
              ? "Hide archived"
              : `Show archived (${archived.length})`,
            icon: <History className="h-4 w-4" />,
            onSelect: () => setShowArchived((v) => !v),
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            label: "Edit room",
            icon: <Pencil className="h-4 w-4" />,
            onSelect: openEdit,
          },
        ]
      : []),
  ];

  return (
    <div className="pw pb-20">
      <WorkspaceHeader
        path={[
          <Link key="sites" href="/dashboard/progress-app">Sites</Link>,
          <Link key="site" href={`/dashboard/progress-app/sites/${site.id}`}>
            {site.siteName}
          </Link>,
          <Link key="wing" href={`/dashboard/progress-app/wings/${wing.id}`}>
            {wingDisplayLabel(wing.code)}
          </Link>,
          <Link key="floor" href={`/dashboard/progress-app/floors/${floor.id}`}>
            {floorLabel}
          </Link>,
          <Link key="flat" href={`/dashboard/progress-app/flats/${flat.id}`}>
            {flatDisplayLabel(flat.flatNumber)}
          </Link>,
          room.roomName,
        ]}
        title={room.roomName}
        meta={
          <>
            <span className={room.isActive ? "" : "text-zinc-400"}>
              {room.isActive ? "Active" : "Inactive"}
            </span>
            <span>
              {room.roomType ? `${room.roomType} · ` : ""}
              {rollup
                ? `${rollup.completedActivities} of ${rollup.totalActivities} activities completed`
                : "No checklist"}
              {pct != null ? ` · ${Math.round(pct)}%` : ""}
            </span>
            {pct != null && <ProgressBar value={pct} className="pw-meta-bar" />}
            {checklist && (
              <span className="text-zinc-400">
                {checklist.template.name} · v{checklist.templateVersion}
              </span>
            )}
          </>
        }
      >
        {canManage && checklist && (
          <button className="pw-btn-primary" onClick={onAddWorkItem}>
            <Plus className="h-4 w-4" /> Add Work Item
          </button>
        )}
        {menuItems.length > 0 && <MoreMenu items={menuItems} label="Room actions" />}
      </WorkspaceHeader>

      <WorkspaceTabs
        current={tab}
        onChange={setTab}
        tabs={[
          { key: "activities", label: `Activities (${splitRoomActivities(activities).active.length})` },
          { key: "photos", label: `Photos (${photos.length})` },
          { key: "history", label: "History" },
        ]}
      />

      {tab === "activities" &&
        (checklist ? (
          <RoomChecklistPanel
            roomId={room.id}
            activities={activities}
            canManage={canManage}
            showArchived={showArchived}
            registerAdd={(fn) => {
              addRef.current = fn;
              if (wantAdd) {
                setWantAdd(false);
                fn();
              }
            }}
            registerCopy={(fn) => {
              setCopyOpen(() => fn);
            }}
          />
        ) : (
          <div className="pw-empty">
            <p className="pw-empty-title">No checklist assigned</p>
            <p>
              Build this room&apos;s work items here, or assign a saved
              template.
            </p>
            {canManage && (
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <CreateChecklistButton roomId={room.id} />
                <button
                  className="pw-btn-primary"
                  onClick={() => setAssignOpen(true)}
                >
                  <Plus className="h-4 w-4" /> Assign Template
                </button>
              </div>
            )}
          </div>
        ))}

      {tab === "photos" && (
        <PhotoGalleryWorkspace
          photos={photos as never}
          level="room"
          siteName={site.siteName}
        />
      )}

      {tab === "history" &&
        (history.length === 0 ? (
          <div className="pw-empty">
            <p className="pw-empty-title">No activity history yet</p>
            <p>Status changes on this room&apos;s work items appear here.</p>
          </div>
        ) : (
          <ul className="pw-history">
            {history.map((h) => (
              <li key={h.id}>
                <span className="pw-history-act">
                  {h.roomActivity.activityNameSnapshot}
                </span>
                <span className="pw-history-move">
                  {historyTransitionLabel(h.previousStatus, h.newStatus)}
                </span>
                {h.notes && <span className="pw-history-note">{h.notes}</span>}
                <span className="pw-history-meta">
                  {h.changedBy.name ?? h.changedBy.email} ·{" "}
                  {new Date(h.createdAt).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </li>
            ))}
          </ul>
        ))}

      <AssignChecklist
        roomId={room.id}
        hasChecklist={checklist !== null}
        open={assignOpen}
        onOpenChange={setAssignOpen}
        hideTrigger
      />

      <EditorDrawer
        open={editOpen}
        title="Edit Room"
        description={`${flatDisplayLabel(flat.flatNumber)} · ${floorLabel}`}
        dirty={
          form.roomType !== (room.roomType ?? "") ||
          form.displayOrder !== String(room.displayOrder)
        }
        onClose={() => setEditOpen(false)}
        footer={(requestClose) => (
          <>
            <button className="pw-btn" onClick={requestClose} disabled={saving}>
              Cancel
            </button>
            <button className="pw-btn-primary" onClick={saveRoom} disabled={saving}>
              Save Room
            </button>
          </>
        )}
      >
        {err && <p className="pw-field-err">{err}</p>}
        <div className="pw-field">
          <label htmlFor="room-edit-name">Room name</label>
          <input
            id="room-edit-name"
            className="w-full rounded-lg border border-[#d8dfe6] px-3 py-2 text-sm bg-zinc-50"
            value={form.roomName}
            disabled
          />
        </div>
        <div className="pw-field">
          <label htmlFor="room-edit-type">Room type</label>
          <input
            id="room-edit-type"
            className="w-full rounded-lg border border-[#d8dfe6] px-3 py-2 text-sm"
            value={form.roomType}
            onChange={(e) => setForm((f) => ({ ...f, roomType: e.target.value }))}
            placeholder="e.g. Living, Bedroom, Kitchen"
          />
        </div>
        <div className="pw-field">
          <label htmlFor="room-edit-order">Display order</label>
          <input
            id="room-edit-order"
            type="number"
            min={0}
            className="w-full rounded-lg border border-[#d8dfe6] px-3 py-2 text-sm"
            value={form.displayOrder}
            onChange={(e) => setForm((f) => ({ ...f, displayOrder: e.target.value }))}
          />
        </div>
      </EditorDrawer>
    </div>
  );
}
