/**
 * Shared types/helpers for the "possible duplicate → confirm" flow.
 * Server actions in src/lib/actions/duplicates.ts return DuplicateMatch
 * rows; forms show them in DuplicateConfirmDialog before saving.
 */

export interface DuplicateMatch {
  id: string;
  /** One readable line describing the suspected duplicate record. */
  summary: string;
}

export function normalizeDupText(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** "YYYY-MM-DD" — for strings it takes the ISO prefix; for Dates, UTC parts. */
export function dupDayKey(value: string | Date | null | undefined): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, "0");
    const d = String(value.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = String(value);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : dupDayKey(d);
}

export function dupAmountKey(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

export function formatDupDate(value: Date | string | null | undefined): string {
  const key = dupDayKey(value);
  if (!key) return "no date";
  const [y, m, d] = key.split("-");
  return `${d}/${m}/${y}`;
}
