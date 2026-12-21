import * as XLSX from "xlsx";
import { csvEscapeCell } from "@/lib/report-csv";
import {
  filterRows,
  LEDGER_COLUMNS,
  ledgerRecord,
  neutralizeCell,
  rollupBy,
  summarizeItems,
  type ItemSummary,
  type QtyFilters,
  type QtyLedgerRow,
} from "@/lib/progress-quantity-rollup";

/**
 * Server-only spreadsheet builders for the Bill Check exports — kept out
 * of progress-quantity-rollup.ts so the xlsx library never ships to the
 * browser. Every text cell is formula-neutralized.
 */

/** Detailed room ledger CSV (UTF-8 BOM, formula-neutralized). */
export function buildLedgerCsv(rows: QtyLedgerRow[], f: QtyFilters = {}): string {
  const header = LEDGER_COLUMNS.map((c) => csvEscapeCell(c)).join(",");
  const body = filterRows(rows, f).map((r) => {
    const rec = ledgerRecord(r);
    return LEDGER_COLUMNS.map((c) => csvEscapeCell(rec[c])).join(",");
  });
  return "\uFEFF" + [header, ...body].join("\n");
}

function sheet(rows: (string | number | null)[][]): XLSX.WorkSheet {
  return XLSX.utils.aoa_to_sheet(rows.map((row) => row.map((v) => neutralizeCell(v ?? ""))));
}

const SUMMARY_HEADER = [
  "Item",
  "Unit",
  "Planned Qty",
  "Completed Qty",
  "Ongoing Qty",
  "On Hold Qty",
  "Not Started Qty",
  "Completed %",
  "Rooms Completed",
  "Rooms Total",
  "Items Without Quantity",
];

function summaryRow(i: ItemSummary): (string | number | null)[] {
  return [
    i.itemName,
    i.unit ?? "",
    i.plannedQty,
    i.completedQty,
    i.ongoingQty,
    i.onHoldQty,
    i.notStartedQty,
    i.completionPct ?? "",
    i.completedRooms,
    i.totalRooms,
    i.unmeasuredCount,
  ];
}

/**
 * Three-sheet workbook matching FLOW.xlsx: Summary_By_Item,
 * Wing_Floor_Rollup and Detailed_Room_Ledger.
 */
export function buildQuantityWorkbook(
  rows: QtyLedgerRow[],
  f: QtyFilters = {},
  title = "Quantity Rollup"
): Buffer {
  const wb = XLSX.utils.book_new();
  const range =
    f.from || f.to ? `Completed between ${f.from ?? "start"} and ${f.to ?? "today"}` : "All dates";
  const summary = summarizeItems(rows, f);
  XLSX.utils.book_append_sheet(
    wb,
    sheet([[title], [range], [], SUMMARY_HEADER, ...summary.map(summaryRow)]),
    "Summary_By_Item"
  );
  const floorRows: (string | number | null)[][] = [["Component", "Floor", ...SUMMARY_HEADER]];
  for (const g of rollupBy(rows, "floor", f)) {
    for (const i of g.items) floorRows.push([g.path, g.label, ...summaryRow(i)]);
  }
  XLSX.utils.book_append_sheet(wb, sheet(floorRows), "Wing_Floor_Rollup");
  const ledger = filterRows(rows, f).map((r) => {
    const rec = ledgerRecord(r);
    return LEDGER_COLUMNS.map((c) => rec[c]);
  });
  XLSX.utils.book_append_sheet(
    wb,
    sheet([[...LEDGER_COLUMNS], ...ledger]),
    "Detailed_Room_Ledger"
  );
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
