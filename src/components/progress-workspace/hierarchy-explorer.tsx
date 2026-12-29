"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  DoorOpen,
  Home,
  Layers,
  Loader2,
  PanelLeft,
  Search,
} from "lucide-react";
import {
  getProgressFlats,
  getProgressFloors,
  getProgressRooms,
  getSiteStructureTree,
} from "@/lib/actions/progress-hierarchy";
import { getChildrenProgress } from "@/lib/actions/progress-activity";
import { floorDisplayLabel } from "@/lib/progress-floor-gen";
import {
  EMPTY_TREE,
  filterStructureTree,
  nodeProgressLabel,
  type StructureTree,
} from "@/lib/progress-workspace";
import { HierarchyChildren } from "@/app/dashboard/progress-app/hierarchy-children";
import type { RollupLike } from "@/app/dashboard/progress-app/progress-bar";
import { WingPanel } from "./wing-panel";

type Kind = "site" | "wing" | "floor" | "flat" | "room";
interface Selection {
  kind: Kind;
  id: string;
}

interface WingRow {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  _count?: { floors: number };
}
interface FloorRow {
  id: string;
  wingId?: string;
  floorIdentifier: string;
  displayName?: string | null;
  isActive: boolean;
  _count?: { flats: number };
}
interface FlatRow {
  id: string;
  floorId?: string;
  flatNumber: string;
  flatType?: string | null;
  isActive: boolean;
  _count?: { rooms: number };
}
interface RoomRow {
  id: string;
  flatId?: string;
  roomName: string;
  roomType?: string | null;
  isActive: boolean;
}

interface LevelCache {
  rows: (WingRow | FloorRow | FlatRow | RoomRow)[];
  progress: Record<string, RollupLike>;
}

interface Props {
  siteId: string;
  siteName: string;
  wings: WingRow[];
  progressMap: Record<string, RollupLike>;
  canManage: boolean;
}

const CHILD_FETCH: Record<
  "wing" | "floor" | "flat",
  (id: string) => Promise<{ success: boolean; data?: unknown[]; error?: string }>
> = {
  wing: (id) => getProgressFloors(id),
  floor: (id) => getProgressFlats(id),
  flat: (id) => getProgressRooms(id),
};
const CHILD_PROGRESS: Record<"wing" | "floor" | "flat", "floor" | "flat" | "room"> = {
  wing: "floor",
  floor: "flat",
  flat: "room",
};

const KIND_ICON: Record<Exclude<Kind, "site">, React.ReactNode> = {
  wing: <Building2 />,
  floor: <Layers />,
  flat: <Home />,
  room: <DoorOpen />,
};

const DETAIL_HREF: Record<Exclude<Kind, "site">, (id: string) => string> = {
  wing: (id) => `/dashboard/progress-app/wings/${id}`,
  floor: (id) => `/dashboard/progress-app/floors/${id}`,
  flat: (id) => `/dashboard/progress-app/flats/${id}`,
  room: (id) => `/dashboard/progress-app/rooms/${id}`,
};

/**
 * File-explorer-style hierarchy browser for the site Structure tab.
 * Children lazy-load on expand (two grouped queries per level); the
 * search box fetches a lightweight id/label tree on first use.
 */
