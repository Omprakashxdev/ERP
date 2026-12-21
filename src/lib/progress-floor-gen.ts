/**
 * Shared floor-generation + ordering logic for the Dynamic Apartment view.
 *
 * Identifier conventions (fit the hierarchy `identifierString` charset —
 * first char must be a letter or digit, so "-1" is not allowed):
 *   Basement n  → "B<n>"   (B1 sits directly under the ground line)
 *   Ground      → "0"
 *   Upper floor → "1"…"N"
 *   Terrace     → "T"
 *
 * Display names come from `floorDisplayLabel` — "Floor -1", "Floor 0",
 * "Floor 4", "Terrace" — so field engineers never see bare "0" or "B1".
 */

export interface FloorConfig {
  /** Upper residential floors above (and excluding) the ground floor. */
  floors: number;
  /** Basement levels below the ground line (0, 1 or 2). */
  basements: number;
  /** Include the ground floor slab ("Floor 0"). */
  ground: boolean;
  /** Include the terrace / rooftop level. */
  terrace: boolean;
}

export interface FloorSpec {
  identifier: string;
  displayName: string;
  /** Bottom-to-top ordering — basements negative, terrace topmost. */
  sortKey: number;
}

const TERRACE_ID = "T";

function isTerrace(identifier: string, displayName?: string | null): boolean {
  const id = identifier.toUpperCase();
  return (
    id === TERRACE_ID ||
    id === "TERRACE" ||
    (displayName ?? "").toUpperCase() === "TERRACE"
  );
}

function basementDepth(identifier: string): number | null {
  const m = /^B(\d{1,2})$/i.exec(identifier.trim());
  return m ? -Number(m[1]) : null;
}

function numeric(identifier: string): number | null {
  const m = /^(-?\d{1,3})$/.exec(identifier.trim());
  return m ? Number(m[1]) : null;
}

/** Bottom-to-top sort key for any existing or generated floor. */
export function floorSortKey(
  floorIdentifier: string,
  displayName?: string | null
): number {
  if (isTerrace(floorIdentifier, displayName)) return Number.MAX_SAFE_INTEGER;
  const depth = basementDepth(floorIdentifier);
  if (depth !== null) return depth;
  const n = numeric(floorIdentifier);
  if (n !== null) return n;
  // Unknown identifiers (G, M, PODIUM…) float above numbered floors but
  // below the terrace — a sane, deterministic spot.
  return Number.MAX_SAFE_INTEGER - 1;
}

/** Human-friendly band label — never a bare number or cryptic code. */
export function floorDisplayLabel(
  floorIdentifier: string,
  displayName?: string | null
): string {
  if (isTerrace(floorIdentifier, displayName)) return "Terrace";
  const depth = basementDepth(floorIdentifier);
  if (depth !== null) return `Floor ${depth}`;
  const name = (displayName ?? "").trim();
  if (name && numeric(name) === null) return name;
  const n = numeric(name || floorIdentifier);
  return n !== null ? `Floor ${n}` : `Floor ${floorIdentifier}`;
}

/**
 * Desired floor set for a wing, ordered bottom-to-top. `sortKey` values
 * are contiguous-ish integers so callers can also use them as stable
 * `displayOrder` values.
 */
export function buildFloorSpec(cfg: FloorConfig): FloorSpec[] {
  const out: FloorSpec[] = [];
  for (let b = cfg.basements; b >= 1; b--) {
    out.push({
      identifier: `B${b}`,
      displayName: `Floor -${b}`,
      sortKey: -b,
    });
  }
  if (cfg.ground) {
    out.push({ identifier: "0", displayName: "Floor 0", sortKey: 0 });
  }
  for (let f = 1; f <= cfg.floors; f++) {
    out.push({
      identifier: String(f),
      displayName: `Floor ${f}`,
      sortKey: f,
    });
  }
  if (cfg.terrace) {
    out.push({
      identifier: TERRACE_ID,
      displayName: "Terrace",
      sortKey: Number.MAX_SAFE_INTEGER,
    });
  }
  return out;
}

/**
 * Diff a desired spec against existing floors. Pure — used by both the
 * sync action and its tests. Existing floors missing from the spec are
 * NEVER dropped (they may hold flats/progress).
 */
export function diffFloorSpec<
  T extends { floorIdentifier: string; displayName?: string | null },
>(spec: FloorSpec[], existing: T[]) {
  const byId = new Map(
    existing.map((f) => [f.floorIdentifier.toUpperCase(), f])
  );
  const toCreate = spec.filter(
    (s) => !byId.has(s.identifier.toUpperCase())
  );
  const desired = new Set(
    spec.map((s) => s.identifier.toUpperCase())
  );
  const extras = existing.filter(
    (f) => !desired.has(f.floorIdentifier.toUpperCase())
  );
  return { toCreate, extras };
}

/** Compact label for the tower pill — "Floor 04" style for 1–9. */
export function towerBandLabel(
  floorIdentifier: string,
  displayName?: string | null
): string {
  if (isTerrace(floorIdentifier, displayName)) return "Terrace";
  const depth = basementDepth(floorIdentifier);
  if (depth !== null) return `Floor ${depth}`;
  const name = (displayName ?? "").trim();
  if (name && numeric(name) === null) return name;
  const n = numeric(name || floorIdentifier);
  if (n !== null && n >= 1) return `Floor ${String(n).padStart(2, "0")}`;
  return n !== null ? `Floor ${n}` : `Floor ${floorIdentifier}`;
}
