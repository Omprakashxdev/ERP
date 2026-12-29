import { toInputDateIST } from "@/lib/date-utils";

/**
 * Contractor-bill quantity rollups (FLOW.xlsx Sheet1 & Sheet3: "Quantity
 * room wise, floor wise, component wise and work/project wise required to
 * check with bill raised by contractor").
 *
 * Pure — the server action flattens room work items into ledger rows and
 * everything here is deterministic over those rows. Quantities are summed
 * in integer hundredths (the column is Decimal(12,2)) so totals never
 * drift through floating-point error.
 */

export type QtyStatus = "NOT_STARTED" | "IN_PROGRESS" | "ON_HOLD" | "COMPLETED";

export interface QtyLedgerRow {
  clientName: string | null;
  siteName: string;
  workType: string;
  serviceType: string;
  wingId: string;
  wingName: string;
  floorId: string;
  floorName: string;
  flatId: string;
  flatName: string;
  roomId: string;
  roomName: string;
  activityId: string;
  itemName: string;
  unit: string | null;
  quantity: number | null;
  status: QtyStatus;
  startDate: Date | null;
  endDate: Date | null;
  checksDone: number;
  checksTotal: number;
  /** Geo-tagged photo evidence count for this room (room + activity
   *  targets, non-deleted) — repeated on every row of the room. */
  photoCount: number;
}

export interface QtyFilters {
  /** Group key from `itemKey()`; omitted = all items. */
  itemKey?: string | null;
  /** Case-insensitive substring match on the item name. */
  search?: string | null;
  /** Exact unit match (e.g. "SQM") — keeps unlike units separate. */
  unit?: string | null;
  /** Inclusive IST calendar days ("YYYY-MM-DD") applied to endDate. */
  from?: string | null;
  to?: string | null;
}

export interface ItemSummary {
  key: string;
  itemName: string;
  unit: string | null;
  plannedQty: number;
  completedQty: number;
  ongoingQty: number;
  onHoldQty: number;
  notStartedQty: number;
  totalRooms: number;
  completedRooms: number;
  /** completedQty / plannedQty × 100 (null when nothing is measured). */
  completionPct: number | null;
  /** Work items with no quantity entered — BOQ gaps to fix before billing. */
  unmeasuredCount: number;
  unmeasuredRooms: number;
}

export type RollupLevel = "wing" | "floor" | "flat" | "room";

export interface RollupGroup {
  key: string;
  label: string;
  /** Parent path for display, e.g. "Wing 2 › Floor 0". */
  path: string;
  items: ItemSummary[];
  unmeasuredCount: number;
}

/** Case/space-insensitive item name + upper-case unit. */
export function itemKey(itemName: string, unit: string | null): string {
  const name = itemName.trim().replace(/\s+/g, " ").toLowerCase();
  return `${name}|${(unit ?? "").trim().toUpperCase()}`;
}

const toCents = (q: number) => Math.round(q * 100);
const fromCents = (c: number) => c / 100;

/** IST calendar day of a timestamp, "YYYY-MM-DD". */
function istDay(d: Date): string {
  return toInputDateIST(d);
}

/**
 * Whether a row's completion counts under the date filter. With no range
 * every completed row counts; with a range only rows whose endDate falls on
 * an IST day inside [from, to] count (the RA-bill question "how much was
 * completed between 1 Dec and 20 Dec").
 */
export function completedInRange(row: QtyLedgerRow, f: QtyFilters): boolean {
  if (row.status !== "COMPLETED") return false;
  if (!f.from && !f.to) return true;
  if (!row.endDate) return false;
  const day = istDay(row.endDate);
  if (f.from && day < f.from) return false;
  if (f.to && day > f.to) return false;
  return true;
}

export function filterRows(rows: QtyLedgerRow[], f: QtyFilters): QtyLedgerRow[] {
  const search = f.search?.trim().toLowerCase();
  const unit = f.unit?.trim().toUpperCase();
  return rows.filter((r) => {
    if (f.itemKey && itemKey(r.itemName, r.unit) !== f.itemKey) return false;
    if (search && !r.itemName.toLowerCase().includes(search)) return false;
    if (unit && (r.unit ?? "").toUpperCase() !== unit) return false;
    return true;
  });
}

/** Distinct units present in scope — drives the "All Units" filter. */
export function unitOptions(rows: QtyLedgerRow[]): string[] {
  const units = new Set<string>();
  for (const r of rows) if (r.unit?.trim()) units.add(r.unit.trim().toUpperCase());
  return [...units].sort();
}

