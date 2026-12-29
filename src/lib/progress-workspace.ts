/**
 * Pure helpers for the Progress App workspace redesign.
 * Kept free of React/Prisma so they can be unit-tested in the node
 * vitest environment and shared between server and client code.
 */

/* ─────────────────────────── Workspace tabs ───────────────────────── */

export const WORKSPACE_TABS = [
  "overview",
  "structure",
  "plans",
  "boq",
  "photos",
  "team",
  "settings",
] as const;

export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

/** Legacy in-page anchors → their new tab so old links keep working. */
export const LEGACY_ANCHOR_TABS: Record<string, WorkspaceTab> = {
  "#site-structure": "structure",
  "#visual-plans": "plans",
  "#zone-mapper": "plans",
  "#site-assignments": "team",
};

const isWorkspaceTab = (v: string | null | undefined): v is WorkspaceTab =>
  (WORKSPACE_TABS as readonly string[]).includes(v ?? "");

/**
 * Resolve the active tab. An explicit valid `?tab=` always wins; a
 * legacy `#anchor` maps to its tab; anything else lands on Overview.
 */
export function resolveWorkspaceTab(
  tabParam: string | null | undefined,
  hash?: string | null
): WorkspaceTab {
  if (isWorkspaceTab(tabParam)) return tabParam;
  const mapped = hash ? LEGACY_ANCHOR_TABS[hash.toLowerCase()] : undefined;
  return mapped ?? "overview";
}

/* ─────────────────────── Status badge semantics ───────────────────── */

export interface BadgeTone {
  /** Stable key for tests/analytics (e.g. "completed", "neutral"). */
  tone: string;
  color: string;
}

export const WORKSPACE_COLORS = {
  completed: "#15803D",
  ongoing: "#B45309",
  hold: "#B91C1C",
  noWork: "#64748B",
  planned: "#0369A1",
  neutral: "#475569",
  selected: "#2563EB",
  brand: "#0F766E",
} as const;

/**
 * Unified badge tone. Ordinary `ACTIVE` records are deliberately
 * neutral — green is reserved for completed construction work.
 */
export function statusBadgeTone(status: string): BadgeTone {
  const key = status.trim().toUpperCase().replace(/[\s-]+/g, "_");
  switch (key) {
    case "COMPLETED":
      return { tone: "completed", color: WORKSPACE_COLORS.completed };
    case "IN_PROGRESS":
    case "ONGOING":
      return { tone: "ongoing", color: WORKSPACE_COLORS.ongoing };
    case "ON_HOLD":
    case "HOLD":
      return { tone: "hold", color: WORKSPACE_COLORS.hold };
    case "PLANNED":
      return { tone: "planned", color: WORKSPACE_COLORS.planned };
    case "NOT_STARTED":
    case "NO_WORK":
    case "ARCHIVED":
      return { tone: "muted", color: WORKSPACE_COLORS.noWork };
    default:
      return { tone: "neutral", color: WORKSPACE_COLORS.neutral };
  }
}

/** Progress-bar fill colour: 100% green, >0 ongoing amber, 0 grey. */
export function progressBarColor(percent: number | null | undefined): string {
  if (percent == null) return "#E2E8F0";
  if (percent >= 100) return WORKSPACE_COLORS.completed;
  if (percent > 0) return WORKSPACE_COLORS.ongoing;
  return WORKSPACE_COLORS.noWork;
}

/* ─────────────────────── Mutation gating (RBAC) ───────────────────── */

/**
 * Which row-level mutations the current user may see. Client View-Only
 * sessions arrive with `canManage=false`, so every mutation control
 * (`+ New Site`, `Edit`, `Archive`, `+ Upload Drawing`, `Assign Staff`)
 * is hidden by simply honouring this list.
 */
export function siteRowActions(
  canManage: boolean,
  status: string
): Array<"edit" | "archive" | "restore"> {
  if (!canManage) return [];
  return status === "ARCHIVED" ? ["edit", "restore"] : ["edit", "archive"];
}

/* ─────────────────────── Sites list URL state ─────────────────────── */

export interface SitesListQuery {
  search?: string;
  status?: string;
  workType?: string;
  serviceType?: string;
  page?: number;
}

