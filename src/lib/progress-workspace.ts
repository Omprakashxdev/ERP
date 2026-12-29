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