/** Item-wise totals, sorted by item name then unit. */
export function summarizeItems(rows: QtyLedgerRow[], f: QtyFilters = {}): ItemSummary[] {
  interface Acc {
    names: Map<string, number>;
    unit: string | null;
    planned: number;
    completed: number;
    ongoing: number;
    onHold: number;
    notStarted: number;
    rooms: Set<string>;
    roomsDone: Map<string, boolean>;
    unmeasured: number;
    unmeasuredRooms: Set<string>;
  }
  const groups = new Map<string, Acc>();
  for (const r of filterRows(rows, f)) {
    const key = itemKey(r.itemName, r.unit);
    let g = groups.get(key);
    if (!g) {
      g = {
        names: new Map(),
        unit: r.unit?.trim().toUpperCase() || null,
        planned: 0,
        completed: 0,
        ongoing: 0,
        onHold: 0,
        notStarted: 0,
        rooms: new Set(),
        roomsDone: new Map(),
        unmeasured: 0,
        unmeasuredRooms: new Set(),
      };
      groups.set(key, g);
    }
    const name = r.itemName.trim().replace(/\s+/g, " ");
    g.names.set(name, (g.names.get(name) ?? 0) + 1);
    g.rooms.add(r.roomId);
    const done = completedInRange(r, f);
    g.roomsDone.set(r.roomId, (g.roomsDone.get(r.roomId) ?? true) && done);
    if (r.quantity === null) {
      g.unmeasured++;
      g.unmeasuredRooms.add(r.roomId);
      continue;
    }
    const c = toCents(r.quantity);
    g.planned += c;
    if (done) g.completed += c;
    else if (r.status === "IN_PROGRESS") g.ongoing += c;
    else if (r.status === "ON_HOLD") g.onHold += c;
    else if (r.status === "NOT_STARTED") g.notStarted += c;
  }
  const out: ItemSummary[] = [];
  for (const [key, g] of groups) {
    // Display the most common spelling ("Plaster" over "PLASTER").
    const itemName = [...g.names.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    )[0][0];
    out.push({
      key,
      itemName,
      unit: g.unit,
      plannedQty: fromCents(g.planned),
      completedQty: fromCents(g.completed),
      ongoingQty: fromCents(g.ongoing),
      onHoldQty: fromCents(g.onHold),
      notStartedQty: fromCents(g.notStarted),
      totalRooms: g.rooms.size,
      completedRooms: [...g.roomsDone.values()].filter(Boolean).length,
      completionPct:
        g.planned > 0 ? Math.round((g.completed / g.planned) * 1000) / 10 : null,
      unmeasuredCount: g.unmeasured,
      unmeasuredRooms: g.unmeasuredRooms.size,
    });
  }
  return out.sort(
    (a, b) => a.itemName.localeCompare(b.itemName) || (a.unit ?? "").localeCompare(b.unit ?? "")
  );
}

const LEVEL_KEY: Record<RollupLevel, (r: QtyLedgerRow) => [string, string, string]> = {
  wing: (r) => [r.wingId, r.wingName, ""],
  floor: (r) => [r.floorId, r.floorName, r.wingName],
  flat: (r) => [r.flatId, r.flatName, `${r.wingName} › ${r.floorName}`],
  room: (r) => [r.roomId, r.roomName, `${r.wingName} › ${r.floorName} › ${r.flatName}`],
};

/** Breakdown of the scope by one hierarchy level, in ledger order. */
export function rollupBy(
  rows: QtyLedgerRow[],
  level: RollupLevel,
  f: QtyFilters = {}
): RollupGroup[] {
  const buckets = new Map<string, { label: string; path: string; rows: QtyLedgerRow[] }>();
  for (const r of filterRows(rows, f)) {
    const [key, label, path] = LEVEL_KEY[level](r);
    const b = buckets.get(key) ?? { label, path, rows: [] };
    b.rows.push(r);
    buckets.set(key, b);
  }
  return [...buckets.entries()].map(([key, b]) => {
    const items = summarizeItems(b.rows, { from: f.from, to: f.to });
    return {
      key,
      label: b.label,
      path: b.path,
      items,
      unmeasuredCount: items.reduce((n, i) => n + i.unmeasuredCount, 0),
    };
  });
}

/** Distinct work items in scope — drives the "Work Item" filter. */
export function itemOptions(rows: QtyLedgerRow[]): { key: string; label: string }[] {
  return summarizeItems(rows).map((i) => ({
    key: i.key,
    label: i.unit ? `${i.itemName} (${i.unit})` : i.itemName,
  }));
}