/** Build the `?search=&status=…` query string for the sites list. */
export function sitesQueryString(q: SitesListQuery): string {
  const params = new URLSearchParams();
  if (q.search?.trim()) params.set("search", q.search.trim());
  if (q.status) params.set("status", q.status);
  if (q.workType) params.set("workType", q.workType);
  if (q.serviceType) params.set("serviceType", q.serviceType);
  if (q.page && q.page > 1) params.set("page", String(q.page));
  const s = params.toString();
  return s ? `?${s}` : "";
}

/** Active filter chips, in display order, for the toolbar. */
export function activeFilterChips(
  q: SitesListQuery
): Array<{ key: keyof SitesListQuery; value: string }> {
  return (["status", "workType", "serviceType"] as const)
    .filter((k) => !!q[k])
    .map((key) => ({ key, value: String(q[key]) }));
}

/* ─────────────────────── Site form validation ─────────────────────── */

export interface SiteDraft {
  siteCode: string;
  siteName: string;
  latitude?: string;
  longitude?: string;
}

/**
 * Inline field errors for the site drawer. `isEdit` skips the code
 * check because the field is disabled/immutable while editing.
 */
export function validateSiteDraft(
  draft: SiteDraft,
  isEdit = false
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isEdit && !draft.siteCode.trim())
    errors.siteCode = "Site code is required.";
  if (!draft.siteName.trim()) errors.siteName = "Site name is required.";
  for (const [key, min, max] of [
    ["latitude", -90, 90],
    ["longitude", -180, 180],
  ] as const) {
    const raw = draft[key]?.trim();
    if (!raw) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max)
      errors[key] = `Enter a number between ${min} and ${max}.`;
  }
  return errors;
}

/* ───────────────────────── Needs Attention ────────────────────────── */

export interface AttentionItem {
  title: string;
  detail: string;
}

/**
 * The single next actionable setup item for the Overview "Needs
 * Attention" card, derived from the existing setup lifecycle.
 */
export function attentionItem(lifecycle: {
  complete: boolean;
  headline: string;
  steps: Array<{ status: string; title: string; detail: string }>;
} | null): AttentionItem | null {
  if (!lifecycle || lifecycle.complete) return null;
  const step =
    lifecycle.steps.find((s) => s.status === "current") ??
    lifecycle.steps.find((s) => s.status !== "done");
  if (step) return { title: step.title, detail: step.detail };
  return { title: lifecycle.headline, detail: "" };
}

/* ─────────────────── Tab resolution (wing/floor/flat) ─────────────── */

/** Generic `?tab=` resolver shared by all workspace shells. */
export function resolveTab<T extends string>(
  param: string | null | undefined,
  allowed: readonly T[],
  fallback: T
): T {
  return param && (allowed as readonly string[]).includes(param)
    ? (param as T)
    : fallback;
}

export const WING_TABS = ["building", "floors", "boq"] as const;
export type WingTab = (typeof WING_TABS)[number];
export const FLOOR_TABS = ["flats", "plan", "boq"] as const;
export type FloorTab = (typeof FLOOR_TABS)[number];
export const FLAT_TABS = ["rooms", "plan", "boq", "photos"] as const;
export type FlatTab = (typeof FLAT_TABS)[number];

/* ─────────────────── Hierarchy Explorer (lazy tree) ───────────────── */

/** One level of the location tree for filtering/search. */
export interface StructureNode {
  id: string;
  parentId: string | null;
  /** Display label, e.g. "Wing 2" / "Flat 31" / "Hall". */
  label: string;
}

export interface StructureTree {
  wings: StructureNode[];
  floors: StructureNode[];
  flats: StructureNode[];
  rooms: StructureNode[];
}

export const EMPTY_TREE: StructureTree = {
  wings: [],
  floors: [],
  flats: [],
  rooms: [],
};

export interface StructureFilterResult {
  /** Node ids that match the query, keyed like `wing:<id>`. */
  matched: Set<string>;
  /** Keys that must be expanded to reveal every match. */
  expanded: Set<string>;
  /** Node ids hidden by the filter (matched nodes' descendants stay). */
  visible: Set<string>;
}

/**
 * Filter the location tree by a case-insensitive substring. Matching
 * nodes stay visible together with all their ancestors (expanded) and
 * descendants. An empty query means "everything visible".
 */
