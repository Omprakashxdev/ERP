/**
 * Shared column-visibility model for the customizable ERP grids.
 * Pure functions + storage helpers — no React — so they can be unit
 * tested and reused by the hook and menu component.
 */

export interface GridColumnDef {
  key: string;
  label: string;
  /** Always visible; can never be hidden (identifiers, Actions). */
  locked?: boolean;
  /** Visible on first use before any stored preference. Default: true. */
  defaultVisible?: boolean;
}

export type ColumnVisibilityMap = Record<string, boolean>;

const PREFIX = "saec_erp:grid_cols:";

export function columnStorageKey(tableKey: string): string {
  return `${PREFIX}${tableKey}`;
}

export function defaultVisibility(columns: GridColumnDef[]): ColumnVisibilityMap {
  const map: ColumnVisibilityMap = {};
  for (const c of columns) map[c.key] = c.defaultVisible ?? true;
  return map;
}

/**
 * Merge stored per-column overrides onto the defaults. Unknown keys are
 * dropped; locked columns are forced visible regardless of stored data
 * (stale or tampered localStorage can never hide them).
 */
export function resolveVisibility(
  columns: GridColumnDef[],
  overrides: ColumnVisibilityMap | null | undefined
): ColumnVisibilityMap {
  const map = defaultVisibility(columns);
  if (overrides) {
    for (const c of columns) {
      const v = overrides[c.key];
      if (typeof v === "boolean") map[c.key] = v;
    }
  }
  for (const c of columns) {
    if (c.locked) map[c.key] = true;
  }
  return map;
}

/** Parse + validate a stored payload. Returns null on any malformed data. */
export function parseStoredVisibility(raw: string | null): ColumnVisibilityMap | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out: ColumnVisibilityMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "boolean") out[k] = v;
    }
    return out;
  } catch {
    return null;
  }
}

export function readVisibilityOverrides(
  tableKey: string,
  storage: Pick<Storage, "getItem"> | null = typeof localStorage !== "undefined" ? localStorage : null
): ColumnVisibilityMap | null {
  if (!storage) return null;
  return parseStoredVisibility(storage.getItem(columnStorageKey(tableKey)));
}

export function writeVisibilityOverrides(
  tableKey: string,
  overrides: ColumnVisibilityMap,
  storage: Pick<Storage, "setItem"> | null = typeof localStorage !== "undefined" ? localStorage : null
): void {
  if (!storage) return;
  storage.setItem(columnStorageKey(tableKey), JSON.stringify(overrides));
}

/** Next overrides after toggling `key`. Locked columns return unchanged. */
export function toggleOverrides(
  columns: GridColumnDef[],
  overrides: ColumnVisibilityMap,
  key: string
): ColumnVisibilityMap {
  const def = columns.find((c) => c.key === key);
  if (!def || def.locked) return overrides;
  const current = resolveVisibility(columns, overrides)[key];
  return { ...overrides, [key]: !current };
}
