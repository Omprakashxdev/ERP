function parseFinite(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Approved consultancy fee derived from a base project cost and a percentage.
 * Returns a 2-decimal-rounded amount, or null when either input is
 * empty/invalid or the base cost is not positive. Never NaN/Infinity.
 */
export function calculateConsultancyFeeFromPercentage(
  baseCost: string | number | null | undefined,
  percentage: string | number | null | undefined
): number | null {
  const base = parseFinite(baseCost);
  const pct = parseFinite(percentage);
  if (base === null || base <= 0 || pct === null || pct < 0) return null;
  return Math.round((base * pct) / 100 * 100) / 100;
}

/**
 * Consultancy percentage derived from an approved fee and a base project cost.
 * Returns a 2-decimal-rounded percentage, or null when either input is
 * empty/invalid or the base cost is not positive. Never NaN/Infinity.
 */
export function calculateConsultancyPercentageFromFee(
  baseCost: string | number | null | undefined,
  approvedFee: string | number | null | undefined
): number | null {
  const base = parseFinite(baseCost);
  const fee = parseFinite(approvedFee);
  if (base === null || base <= 0 || fee === null || fee < 0) return null;
  return Math.round((fee / base) * 100 * 100) / 100;
}
