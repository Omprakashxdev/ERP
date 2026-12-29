"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { FLAT_TABS, resolveTab } from "@/lib/progress-workspace";
import { floorDisplayLabel } from "@/lib/progress-floor-gen";
import { flatDisplayLabel, wingDisplayLabel } from "@/lib/progress-labels";
import { WorkspaceHeader, WorkspaceTabs } from "./ui";
import { EntityActions } from "./entity-actions";
import { HierarchyChildren } from "@/app/dashboard/progress-app/hierarchy-children";
import { BOQReportWorkspace } from "./boq-report-workspace";
import { PlanStudio } from "./plan-studio";
import { PhotoGalleryWorkspace } from "./photo-gallery-workspace";
import type { RollupLike } from "@/app/dashboard/progress-app/progress-bar";

interface FlatData {
  id: string;
  flatNumber: string;
  flatType?: string | null;
  displayOrder: number;
  isActive: boolean;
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
}

interface RoomRow {
  id: string;
  roomName: string;
  roomType?: string | null;
  isActive: boolean;
}

interface Props {
  flat: FlatData;
  rooms: RoomRow[];
  progressMap: Record<string, RollupLike>;
  rollup: RollupLike | null;
  photos: unknown[];
  mapper: {
    siteId: string;
    plan: unknown;
    availablePlans: unknown[];
    children: unknown[];
  } | null;
  cloneSiblings: unknown[];
  cloneSourceSuffix: string | null;
  cloneSourceFlatType: string | null;
  canManage: boolean;
}

export function FlatWorkspace({
  flat,
  rooms,
  progressMap,
  rollup,
  photos,
  mapper,
  cloneSiblings,
  cloneSourceSuffix,
  cloneSourceFlatType,
  canManage,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = resolveTab(searchParams.get("tab"), FLAT_TABS, "rooms");
  const addRoomRef = useRef<(() => void) | null>(null);
  const [wantAddRoom, setWantAddRoom] = useState(false);

  const { floor } = flat;
  const { wing } = floor;
  const { site } = wing;
  const pct = rollup?.percent ?? null;
  const label = flatDisplayLabel(flat.flatNumber);

  function setTab(t: string) {
    router.push(`${pathname}?tab=${t}`);
  }

  function onAddRoom() {
    if (tab !== "rooms") {
      setWantAddRoom(true);
      setTab("rooms");
    } else addRoomRef.current?.();
  }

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
            {floorDisplayLabel(floor.floorIdentifier, floor.displayName)}
          </Link>,
          label,
        ]}
        title={label}
        meta={
          <>
            <span className={flat.isActive ? "" : "text-zinc-400"}>
              {flat.isActive ? "Active" : "Inactive"}
            </span>
            {flat.flatType && <span>{flat.flatType}</span>}
            <span>
              {rooms.length} rooms
              {pct != null ? ` · ${Math.round(pct)}%` : " · Not set up"}
            </span>
          </>
        }
      >
        {canManage && (
          <button className="pw-btn" onClick={onAddRoom}>
            <Plus /> Add Room
          </button>
        )}
        <EntityActions kind="flat" row={flat as never} canManage={canManage} />
      </WorkspaceHeader>

      <WorkspaceTabs
        current={tab}
        onChange={setTab}
        tabs={[
          { key: "rooms", label: `Rooms (${rooms.length})` },
          { key: "plan", label: "Flat Plan" },
          { key: "boq", label: "BOQ & Reports" },
          { key: "photos", label: `Photos (${photos.length})` },
        ]}
      />

      {tab === "rooms" && (
        <HierarchyChildren
          kind="room"
          parentId={flat.id}
          rows={rooms as never}
          canManage={canManage}
          progressMap={progressMap as never}
          searchable
          registerAdd={(fn) => {
            addRoomRef.current = fn;
            if (wantAddRoom) {
              setWantAddRoom(false);
              fn();
            }
          }}
        />
      )}
      {tab === "plan" &&
        (mapper ? (
          <PlanStudio
            parentType="FLAT"
            parentId={flat.id}
            childType="ROOM"
            siteId={site.id}
            plan={mapper.plan as never}
            availablePlans={mapper.availablePlans as never}
            items={mapper.children as never}
            canManage={canManage}
            cloneLevel="FLAT"
            cloneSiblings={cloneSiblings as never}
            cloneSourceWingCode={wing.code}
            cloneSourceSuffix={cloneSourceSuffix}
            cloneSourceFlatType={cloneSourceFlatType}
          />
        ) : (
          <p className="pw-empty">No flat plan uploaded yet.</p>
        ))}
      {tab === "boq" && (
        <BOQReportWorkspace
          scope={{ flatId: flat.id }}
          scopeLabel={label}
          views={["room"]}
          title={`${wing.code} flat ${flat.flatNumber}`}
        />
      )}
      {tab === "photos" && (
        <PhotoGalleryWorkspace
          photos={photos as never}
          level="flat"
          siteName={site.siteName}
        />
      )}
    </div>
  );
}
