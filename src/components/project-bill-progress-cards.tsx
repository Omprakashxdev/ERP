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

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div className="rounded-md bg-zinc-50 p-3">
        <p className="text-xs text-zinc-500">Total Estimation Cost</p>
        <p className="font-mono font-medium">
          {baseEstimationCost == null || Number(baseEstimationCost) <= 0
            ? "—"
            : formatMoney(progress.totalEstimationCost)}
        </p>
        {baseMissingHint &&
        (baseEstimationCost == null || Number(baseEstimationCost) <= 0) ? (
          <p className="text-[11px] text-zinc-400">{baseMissingHint}</p>
        ) : null}
      </div>
      <div className="rounded-md bg-zinc-50 p-3">
        <p className="text-xs text-zinc-500">Total Bill Certified Amount</p>
        <p className="font-mono font-medium">
          {formatMoney(progress.totalBillCertifiedAmount)}
        </p>
      </div>
      <div
        className={`rounded-md p-3 ${
          overBudget ? "bg-amber-50" : "bg-zinc-50"
        }`}
      >
        <p
          className={`text-xs ${
            overBudget ? "text-amber-700" : "text-zinc-500"
          }`}
        >
          Remaining Amount{overBudget ? " (over budget)" : ""}
        </p>
        <p
          className={`font-mono font-medium ${
            overBudget ? "text-amber-800" : ""
          }`}
        >
          {formatMoney(progress.remainingAmount)}
        </p>
      </div>
      <div className="rounded-md bg-zinc-50 p-3">
        <p className="text-xs text-zinc-500">Progress Percentage</p>
        <p className="font-mono font-medium">
          {progress.progressPercentage.toFixed(2)}%
        </p>
        <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-200">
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
