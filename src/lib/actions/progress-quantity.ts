"use server";

import { z } from "zod";
import { cuid } from "@/lib/schemas/shared";
import { loadQuantityLedger } from "@/lib/progress-quantity-ledger";
import { buildLedgerCsv, buildQuantityWorkbook } from "@/lib/progress-quantity-export";
import type { QtyLedgerRow } from "@/lib/progress-quantity-rollup";
import { withPermission, checkRateLimit, audit, type ActionResult } from "./wrapper";

const RESOURCE = "progressApp";

const scopeSchema = z.union([
  z.object({ siteId: cuid }),
  z.object({ wingId: cuid }),
  z.object({ floorId: cuid }),
  z.object({ flatId: cuid }),
]);

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date")
  .nullable()
  .optional();

const exportSchema = z.object({
  scope: scopeSchema,
  format: z.enum(["xlsx", "csv"]),
  filters: z
    .object({
      itemKey: z.string().max(300).nullable().optional(),
      search: z.string().max(120).nullable().optional(),
      unit: z.string().max(30).nullable().optional(),
      from: isoDay,
      to: isoDay,
    })
    .default({}),
  title: z.string().max(200).optional(),
});

/** Dates travel as ISO strings; the client rebuilds Date objects. */
export type SerializedLedgerRow = Omit<QtyLedgerRow, "startDate" | "endDate"> & {
  startDate: string | null;
  endDate: string | null;
};

/** Bill Check ledger for a Site / Wing / Floor / Flat. */
export async function getQuantityLedger(
  scope: z.input<typeof scopeSchema>
): Promise<ActionResult<SerializedLedgerRow[]>> {
  return withPermission(RESOURCE, "read", async () => {
    const rows = await loadQuantityLedger(scopeSchema.parse(scope));
    return rows.map((r) => ({
      ...r,
      startDate: r.startDate?.toISOString() ?? null,
      endDate: r.endDate?.toISOString() ?? null,
    }));
  });
}

/**
 * Excel (3-sheet FLOW.xlsx workbook) or CSV export — permission checked,
 * rate limited, audited, and formula-neutralized.
 */
export async function exportQuantityRollup(
  input: z.input<typeof exportSchema>
): Promise<ActionResult<{ content: string; filename: string; isBase64: boolean }>> {
  return withPermission(RESOURCE, "read", async (user) => {
    const parsed = exportSchema.parse(input);
    await checkRateLimit(user.id);
    const rows = await loadQuantityLedger(parsed.scope);
    const stamp = new Date().toISOString().slice(0, 10);
    const base = `bill-check-${(parsed.title ?? "quantity").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${stamp}`;
    const content =
      parsed.format === "xlsx"
        ? buildQuantityWorkbook(rows, parsed.filters, parsed.title).toString("base64")
        : buildLedgerCsv(rows, parsed.filters);
    await audit(user.id, "export", "ProgressQuantityRollup", Object.values(parsed.scope)[0], {
      format: parsed.format,
      filters: parsed.filters,
      rowCount: rows.length,
    });
    return {
      content,
      filename: `${base}.${parsed.format}`,
      isBase64: parsed.format === "xlsx",
    };
  });
}