export function HierarchyExplorer({
  siteId,
  siteName,
  wings,
  progressMap,
  canManage,
}: Props) {
  const [selection, setSelection] = useState<Selection>({ kind: "site", id: siteId });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState("");
  const [levels, setLevels] = useState<Map<string, LevelCache>>(new Map());
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [tree, setTree] = useState<StructureTree>(EMPTY_TREE);
  const treeLoaded = useRef(false);

  // ── lazy level loading ──────────────────────────────────────────────
  const ensureLevel = useCallback(
    async (kind: "wing" | "floor" | "flat", id: string) => {
      const key = `${kind}:${id}`;
      if (levels.has(key) || loading.has(key)) return;
      setLoading((s) => new Set(s).add(key));
      const [rowsRes, progRes] = await Promise.all([
        CHILD_FETCH[kind](id),
        getChildrenProgress(CHILD_PROGRESS[kind], id),
      ]);
      const levelData: LevelCache = {
        rows: (rowsRes.success ? rowsRes.data ?? [] : []) as LevelCache["rows"],
        progress: (progRes.success ? (progRes.data ?? {}) : {}) as Record<
          string,
          RollupLike
        >,
      };
      setLevels((prev) => new Map(prev).set(key, levelData));
      setLoading((s) => {
        const n = new Set(s);
        n.delete(key);
        return n;
      });

    },
    [levels, loading]
  );

  // ── search tree (fetched once, on first keystroke) ─────────────────
  useEffect(() => {
    if (!search.trim() || treeLoaded.current) return;
    treeLoaded.current = true;
    getSiteStructureTree(siteId).then((res) => {
      if (res.success && res.data) setTree(res.data as StructureTree);
    });
  }, [search, siteId]);

  const filter = useMemo(() => {
    const full: StructureTree = search.trim()
      ? tree
      : {
          wings: wings.map((w) => ({
            id: w.id,
            parentId: null,
            label: w.name || w.code,
          })),
          floors: [],
          flats: [],
          rooms: [],
        };
    return filterStructureTree(full, search);
  }, [search, tree, wings]);

  const searching = search.trim().length > 0;

  // ── expand / select ────────────────────────────────────────────────
  function keyFor(kind: Kind, id: string) {
    return `${kind}:${id}`;
  }

  function toggle(kind: "wing" | "floor" | "flat", id: string) {
    const key = keyFor(kind, id);
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
    if (!expanded.has(key)) ensureLevel(kind, id);
  }

  function select(kind: Kind, id: string) {
    setSelection({ kind, id });
    if (kind === "wing" || kind === "floor" || kind === "flat")
      ensureLevel(kind, id);
  }

  const level = useCallback(
    (kind: "wing" | "floor" | "flat", id: string): LevelCache =>
      levels.get(`${kind}:${id}`) ?? { rows: [], progress: {} },
    [levels]
  );
  const isVisible = (kind: Exclude<Kind, "site">, id: string) =>
    !searching || filter.visible.has(`${kind}:${id}`);
  const isExpanded = (kind: Kind, id: string) =>
    expanded.has(keyFor(kind, id)) ||
    (searching && filter.expanded.has(keyFor(kind, id)));

  // ── tree renderers ─────────────────────────────────────────────────
  function NodeBadge({ id, map }: { id: string; map: Record<string, RollupLike> }) {
    const pct = map[id]?.percent ?? null;
    return (
      <span className="pw-tree-badge" data-tone={pct == null ? "empty" : pct >= 100 ? "done" : pct > 0 ? "on" : "zero"}>
        {nodeProgressLabel(pct)}
      </span>
    );
  }

  function Row({
    kind,
    id,
    label,
    depth,
    hasKids,
    expandedNow,
    pctMap,
  }: {
    kind: Exclude<Kind, "site">;
    id: string;
    label: string;
    depth: number;
    hasKids: boolean;
    expandedNow: boolean;
    pctMap: Record<string, RollupLike>;
  }) {
    const selected = selection.kind === kind && selection.id === id;
    return (
      <div
        className={`pw-tree-row${selected ? " selected" : ""}`}
        style={{ paddingLeft: 10 + depth * 18 }}
        role="button"
        tabIndex={0}
        onClick={() => select(kind, id)}
        onKeyDown={(e) => e.key === "Enter" && select(kind, id)}
      >
        {hasKids ? (
          <button
            className="pw-tree-caret"
            aria-label={expandedNow ? "Collapse" : "Expand"}
            aria-expanded={expandedNow}
            onClick={(e) => {
              e.stopPropagation();
              toggle(kind as "wing", id);
            }}
          >
            {expandedNow ? <ChevronDown /> : <ChevronRight />}
          </button>
        ) : (
          <span className="pw-tree-caret" />
        )}
        {KIND_ICON[kind]}
        <span className="pw-tree-label">{label}</span>
        <NodeBadge id={id} map={pctMap} />
      </div>
    );
  }

  function renderFlat(flat: FlatRow, floorId: string, depth: number) {
    const lv = level("flat", flat.id);
    const rooms = lv.rows as RoomRow[];
    const kidsLoaded = levels.has(`flat:${flat.id}`);
    const open = isExpanded("flat", flat.id);
    return (
      <div key={flat.id}>
        <Row
          kind="flat"
          id={flat.id}
          label={`Flat ${flat.flatNumber}`}
          depth={depth}
          hasKids={(flat._count?.rooms ?? 0) > 0}
          expandedNow={open}
          pctMap={level("floor", floorId).progress}
        />
        {open && (
          <>
            {loading.has(`flat:${flat.id}`) && (
              <p className="pw-tree-loading" style={{ paddingLeft: 10 + (depth + 1) * 18 }}>
                <Loader2 /> Loading…
              </p>
            )}
            {rooms.filter((r) => isVisible("room", r.id)).map((r) => (
              <Row
                key={r.id}
                kind="room"
                id={r.id}
                label={r.roomName}
                depth={depth + 1}
                hasKids={false}
                expandedNow={false}
                pctMap={lv.progress}
              />
            ))}
            {kidsLoaded && rooms.length === 0 && (
              <p className="pw-tree-loading" style={{ paddingLeft: 10 + (depth + 1) * 18 }}>
                No rooms
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  function renderFloor(floor: FloorRow, wingId: string, depth: number) {
    const lv = level("floor", floor.id);
    const flats = lv.rows as FlatRow[];
    const kidsLoaded = levels.has(`floor:${floor.id}`);
    const open = isExpanded("floor", floor.id);
    return (
      <div key={floor.id}>
        <Row
          kind="floor"
          id={floor.id}
          label={floorDisplayLabel(floor.floorIdentifier, floor.displayName)}
          depth={depth}
          hasKids={(floor._count?.flats ?? 0) > 0}
          expandedNow={open}
          pctMap={level("wing", wingId).progress}
        />
        {open && (
          <>
            {loading.has(`floor:${floor.id}`) && (
              <p className="pw-tree-loading" style={{ paddingLeft: 10 + (depth + 1) * 18 }}>
                <Loader2 /> Loading…
              </p>
            )}
            {flats.filter((f) => isVisible("flat", f.id)).map((f) => renderFlat(f, floor.id, depth + 1))}
            {kidsLoaded && flats.length === 0 && (
              <p className="pw-tree-loading" style={{ paddingLeft: 10 + (depth + 1) * 18 }}>
                No flats
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  function renderWing(wing: WingRow) {
    const lv = level("wing", wing.id);
    const floors = lv.rows as FloorRow[];
    const kidsLoaded = levels.has(`wing:${wing.id}`);
    const open = isExpanded("wing", wing.id);
    return (
      <div key={wing.id}>
        <Row
          kind="wing"
          id={wing.id}
          label={wing.name || wing.code}
          depth={0}
          hasKids={(wing._count?.floors ?? 0) > 0 || true}
          expandedNow={open}
          pctMap={progressMap}
        />
        {open && (
          <>
            {loading.has(`wing:${wing.id}`) && (
              <p className="pw-tree-loading" style={{ paddingLeft: 28 }}>
                <Loader2 /> Loading…
              </p>
            )}
            {floors.filter((f) => isVisible("floor", f.id)).map((f) => renderFloor(f, wing.id, 1))}
            {kidsLoaded && floors.length === 0 && (
              <p className="pw-tree-loading" style={{ paddingLeft: 28 }}>
                No floors
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  // ── right panel per selection ──────────────────────────────────────
  const selKind = selection.kind;
  const selLevel =
    selKind === "wing" || selKind === "floor" || selKind === "flat"
      ? level(selKind, selection.id)
      : null;

  return (
    <div className="pw-explorer">
      {!collapsed && (
        <aside className="pw-tree">
          <div className="pw-tree-search">
            <Search />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search location..."
              aria-label="Search location"
            />
            <button
              className="pw-icon-btn"
              aria-label="Collapse panel"
              onClick={() => setCollapsed(true)}
            >
              <ChevronsLeft />
            </button>
          </div>
          <div className="pw-tree-body" role="tree">
            <div
              className={`pw-tree-row${selKind === "site" ? " selected" : ""}`}
              role="button"
              tabIndex={0}
              onClick={() => setSelection({ kind: "site", id: siteId })}
              onKeyDown={(e) =>
                e.key === "Enter" && setSelection({ kind: "site", id: siteId })
              }
            >
              <span className="pw-tree-caret" />
              <Building2 />
              <span className="pw-tree-label">{siteName}</span>
            </div>
            {wings.filter((w) => isVisible("wing", w.id)).map(renderWing)}
            {searching && filter.matched.size === 0 && (
              <p className="pw-tree-loading" style={{ paddingLeft: 10 }}>
                No locations match &quot;{search.trim()}&quot;.
              </p>
            )}
          </div>
        </aside>
      )}

      <section className="pw-explorer-panel">
        {collapsed && (
          <button
            className="pw-btn"
            style={{ marginBottom: 12 }}
            onClick={() => setCollapsed(false)}
          >
            <PanelLeft /> Show tree
          </button>
        )}

        {selKind === "site" && (
          <HierarchyChildren
            kind="wing"
            parentId={siteId}
            rows={wings as never}
            canManage={canManage}
            progressMap={progressMap as never}
            searchable
          />
        )}

        {selKind === "wing" && (
          <WingPanel
            wingId={selection.id}
            floors={(selLevel?.rows ?? []) as FloorRow[]}
            progressMap={selLevel?.progress ?? {}}
            canManage={canManage}
            mode="toggle"
          />
        )}

        {selKind === "floor" && (
          <>
            <div className="pw-between" style={{ marginBottom: 12 }}>
              <Link className="pw-link-btn" href={`${DETAIL_HREF.floor(selection.id)}?tab=plan`}>
                Open Floor Plan <ChevronRight />
              </Link>
              <Link className="pw-link-btn" href={DETAIL_HREF.floor(selection.id)}>
                Open Floor Details <ChevronRight />
              </Link>
            </div>
            <HierarchyChildren
              kind="flat"
              parentId={selection.id}
              rows={(selLevel?.rows ?? []) as never}
              canManage={canManage}
              progressMap={selLevel?.progress as never}
              searchable
            />
          </>
        )}

        {selKind === "flat" && (
          <>
            <div className="pw-between" style={{ marginBottom: 12 }}>
              <Link className="pw-link-btn" href={`${DETAIL_HREF.flat(selection.id)}?tab=plan`}>
                Open Flat Plan <ChevronRight />
              </Link>
              <Link className="pw-link-btn" href={DETAIL_HREF.flat(selection.id)}>
                Open Flat Details <ChevronRight />
              </Link>
            </div>
            <HierarchyChildren
              kind="room"
              parentId={selection.id}
              rows={(selLevel?.rows ?? []) as never}
              canManage={canManage}
              progressMap={selLevel?.progress as never}
              searchable
            />
          </>
        )}

        {selKind === "room" && (
          <section className="pw-card pw-pad" style={{ maxWidth: 420 }}>
            <h2 className="pw-h2">Room</h2>
            <p className="pw-sub" style={{ marginTop: 6 }}>
              Open the room checklist to update work items and steps.
            </p>
            <Link
              className="pw-btn-primary mt-4"
              style={{ display: "inline-flex" }}
              href={DETAIL_HREF.room(selection.id)}
            >
              Open Checklist <ChevronRight />
            </Link>
          </section>
        )}
      </section>
    </div>
  );
}
