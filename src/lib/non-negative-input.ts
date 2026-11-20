import type React from "react";

/**
 * Shared guards for numeric inputs that must never hold a negative value
 * (amounts, fees, quantities, rates, distances, counts).
 *
 * Use together on the input:
 *   min={0}
 *   onKeyDown={blockNegativeKeys}
 *   onChange={(e) => setValue(sanitizeNonNegativeValue(e.target.value))}
 */

// Blocks the characters a browser accepts in type="number" fields that
// could produce a negative or non-plain-decimal value. Navigation and
// editing keys (Backspace, arrows, Tab, shortcuts, ".") still work.
export function blockNegativeKeys(e: React.KeyboardEvent<HTMLInputElement>) {
  if (["-", "e", "E", "+"].includes(e.key)) {
    e.preventDefault();
  }
}

// Strips minus signs so pasted negatives ("-42.50" -> "42.50") and
// spinner-typed "-" can never reach state. Empty strings and decimals
// pass through untouched.
export function sanitizeNonNegativeValue(raw: string): string {
  return raw.replace(/-/g, "");
}