export function filterStructureTree(
  tree: StructureTree,
  query: string
): StructureFilterResult {
  const q = query.trim().toLowerCase();
  const matched = new Set<string>();
  const expanded = new Set<string>();
  const visible = new Set<string>();
  if (!q) {
    for (const level of ["wings", "floors", "flats", "rooms"] as const)
      for (const n of tree[level])
        visible.add(`${level.slice(0, -1)}:${n.id}`);
    return { matched, expanded, visible };
  }

  const floorsByWing = new Map<string, StructureNode[]>();
  const flatsByFloor = new Map<string, StructureNode[]>();
  const roomsByFlat = new Map<string, StructureNode[]>();
  const push = (m: Map<string, StructureNode[]>, k: string, n: StructureNode) =>
    m.set(k, [...(m.get(k) ?? []), n]);
  for (const f of tree.floors) push(floorsByWing, f.parentId ?? "", f);
  for (const f of tree.flats) push(flatsByFloor, f.parentId ?? "", f);
  for (const r of tree.rooms) push(roomsByFlat, r.parentId ?? "", r);

  const floorById = new Map(tree.floors.map((f) => [f.id, f]));
  const flatById = new Map(tree.flats.map((f) => [f.id, f]));

  const markDescendants = (kind: string, id: string) => {
    const kids =
      kind === "wing"
        ? floorsByWing.get(id)
        : kind === "floor"
          ? flatsByFloor.get(id)
          : kind === "flat"
            ? roomsByFlat.get(id)
            : undefined;
    for (const k of kids ?? []) {
      const kk = kind === "wing" ? "floor" : kind === "floor" ? "flat" : "room";
      visible.add(`${kk}:${k.id}`);
      markDescendants(kk, k.id);
    }
  };

  const hit = (n: StructureNode) => n.label.toLowerCase().includes(q);

  for (const w of tree.wings) {
    if (!hit(w)) continue;
    matched.add(`wing:${w.id}`);
    visible.add(`wing:${w.id}`);
    markDescendants("wing", w.id);
  }
  for (const f of tree.floors) {
    if (!hit(f)) continue;
    matched.add(`floor:${f.id}`);
    visible.add(`floor:${f.id}`);
    if (f.parentId) {
      visible.add(`wing:${f.parentId}`);
      expanded.add(`wing:${f.parentId}`);
    }
    markDescendants("floor", f.id);
  }
  for (const f of tree.flats) {
    if (!hit(f)) continue;
    matched.add(`flat:${f.id}`);
    visible.add(`flat:${f.id}`);
    const floor = f.parentId ? floorById.get(f.parentId) : undefined;
    if (floor) {
      visible.add(`floor:${floor.id}`);
      expanded.add(`floor:${floor.id}`);
      if (floor.parentId) {
        visible.add(`wing:${floor.parentId}`);
        expanded.add(`wing:${floor.parentId}`);
      }
    }
    markDescendants("flat", f.id);
  }
  for (const r of tree.rooms) {
    if (!hit(r)) continue;
    matched.add(`room:${r.id}`);
    visible.add(`room:${r.id}`);
    const flat = r.parentId ? flatById.get(r.parentId) : undefined;
    if (flat) {
      visible.add(`flat:${flat.id}`);
      expanded.add(`flat:${flat.id}`);
      const floor = flat.parentId ? floorById.get(flat.parentId) : undefined;
      if (floor) {
        visible.add(`floor:${floor.id}`);
        expanded.add(`floor:${floor.id}`);
        if (floor.parentId) {
          visible.add(`wing:${floor.parentId}`);
          expanded.add(`wing:${floor.parentId}`);
        }
      }
    }
  }
  return { matched, expanded, visible };
}

/** Compact badge text for a tree node's rollup. */
export function nodeProgressLabel(percent: number | null | undefined): string {
  return percent == null ? "Not set up" : `${Math.round(percent)}%`;
}

/** Ordered work-status rows for the Overview breakdown card. */
export function workStatusRows(counts: {
  completed: number;
  inProgress: number;
  onHold: number;
  notStarted: number;
}): Array<{ label: string; count: number; color: string }> {
  return [
    { label: "Completed", count: counts.completed, color: WORKSPACE_COLORS.completed },
    { label: "Ongoing", count: counts.inProgress, color: WORKSPACE_COLORS.ongoing },
    { label: "On Hold", count: counts.onHold, color: WORKSPACE_COLORS.hold },
    { label: "No Work", count: counts.notStarted, color: WORKSPACE_COLORS.noWork },
  ];
}

/* ─────────────────────────── Plan Studio ─────────────────────────── */

