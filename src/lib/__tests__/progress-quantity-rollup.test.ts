import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { buildLedgerCsv, buildQuantityWorkbook } from "@/lib/progress-quantity-export";
import {
  filterRows,
  itemKey,
  itemOptions,
  rollupBy,
  summarizeItems,
  unitOptions,
  type QtyLedgerRow,
} from "@/lib/progress-quantity-rollup";

const ist = (isoLocal: string) => new Date(`${isoLocal}+05:30`);

let seq = 0;
function row(p: Partial<QtyLedgerRow>): QtyLedgerRow {
  seq++;
  return {
    clientName: "Acme Builders",
    siteName: "Orchid Harmony",
    workType: "Building (BLD)",
    serviceType: "PMC (DPR + Supervision)",
    wingId: "w1",
    wingName: "Wing 2",
    floorId: "f0",
    floorName: "Floor 0",
    flatId: "flat31",
    flatName: "Flat 31",
    roomId: "hall",
    roomName: "Hall",
    activityId: `a${seq}`,
    itemName: "Plaster",
    unit: "SQM",
    quantity: 100,
    status: "NOT_STARTED",
    startDate: null,
    endDate: null,
    checksDone: 0,
    checksTotal: 0,
    photoCount: 0,
    ...p,
  };
}

const ledger: QtyLedgerRow[] = [
  // Flat 31 — Hall + Kitchen
  row({ roomId: "hall", roomName: "Hall", quantity: 120.5, status: "COMPLETED", endDate: ist("2026-12-05T10:00:00") }),
  row({ roomId: "kit", roomName: "Kitchen", itemName: "PLASTER ", quantity: 40.25, status: "IN_PROGRESS" }),
  row({ roomId: "kit", roomName: "Kitchen", itemName: "Flooring", quantity: 30, status: "ON_HOLD" }),
  // Flat 32 — Hall, no quantity entered
  row({ flatId: "flat32", flatName: "Flat 32", roomId: "hall32", roomName: "Hall", quantity: null }),
  // Floor 1 — Flat 41
  row({
    floorId: "f1", floorName: "Floor 01", flatId: "flat41", flatName: "Flat 41",
    roomId: "hall41", roomName: "Hall", quantity: 79.25, status: "COMPLETED",
    endDate: ist("2026-12-21T09:00:00"),
  }),
  // Same item name in a different unit — must stay a separate group.
  row({
    floorId: "f1", floorName: "Floor 01", flatId: "flat41", flatName: "Flat 41",
    roomId: "hall41", roomName: "Hall", quantity: 2.5, unit: "cum", status: "COMPLETED",
    endDate: ist("2026-12-02T09:00:00"),
  }),
];

describe("summarizeItems", () => {
  it("groups case/space-insensitively by item name, separately per unit", () => {
    const items = summarizeItems(ledger);
    expect(items.map((i) => `${i.itemName}|${i.unit}`)).toEqual([
      "Flooring|SQM",
      "Plaster|CUM",
      "Plaster|SQM",
    ]);
  });

  it("sums planned / completed / ongoing / on-hold / not-started exactly", () => {
    const plaster = summarizeItems(ledger).find((i) => i.key === itemKey("plaster", "SQM"))!;
    expect(plaster.plannedQty).toBe(240); // 120.5 + 40.25 + 79.25 (null excluded)
    expect(plaster.completedQty).toBe(199.75);
    expect(plaster.ongoingQty).toBe(40.25);
    expect(plaster.onHoldQty).toBe(0);
    expect(plaster.notStartedQty).toBe(0);
    expect(plaster.completionPct).toBe(83.2);
  });

  it("counts rooms and flags items missing a quantity", () => {
    const plaster = summarizeItems(ledger).find((i) => i.key === itemKey("Plaster", "SQM"))!;
    expect(plaster.totalRooms).toBe(4);
    expect(plaster.completedRooms).toBe(2);
    expect(plaster.unmeasuredCount).toBe(1);
    expect(plaster.unmeasuredRooms).toBe(1);
  });

  it("returns null completion when nothing is measured", () => {
    const [only] = summarizeItems([row({ quantity: null })]);
    expect(only.completionPct).toBeNull();
    expect(only.unmeasuredCount).toBe(1);
  });

  it("filters completed quantity by an IST endDate range for RA bills", () => {
    const plaster = summarizeItems(ledger, {
      itemKey: itemKey("Plaster", "SQM"),
      from: "2026-12-01",
      to: "2026-12-20",
    });
    expect(plaster).toHaveLength(1);
    expect(plaster[0].completedQty).toBe(120.5); // the 21 Dec completion is outside
    expect(plaster[0].plannedQty).toBe(240);
  });

  it("uses IST days at the range edge (00:30 IST on the 21st is outside ‘to 20th’)", () => {
    const edge = [row({ status: "COMPLETED", endDate: ist("2026-12-21T00:30:00"), quantity: 10 })];
    expect(summarizeItems(edge, { to: "2026-12-20" })[0].completedQty).toBe(0);
    expect(summarizeItems(edge, { to: "2026-12-21" })[0].completedQty).toBe(10);
  });
});

