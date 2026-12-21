/**
 * Plain-English entity labels for breadcrumbs, page headers, plan
 * mapper lists and zone badges. The single job of these helpers is to
 * keep prefixes deduplicated ("WING 2" never becomes "Wing WING 2")
 * and casing normalised for the 55–60yo admin audience.
 */

function titleCaseFirstWord(value: string): string {
  return value.replace(/^\S+/, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

/**
 * "2" → "Wing 2" · "WING 2" → "Wing 2" · "Tower A" → "Tower A" ·
 * "Block B" → "Block B". Codes that already carry their own
 * wing/block/tower prefix keep it (with normal casing); bare codes
 * get the default "Wing " prefix exactly once.
 */
export function wingDisplayLabel(code: string): string {
  const base = code.trim();
  if (/^(wing|block|tower)\b/i.test(base)) {
    return titleCaseFirstWord(base);
  }
  return `Wing ${base}`;
}

/**
 * "31" → "Flat 31" · "Flat 31" → "Flat 31" · "SHOP-3" → "SHOP-3" ·
 * "Unit 5" → "Unit 5". Numbers already prefixed with flat/unit/shop
 * are left alone (normalised casing for the bare word forms).
 */
export function flatDisplayLabel(flatNumber: string): string {
  const base = flatNumber.trim();
  if (/^(flat|unit|shop)\s/i.test(base)) {
    return titleCaseFirstWord(base);
  }
  if (/^(flat|unit|shop)-/i.test(base)) {
    return base;
  }
  return `Flat ${base}`;
}
