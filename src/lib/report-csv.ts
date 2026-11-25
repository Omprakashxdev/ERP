import { toInputDateIST } from "@/lib/date-utils";

// Cells that open with a formula-control character are interpreted as
// formulas by Excel/Sheets. Prefixing with ' neutralizes them.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function csvEscapeCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = value instanceof Date ? toInputDateIST(value) : String(value);
  const safe =
    typeof value === "string" && FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

export function buildReportCsv(
  columns: string[],
  rows: Record<string, unknown>[]
): string {
  const headers = columns.map((c) => csvEscapeCell(c)).join(",");
  const body = rows.map((row) =>
    columns.map((col) => csvEscapeCell(row[col])).join(",")
  );
  // UTF-8 BOM so Microsoft Excel renders Gujarati/Unicode correctly.
  return "\uFEFF" + [headers, ...body].join("\n");
}
