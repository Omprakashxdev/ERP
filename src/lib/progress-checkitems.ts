import { Prisma } from "@prisma/client";

/** Normalize a template item's `defaultCheckItems` Json column to clean
 *  QA checkpoint titles (bounded, trimmed, strings only). */
export function defaultCheckTitles(raw: Prisma.JsonValue | null): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 40);
}
