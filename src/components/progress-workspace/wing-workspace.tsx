"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Settings2 } from "lucide-react";
import { resolveTab, WING_TABS } from "@/lib/progress-workspace";
import { wingDisplayLabel } from "@/lib/progress-labels";
import { WorkspaceHeader, WorkspaceTabs } from "./ui";
import { WingPanel } from "./wing-panel";
import { EntityActions } from "./entity-actions";
import { HierarchyChildren } from "@/app/dashboard/progress-app/hierarchy-children";
import { BOQReportWorkspace } from "./boq-report-workspace";
import { ConfigureFloors } from "@/app/dashboard/progress-app/wings/[wingId]/configure-floors";
import type { RollupLike } from "@/app/dashboard/progress-app/progress-bar";

interface WingData {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  displayOrder: number;
  isActive: boolean;
  site: { id: string; siteCode: string; siteName: string };
}

interface FloorRow {
  id: string;
  floorIdentifier: string;
  displayName?: string | null;
  isActive: boolean;
  _count?: { flats: number };
}

interface Props {
  wing: WingData;
  floors: FloorRow[];
  progressMap: Record<string, RollupLike>;
  rollup: RollupLike | null;
  canManage: boolean;
}

export function WingWorkspace({
  wing,
  floors,
  progressMap,
  rollup,
  canManage,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = resolveTab(searchParams.get("tab"), WING_TABS, "building");
  const [configureOpen, setConfigureOpen] = useState(false);

  const flatCount = floors.reduce((n, f) => n + (f._count?.flats ?? 0), 0);
  const roomCount = rollup
    ? rollup.configuredRooms + rollup.unconfiguredRooms
    : null;
  const pct = rollup?.percent ?? null;

  return (
    <div className="pw pb-20">
      <WorkspaceHeader
        path={[
          <Link key="sites" href="/dashboard/progress-app">Sites</Link>,
          <Link key="site" href={`/dashboard/progress-app/sites/${wing.site.id}`}>
            {wing.site.siteName}
          </Link>,
          wingDisplayLabel(wing.code),
        ]}
        title={wing.name || wingDisplayLabel(wing.code)}
        meta={
          <>
            <span className={wing.isActive ? "" : "text-zinc-400"}>
              {wing.isActive ? "Active" : "Inactive"}
            </span>
            <span>
              {floors.length} floors · {flatCount} flats
              {roomCount != null ? ` · ${roomCount} rooms` : ""}
              {pct != null ? ` · ${Math.round(pct)}%` : " · Not set up"}
            </span>
          </>
        }
      >
        {canManage && (
          <button className="pw-btn" onClick={() => setConfigureOpen(true)}>
            <Settings2 /> Configure Floors
          </button>
        )}
        <EntityActions kind="wing" row={wing as never} canManage={canManage} />
      </WorkspaceHeader>

      <WorkspaceTabs
        current={tab}
        onChange={(t) => router.push(`${pathname}?tab=${t}`)}
        tabs={[
          { key: "building", label: "Building View" },
          { key: "floors", label: `Floors (${floors.length})` },
          { key: "boq", label: "BOQ & Reports" },
        ]}
      />

      {tab === "building" && (
        <WingPanel
          wingId={wing.id}
          floors={floors}
          progressMap={progressMap}
          canManage={canManage}
          mode="building"
          hideConfigure
        />
      )}
      {tab === "floors" && (
        <HierarchyChildren
          kind="floor"
          parentId={wing.id}
          rows={floors as never}
          canManage={canManage}
          progressMap={progressMap as never}
          searchable
        />
      )}
      {tab === "boq" && (
        <BOQReportWorkspace
          scope={{ wingId: wing.id }}
          scopeLabel={wing.name || wingDisplayLabel(wing.code)}
          views={["floor", "flat", "room"]}
          title={`${wing.site.siteName} ${wing.code}`}
        />
      )}

      <ConfigureFloors
        wingId={wing.id}
        existing={floors.map((f) => ({
          floorIdentifier: f.floorIdentifier,
          displayName: f.displayName,
          flatsCount: f._count?.flats ?? 0,
        }))}
        canManage={canManage}
        open={configureOpen}
        onClose={() => setConfigureOpen(false)}
      />
    </div>
  );
}
