// Pure helpers for CR Batch 3 Points 17, 18 & 23 — project billing progress.
// Kept in a plain module (no "use server") so forms can compute live values.

export interface ProjectBillProgressEntry {
  id: string;
  projectId?: string;
  totalBillAmount?: unknown;
  billAmount?: unknown;
}

export interface ProjectBillProgress {
  totalEstimationCost: number;
  totalBillCertifiedAmount: number;
  remainingAmount: number;
  progressPercentage: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toFiniteNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Certified amount of a single bill: prefer the explicit Total Bill Amount
 * (Point 23) and fall back to the legacy computed billAmount for historical
 * records created before the field existed.
 */
export function resolveBillCertifiedAmount(bill: {
  totalBillAmount?: unknown;
  billAmount?: unknown;
}): number {
  if (bill.totalBillAmount != null) {
    return toFiniteNumber(bill.totalBillAmount);
  }
  return toFiniteNumber(bill.billAmount ?? 0);
}

export function calculateProjectBillProgress(args: {
  baseEstimationCost: unknown;
  existingBills: ProjectBillProgressEntry[];
  editingBillId?: string | null;
  currentBillAmount: unknown;
}): ProjectBillProgress {
  const base = toFiniteNumber(args.baseEstimationCost);
  const totalEstimationCost = base > 0 ? round2(base) : 0;

  const others = (args.existingBills ?? [])
    .filter((b) => b.id !== args.editingBillId)
    .reduce((sum, b) => sum + resolveBillCertifiedAmount(b), 0);

  const current = toFiniteNumber(args.currentBillAmount);
  const currentAmt = current > 0 ? current : 0;

  const totalBillCertifiedAmount = round2(others + currentAmt);
  const remainingAmount = round2(totalEstimationCost - totalBillCertifiedAmount);
  const progressPercentage =
    totalEstimationCost > 0
      ? round2((totalBillCertifiedAmount / totalEstimationCost) * 100)
      : 0;

  return {
    totalEstimationCost,
    totalBillCertifiedAmount,
    remainingAmount,
    progressPercentage,
  };
}
