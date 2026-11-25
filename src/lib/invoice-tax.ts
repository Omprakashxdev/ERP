function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeInvoiceTotals(input: {
  baseAmount?: unknown;
  igst?: unknown;
  sgst?: unknown;
  cgst?: unknown;
}): { totalTax: number; grandTotal: number } {
  const totalTax = round2(num(input.igst) + num(input.sgst) + num(input.cgst));
  const grandTotal = round2(num(input.baseAmount) + totalTax);
  return { totalTax, grandTotal };
}