export interface PlanZoneTone {
  fill: string;
  stroke: string;
}

/** Semantic zone colors: a zone's progress drives its canvas tint. */
export function planZoneTone(percent: number | null | undefined): PlanZoneTone {
  if (percent == null || percent <= 0) {
    return { fill: "rgba(100, 116, 139, 0.18)", stroke: "#64748B" };
  }
  if (percent >= 100) {
    return { fill: "rgba(21, 128, 61, 0.24)", stroke: "#15803D" };
  }
  return { fill: "rgba(180, 83, 9, 0.20)", stroke: "#B45309" };
}

export const PLAN_ZONE_SELECTED: PlanZoneTone = {
  fill: "rgba(37, 99, 235, 0.26)",
  stroke: "#2563EB",
};

export const PLAN_ZONE_LEGEND: Array<{ label: string; color: string }> = [
  { label: "Completed", color: "#15803D" },
  { label: "Ongoing", color: "#B45309" },
  { label: "On Hold", color: "#B91C1C" },
  { label: "No Work", color: "#64748B" },
];

/** "8 of 8 rooms mapped" — single header indicator replacing per-row badges. */
export function mappingSummary(
  mapped: number,
  total: number,
  noun: string
): string {
  const plural = total === 1 ? noun : `${noun}s`;
  return `${mapped} of ${total} ${plural.toLowerCase()} mapped`;
}

/** "Used on 3 floors" style usage text for the Drawing Library cards. */
export function planUsageLabel(usedBy: {
  sites: number;
  wings: number;
  floors: number;
  flats: number;
}): string {
  const parts: string[] = [];
  if (usedBy.sites) parts.push(`${usedBy.sites} site${usedBy.sites === 1 ? "" : "s"}`);
  if (usedBy.wings) parts.push(`${usedBy.wings} wing${usedBy.wings === 1 ? "" : "s"}`);
  if (usedBy.floors) parts.push(`${usedBy.floors} floor${usedBy.floors === 1 ? "" : "s"}`);
  if (usedBy.flats) parts.push(`${usedBy.flats} flat${usedBy.flats === 1 ? "" : "s"}`);
  return parts.length ? `Used on ${parts.join(", ")}` : "Not in use";
}

/** Primary CTA on the selected-zone inspector footer. */
export function zoneCtaLabel(childType: "WING" | "FLOOR" | "FLAT" | "ROOM"): string {
  return childType === "ROOM" ? "Open Checklist" : `Open ${childType.charAt(0) + childType.slice(1).toLowerCase()}`;
}

/* ─────────────────────── Room checklist workspace ─────────────────────── */

export const ACTIVITY_STATUS_TEXT: Record<string, string> = {
  NOT_STARTED: "No work",
  IN_PROGRESS: "Ongoing",
  ON_HOLD: "On hold",
  COMPLETED: "Completed",
};

export function activityStatusLabel(status: string): string {
  return ACTIVITY_STATUS_TEXT[status] ?? status;
}

/** Default table shows active rows only; archived rows toggle via `⋯`. */
export function splitRoomActivities<T extends { isActive?: boolean | null }>(
  list: T[]
): { active: T[]; archived: T[] } {
  const active: T[] = [];
  const archived: T[] = [];
  for (const a of list) (a.isActive === false ? archived : active).push(a);
  return { active, archived };
}

/** Primary row CTA per Android parity: Start / Resume; null = no primary. */
export function activityPrimaryAction(
  status: string,
  hasChecks: boolean
): { label: string; to: "IN_PROGRESS" } | null {
  if (status === "ON_HOLD") return { label: "Resume →", to: "IN_PROGRESS" };
  if (status === "NOT_STARTED" && hasChecks) {
    return { label: "Start →", to: "IN_PROGRESS" };
  }
  return null;
}

/** Total sub-checklist steps across a template's active items. */
export function templateStepTotal(
  items: Array<{ defaultCheckItems?: unknown }>
): number {
  return items.reduce(
    (n, i) => n + (Array.isArray(i.defaultCheckItems) ? i.defaultCheckItems.length : 0),
    0
  );
}

/** "No work → Ongoing" history transition text. */
export function historyTransitionLabel(
  previousStatus: string,
  newStatus: string
): string {
  return `${activityStatusLabel(previousStatus)} → ${activityStatusLabel(newStatus)}`;
}