/* ─────────────────────────────── Exports ─────────────────────────────── */

export const STATUS_LABELS: Record<QtyStatus, string> = {
  NOT_STARTED: "Not Started",
  IN_PROGRESS: "Ongoing",
  ON_HOLD: "On Hold",
  COMPLETED: "Completed",
};

export const LEDGER_COLUMNS = [
  "Client",
  "Work",
  "Type of Work",
  "Type of Service",
  "Component",
  "Floor",
  "Unit (Flat)",
  "Room",
  "Item",
  "Start Date",
  "Status",
  "End Date",
  "Quantity",
  "Qty Unit",
  "QA Checks",
] as const;

export function ledgerRecord(r: QtyLedgerRow): Record<string, string | number | null> {
  return {
    Client: r.clientName ?? "",
    Work: r.siteName,
    "Type of Work": r.workType,
    "Type of Service": r.serviceType,
    Component: r.wingName,
    Floor: r.floorName,
    "Unit (Flat)": r.flatName,
    Room: r.roomName,
    Item: r.itemName,
    "Start Date": r.startDate ? istDay(r.startDate) : "",
    Status: STATUS_LABELS[r.status],
    "End Date": r.endDate ? istDay(r.endDate) : "",
    Quantity: r.quantity,
    "Qty Unit": r.unit ?? "",
    "QA Checks": r.checksTotal > 0 ? `${r.checksDone}/${r.checksTotal}` : "",
  };
}

/* ─────────────── Sheet3_Item_Matrix (FLOW.xlsx Sheet 3) ─────────────── */

/** Per-item column block in the matrix sheet. */
export const MATRIX_ITEM_COLUMNS = [
  "Start Date",
  "Status",
  "End Date",
  "Quantity",
  "Unit",
] as const;

export interface ItemMatrixCell {
  startDate: string;
  status: string;
  endDate: string;
  quantity: number | null;
  unit: string;
}

export interface ItemMatrix {
  /** Distinct work items, in first-occurrence (ledger) order. */
  items: { key: string; itemName: string }[];
  /** One row per room — fixed identity cols + a cell per item + photos. */
  rows: {
    roomId: string;
    identity: (string | number | null)[];
    cells: (ItemMatrixCell | null)[];
    photoCount: number;
  }[];
}

/**
 * FLOW.xlsx Sheet 3 layout: one row per room, and for every distinct
 * work item a Start/Status/End/Qty/Unit column group (a cell is blank
 * when the room has no such item), ending with the room's geo photo
 * count. The date-range filter does not apply — the matrix is a state
 * snapshot for the work-vs-bill check; only the item filter narrows it.
 */
export function itemMatrix(rows: QtyLedgerRow[], f: QtyFilters = {}): ItemMatrix {
  const filtered = filterRows(rows, f);
  const items: ItemMatrix["items"] = [];
  const seen = new Map<string, number>();
  for (const r of filtered) {
    const key = itemKey(r.itemName, r.unit);
    if (!seen.has(key)) {
      seen.set(key, items.length);
      items.push({ key, itemName: r.itemName.trim().replace(/\s+/g, " ") });
    }
  }
  const rooms = new Map<string, ItemMatrix["rows"][number]>();
  const order: string[] = [];
  for (const r of filtered) {
    let room = rooms.get(r.roomId);
    if (!room) {
      room = {
        roomId: r.roomId,
        identity: [
          r.clientName ?? "",
          r.siteName,
          r.workType,
          r.serviceType,
          r.wingName,
          r.floorName,
          r.flatName,
          r.roomName,
        ],
        cells: items.map(() => null),
        photoCount: r.photoCount,
      };
      rooms.set(r.roomId, room);
      order.push(r.roomId);
    }
    const col = seen.get(itemKey(r.itemName, r.unit))!;
    room.cells[col] = {
      startDate: r.startDate ? istDay(r.startDate) : "",
      status: STATUS_LABELS[r.status],
      endDate: r.endDate ? istDay(r.endDate) : "",
      quantity: r.quantity,
      unit: r.unit ?? "",
    };
    if (r.photoCount > room.photoCount) room.photoCount = r.photoCount;
  }
  return { items, rows: order.map((id) => rooms.get(id)!) };
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** Neutralize text that a spreadsheet would treat as a formula. */
export function neutralizeCell<T>(value: T): T | string {
  return typeof value === "string" && FORMULA_PREFIX.test(value) ? `'${value}` : value;
}
