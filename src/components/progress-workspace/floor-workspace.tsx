"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { FLOOR_TABS, resolveTab } from "@/lib/progress-workspace";
import { floorDisplayLabel } from "@/lib/progress-floor-gen";
import { wingDisplayLabel } from "@/lib/progress-labels";
import { WorkspaceHeader, WorkspaceTabs } from "./ui";
import { EntityActions } from "./entity-actions";
import { HierarchyChildren } from "@/app/dashboard/progress-app/hierarchy-children";
import { QuantityRollupCard } from "@/components/progress-app/quantity-rollup-card";
import { VisualPlanMapper } from "@/app/dashboard/progress-app/visual-plan-mapper";
import type { RollupLike } from "@/app/dashboard/progress-app/progress-bar";

interface FloorData {
  id: string;
  floorIdentifier: string;
  displayName?: string | null;
  displayOrder: number;
  isActive: boolean;
  wing: {
    id: string;
    code: string;
    name: string;
    site: { id: string; siteCode: string; siteName: string };
  };
}

interface FlatRow {
  id: string;
  flatNumber: string;
  flatType?: string | null;
  isActive: boolean;
  _count?: { rooms: number };
}

interface Props {
  floor: FloorData;
  flats: FlatRow[];
  progressMap: Record<string, RollupLike>;
  rollup: RollupLike | null;
  mapper: {
    siteId: string;
    plan: unknown;
    availablePlans: unknown[];
    children: unknown[];
  } | null;
  cloneSiblings: unknown[];
  canManage: boolean;
}

export function FloorWorkspace({
  floor,
  flats,
  progressMap,
  rollup,
  mapper,
  cloneSiblings,
  canManage,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = resolveTab(searchParams.get("tab"), FLOOR_TABS, "flats");
  const addFlatRef = useRef<(() => void) | null>(null);
  const [wantAddFlat, setWantAddFlat] = useState(false);

  const { wing, wing: { site } } = floor;
  const roomCount = flats.reduce((n, f) => n + (f._count?.rooms ?? 0), 0);
  const pct = rollup?.percent ?? null;
  const label = floorDisplayLabel(floor.floorIdentifier, floor.displayName);

  function setTab(t: string) {
    router.push(`${pathname}?tab=${t}`);
  }

  function onAddFlat() {
    if (tab !== "flats") {
      setWantAddFlat(true);
      setTab("flats");
    } else addFlatRef.current?.();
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
          label,
        ]}
        title={label}
        meta={
          <>
            <span className={floor.isActive ? "" : "text-zinc-400"}>
              {floor.isActive ? "Active" : "Inactive"}
            </span>
            <span>
              {flats.length} flats · {roomCount} rooms
              {pct != null ? ` · ${Math.round(pct)}%` : " · Not set up"}
            </span>
          </>
        }
      >
        {canManage && (
          <button className="pw-btn" onClick={onAddFlat}>
            <Plus /> Add Flat
          </button>
        )}
        <EntityActions kind="floor" row={floor as never} canManage={canManage} />
      </WorkspaceHeader>

      <WorkspaceTabs
        current={tab}
        onChange={setTab}
        tabs={[
          { key: "flats", label: `Flats (${flats.length})` },
          { key: "plan", label: "Floor Plan" },
          { key: "boq", label: "BOQ & Reports" },
        ]}
      />

      {tab === "flats" && (
        <HierarchyChildren
          kind="flat"
          parentId={floor.id}
          rows={flats as never}
          canManage={canManage}
          progressMap={progressMap as never}
          searchable
          registerAdd={(fn) => {
            addFlatRef.current = fn;
            if (wantAddFlat) {
              setWantAddFlat(false);
              fn();
            }
          }}
        />
      )}
      {tab === "plan" &&
        (mapper ? (
          <VisualPlanMapper
            parentType="FLOOR"
            parentId={floor.id}
            childType="FLAT"
            siteId={site.id}
            plan={mapper.plan as never}
            availablePlans={mapper.availablePlans as never}
            items={mapper.children as never}
            canManage={canManage}
            cloneLevel="FLOOR"
            cloneSiblings={cloneSiblings as never}
            cloneSourceWingCode={wing.code}
          />
        ) : (
          <p className="pw-empty">No floor plan uploaded yet.</p>
        ))}
      {tab === "boq" && (
        <QuantityRollupCard
          scope={{ floorId: floor.id }}
          views={["flat", "room"]}
          title={`${wing.code} floor ${floor.floorIdentifier}`}
        />
      )}
    </div>
  );
}
