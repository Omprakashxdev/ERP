// Pure helpers for the senior-friendly Edit User -> Module Access UI.
// Plain .ts on purpose: no "use server", safe to import from client
// components. Mirrors defaultPermissions keys in src/lib/actions/permissions.ts.

export const REPORTS_RESOURCE = "reports";

export interface ModuleAccessGroup {
  key: string;
  title: string;
  blurb: string;
  resources: string[];
}

// Every resource key in defaultPermissions must appear exactly once here
// (reports is excluded — it is driven by the dedicated top checkbox).
export const MODULE_ACCESS_GROUPS: ModuleAccessGroup[] = [
  {
    key: "daily",
    title: "Daily Operations",
    blurb: "Everyday data entry and office registers.",
    resources: [
      "inOutRegister",
      "vehicleLogBook",
      "assets",
      "taskManagement",
      "progressApp",
    ],
  },
  {
    key: "finance",
    title: "Finance & Contracts",
    blurb: "Bills, tenders, payments and financial tracking.",
    resources: [
      "dueBills",
      "contractorBills",
      "fundFlow",
      "tenders",
      "contractors",
      "paymentSchedules",
      "wip",
      "tadaBills",
    ],
  },
  {
    key: "admin",
    title: "Admin & System",
    blurb: "Administration, configuration and audit tools.",
    resources: [
      "settings",
      "userManagement",
      "masters",
      "exportImport",
      "auditLog",
      "notifications",
    ],
  },
];

export function allGroupedResources(): string[] {
  return MODULE_ACCESS_GROUPS.flatMap((g) => g.resources);
}

export type AccessPreset = "none" | "view" | "full" | "custom";

// Modules where the built-in ADMIN role also carries the "admin" action —
// Full Access on these must include it so admin-only features (e.g. full
// visibility, delete gates keyed on "admin") keep working.
const ADMIN_ACTION_MODULES = new Set([
  "masters",
  "settings",
  "userManagement",
  "auditLog",
  "exportImport",
]);

export const VIEW_ONLY_ACTIONS = ["read"] as const;

export function fullAccessActions(resource: string): string[] {
  const base = ["create", "read", "update", "delete"];
  return ADMIN_ACTION_MODULES.has(resource) ? [...base, "admin"] : base;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

export function detectAccessPreset(
  effective: readonly string[],
  resource: string
): AccessPreset {
  if (effective.length === 0) return "none";
  if (sameSet(effective, VIEW_ONLY_ACTIONS)) return "view";
  if (sameSet(effective, fullAccessActions(resource))) return "full";
  return "custom";
}

export function presetToActions(
  preset: Exclude<AccessPreset, "custom">,
  resource: string
): string[] {
  if (preset === "none") return [];
  if (preset === "view") return [...VIEW_ONLY_ACTIONS];
  return fullAccessActions(resource);
}

export interface SummaryModuleRow {
  resource: string;
  label: string;
  effective: string[];
}

// Plain-English live preview, e.g.
// "Parag Raninga will see: Tenders (View Only), In-Out Register (Full
// Access) + Reports for these modules."
export function buildAccessSummary(
  userName: string,
  modules: SummaryModuleRow[]
): string {
  const name = userName?.trim() || "This user";
  const reportsOn = modules
    .find((m) => m.resource === REPORTS_RESOURCE)
    ?.effective.includes("read") ?? false;

  const visible = modules.filter(
    (m) => m.resource !== REPORTS_RESOURCE && m.effective.length > 0
  );

  if (visible.length === 0) {
    return `${name} currently has no modules assigned.`;
  }

  const presetLabel = (m: SummaryModuleRow) => {
    const p = detectAccessPreset(m.effective, m.resource);
    return p === "none"
      ? "No Access"
      : p === "view"
        ? "View Only"
        : p === "full"
          ? "Full Access"
          : "Custom";
  };

  const list = visible.map((m) => `${m.label} (${presetLabel(m)})`).join(", ");
  return (
    `${name} will see: ${list}` +
    (reportsOn ? " + Reports for these modules." : ".")
  );
}
