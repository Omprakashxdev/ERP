"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  TransformComponent,
  TransformWrapper,
  useControls,
  useTransformEffect,
} from "react-zoom-pan-pinch";
import { toast } from "sonner";
import { wingDisplayLabel } from "@/lib/progress-labels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  assignVisualPlan,
  deleteHotspot,
  uploadVisualPlan,
  upsertHotspot,
  type CloneSibling,
  type MapperChild,
  type MapperPlan,
} from "@/lib/actions/progress-visual-plan";
import {
  createProgressWing,
  createProgressFloor,
  createProgressFlat,
  createProgressRoom,
} from "@/lib/actions/progress-hierarchy";
import {
  boundsToPoints,
  edgeMidpoint,
  insertPolygonVertex,
  isMeaningfulDrag,
  movePolygonVertex,
  PlanPoint,
  pointInPolygon,
  pointsToSvg,
  pointerToNormalized,
  polygonCentroid,
  rectBoundsOf,
  rectCentroid,
  rectHandlePoints,
  type RectHandle,
  rectToPoints,
  removePolygonVertex,
  resizeRect,
  translatePoints,
} from "@/lib/visual-plan-geometry";
import { withBasePath } from "@/lib/base-path";
import {
  ArrowRight,
  BoxSelect,
  CheckCircle2,
  Check,
  Copy,
  Eraser,
  Eye,
  Hand,
  ImagePlus,
  Layers,
  Loader2,
  Map as MapIcon,
  Maximize,
  Minimize,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Search,
  Spline,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { CloneLayoutDialog } from "./clone-plan-dialog";
import { getChildrenProgress } from "@/lib/actions/progress-activity";
import {
  mappingSummary,
  planZoneTone,
  PLAN_ZONE_LEGEND,
  PLAN_ZONE_SELECTED,
  zoneCtaLabel,
} from "@/lib/progress-workspace";
import { ConfirmAction, MoreMenu } from "@/components/progress-workspace/ui";

export type ParentType = "SITE" | "WING" | "FLOOR" | "FLAT";
export type ChildType = "WING" | "FLOOR" | "FLAT" | "ROOM";

const CHILD_NOUN: Record<ChildType, string> = {
  WING: "Wing",
  FLOOR: "Floor",
  FLAT: "Flat",
  ROOM: "Room",
};

const CHILD_ROUTE: Record<ChildType, string> = {
  WING: "wings",
  FLOOR: "floors",
  FLAT: "flats",
  ROOM: "rooms",
};

const NEXT_NOUN: Partial<Record<ChildType, string>> = {
  WING: "floors",
  FLOOR: "flats",
  FLAT: "rooms",
};

const LEVEL_LABELS: Record<ParentType, string> = {
  SITE: "Site Master Plan (for mapping Wings)",
  WING: "Wing / Block Elevation (for mapping Floors)",
  FLOOR: "Floor Plan (for mapping Flats)",
  FLAT: "Flat Layout (for mapping Rooms)",
};

type Mode = "box" | "poly" | "pan" | "select";

interface VisualPlanMapperProps {
  parentType: ParentType;
  parentId: string;
  childType: ChildType;
  siteId: string;
  plan: MapperPlan | null;
  availablePlans: MapperPlan[];
  items: MapperChild[];
  canManage: boolean;
  /** When set, shows the "Copy Layout …" button. */
  cloneLevel?: "FLOOR" | "FLAT";
  cloneSiblings?: CloneSibling[];
  cloneSourceWingCode?: string;
  cloneSourceSuffix?: string | null;
  cloneSourceFlatType?: string | null;
  /** Plan Studio chrome: toolbar + view/edit modes + zone inspector. */
  studio?: boolean;
  /** Renders the Drawing Library modal (supplied by PlanStudio). */
  renderLibrary?: (p: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    siteId: string;
    level: ParentType;
    currentPlanId: string | null;
    canManage: boolean;
    onApply: (planId: string) => Promise<void> | void;
  }) => React.ReactNode;
}

const ZONE_FILL = "rgba(37, 99, 235, 0.20)";
const ZONE_STROKE = "#2563eb";
const ZONE_ACTIVE_FILL = "rgba(16, 185, 129, 0.28)";
const ZONE_ACTIVE_STROKE = "#059669";
const PREVIEW_STROKE = "#dc2626";