export const ROOM_TABS = ["activities", "photos", "history"] as const;
export const TEMPLATE_TABS = ["activities", "rooms", "settings"] as const;

/* ─────────────────── BOQ / team / photo workspaces ─────────────────── */

/** Human-readable access badge for a site assignment. */
export function accessSummary(canView: boolean, canUpdate: boolean): string {
  if (canUpdate) return "View & Update";
  if (canView) return "View only";
  return "No access";
}

export interface GalleryPhotoShape {
  uploadedAt: string | Date;
  targetType: "SITE" | "FLAT" | "ROOM" | "ACTIVITY";
  roomActivity?: { activityNameSnapshot: string } | null;
  room?: {
    roomName: string;
    flat?: {
      flatNumber: string;
      floor?: {
        floorIdentifier: string;
        wing?: { name: string } | null;
      } | null;
    } | null;
  } | null;
  flat?: {
    flatNumber: string;
    floor?: {
      floorIdentifier: string;
      wing?: { name: string } | null;
    } | null;
  } | null;
}

/** Wing › Floor › Flat › Room chain resolved from the photo's target. */
export function photoLocation(p: GalleryPhotoShape): {
  wing?: string;
  floor?: string;
  flat?: string;
  room?: string;
} {
  const flatNode = p.room?.flat ?? p.flat ?? null;
  return {
    wing: flatNode?.floor?.wing?.name ?? undefined,
    floor: flatNode?.floor?.floorIdentifier ?? undefined,
    flat: flatNode?.flatNumber ?? undefined,
    room: p.room?.roomName ?? undefined,
  };
}

/** One-line location label, e.g. "Flat 31 · Hall". */
export function photoLocationLabel(p: GalleryPhotoShape): string {
  const loc = photoLocation(p);
  const parts: string[] = [];
  if (loc.flat) parts.push(`Flat ${loc.flat}`);
  if (loc.room) parts.push(loc.room);
  return parts.join(" · ") || "Site";
}

export interface PhotoFilters {
  wing?: string;
  floor?: string;
  flat?: string;
  room?: string;
  activity?: string;
  /** Exact IST day "YYYY-MM-DD". */
  date?: string;
}

export function photoMatchesFilters(
  p: GalleryPhotoShape,
  f: PhotoFilters
): boolean {
  const loc = photoLocation(p);
  if (f.wing && loc.wing !== f.wing) return false;
  if (f.floor && loc.floor !== f.floor) return false;
  if (f.flat && loc.flat !== f.flat) return false;
  if (f.room && loc.room !== f.room) return false;
  if (f.activity && p.roomActivity?.activityNameSnapshot !== f.activity)
    return false;
  if (f.date && photoDayKey(p.uploadedAt) !== f.date) return false;
  return true;
}

/** IST calendar day key for grouping ("YYYY-MM-DD"). */
export function photoDayKey(d: string | Date): string {
  const dt = typeof d === "string" ? new Date(d) : d;
  return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

const PHOTO_DAY_FMT: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
};

/** "Today" / "Yesterday" / "28 Dec 2026" group heading. */
export function photoDayLabel(dayKey: string, todayKey?: string): string {
  const today = todayKey ?? photoDayKey(new Date());
  if (dayKey === today) return "Today";
  const yesterday = photoDayKey(new Date(Date.now() - 86400000));
  if (!todayKey && dayKey === yesterday) return "Yesterday";
  return new Date(`${dayKey}T12:00:00Z`).toLocaleDateString(
    "en-IN",
    PHOTO_DAY_FMT
  );
}

/** Newest-first day groups for the gallery. */
export function groupPhotosByDay<T extends GalleryPhotoShape>(
  photos: T[]
): { day: string; photos: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const p of photos) {
    const day = photoDayKey(p.uploadedAt);
    const g = groups.get(day) ?? [];
    g.push(p);
    groups.set(day, g);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([day, ps]) => ({ day, photos: ps }));
}

/** Distinct non-empty values for one photo-filter dimension. */
export function photoFilterOptions(
  photos: GalleryPhotoShape[],
  field: "wing" | "floor" | "flat" | "room" | "activity"
): string[] {
  const values = new Set<string>();
  for (const p of photos) {
    const v =
      field === "activity"
        ? p.roomActivity?.activityNameSnapshot
        : photoLocation(p)[field];
    if (v) values.add(v);
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}
