"use client";

import { useMemo } from "react";
import { formatMoney } from "@/lib/format-money";
import {
  calculateProjectBillProgress,
  ProjectBillProgressEntry,
} from "@/lib/project-bill-progress";

interface ProjectBillProgressCardsProps {
  baseEstimationCost: unknown;
  existingBills: ProjectBillProgressEntry[];
  editingBillId?: string | null;
  currentBillAmount: unknown;
  baseMissingHint?: string;
}

export function ProjectBillProgressCards({
  baseEstimationCost,
  existingBills,
  editingBillId,
  currentBillAmount,
  baseMissingHint,
}: ProjectBillProgressCardsProps) {
  const progress = useMemo(
    () =>
      calculateProjectBillProgress({
        baseEstimationCost,
        existingBills,
        editingBillId,
        currentBillAmount,
      }),
    [baseEstimationCost, existingBills, editingBillId, currentBillAmount]
  );

  const overBudget = progress.remainingAmount < 0;
  const barWidth = Math.min(Math.max(progress.progressPercentage, 0), 100);
  const baseMissing =
    baseEstimationCost == null || Number(baseEstimationCost) <= 0;

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
        <p className="text-[11px] font-medium leading-tight text-zinc-500">
          Total Estimation Cost
        </p>
        <p className="mt-1 whitespace-nowrap font-mono text-sm font-semibold">
          {baseMissing ? "—" : formatMoney(progress.totalEstimationCost)}
        </p>
        {baseMissingHint && baseMissing ? (
          <p className="mt-0.5 text-[11px] leading-tight text-zinc-400">
            {baseMissingHint}
          </p>
        ) : null}
      </div>
      <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
        <p className="text-[11px] font-medium leading-tight text-zinc-500">
          Total Bill Certified Amount
        </p>
        <p className="mt-1 whitespace-nowrap font-mono text-sm font-semibold">
          {formatMoney(progress.totalBillCertifiedAmount)}
        </p>
      </div>
      <div
        className={`rounded-md border p-3 ${
          overBudget
            ? "border-amber-300 bg-amber-50"
            : "border-zinc-200 bg-zinc-50"
        }`}
      >
        <p
          className={`text-[11px] font-medium leading-tight ${
            overBudget ? "text-amber-700" : "text-zinc-500"
          }`}
        >
          Remaining Amount{overBudget ? " (over budget)" : ""}
        </p>
        <p
          className={`mt-1 whitespace-nowrap font-mono text-sm font-semibold ${
            overBudget ? "text-amber-800" : ""
          }`}
        >
          {formatMoney(progress.remainingAmount)}
        </p>
      </div>
      <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
        <p className="text-[11px] font-medium leading-tight text-zinc-500">
          Progress Percentage
        </p>
        <p className="mt-1 whitespace-nowrap font-mono text-sm font-semibold">
          {progress.progressPercentage.toFixed(2)}%
        </p>
        <div className="mt-2 h-1.5 w-full rounded-full bg-zinc-200">
          <div
            className={`h-1.5 rounded-full ${
              overBudget ? "bg-amber-500" : "bg-emerald-500"
            }`}
            style={{ width: `${barWidth}%` }}
          />
        </div>
      </div>
    </div>
  );
}
