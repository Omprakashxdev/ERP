"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Layers, Settings2 } from "lucide-react";
import {
  getProgressFlats,
} from "@/lib/actions/progress-hierarchy";
import { getChildrenProgress } from "@/lib/actions/progress-activity";
import { floorDisplayLabel } from "@/lib/progress-floor-gen";
import { ProgressBar } from "./ui";
import {
  ApartmentTower,
  TowerFloor,
} from "@/app/dashboard/progress-app/apartment-tower";
import { HierarchyChildren } from "@/app/dashboard/progress-app/hierarchy-children";
import { ConfigureFloors } from "@/app/dashboard/progress-app/wings/[wingId]/configure-floors";
import type { RollupLike } from "@/app/dashboard/progress-app/progress-bar";

interface FloorRow {
  id: string;
  floorIdentifier: string;
  displayName?: string | null;
  isActive: boolean;
  _count?: { flats: number };
}

interface FlatRow {
  id: string;
  flatNumber: string;
  flatType?: string | null;
  isActive: boolean;
  _count?: { rooms: number };
}

interface Props {
  wingId: string;
  floors: FloorRow[];
  progressMap: Record<string, RollupLike>;
  canManage: boolean;
  /**
   * "toggle" shows an internal [Building View]/[Floors] segmented
   * switch (Hierarchy Explorer); "building"/"floors" pin one view
   * (Wing page tabs).
   */
  mode?: "toggle" | "building" | "floors";
  /** Hide the Configure Floors button (e.g. inside the drawer itself). */
  hideConfigure?: boolean;
}

function floorLabel(f: FloorRow) {
  return floorDisplayLabel(f.floorIdentifier, f.displayName);
}

/**
 * Wing content shared by the site Hierarchy Explorer and the Wing page:
 * interactive Building Tower with a selectable floor detail panel, a
 * searchable floors list, and the Configure Floors EditorDrawer.
 */
