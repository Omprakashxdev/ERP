import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { computeInvoiceTotals } from "@/lib/invoice-tax";
import { dueBillCreateSchema, dueBillUpdateSchema } from "@/lib/schemas/due-bill";
import {
  contractorBillCreateSchema,
  contractorBillUpdateSchema,
} from "@/lib/schemas/contractor-bill";

const ROOT = join(__dirname, "../../..");
const CUID = "clkrn1z3p000008l2g8p3e1a1";

function src(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

describe("computeInvoiceTotals", () => {
  it("sums SGST + CGST only", () => {
    const r = computeInvoiceTotals({ baseAmount: 100000, sgst: 9000, cgst: 9000 });
    expect(r.totalTax).toBe(18000);
    expect(r.grandTotal).toBe(118000);
  });

  it("sums IGST only", () => {
    const r = computeInvoiceTotals({ baseAmount: 100000, igst: 18000 });
    expect(r.totalTax).toBe(18000);
    expect(r.grandTotal).toBe(118000);
  });

  it("sums IGST + SGST + CGST combined", () => {
    const r = computeInvoiceTotals({ baseAmount: 1000, igst: 50, sgst: 25, cgst: 25 });
    expect(r.totalTax).toBe(100);
    expect(r.grandTotal).toBe(1100);
  });

  it("handles zero/empty/garbage inputs safely", () => {
    expect(computeInvoiceTotals({})).toEqual({ totalTax: 0, grandTotal: 0 });
    expect(
      computeInvoiceTotals({ baseAmount: "abc", igst: null, sgst: undefined, cgst: "" })
    ).toEqual({ totalTax: 0, grandTotal: 0 });
  });

  it("coerces decimal-like strings and rounds to 2dp", () => {
    const r = computeInvoiceTotals({ baseAmount: "100.10", igst: "33.335" });
    expect(r.totalTax).toBe(33.34);
    expect(r.grandTotal).toBe(133.44);
  });
});

describe("schema validation for igst", () => {
  const schemas = [
    ["due-bill", dueBillCreateSchema],
    ["contractor-bill", contractorBillCreateSchema],
  ] as const;

  for (const [name, schema] of schemas) {
    it(`${name} create accepts igst >= 0 and omitted`, () => {
      const withIgst = schema.parse({ projectId: CUID, scheme: "Main", igst: "100.50" });
      expect(withIgst.igst?.toString()).toBe("100.5");
      const omitted = schema.parse({ projectId: CUID, scheme: "Main" });
      expect(omitted.igst).toBeUndefined();
    });

    it(`${name} create rejects negative igst`, () => {
      const r = schema.safeParse({ projectId: CUID, scheme: "Main", igst: -1 });
      expect(r.success).toBe(false);
    });
  }

  it("update schemas preserve igst when omitted", () => {
    for (const schema of [dueBillUpdateSchema, contractorBillUpdateSchema]) {
      const parsed = schema.parse({ id: CUID });
      expect("igst" in parsed).toBe(false);
    }
  });
});

describe("Point 22 UI source assertions", () => {
  it("manual IGST/SGST/CGST inputs present on both bill forms", () => {
    for (const f of [
      "src/app/dashboard/due-bills/due-bill-form.tsx",
      "src/app/dashboard/contractor-bills/contractor-bill-form.tsx",
    ]) {
      const s = src(f);
      for (const id of ["igst", "sgst", "cgst"]) {
        expect(s, `${f} ${id}`).toContain(`htmlFor="${id}"`);
        expect(s, `${f} ${id} label`).toContain(`${id.toUpperCase()} (₹)`);
      }
      expect(s).toContain("Invoice total (incl. GST)");
    }
  });

  it("invoice print shows IGST and drops (9%) presets", () => {
    for (const f of [
      "src/app/dashboard/due-bills/invoice-dialog.tsx",
      "src/app/dashboard/contractor-bills/invoice-dialog.tsx",
    ]) {
      const s = src(f);
      expect(s, f).toContain("<td>IGST</td>");
      expect(s, f).not.toContain("(9%)");
    }
  });

  it("no GST % preset controls remain anywhere", () => {
    for (const f of [
      "src/app/dashboard/due-bills/due-bill-form.tsx",
      "src/app/dashboard/contractor-bills/contractor-bill-form.tsx",
      "src/app/dashboard/due-bills/invoice-dialog.tsx",
      "src/app/dashboard/contractor-bills/invoice-dialog.tsx",
    ]) {
      const s = src(f);
      expect(s, f).not.toContain("Fill 9%");
      expect(s, f).not.toContain("gstRate");
      expect(s, f).not.toContain("gstPercent");
    }
  });

  it("use server files export only async functions", () => {
    for (const f of [
      "src/lib/actions/due-bill.ts",
      "src/lib/actions/contractor-bill.ts",
    ]) {
      const lines = src(f).split("\n");
      for (const line of lines) {
        const t = line.trim();
        if (t.startsWith("export ") && !t.startsWith("export async function")) {
          // allow type-only exports (erased at compile time)
          expect(t, `${f}: ${t}`).toMatch(/^export type /);
        }
      }
    }
  });
});