export function VisualPlanMapper(props: VisualPlanMapperProps) {
  const {
    parentType,
    parentId,
    childType,
    siteId,
    availablePlans,
    canManage,
    cloneLevel,
    cloneSiblings,
    cloneSourceWingCode,
    cloneSourceSuffix,
    cloneSourceFlatType,
    studio,
    renderLibrary,
  } = props;
  const router = useRouter();
  const childNoun = CHILD_NOUN[childType];

  const [children, setChildren] = useState<MapperChild[]>(props.items);
  const [plan, setPlan] = useState<MapperPlan | null>(props.plan);
  useEffect(() => {
    setChildren(props.items);
    setPlan(props.plan);
  }, [props.items, props.plan]);

  const [mode, setMode] = useState<Mode>("box");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [planChoice, setPlanChoice] = useState<string>(plan?.id ?? "");

  // The applied plan may be filtered out of the level list (e.g. a stale
  // inactive row) — keep it selectable so the trigger shows its name, and
  // snap the choice back to the applied plan if it ever points at an id
  // that has no matching option (the picker would otherwise show the raw
  // cuid instead of a label).
  const planOptions = useMemo(() => {
    const list = [...availablePlans];
    if (plan && !list.some((p) => p.id === plan.id)) list.unshift(plan);
    return list;
  }, [availablePlans, plan]);

  useEffect(() => {
    if (planChoice && !planOptions.some((p) => p.id === planChoice)) {
      setPlanChoice(plan?.id ?? "");
    }
  }, [planOptions, planChoice, plan?.id]);

  // Radix only learns an item's text after the dropdown mounts once, so a
  // fresh page renders the raw plan id in the trigger — pass the label
  // explicitly to keep a name visible at all times.
  const selectedPlan = planOptions.find((p) => p.id === planChoice);
  const selectedPlanLabel = selectedPlan
    ? `${selectedPlan.name} (${selectedPlan.width}×${selectedPlan.height})`
    : undefined;
  const [applying, setApplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  // Geometry drawn while all children were already mapped — held until the
  // create dialog either attaches it to the new child or is cancelled.
  const [pendingGeom, setPendingGeom] = useState<{
    shape: "RECT" | "POLYGON";
    points: PlanPoint[];
    labelAnchor: PlanPoint;
  } | null>(null);

  // Drawing state (normalized coords).
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const [dragStart, setDragStart] = useState<PlanPoint | null>(null);
  const [dragNow, setDragNow] = useState<PlanPoint | null>(null);
  // Drag-to-move gesture on an existing zone: orig points + grab point,
  // preview points translate live, saved on release.
  const [move, setMove] = useState<{
    childId: string;
    orig: PlanPoint[];
    points: PlanPoint[];
    grab: PlanPoint;
    moved: boolean;
  } | null>(null);
  // Reshape mode: live-editing one mapped zone's handles. `points` is
  // the live preview; `prev` is the pre-drag geometry for Undo; every
  // completed drag auto-saves via upsertHotspot.
  const [reshape, setReshape] = useState<{
    childId: string;
    shape: "RECT" | "POLYGON";
    points: PlanPoint[];
    prev: PlanPoint[] | null;
  } | null>(null);
  const [reshapeSavedAt, setReshapeSavedAt] = useState(0);
  const [handleDrag, setHandleDrag] = useState<
    { kind: "rect"; handle: RectHandle } | { kind: "vertex"; index: number } | null
  >(null);
  const [polyPoints, setPolyPoints] = useState<PlanPoint[]>([]);
  const [cursor, setCursor] = useState<PlanPoint | null>(null);

  /* ── Plan Studio chrome state ── */
  const [viewMode, setViewMode] = useState<"view" | "edit">("view");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [childSearch, setChildSearch] = useState("");
  const [removePlanOpen, setRemovePlanOpen] = useState(false);
  const [removeZoneTarget, setRemoveZoneTarget] = useState<MapperChild | null>(
    null
  );
  const [reshapeRedo, setReshapeRedo] = useState<PlanPoint[] | null>(null);
  const [progressMap, setProgressMap] = useState<
    Record<
      string,
      { percent: number | null; completedActivities: number; totalActivities: number }
    >
  >({});

  // Studio mode colors zones by live child progress — fetched once per node.
  useEffect(() => {
    if (!studio) return;
    let dead = false;
    void getChildrenProgress(
      childType.toLowerCase() as "wing" | "floor" | "flat" | "room",
      parentId
    ).then((res) => {
      if (!dead && res.success) {
        setProgressMap(
          (res.data ?? {}) as Record<
            string,
            {
              percent: number | null;
              completedActivities: number;
              totalActivities: number;
            }
          >
        );
      }
    });
    return () => {
      dead = true;
    };
  }, [studio, childType, parentId]);

  // Escape exits studio fullscreen.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  const mappedCount = children.filter((c) => c.hotspot).length;
  const selectedChild = children.find((c) => c.id === selectedId) ?? null;
  const firstUnmapped = children.find((c) => !c.hotspot) ?? null;

  function showBanner(msg: string) {
    setBanner(msg);
    window.setTimeout(() => setBanner((b) => (b === msg ? null : b)), 4000);
  }

  // Escape exits reshape mode cleanly.
  useEffect(() => {
    if (!reshape) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitReshape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reshape?.childId]);

  function norm(e: { clientX: number; clientY: number }): PlanPoint {
    const rect = svgWrapRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    return pointerToNormalized(e.clientX, e.clientY, rect);
  }

  /** Create a child under this node and attach the stashed zone (if any). */
  async function createChildAndMap(rawName: string): Promise<boolean> {
    const name = rawName.trim();
    if (!name) {
      toast.error(`Enter a ${childNoun.toLowerCase()} name.`);
      return false;
    }
    setBusy(true);
    try {
      const order = children.length;
      let res: Awaited<ReturnType<typeof createProgressWing>>;
      if (childType === "WING") {
        const code = name.toUpperCase().replace(/[^A-Z0-9_\-. /]/g, "");
        res = await createProgressWing({
          siteId: parentId,
          code,
          name,
          displayOrder: order,
        });
      } else if (childType === "FLOOR") {
        res = await createProgressFloor({
          wingId: parentId,
          floorIdentifier: name,
          displayName: name,
          displayOrder: order,
        });
      } else if (childType === "FLAT") {
        res = await createProgressFlat({
          floorId: parentId,
          flatNumber: name,
          displayOrder: order,
        });
      } else {
        res = await createProgressRoom({
          flatId: parentId,
          roomName: name,
          displayOrder: order,
        });
      }
      if (!res.success || !res.data) {
        toast.error(res.error ?? `Could not create ${childNoun.toLowerCase()}.`);
        return false;
      }

      const newId = res.data.id;
      let zoneMapped = false;
      if (pendingGeom && plan) {
        const h = await upsertHotspot({
          planId: plan.id,
          targetType: childType,
          targetId: newId,
          geometry: {
            shape: pendingGeom.shape,
            points: pendingGeom.points,
            labelAnchor: pendingGeom.labelAnchor,
          },
        });
        zoneMapped = h.success;
        if (!h.success) {
          toast.warning(
            `${childNoun} created but the zone failed to save — draw it again for ${name}.`
          );
        }
      }
      setChildren((cs) => [
        ...cs,
        {
          id: newId,
          label: childType === "WING" ? wingDisplayLabel(name) : name,
          sublabel: null,
          hotspot: pendingGeom && zoneMapped ? pendingGeom : null,
        },
      ]);
      // Keep the new child selected only when it still needs a zone
      // (created via "+Add"); after a create-and-map, deselect so the
      // next drawn box creates the next child instead of redrawing this
      // one — that's what felt like fighting the green/blue states.
      setSelectedId(zoneMapped ? null : newId);
      setPendingGeom(null);
      toast.success(
        zoneMapped
          ? `${childNoun} "${name}" created and mapped`
          : `${childNoun} "${name}" created — draw a box to map it`
      );
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  /** Persist hotspot geometry for a child without touching selection. */
  async function persistGeometry(
    child: MapperChild,
    shape: "RECT" | "POLYGON",
    points: PlanPoint[]
  ): Promise<boolean> {
    if (!plan) return false;
    setBusy(true);
    const labelAnchor =
      shape === "RECT" ? rectCentroid(points) : polygonCentroid(points);
    const res = await upsertHotspot({
      planId: plan.id,
      targetType: childType,
      targetId: child.id,
      geometry: { shape, points, labelAnchor },
    });
    setBusy(false);
    if (!res.success) {
      toast.error(res.error);
      return false;
    }
    const geom = { shape, points, labelAnchor };
    setChildren((cs) =>
      cs.map((c) => (c.id === child.id ? { ...c, hotspot: geom } : c))
    );
    return true;
  }

  async function saveZone(
    child: MapperChild,
    shape: "RECT" | "POLYGON",
    points: PlanPoint[]
  ) {
    if (!plan) return;
    if (!(await persistGeometry(child, shape, points))) return;
    showBanner(`Saved ${child.label} location`);
    // Move to the next unmapped child for a smooth mapping session.
    const next = children.find((c) => c.id !== child.id && !c.hotspot);
    setSelectedId(next?.id ?? null);
    router.refresh();
  }

  /* ── reshape mode ── */

  function enterReshape(child: MapperChild) {
    if (!child.hotspot) return;
    setSelectedId(child.id);
    setHandleDrag(null);
    setReshape((rs) =>
      rs?.childId === child.id
        ? rs
        : {
            childId: child.id,
            shape: child.hotspot!.shape,
            points: child.hotspot!.points,
            prev: null,
          }
    );
  }

  function exitReshape() {
    setReshape(null);
    setHandleDrag(null);
    setReshapeRedo(null);
  }

  /** Persist the reshaped points; keep the session open + flash Saved. */
  async function persistReshape(points: PlanPoint[]) {
    const rs = reshape;
    if (!rs || !plan) return;
    const child = children.find((c) => c.id === rs.childId);
    if (!child) return;
    if (await persistGeometry(child, rs.shape, points)) {
      setReshapeSavedAt(Date.now());
      router.refresh();
    }
  }

  function undoReshape() {
    const prev = reshape?.prev;
    if (!prev || !reshape) return;
    setReshapeRedo(reshape.points);
    setReshape({ ...reshape, points: prev, prev: null });
    void persistReshape(prev);
  }

  /** Re-apply the geometry Undo just reverted (single-step redo). */
  function redoReshape() {
    if (!reshape || !reshapeRedo) return;
    const pts = reshapeRedo;
    setReshapeRedo(null);
    setReshape({ ...reshape, points: pts });
    void persistReshape(pts);
  }

  /** Start a reshape handle drag — records the pre-drag geometry so
   *  Undo can restore it, then tracks which handle is moving. */
  function startHandleDrag(
    e: React.PointerEvent<HTMLElement>,
    drag: { kind: "rect"; handle: RectHandle } | { kind: "vertex"; index: number }
  ) {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setReshape((rs) => (rs && !handleDrag ? { ...rs, prev: rs.points } : rs));
    setHandleDrag(drag);
  }

  /** Midpoint `+` press → insert a vertex there and keep dragging it. */
  function startMidpointDrag(e: React.PointerEvent<HTMLElement>, edgeIndex: number) {
    if (!reshape) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const at = edgeMidpoint(reshape.points, edgeIndex);
    setReshape((rs) =>
      rs
        ? {
            ...rs,
            prev: rs.points,
            points: insertPolygonVertex(rs.points, edgeIndex, at),
          }
        : rs
    );
    setHandleDrag({ kind: "vertex", index: edgeIndex + 1 });
  }

  /** Double-click / right-click a polygon vertex → remove it (>3 only). */
  function removeVertex(index: number) {
    if (!reshape) return;
    const points = removePolygonVertex(reshape.points, index);
    if (points === reshape.points) return;
    setReshape({ ...reshape, prev: reshape.points, points });
    void persistReshape(points);
  }

  /* ── pointer handlers on the drawing surface ── */

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!editOn || !plan || mode === "pan") return;
    if (mode === "poly") {
      setPolyPoints((pts) => [...pts, norm(e)]);
      return;
    }
    // Studio "Select" tool — click selects a zone, never draws or moves it.
    if (mode === "select") {
      const pt = norm(e);
      const hit = [...children]
        .reverse()
        .find(
          (c) => c.hotspot && pointInPolygon(pt, c.hotspot.points)
        );
      setSelectedId(hit?.id ?? null);
      return;
    }
    // Pressing inside an existing zone starts a move gesture instead of
    // drawing a new box — drag repositions it, a plain click opens
    // Reshape Mode for that zone.
    const pt = norm(e);
    const hit = [...children]
      .reverse()
      .find((c) => {
        const pts =
          reshape?.childId === c.id ? reshape.points : c.hotspot?.points;
        return pts != null && pointInPolygon(pt, pts);
      });
    if (hit?.hotspot) {
      setSelectedId(hit.id);
      setMove({
        childId: hit.id,
        orig:
          reshape?.childId === hit.id ? reshape.points : hit.hotspot.points,
        points:
          reshape?.childId === hit.id ? reshape.points : hit.hotspot.points,
        grab: pt,
        moved: false,
      });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    // First press on empty space while reshaping just exits reshape —
    // an accidental drag can't silently redraw the zone being edited.
    if (reshape) {
      exitReshape();
      return;
    }
    // Record the drag even when every child is mapped — on release the
    // create dialog lets the user add a new child for this exact zone.
    if (selectedChild == null && firstUnmapped) setSelectedId(firstUnmapped.id);
    setDragStart(pt);
    setDragNow(pt);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (mode === "poly") {
      setCursor(norm(e));
      return;
    }
    // Handle drags bubble up from the handle's pointer capture — update
    // the reshape preview live.
    if (handleDrag && reshape) {
      const pt = norm(e);
      setReshape((rs) => {
        if (!rs) return rs;
        if (handleDrag.kind === "vertex") {
          return {
            ...rs,
            points: movePolygonVertex(rs.points, handleDrag.index, pt),
          };
        }
        return {
          ...rs,
          points: boundsToPoints(
            resizeRect(rectBoundsOf(rs.points), handleDrag.handle, pt)
          ),
        };
      });
      return;
    }
    if (move) {
      const pt = norm(e);
      // Keep the whole shape inside the drawing — clamp the translation,
      // not the individual points (clamping points would deform it).
      const points = translatePoints(
        move.orig,
        pt[0] - move.grab[0],
        pt[1] - move.grab[1]
      );
      setMove({
        ...move,
        points,
        moved:
          move.moved ||
          Math.abs(pt[0] - move.grab[0]) + Math.abs(pt[1] - move.grab[1]) >
            0.002,
      });
      return;
    }
    if (dragStart) setDragNow(norm(e));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (handleDrag && reshape) {
      setHandleDrag(null);
      void persistReshape(reshape.points);
      return;
    }
    if (move) {
      const m = move;
      setMove(null);
      const child = children.find((c) => c.id === m.childId);
      if (!child?.hotspot) return;
      if (m.moved) {
        // Body-drag move: persist, then drop straight into reshape so
        // handles are right there for fine-tuning.
        void (async () => {
          if (await persistGeometry(child, child.hotspot!.shape, m.points)) {
            setReshapeSavedAt(Date.now());
            setReshape({
              childId: child.id,
              shape: child.hotspot!.shape,
              points: m.points,
              prev: reshape?.childId === child.id ? m.orig : null,
            });
            router.refresh();
          }
        })();
      } else {
        enterReshape(child); // plain click → Reshape Mode
      }
      return;
    }
    if (mode !== "box" || !dragStart) return;
    const end = norm(e);
    setDragStart(null);
    setDragNow(null);
    if (!isMeaningfulDrag(dragStart, end)) return; // accidental click
    const child = selectedId
      ? children.find((c) => c.id === selectedId)
      : firstUnmapped;
    const points = rectToPoints(dragStart, end);
    if (!child) {
      setPendingGeom({
        shape: "RECT",
        points,
        labelAnchor: rectCentroid(points),
      });
      setCreateOpen(true);
      return;
    }
    void saveZone(child, "RECT", points);
  }

  async function finishPolygon() {
    if (polyPoints.length < 3) return;
    const child = selectedId
      ? children.find((c) => c.id === selectedId)
      : firstUnmapped;
    const points = polyPoints;
    setPolyPoints([]);
    if (!child) {
      setPendingGeom({
        shape: "POLYGON",
        points,
        labelAnchor: polygonCentroid(points),
      });
      setCreateOpen(true);
      return;
    }
    await saveZone(child, "POLYGON", points);
  }

  async function removeZone(child: MapperChild) {
    setBusy(true);
    const res = await deleteHotspot({ targetType: childType, targetId: child.id });
    setBusy(false);
    if (!res.success) {
      toast.error(res.error);
      return;
    }
    if (reshape?.childId === child.id) exitReshape();
    setChildren((cs) =>
      cs.map((c) => (c.id === child.id ? { ...c, hotspot: null } : c))
    );
    showBanner(`Removed ${child.label} zone`);
    router.refresh();
  }

  async function applyPlan(planId: string | null) {
    setApplying(true);
    const res = await assignVisualPlan({
      targetType: parentType,
      targetId: parentId,
      visualPlanId: planId,
    });
    setApplying(false);
    if (!res.success) {
      toast.error(res.error);
      return;
    }
    toast.success(planId ? "Drawing applied" : "Drawing removed");
    router.refresh();
  }

  // Studio View mode disables every mutating gesture; the default layout
  // keeps the old behavior (drawing enabled whenever canManage).
  const editOn = canManage && (!studio || viewMode === "edit");

  const drawing = mode !== "pan" && editOn;

  function doneEditing() {
    setViewMode("view");
    exitReshape();
    setPolyPoints([]);
    setDragStart(null);
    setDragNow(null);
    setMove(null);
    setMode("select");
  }

  /* ═══════════════════════ Plan Studio layout ═══════════════════════ */
  if (studio) {
    const zoneTone = (c: MapperChild) =>
      c.id === selectedId
        ? PLAN_ZONE_SELECTED
        : planZoneTone(progressMap[c.id]?.percent);
    const q = childSearch.trim().toLowerCase();
    const listed = children.filter(
      (c) =>
        !q ||
        c.label.toLowerCase().includes(q) ||
        (c.sublabel ?? "").toLowerCase().includes(q)
    );
    const unmapped = listed.filter((c) => !c.hotspot);
    const mapped = listed.filter((c) => c.hotspot);
    const rows = editOn ? [...unmapped, ...mapped] : listed;
    const unmappedTotal = children.filter((c) => !c.hotspot).length;
    const selProgress = selectedChild
      ? progressMap[selectedChild.id]
      : undefined;
    const toolBtn = (
      m: Mode,
      label: string,
      icon: React.ReactNode
    ) => (
      <button
        type="button"
        title={label}
        className={`pw-tool${mode === m ? " on" : ""}`}
        onClick={() => {
          setMode(m);
          if (m === "poly") setPolyPoints([]);
          if (m !== "box") exitReshape();
        }}
      >
        {icon}
      </button>
    );

    return (
      <div
        className={`pw-studio${fullscreen ? " is-full" : ""}`}
        id="visual-plan"
      >
        {/* ── studio toolbar ── */}
        <div className="pw-studio-bar">
          <div className="pw-studio-bar-group">
            <MapIcon className="h-4 w-4 shrink-0 text-blue-700" />
            {canManage ? (
              <Select
                value={planChoice}
                onValueChange={(v) => {
                  const next = v ?? "";
                  setPlanChoice(next);
                  if (next && next !== plan?.id) void applyPlan(next);
                }}
              >
                <SelectTrigger className="pw-studio-select">
                  <SelectValue placeholder="No drawing applied">
                    {selectedPlanLabel ?? "No drawing applied"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {planOptions.length === 0 && (
                    <SelectItem value="__none" disabled>
                      No drawings uploaded yet
                    </SelectItem>
                  )}
                  {planOptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} ({p.width}×{p.height})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="pw-studio-planname">
                {plan ? plan.name : "No drawing applied"}
              </span>
            )}
            <button
              type="button"
              className="pw-btn"
              onClick={() => setLibraryOpen(true)}
            >
              <Layers className="h-4 w-4" /> Drawing Library
            </button>
          </div>
          <div className="pw-studio-bar-group">
            {canManage && (
              <div className="pw-seg">
                <button
                  type="button"
                  className={viewMode === "view" ? "on" : ""}
                  onClick={doneEditing}
                >
                  <Eye className="h-4 w-4" /> View
                </button>
                <button
                  type="button"
                  className={viewMode === "edit" ? "on" : ""}
                  onClick={() => {
                    setViewMode("edit");
                    setMode("select");
                  }}
                >
                  <Pencil className="h-4 w-4" /> Edit Zones
                </button>
              </div>
            )}
            <button
              type="button"
              className="pw-icon-btn"
              title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
              onClick={() => setFullscreen((f) => !f)}
            >
              {fullscreen ? (
                <Minimize className="h-4 w-4" />
              ) : (
                <Maximize className="h-4 w-4" />
              )}
            </button>
            {canManage && (
              <MoreMenu
                label="Plan actions"
                items={[
                  ...(cloneLevel && plan && mappedCount > 0
                    ? [
                        {
                          label:
                            cloneLevel === "FLOOR"
                              ? "Copy layout to similar floors"
                              : "Copy layout to similar flats",
                          icon: <Copy className="h-4 w-4" />,
                          onSelect: () => setCloneOpen(true),
                        },
                      ]
                    : []),
                  {
                    label: "Apply / Change drawing",
                    icon: <Layers className="h-4 w-4" />,
                    onSelect: () => setLibraryOpen(true),
                  },
                  ...(plan
                    ? [
                        {
                          label: "Remove drawing",
                          icon: <Trash2 className="h-4 w-4" />,
                          danger: true,
                          onSelect: () => setRemovePlanOpen(true),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </div>
        </div>

        {/* ── editing banner ── */}
        {editOn && (
          <div className="pw-studio-editbar">
            <Pencil className="h-4 w-4" />
            <span>
              <strong>Editing Zones</strong> — every draw, move and reshape
              saves automatically.
            </span>
            {reshape && reshapeSavedAt > 0 && (
              <span className="pw-saved-pill">Saved ✓</span>
            )}
            <button
              type="button"
              className="pw-btn-primary"
              onClick={doneEditing}
            >
              Done Editing
            </button>
          </div>
        )}
        {banner && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-[14px] font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4" /> {banner}
          </div>
        )}

        {!plan ? (
          <div className="pw-studio-empty">
            <MapIcon className="h-12 w-12 text-zinc-400" />
            <p className="text-lg font-semibold text-zinc-800">
              No drawing applied yet
            </p>
            <p className="text-sm text-zinc-500">
              Apply a {LEVEL_LABELS[parentType].toLowerCase()} from the
              library{canManage ? ", or upload a new one" : ""} to start
              viewing {childNoun.toLowerCase()} zones.
            </p>
            {canManage && (
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  className="pw-btn-primary"
                  onClick={() => setLibraryOpen(true)}
                >
                  <Layers className="h-4 w-4" /> Apply Drawing from Library
                </button>
                <button
                  type="button"
                  className="pw-btn"
                  onClick={() => setUploadOpen(true)}
                >
                  <ImagePlus className="h-4 w-4" /> Upload Drawing
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="pw-studio-body">
            {/* ── canvas ── */}
            <div className="pw-studio-canvas">
              {editOn && (
                <div className="pw-tool-rail">
                  {toolBtn("select", "Select", <MousePointer2 className="h-4 w-4" />)}
                  {toolBtn("pan", "Pan", <Hand className="h-4 w-4" />)}
                  {toolBtn("box", "Rectangle", <BoxSelect className="h-4 w-4" />)}
                  {toolBtn("poly", "Polygon", <Spline className="h-4 w-4" />)}
                  <span className="pw-tool-sep" />
                  <button
                    type="button"
                    title="Undo"
                    className="pw-tool"
                    disabled={
                      busy ||
                      (mode === "poly"
                        ? !polyPoints.length
                        : !reshape?.prev)
                    }
                    onClick={() =>
                      mode === "poly"
                        ? setPolyPoints((p) => p.slice(0, -1))
                        : undoReshape()
                    }
                  >
                    <Undo2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="Redo"
                    className="pw-tool"
                    disabled={busy || !reshapeRedo}
                    onClick={redoReshape}
                  >
                    <Redo2 className="h-4 w-4" />
                  </button>
                </div>
              )}

              {editOn && mode === "poly" && (
                <div className="pw-poly-chip">
                  <span>
                    {polyPoints.length} point{polyPoints.length === 1 ? "" : "s"}
                  </span>
                  <button
                    type="button"
                    onClick={finishPolygon}
                    disabled={polyPoints.length < 3 || busy}
                  >
                    <Check className="h-4 w-4" /> Finish
                  </button>
                  <button
                    type="button"
                    onClick={() => setPolyPoints([])}
                    disabled={!polyPoints.length}
                  >
                    <X className="h-4 w-4" /> Clear
                  </button>
                  <button type="button" onClick={() => setMode("select")}>
                    <X className="h-4 w-4" /> Cancel
                  </button>
                </div>
              )}

              {editOn && reshape && (
                <div className="pw-reshape-strip">
                  <Pencil className="h-4 w-4" />
                  <span>
                    Reshaping{" "}
                    <strong>
                      {children.find((c) => c.id === reshape.childId)?.label}
                    </strong>{" "}
                    — drag corners/edges, or drag inside to move.
                  </span>
                  <button
                    type="button"
                    onClick={undoReshape}
                    disabled={!reshape.prev || busy}
                  >
                    <Undo2 className="h-4 w-4" /> Undo
                  </button>
                  <button type="button" onClick={exitReshape}>
                    <Check className="h-4 w-4" /> Done
                  </button>
                </div>
              )}

              {editOn && !reshape && selectedChild && mode === "box" && (
                <p className="pw-draw-hint">
                  Now drawing for: <strong>{selectedChild.label}</strong>
                </p>
              )}

              <TransformWrapper
                key={plan.id}
                panning={{
                  disabled:
                    (viewMode === "edit" && mode !== "pan") ||
                    handleDrag != null ||
                    move != null,
                }}
                pinch={{ disabled: handleDrag != null || move != null }}
                wheel={{ disabled: handleDrag != null || move != null }}
                doubleClick={{ disabled: true }}
                minScale={0.4}
                maxScale={8}
              >
                <TransformComponent
                  wrapperClass="!w-full !h-full !overflow-hidden rounded-xl border border-zinc-300 bg-zinc-100"
                  contentClass="!w-full"
                >
                  <div
                    ref={svgWrapRef}
                    className="relative w-full select-none"
                    style={{
                      cursor:
                        viewMode === "view" || mode === "pan"
                          ? "grab"
                          : mode === "select"
                            ? "default"
                            : drawing
                              ? "crosshair"
                              : "default",
                      touchAction:
                        viewMode === "view" || mode === "pan" ? "auto" : "none",
                    }}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                  >
                    <img
                      src={withBasePath(`${plan.contentUrl}?v=${plan.contentHash}`)}
                      alt={plan.name}
                      className="block w-full"
                      draggable={false}
                    />
                    <svg
                      viewBox="0 0 1 1"
                      preserveAspectRatio="none"
                      className="absolute inset-0 h-full w-full"
                      style={{ pointerEvents: "auto" }}
                    >
                      {children.map((c) => {
                        if (!c.hotspot) return null;
                        const t = zoneTone(c);
                        return (
                          <polygon
                            key={c.id}
                            points={pointsToSvg(
                              move?.childId === c.id
                                ? move.points
                                : reshape?.childId === c.id
                                  ? reshape.points
                                  : c.hotspot.points
                            )}
                            fill={t.fill}
                            stroke={t.stroke}
                            strokeWidth={c.id === selectedId ? 0.004 : 0.002}
                            strokeLinejoin="round"
                            style={{
                              cursor:
                                viewMode === "view" ? "pointer" : "move",
                              pointerEvents: "auto",
                            }}
                            onClick={() => setSelectedId(c.id)}
                          />
                        );
                      })}
                      {dragStart && dragNow && (
                        <polygon
                          points={pointsToSvg(rectToPoints(dragStart, dragNow))}
                          fill="rgba(220, 38, 38, 0.12)"
                          stroke={PREVIEW_STROKE}
                          strokeWidth={0.0025}
                          strokeDasharray="0.006 0.004"
                        />
                      )}
                      {polyPoints.length > 0 && (
                        <>
                          <polyline
                            points={pointsToSvg(
                              cursor ? [...polyPoints, cursor] : polyPoints
                            )}
                            fill="rgba(220, 38, 38, 0.10)"
                            stroke={PREVIEW_STROKE}
                            strokeWidth={0.0025}
                          />
                          {polyPoints.map((p, i) => (
                            <circle
                              key={i}
                              cx={p[0]}
                              cy={p[1]}
                              r={0.006}
                              fill={PREVIEW_STROKE}
                            />
                          ))}
                        </>
                      )}
                    </svg>
                    {/* HTML label layer */}
                    <div className="pointer-events-none absolute inset-0">
                      {children.map((c) =>
                        c.hotspot ? (
                          <span
                            key={c.id}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 text-[12px] font-bold whitespace-nowrap shadow-sm ${
                              c.id === selectedId
                                ? "bg-blue-600 text-white"
                                : "bg-white/95 text-zinc-800 ring-1 ring-zinc-300"
                            }`}
                            style={{
                              left: `${
                                (move?.childId === c.id
                                  ? polygonCentroid(move.points)
                                  : reshape?.childId === c.id
                                    ? polygonCentroid(reshape.points)
                                    : c.hotspot.labelAnchor)[0] * 100
                              }%`,
                              top: `${
                                (move?.childId === c.id
                                  ? polygonCentroid(move.points)
                                  : reshape?.childId === c.id
                                    ? polygonCentroid(reshape.points)
                                    : c.hotspot.labelAnchor)[1] * 100
                              }%`,
                            }}
                          >
                            {c.label}
                          </span>
                        ) : null
                      )}
                    </div>
                    {reshape &&
                      mode !== "pan" &&
                      move?.childId !== reshape.childId &&
                      editOn && (
                        <ReshapeHandles
                          shape={reshape.shape}
                          points={reshape.points}
                          onRectHandleDown={(h, e) =>
                            startHandleDrag(e, { kind: "rect", handle: h })
                          }
                          onVertexDown={(i, e) =>
                            startHandleDrag(e, { kind: "vertex", index: i })
                          }
                          onMidpointDown={(i, e) => startMidpointDrag(e, i)}
                          onVertexRemove={removeVertex}
                        />
                      )}
                  </div>
                </TransformComponent>
                <StudioZoomBar />
              </TransformWrapper>
              <div className="pw-legend">
                {PLAN_ZONE_LEGEND.map((l) => (
                  <span key={l.label}>
                    <i style={{ background: l.color }} /> {l.label}
                  </span>
                ))}
              </div>
            </div>

            {/* ── zone inspector ── */}
            <aside className="pw-inspector">
              <div
                className={`pw-inspector-head${unmappedTotal > 0 ? " warn" : ""}`}
              >
                <p>{mappingSummary(mappedCount, children.length, childNoun)}</p>
                {unmappedTotal > 0 && (
                  <span>
                    {unmappedTotal} {childNoun.toLowerCase()}
                    {unmappedTotal === 1 ? "" : "s"} still unmapped
                  </span>
                )}
              </div>
              <div className="pw-inspector-search">
                <Search className="h-4 w-4" />
                <input
                  value={childSearch}
                  onChange={(e) => setChildSearch(e.target.value)}
                  placeholder={`Search ${childNoun.toLowerCase()}s…`}
                />
              </div>
              <div className="pw-inspector-list">
                {editOn && unmapped.length > 0 && (
                  <p className="pw-inspector-sec">Unmapped — select to draw</p>
                )}
                {rows.map((c) => {
                  const p = progressMap[c.id];
                  const t = c.hotspot ? zoneTone(c) : null;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`pw-inspector-row${c.id === selectedId ? " on" : ""}`}
                      onClick={() => setSelectedId(c.id)}
                    >
                      <i
                        className="pw-dot"
                        style={{
                          background: t ? t.stroke : "#f59e0b",
                        }}
                      />
                      <span className="pw-inspector-name">
                        {c.label}
                        {c.sublabel && <small>{c.sublabel}</small>}
                      </span>
                      <span className="pw-inspector-pct">
                        {p?.percent != null ? `${Math.round(p.percent)}%` : ""}
                      </span>
                    </button>
                  );
                })}
                {!rows.length && (
                  <p className="pw-inspector-none">
                    {q
                      ? `No ${childNoun.toLowerCase()}s match "${childSearch}".`
                      : `No active ${childNoun.toLowerCase()}s yet.`}
                  </p>
                )}
              </div>
              {selectedChild && (
                <div className="pw-inspector-foot">
                  <p className="pw-inspector-selname">{selectedChild.label}</p>
                  <p className="pw-inspector-selsub">
                    {selProgress && selProgress.totalActivities > 0
                      ? `${selProgress.completedActivities} of ${selProgress.totalActivities} completed`
                      : (selectedChild.sublabel ?? "")}
                  </p>
                  {editOn && selectedChild.hotspot && (
                    <div className="pw-inspector-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setMode("box");
                          enterReshape(selectedChild);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit Shape
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exitReshape();
                          setMode("box");
                        }}
                      >
                        <BoxSelect className="h-3.5 w-3.5" /> Redraw
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={busy}
                        onClick={() => setRemoveZoneTarget(selectedChild)}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    </div>
                  )}
                  {editOn && !selectedChild.hotspot && (
                    <p className="pw-inspector-drawhint">
                      Select the Rectangle or Polygon tool, then draw on the
                      canvas to map this {childNoun.toLowerCase()}.
                    </p>
                  )}
                  <button
                    type="button"
                    className="pw-btn-primary pw-inspector-cta"
                    onClick={() =>
                      router.push(
                        `/dashboard/progress-app/${CHILD_ROUTE[childType]}/${selectedChild.id}`
                      )
                    }
                  >
                    {zoneCtaLabel(childType)} <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              )}
              {canManage && viewMode === "edit" && (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  disabled={busy}
                  className="pw-inspector-add"
                >
                  <Plus className="h-4 w-4" /> Add {childNoun}
                </button>
              )}
            </aside>
          </div>
        )}

        <UploadPlanDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          siteId={siteId}
          level={parentType}
          onDone={() => router.refresh()}
        />

        <CreateChildDialog
          open={createOpen}
          onOpenChange={(v) => {
            setCreateOpen(v);
            if (!v) setPendingGeom(null);
          }}
          childNoun={childNoun}
          hasZone={pendingGeom != null}
          busy={busy}
          onSubmit={createChildAndMap}
        />

        {cloneLevel && (
          <CloneLayoutDialog
            open={cloneOpen}
            onOpenChange={setCloneOpen}
            level={cloneLevel}
            sourceId={parentId}
            siblings={cloneSiblings ?? []}
            sourceWingCode={cloneSourceWingCode}
            sourceSuffix={cloneSourceSuffix}
            sourceFlatType={cloneSourceFlatType}
          />
        )}

        <ConfirmAction
          open={removePlanOpen}
          title="Remove drawing?"
          description={`"${plan?.name}" will be unassigned from this ${parentType.toLowerCase()} — zones stay saved on the drawing.`}
          confirmLabel="Remove Drawing"
          danger
          busy={applying}
          onCancel={() => setRemovePlanOpen(false)}
          onConfirm={() => {
            setRemovePlanOpen(false);
            void applyPlan(null);
          }}
        />

        <ConfirmAction
          open={removeZoneTarget != null}
          title={`Remove ${removeZoneTarget?.label ?? ""} zone?`}
          description="The mapped area on the drawing will be deleted. You can redraw it later."
          confirmLabel="Remove Zone"
          danger
          busy={busy}
          onCancel={() => setRemoveZoneTarget(null)}
          onConfirm={() => {
            const t = removeZoneTarget;
            setRemoveZoneTarget(null);
            if (t) void removeZone(t);
          }}
        />

        {renderLibrary?.({
          open: libraryOpen,
          onOpenChange: setLibraryOpen,
          siteId,
          level: parentType,
          currentPlanId: plan?.id ?? null,
          canManage,
          onApply: (id) => applyPlan(id),
        })}
      </div>
    );
  }

  return (
    <Card className="shadow-sm" id="visual-plan">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-zinc-800">
            <MapIcon className="h-5 w-5 text-blue-600" />
            Visual Plan &amp; {childNoun} Zones
          </CardTitle>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Select value={planChoice} onValueChange={(v) => setPlanChoice(v ?? "")}>
                <SelectTrigger className="h-10 w-64 text-sm">
                  <SelectValue placeholder="Pick a drawing…">
                    {selectedPlanLabel}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {planOptions.length === 0 && (
                    <SelectItem value="__none" disabled>
                      No drawings uploaded yet
                    </SelectItem>
                  )}
                  {planOptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} ({p.width}×{p.height})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                onClick={() => applyPlan(planChoice || null)}
                disabled={applying || !planChoice || planChoice === plan?.id}
                className="h-10 gap-1.5 px-4 text-sm"
              >
                {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                Apply Drawing
              </Button>
              {plan && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => applyPlan(null)}
                  disabled={applying}
                  className="h-10 gap-1.5 px-4 text-sm"
                >
                  <Eraser className="h-4 w-4" /> Remove Drawing
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => setUploadOpen(true)}
                className="h-10 gap-1.5 px-4 text-sm"
              >
                <ImagePlus className="h-4 w-4" /> Upload New Drawing
              </Button>
              {cloneLevel && plan && mappedCount > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setCloneOpen(true)}
                  className="h-10 gap-1.5 px-4 text-sm"
                >
                  <Copy className="h-4 w-4" />
                  {cloneLevel === "FLOOR"
                    ? "Copy Layout & Flat Boxes to Other Floors"
                    : "Copy Layout & Room Boxes to Similar Flats"}
                </Button>
              )}
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* 3-step instruction bar */}
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-[15px] font-medium text-blue-900">
          Drag a box over each {childNoun.toLowerCase()} on the drawing —
          it maps the next unmapped one, or lets you create a new{" "}
          {childNoun.toLowerCase()} right there.
        </div>

        {banner && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-[15px] font-semibold text-emerald-800">
            <CheckCircle2 className="h-5 w-5" /> {banner}
          </div>
        )}

        {!plan ? (
          <div className="flex flex-col items-center gap-4 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 px-6 py-14 text-center">
            <MapIcon className="h-12 w-12 text-zinc-500" />
            <div>
              <p className="text-lg font-semibold text-zinc-800">
                No drawing assigned yet
              </p>
              <p className="mt-1 text-[15px] text-zinc-600">
                Pick an uploaded {LEVEL_LABELS[parentType].toLowerCase()} from the
                dropdown above, or upload a new drawing to start mapping{" "}
                {childNoun.toLowerCase()}s.
              </p>
            </div>
            {canManage && (
              <Button
                type="button"
                size="lg"
                onClick={() =>
                  availablePlans.length ? undefined : setUploadOpen(true)
                }
                className="h-12 gap-2 px-6 text-base"
                disabled={!availablePlans.length && !canManage}
                variant={availablePlans.length ? "default" : "default"}
              >
                {availablePlans.length ? (
                  <>
                    <Check className="h-5 w-5" /> Pick a drawing above
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-5 w-5" /> Upload New Drawing
                  </>
                )}
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[13fr_7fr]">
            {/* ── left: canvas ── */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {canManage && (
                  <>
                    <Button
                      type="button"
                      variant={mode === "box" ? "default" : "outline"}
                      onClick={() => setMode("box")}
                      className="h-10 gap-1.5 px-4 text-sm"
                    >
                      <BoxSelect className="h-4 w-4" /> Draw Box
                    </Button>
                    <Button
                      type="button"
                      variant={mode === "poly" ? "default" : "outline"}
                      onClick={() => {
                        setMode("poly");
                        setPolyPoints([]);
                        exitReshape();
                      }}
                      className="h-10 gap-1.5 px-4 text-sm"
                    >
                      <Spline className="h-4 w-4" /> Custom Shape
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant={mode === "pan" ? "default" : "outline"}
                  onClick={() => {
                    setMode("pan");
                    exitReshape();
                  }}
                  className="h-10 gap-1.5 px-4 text-sm"
                >
                  <Hand className="h-4 w-4" /> Move Image
                </Button>
                {mode === "poly" && (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5">
                    <span className="text-sm font-medium text-amber-900">
                      {polyPoints.length} point{polyPoints.length === 1 ? "" : "s"}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      onClick={finishPolygon}
                      disabled={polyPoints.length < 3 || busy}
                      className="h-8 gap-1 px-3"
                    >
                      <Check className="h-4 w-4" /> Finish Shape
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setPolyPoints((p) => p.slice(0, -1))}
                      disabled={!polyPoints.length}
                      className="h-8 gap-1 px-3"
                    >
                      <Redo2 className="h-4 w-4 rotate-180" /> Undo Last Point
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPolyPoints([]);
                        setMode("box");
                      }}
                      className="h-8 gap-1 px-3"
                    >
                      <X className="h-4 w-4" /> Cancel
                    </Button>
                  </div>
                )}
              </div>

              {/* reshape edit strip — floats above the drawing */}
              {reshape && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5">
                  <Pencil className="h-4 w-4 text-emerald-700" />
                  <span className="text-[15px] font-medium text-emerald-900">
                    Reshaping{" "}
                    <span className="font-bold">
                      {children.find((c) => c.id === reshape.childId)?.label}
                    </span>{" "}
                    — drag corners/edges to adjust, or drag inside to move.
                  </span>
                  {reshapeSavedAt > 0 && (
                    <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[13px] font-bold text-white">
                      Saved ✓
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={undoReshape}
                      disabled={!reshape.prev || busy}
                      className="h-9 gap-1.5 px-3 text-[14px]"
                    >
                      <Undo2 className="h-4 w-4" /> Undo
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={exitReshape}
                      className="h-9 gap-1.5 px-4 text-[14px]"
                    >
                      <Check className="h-4 w-4" /> Done
                    </Button>
                  </span>
                </div>
              )}

              {selectedChild && mode !== "pan" && !reshape && (
                <p className="text-[15px] font-medium text-blue-800">
                  Now drawing for: <span className="font-bold">{selectedChild.label}</span>
                </p>
              )}
              {!selectedChild && firstUnmapped && mode !== "pan" && !reshape && (
                <p className="text-[15px] font-medium text-zinc-600">
                  Start dragging to draw for{" "}
                  <span className="font-bold text-blue-800">{firstUnmapped.label}</span>{" "}
                  (or click a {childNoun.toLowerCase()} on the right first).
                </p>
              )}

              <TransformWrapper
                key={plan.id}
                panning={{
                  disabled:
                    mode !== "pan" || handleDrag != null || move != null,
                }}
                pinch={{
                  disabled:
                    mode !== "pan" || handleDrag != null || move != null,
                }}
                wheel={{
                  disabled:
                    mode !== "pan" || handleDrag != null || move != null,
                }}
                doubleClick={{ disabled: true }}
                minScale={0.4}
                maxScale={8}
              >
                <div className="mb-2">
                  <ZoomBar />
                </div>
                <TransformComponent
                  wrapperClass="!w-full !overflow-hidden rounded-xl border border-zinc-300 bg-zinc-100 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
                  contentClass="!w-full"
                >
                  <div
                    ref={svgWrapRef}
                    className="relative w-full select-none"
                    style={{
                      cursor:
                        mode === "pan" ? "grab" : drawing ? "crosshair" : "default",
                      touchAction: mode === "pan" ? "auto" : "none",
                    }}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                  >
                    <img
                      src={withBasePath(`${plan.contentUrl}?v=${plan.contentHash}`)}
                      alt={plan.name}
                      className="block w-full"
                      draggable={false}
                    />
                    <svg
                      viewBox="0 0 1 1"
                      preserveAspectRatio="none"
                      className="absolute inset-0 h-full w-full"
                      style={{ pointerEvents: mode === "pan" ? "none" : "auto" }}
                    >
                      {children.map((c) =>
                        c.hotspot ? (
                          <polygon
                            key={c.id}
                            points={pointsToSvg(
                              move?.childId === c.id
                                ? move.points
                                : reshape?.childId === c.id
                                  ? reshape.points
                                  : c.hotspot.points
                            )}
                            fill={
                              c.id === selectedId ? ZONE_ACTIVE_FILL : ZONE_FILL
                            }
                            stroke={
                              c.id === selectedId
                                ? ZONE_ACTIVE_STROKE
                                : ZONE_STROKE
                            }
                            strokeWidth={c.id === selectedId ? 0.004 : 0.002}
                            strokeLinejoin="round"
                            style={{ cursor: "move", pointerEvents: "auto" }}
                            onClick={() => setSelectedId(c.id)}
                          />
                        ) : null
                      )}
                      {dragStart && dragNow && (
                        <polygon
                          points={pointsToSvg(rectToPoints(dragStart, dragNow))}
                          fill="rgba(220, 38, 38, 0.12)"
                          stroke={PREVIEW_STROKE}
                          strokeWidth={0.0025}
                          strokeDasharray="0.006 0.004"
                        />
                      )}
                      {polyPoints.length > 0 && (
                        <>
                          <polyline
                            points={pointsToSvg(
                              cursor ? [...polyPoints, cursor] : polyPoints
                            )}
                            fill="rgba(220, 38, 38, 0.10)"
                            stroke={PREVIEW_STROKE}
                            strokeWidth={0.0025}
                          />
                          {polyPoints.map((p, i) => (
                            <circle
                              key={i}
                              cx={p[0]}
                              cy={p[1]}
                              r={0.006}
                              fill={PREVIEW_STROKE}
                            />
                          ))}
                        </>
                      )}
                    </svg>
                    {/* HTML label layer — never distorts with aspect ratio */}
                    <div className="pointer-events-none absolute inset-0">
                      {children.map((c) =>
                        c.hotspot ? (
                          <span
                            key={c.id}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-2.5 py-1 text-[13px] font-bold whitespace-nowrap shadow-sm ${
                              c.id === selectedId
                                ? "bg-emerald-600 text-white"
                                : "bg-white/95 text-blue-800 ring-1 ring-blue-300"
                            }`}
                            style={{
                              left: `${
                                (move?.childId === c.id
                                  ? polygonCentroid(move.points)
                                  : reshape?.childId === c.id
                                    ? polygonCentroid(reshape.points)
                                    : c.hotspot.labelAnchor)[0] * 100
                              }%`,
                              top: `${
                                (move?.childId === c.id
                                  ? polygonCentroid(move.points)
                                  : reshape?.childId === c.id
                                    ? polygonCentroid(reshape.points)
                                    : c.hotspot.labelAnchor)[1] * 100
                              }%`,
                            }}
                          >
                            {c.label}
                          </span>
                        ) : null
                      )}
                    </div>
                    {/* reshape handles — zoom-invariant HTML layer */}
                    {reshape &&
                      mode !== "pan" &&
                      move?.childId !== reshape.childId &&
                      canManage && (
                        <ReshapeHandles
                          shape={reshape.shape}
                          points={reshape.points}
                          onRectHandleDown={(h, e) =>
                            startHandleDrag(e, { kind: "rect", handle: h })
                          }
                          onVertexDown={(i, e) =>
                            startHandleDrag(e, { kind: "vertex", index: i })
                          }
                          onMidpointDown={(i, e) => startMidpointDrag(e, i)}
                          onVertexRemove={removeVertex}
                        />
                      )}
                  </div>
                </TransformComponent>
              </TransformWrapper>
            </div>

            {/* ── right: child list ── */}
            <div className="flex flex-col rounded-xl border border-zinc-200">
              <div className="border-b border-zinc-200 px-4 py-3">
                <p className="text-[15px] font-semibold text-zinc-800">
                  {mappedCount} of {children.length} {childNoun}s Mapped
                </p>
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-200">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{
                      width: `${children.length ? (mappedCount / children.length) * 100 : 0}%`,
                    }}
                  />
                </div>
                {children.length > 0 &&
                  mappedCount === children.length &&
                  NEXT_NOUN[childType] && (
                    <p className="mt-2 text-[13px] font-medium text-emerald-700">
                      All {childNoun.toLowerCase()}s mapped — open each one below
                      to map its {NEXT_NOUN[childType]}.
                    </p>
                  )}
              </div>
              <div className="max-h-[560px] flex-1 overflow-y-auto">
                {children.map((c) => (
                  <div
                    key={c.id}
                    className={`flex w-full items-center gap-3 border-b border-zinc-100 px-4 py-3.5 text-left transition-colors ${
                      c.id === selectedId ? "bg-blue-50" : "hover:bg-zinc-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate text-[16px] font-semibold text-zinc-900">
                        {c.label}
                      </span>
                      {c.sublabel && (
                        <span className="block truncate text-[14px] text-zinc-500">
                          {c.sublabel}
                        </span>
                      )}
                    </button>
                    {c.hotspot ? (
                      <Badge
                        variant="outline"
                        className="shrink-0 border-emerald-300 bg-emerald-50 text-emerald-700"
                      >
                        ✓ Mapped
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="shrink-0 border-amber-300 bg-amber-50 text-amber-700"
                      >
                        Not Mapped
                      </Badge>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      title={`Open ${c.label} — map its ${NEXT_NOUN[childType] ?? "details"} there`}
                      className="h-9 shrink-0 gap-1.5 px-3 text-[14px] font-semibold"
                      onClick={() =>
                        router.push(
                          `/dashboard/progress-app/${CHILD_ROUTE[childType]}/${c.id}`
                        )
                      }
                    >
                      {NEXT_NOUN[childType]
                        ? `Map ${NEXT_NOUN[childType]}`
                        : "Open"}
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                    {canManage && c.hotspot && (
                      <div className="flex shrink-0 gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          title={`Fine-tune ${c.label} shape — drag corners or move points`}
                          className={`h-9 gap-1 px-3 text-[14px] ${
                            reshape?.childId === c.id
                              ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                              : ""
                          }`}
                          onClick={() => {
                            setMode("box");
                            enterReshape(c);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit Shape
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1 px-3 text-[14px]"
                          onClick={() => {
                            exitReshape();
                            setSelectedId(c.id);
                            setMode("box");
                          }}
                        >
                          <BoxSelect className="h-3.5 w-3.5" /> Redraw
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1 px-3 text-[14px] text-red-600 hover:text-red-700"
                          onClick={() => removeZone(c)}
                          disabled={busy}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
                {!children.length && (
                  <p className="px-4 py-8 text-center text-sm text-zinc-500">
                    No active {childNoun.toLowerCase()}s on this node yet —
                    draw a box on the plan to create the first one.
                  </p>
                )}
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  disabled={busy}
                  className="flex items-center justify-center gap-2 border-t border-zinc-200 px-4 py-3 text-[15px] font-semibold text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Add {childNoun}
                </button>
              )}
            </div>
          </div>
        )}
      </CardContent>

      <UploadPlanDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        siteId={siteId}
        level={parentType}
        onDone={() => router.refresh()}
      />

      <CreateChildDialog
        open={createOpen}
        onOpenChange={(v) => {
          setCreateOpen(v);
          if (!v) setPendingGeom(null);
        }}
        childNoun={childNoun}
        hasZone={pendingGeom != null}
        busy={busy}
        onSubmit={createChildAndMap}
      />

      {cloneLevel && (
        <CloneLayoutDialog
          open={cloneOpen}
          onOpenChange={setCloneOpen}
          level={cloneLevel}
          sourceId={parentId}
          siblings={cloneSiblings ?? []}
          sourceWingCode={cloneSourceWingCode}
          sourceSuffix={cloneSourceSuffix}
          sourceFlatType={cloneSourceFlatType}
        />
      )}
    </Card>
  );
}

/* ─────────────────── create-child dialog ─────────────────────────── */

function CreateChildDialog({
  open,
  onOpenChange,
  childNoun,
  hasZone,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  childNoun: string;
  hasZone: boolean;
  busy: boolean;
  onSubmit: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  useEffect(() => {
    if (open) setName("");
  }, [open]);

  const nounLower = childNoun.toLowerCase();
  const placeholder =
    childNoun === "Wing"
      ? 'e.g. "Wing B"'
      : childNoun === "FLOOR"
        ? 'e.g. "Floor 03" or "Terrace"'
        : childNoun === "FLAT"
          ? 'e.g. "403"'
          : 'e.g. "Master Bedroom"';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">
            Add New {childNoun}
          </DialogTitle>
          <DialogDescription className="text-[15px]">
            {hasZone
              ? `The zone you drew will be attached to this new ${nounLower}.`
              : `A new ${nounLower} will be added to the list — draw a box on the plan to map it.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="new-child-name" className="text-[15px]">
            {childNoun} name
          </Label>
          <Input
            id="new-child-name"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !busy) {
                void onSubmit(name).then((ok) => ok && onOpenChange(false));
              }
            }}
            placeholder={placeholder}
            className="h-11 text-[15px]"
          />
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="h-11 px-5 text-[15px]"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() =>
              void onSubmit(name).then((ok) => ok && onOpenChange(false))
            }
            disabled={busy || !name.trim()}
            className="h-11 gap-1.5 px-5 text-[15px]"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            {hasZone ? `Create & Map ${childNoun}` : `Create ${childNoun}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ──────────────────────── upload dialog ──────────────────────────── */

export function UploadPlanDialog({
  open,
  onOpenChange,
  siteId,
  level,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  siteId: string;
  level: ParentType;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function pick(f: File | null) {
    setError(null);
    setFile(null);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
      setError("Please upload a PNG, JPG, or WebP image — PDFs are not supported.");
      return;
    }
    if (f.size > 15 * 1024 * 1024) {
      setError("This image is larger than 15 MB — please export a smaller copy.");
      return;
    }
    setFile(f);
    setPreview(URL.createObjectURL(f));
    if (!name) setName(f.name.replace(/\.[^.]+$/, ""));
  }

  async function submit() {
    if (!file) {
      setError("Please choose a drawing image first.");
      return;
    }
    if (!name.trim()) {
      setError("Please give the drawing a name.");
      return;
    }
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("name", name.trim());
    fd.append("level", level);
    const res = await uploadVisualPlan(siteId, fd);
    setBusy(false);
    if (!res.success) {
      setError(res.error ?? "Upload failed — please try again.");
      return;
    }
    toast.success(`Uploaded "${name.trim()}"`);
    setName("");
    setFile(null);
    setPreview(null);
    onOpenChange(false);
    onDone();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg">
            Upload New {level.charAt(0) + level.slice(1).toLowerCase()} Drawing
          </DialogTitle>
          <DialogDescription className="text-[15px]">
            {LEVEL_LABELS[level]} — PNG, JPG or WebP, up to 15 MB.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="plan-name" className="text-[15px]">Drawing name</Label>
            <Input
              id="plan-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                level === "SITE"
                  ? 'e.g. "Site Master Plan"'
                  : level === "WING"
                    ? 'e.g. "Wing B Elevation"'
                    : level === "FLOOR"
                      ? 'e.g. "Typical Floor Plan"'
                      : 'e.g. "3BHK Type A Layout"'
              }
              className="h-11 text-[15px]"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[15px]">Image file</Label>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => inputRef.current?.click()}
              className="h-11 w-full gap-2 text-[15px]"
            >
              <Upload className="h-4 w-4" />
              {file ? file.name : "Choose image…"}
            </Button>
            {preview && (
               
              <img
                src={preview}
                alt="Preview"
                className="max-h-56 w-full rounded-lg border border-zinc-200 object-contain bg-zinc-50"
              />
            )}
          </div>
          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[15px] font-medium text-red-700">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-10 px-4 text-sm"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={busy || !file}
            className="h-10 gap-1.5 px-5 text-sm"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Upload Drawing
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ─── zoom controls — must live inside a TransformWrapper ─── */

function ZoomBar() {
  const { zoomIn, zoomOut, resetTransform } = useControls();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" onClick={() => zoomIn(0.35, 200, "easeOut")} className="h-11 gap-1.5 px-4 text-[15px]">
        <ZoomIn className="h-4 w-4" /> Zoom In
      </Button>
      <Button type="button" variant="outline" onClick={() => zoomOut(0.35, 200, "easeOut")} className="h-11 gap-1.5 px-4 text-[15px]">
        <ZoomOut className="h-4 w-4" /> Zoom Out
      </Button>
      <Button type="button" variant="outline" onClick={() => resetTransform(200, "easeOut")} className="h-11 gap-1.5 px-4 text-[15px]">
        <Redo2 className="h-4 w-4" /> Reset View
      </Button>
    </div>
  );
}

/* ─────────────── reshape handles (zoom-invariant HTML layer) ─────────────── */

const RECT_HANDLE_CURSORS: Record<RectHandle, string> = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};

function ReshapeHandles({
  shape,
  points,
  onRectHandleDown,
  onVertexDown,
  onMidpointDown,
  onVertexRemove,
}: {
  shape: "RECT" | "POLYGON";
  points: PlanPoint[];
  onRectHandleDown: (h: RectHandle, e: React.PointerEvent<HTMLDivElement>) => void;
  onVertexDown: (index: number, e: React.PointerEvent<HTMLDivElement>) => void;
  onMidpointDown: (edgeIndex: number, e: React.PointerEvent<HTMLDivElement>) => void;
  onVertexRemove: (index: number) => void;
}) {
  // Live zoom level → counter-scale so handles stay ~13px with a ~26px
  // hit area at every zoom. useTransformEffect re-runs on every
  // transform tick (zoom/pan), keeping the sizes accurate.
  const [scale, setScale] = useState(1);
  useTransformEffect(({ state }) => {
    if (state.scale !== scale) setScale(state.scale);
  });
  const hit = 26 / scale;
  const vis = 13 / scale;
  const borderW = Math.max(1.6, 2 / scale);
  const dotR = vis * 0.32;

  function handleShell(
    key: string,
    x: number,
    y: number,
    cursor: string,
    onDown: (e: React.PointerEvent<HTMLDivElement>) => void,
    inner: React.ReactNode,
    extra?: React.HTMLAttributes<HTMLDivElement>
  ) {
    return (
      <div
        key={key}
        role="presentation"
        className="absolute flex items-center justify-center"
        style={{
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          width: hit,
          height: hit,
          transform: "translate(-50%,-50%)",
          pointerEvents: "auto",
          touchAction: "none",
          cursor,
        }}
        onPointerDown={onDown}
        {...extra}
      >
        {inner}
      </div>
    );
  }

  function solidHandle(
    key: string,
    x: number,
    y: number,
    cursor: string,
    onDown: (e: React.PointerEvent<HTMLDivElement>) => void,
    square = false,
    extra?: React.HTMLAttributes<HTMLDivElement>
  ) {
    return handleShell(
      key,
      x,
      y,
      cursor,
      onDown,
      <div
        style={{
          width: vis,
          height: vis,
          borderRadius: square ? borderW : "50%",
          background: "#ffffff",
          border: `${borderW}px solid #1d4ed8`,
          boxShadow: "0 1px 4px rgba(15,23,42,0.45)",
        }}
      />,
      extra
    );
  }

  const out: React.ReactNode[] = [];

  if (shape === "RECT") {
    const hp = rectHandlePoints(rectBoundsOf(points));
    for (const h of Object.keys(hp) as RectHandle[]) {
      const [x, y] = hp[h];
      out.push(
        solidHandle(
          `r-${h}`,
          x,
          y,
          RECT_HANDLE_CURSORS[h],
          (e) => onRectHandleDown(h, e),
          h.length === 2 // corners are squares, edges are circles
        )
      );
    }
  } else {
    // Subtle `+` midpoint handles — press one to insert a vertex there
    // and immediately drag it.
    for (let i = 0; i < points.length; i++) {
      const [mx, my] = edgeMidpoint(points, i);
      out.push(
        handleShell(
          `m-${i}`,
          mx,
          my,
          "copy",
          (e) => onMidpointDown(i, e),
          <div
            style={{
              width: vis * 0.85,
              height: vis * 0.85,
              borderRadius: "50%",
              background: "rgba(255,255,255,0.85)",
              border: `${borderW}px solid #94a3b8`,
              boxShadow: "0 1px 3px rgba(15,23,42,0.35)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#475569",
              fontSize: vis * 0.85,
              fontWeight: 800,
              lineHeight: 1,
            }}
          >
            +
          </div>
        )
      );
    }
    // Draggable vertex handles — double-click / right-click removes
    // (min 3 points enforced by the geometry helper).
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i];
      out.push(
        solidHandle(
          `v-${i}`,
          x,
          y,
          "grab",
          (e) => onVertexDown(i, e),
          false,
          {
            onDoubleClick: () => onVertexRemove(i),
            onContextMenu: (e) => {
              e.preventDefault();
              onVertexRemove(i);
            },
          }
        )
      );
    }
  }

  return (
    <div className="pointer-events-none absolute inset-0">
      {/* Body-move affordance dot at the centroid. */}
      <div
        className="absolute"
        style={{
          left: `${polygonCentroid(points)[0] * 100}%`,
          top: `${polygonCentroid(points)[1] * 100}%`,
          width: dotR * 2,
          height: dotR * 2,
          transform: "translate(-50%,-50%)",
          borderRadius: "50%",
          background: "#1d4ed8",
          opacity: 0.65,
        }}
      />
      {out}
    </div>
  );
}

/* ── studio floating zoom bar — lives inside a TransformWrapper ── */

function StudioZoomBar() {
  const { zoomIn, zoomOut, resetTransform } = useControls();
  const [scale, setScale] = useState(1);
  useTransformEffect(({ state }) => {
    if (state.scale !== scale) setScale(state.scale);
  });
  return (
    <div className="pw-zoom-bar">
      <button
        type="button"
        title="Zoom out"
        onClick={() => zoomOut(0.35, 200, "easeOut")}
      >
        <ZoomOut className="h-4 w-4" />
      </button>
      <span className="pw-zoom-pct">{Math.round(scale * 100)}%</span>
      <button
        type="button"
        title="Zoom in"
        onClick={() => zoomIn(0.35, 200, "easeOut")}
      >
        <ZoomIn className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="Fit to view"
        onClick={() => resetTransform(200, "easeOut")}
      >
        <Maximize className="h-4 w-4" /> Fit
      </button>
    </div>
  );
}