export function WingPanel({
  wingId,
  floors,
  progressMap,
  canManage,
  mode = "toggle",
  hideConfigure,
}: Props) {
  const [view, setView] = useState<"building" | "floors">(
    mode === "floors" ? "floors" : "building"
  );
  const [configureOpen, setConfigureOpen] = useState(false);
  const [selectedFloorId, setSelectedFloorId] = useState<string | null>(
    floors[0]?.id ?? null
  );
  const [flats, setFlats] = useState<FlatRow[] | null>(null);
  const [flatProgress, setFlatProgress] = useState<Record<string, RollupLike>>(
    {}
  );
  const [flatsLoading, setFlatsLoading] = useState(false);
  const flatCache = useRef(new Map<string, { flats: FlatRow[]; progress: Record<string, RollupLike> }>());

  const showBuilding = mode === "building" || (mode === "toggle" && view === "building");
  const showFloors = mode === "floors" || (mode === "toggle" && view === "floors");

  // Lazy-load the selected floor's flats (cached per floor).
  const loadFlats = useCallback(
    async (floorId: string) => {
      const cached = flatCache.current.get(floorId);
      if (cached) {
        setFlats(cached.flats);
        setFlatProgress(cached.progress);
        return;
      }
      setFlatsLoading(true);
      const [flatsRes, progRes] = await Promise.all([
        getProgressFlats(floorId),
        getChildrenProgress("flat", floorId),
      ]);
      const rows = (flatsRes.success ? flatsRes.data ?? [] : []) as FlatRow[];
      const prog = (progRes.success ? progRes.data ?? {} : {}) as Record<
        string,
        RollupLike
      >;
      flatCache.current.set(floorId, { flats: rows, progress: prog });
      setFlats(rows);
      setFlatProgress(prog);
      setFlatsLoading(false);
    },
    []
  );

  useEffect(() => {
    if (selectedFloorId && showBuilding) loadFlats(selectedFloorId);
  }, [selectedFloorId, showBuilding, loadFlats]);

  const selectedFloor = floors.find((f) => f.id === selectedFloorId) ?? null;
  const towerFloors: TowerFloor[] = useMemo(
    () =>
      floors.map(
        (f): TowerFloor => ({
          key: f.id,
          floorIdentifier: f.floorIdentifier,
          displayName: f.displayName,
          flatsCount: f._count?.flats ?? 0,
          percent: progressMap[f.id]?.percent ?? null,
        })
      ),
    [floors, progressMap]
  );

  const selectedRooms =
    flats?.reduce((n, f) => n + (f._count?.rooms ?? 0), 0) ?? null;

  return (
    <div className="space-y-4">
      {(mode === "toggle" || !hideConfigure) && (
        <div className="pw-between">
          {mode === "toggle" ? (
            <div className="pw-segments">
              <button
                className={showBuilding ? "active" : ""}
                onClick={() => setView("building")}
              >
                Building View
              </button>
              <button
                className={showFloors ? "active" : ""}
                onClick={() => setView("floors")}
              >
                Floors
              </button>
            </div>
          ) : (
            <span />
          )}
          {!hideConfigure && canManage && (
            <button
              className="pw-btn"
              onClick={() => setConfigureOpen(true)}
            >
              <Settings2 /> Configure Floors
            </button>
          )}
        </div>
      )}

      {showBuilding &&
        (floors.length === 0 ? (
          <div className="pw-card pw-pad">
            <div className="pw-empty">
              No floors configured on this wing yet.
              {canManage && (
                <button
                  className="pw-btn-primary mt-3"
                  onClick={() => setConfigureOpen(true)}
                >
                  <Layers /> Configure Floors
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="pw-split">
            <section className="pw-card pw-pad">
              <ApartmentTower
                floors={towerFloors}
                maxHeight={560}
                selectedKey={selectedFloorId}
                onSelect={(f) => setSelectedFloorId(f.key)}
              />
            </section>
            <section className="pw-card pw-pad">
              {selectedFloor ? (
                <>
                  <div className="pw-between">
                    <h2 className="pw-h2">{floorLabel(selectedFloor)}</h2>
                    <StatusOrDash
                      percent={progressMap[selectedFloor.id]?.percent ?? null}
                    />
                  </div>
                  <div className="pw-detailgrid" style={{ marginTop: 12 }}>
                    <div className="pw-detail">
                      <span>Flats</span>
                      {selectedFloor._count?.flats ?? 0}
                    </div>
                    <div className="pw-detail">
                      <span>Rooms</span>
                      {selectedRooms ?? "—"}
                    </div>
                    <div className="pw-detail">
                      <span>Status</span>
                      {selectedFloor.isActive ? "Active" : "Inactive"}
                    </div>
                  </div>
                  <ProgressBar
                    value={progressMap[selectedFloor.id]?.percent ?? null}
                  />

                  <div className="pw-subhead" style={{ marginTop: 16 }}>
                    Flats on this floor
                  </div>
                  {flatsLoading ? (
                    <p className="pw-sub">Loading flats…</p>
                  ) : flats && flats.length > 0 ? (
                    <div className="pw-mini-list">
                      {flats.map((f) => {
                        const pct = flatProgress[f.id]?.percent ?? null;
                        return (
                          <Link
                            key={f.id}
                            href={`/dashboard/progress-app/flats/${f.id}`}
                          >
                            <span>Flat {f.flatNumber}</span>
                            <small>
                              {pct != null
                                ? `${Math.round(pct)}%`
                                : "Not set up"}
                            </small>
                          </Link>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="pw-sub">No flats on this floor yet.</p>
                  )}

                  <div className="pw-row" style={{ marginTop: 16 }}>
                    <Link
                      className="pw-btn"
                      href={`/dashboard/progress-app/floors/${selectedFloor.id}?tab=plan`}
                    >
                      Open Floor Plan <ArrowRight />
                    </Link>
                    <Link
                      className="pw-link-btn"
                      href={`/dashboard/progress-app/floors/${selectedFloor.id}`}
                    >
                      Open Floor Details <ArrowRight />
                    </Link>
                  </div>
                </>
              ) : (
                <p className="pw-empty">Select a floor in the tower.</p>
              )}
            </section>
          </div>
        ))}

      {showFloors && (
        <HierarchyChildren
          kind="floor"
          parentId={wingId}
          rows={floors as never}
          canManage={canManage}
          progressMap={progressMap as never}
          searchable
        />
      )}

      <ConfigureFloors
        wingId={wingId}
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

function StatusOrDash({ percent }: { percent: number | null }) {
  return (
    <strong className="text-sm">
      {percent != null ? `${Math.round(percent)}%` : "Not set up"}
    </strong>
  );
}