describe("rollupBy — every FLOW.xlsx level", () => {
  it("site → wing", () => {
    const groups = rollupBy(ledger, "wing");
    expect(groups.map((g) => g.label)).toEqual(["Wing 2"]);
    expect(groups[0].unmeasuredCount).toBe(1);
  });

  it("wing → floor", () => {
    const groups = rollupBy(ledger, "floor");
    expect(groups.map((g) => g.label)).toEqual(["Floor 0", "Floor 01"]);
    const f0 = groups[0].items.find((i) => i.key === itemKey("Plaster", "SQM"))!;
    expect(f0.plannedQty).toBe(160.75);
  });

  it("floor → flat", () => {
    const groups = rollupBy(ledger, "flat");
    expect(groups.map((g) => `${g.path} › ${g.label}`)).toEqual([
      "Wing 2 › Floor 0 › Flat 31",
      "Wing 2 › Floor 0 › Flat 32",
      "Wing 2 › Floor 01 › Flat 41",
    ]);
  });

  it("flat → room with an item filter", () => {
    const groups = rollupBy(ledger, "room", { itemKey: itemKey("Flooring", "SQM") });
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("Kitchen");
    expect(groups[0].items[0].onHoldQty).toBe(30);
  });

  it("lists item options with units for the filter", () => {
    expect(itemOptions(ledger).map((o) => o.label)).toEqual([
      "Flooring (SQM)",
      "Plaster (CUM)",
      "Plaster (SQM)",
    ]);
  });
});

describe("exports", () => {
  const evil = [
    row({ roomName: "=HYPERLINK(\"http://x\")", itemName: "+cmd", status: "COMPLETED", endDate: ist("2026-12-05T10:00:00"), checksDone: 2, checksTotal: 3 }),
    row({ roomName: "-2+3", itemName: "@SUM(A1)" }),
  ];

  it("CSV neutralizes =, +, - and @ formula injection", () => {
    const csv = buildLedgerCsv(evil);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain("'+cmd");
    expect(csv).toContain("'-2+3");
    expect(csv).toContain("'@SUM(A1)");
    expect(csv).toContain("2/3");
    expect(csv).not.toMatch(/,=HYPERLINK/);
  });

  it("CSV has the FLOW.xlsx ledger columns", () => {
    const header = buildLedgerCsv([]).slice(1).split("\n")[0];
    expect(header).toBe(
      "Client,Work,Type of Work,Type of Service,Component,Floor,Unit (Flat),Room,Item,Start Date,Status,End Date,Quantity,Qty Unit,QA Checks"
    );
  });

  it("XLSX has the four FLOW.xlsx sheets with neutralized text", () => {
    const wb = XLSX.read(buildQuantityWorkbook([...ledger, ...evil]), { type: "buffer" });
    expect(wb.SheetNames).toEqual(["Summary_By_Item", "Wing_Floor_Rollup", "Detailed_Room_Ledger", "Sheet3_Item_Matrix"]);
    const rows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Detailed_Room_Ledger, { header: 1 });
    expect(rows[0][0]).toBe("Client");
    const flat = rows.flat().map(String);
    expect(flat).toContain("'=HYPERLINK(\"http://x\")");
    expect(flat).not.toContain("=HYPERLINK(\"http://x\")");
    // Formulas must never be stored as formula cells.
    const ws = wb.Sheets.Detailed_Room_Ledger;
    expect(Object.values(ws).some((c) => typeof c === "object" && c !== null && "f" in c)).toBe(false);
  });

  it("Sheet3_Item_Matrix lays out one row per room with a per-item block and photo count", () => {
    const wb = XLSX.read(buildQuantityWorkbook(ledger), { type: "buffer" });
    const ws = wb.Sheets.Sheet3_Item_Matrix;
    const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, { header: 1 });

    // Fixed identity headers, then each distinct item opens a block.
    const head = rows[0].map(String);
    expect(head.slice(0, 8)).toEqual([
      "Client", "Work", "Type of Work", "Type of Services",
      "Component", "Floor", "Unit", "Room",
    ]);
    expect(head).toContain("Plaster");
    expect(head).toContain("Flooring");
    expect(head[head.length - 1]).toBe("Geo Photo Count");

    // Second header row carries the per-item sub-columns.
    const sub = rows[1].map(String);
    expect(sub).toContain("Start Date");
    expect(sub).toContain("Status");
    expect(sub).toContain("End Date");
    expect(sub).toContain("Quantity");

    // One body row per room; a room's own item fills its block, others blank.
    const hall = rows.find((r) => r[7] === "Hall" && r[6] === "Flat 31")!;
    const plasterIdx = head.indexOf("Plaster");
    expect(hall[plasterIdx + 1]).toBe("Completed"); // Status sub-column
    expect(hall[plasterIdx + 3]).toBe(120.5);      // Quantity sub-column
  });
});

describe("filterRows search/unit + unitOptions", () => {
  it("filters by item-name substring (case-insensitive)", () => {
    expect(filterRows(ledger, { search: "floor" }).length).toBe(1);
    expect(filterRows(ledger, { search: "PLASTER" }).length).toBe(5);
    expect(filterRows(ledger, { search: "nope" }).length).toBe(0);
  });
  it("filters by unit, keeping unlike units separate", () => {
    expect(filterRows(ledger, { unit: "sqm" }).length).toBe(5);
    expect(filterRows(ledger, { unit: "CUM" }).length).toBe(1);
    expect(unitOptions(ledger)).toEqual(["CUM", "SQM"]);
  });
});
