"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { upsertFundFlow, getFundFlowByProjectId } from "@/lib/actions/fund-flow";
import {
  getMonthlyAllocations,
  upsertMonthlyAllocation,
  previewMonthlyPlan,
  applyMonthlyPlan,
  MonthlyPlanPreview,
  PlanBasis,
} from "@/lib/actions/fund-flow-monthly";
import {
  MONTHLY_ALLOCATION_WINDOW,
  wholeMonthPlanCount,
} from "@/lib/fund-flow-window";
import type { FundFlowWithComputed } from "@/types/fund-flow";
import { cn } from "@/lib/utils";
import { formatDateIST } from "@/lib/date-utils";
import {
  Loader2,
  Lock,
  Users,
  Wallet,
  Percent,
  CalendarDays,
  TrendingUp,
  Landmark,
} from "lucide-react";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";
import { blockNegativeKeys, sanitizeNonNegativeValue } from "@/lib/non-negative-input";

interface FundFlowFormProps {
  project: FundFlowWithComputed;
  onClose: () => void;
  /** Render content without the Dialog wrapper (embedded inside a parent dialog). */
  embedded?: boolean;
}

function toMoneyString(value: unknown): string {
  if (value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

function formatMoney(value: unknown): string {
  if (value == null) return "Unavailable";
  const n = Number(value);
  if (!Number.isFinite(n)) return "Unavailable";
  return `₹${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Convert a Decimal-like value to an input-safe string without Number() precision loss.
    maxFrac defaults to 6 to preserve DECIMAL(23,6) fee/allocation precision. */
function decimalToInputString(value: unknown, maxFrac = 6): string {
  if (value == null) return "";
  const s = typeof value === "string" ? value : String(value);
  if (s === "" || s === "null" || s === "undefined") return "";
  if (!s.includes(".")) return `${s}.00`;
  const [intPart, fracPart] = s.split(".");
  if (fracPart.length === 1) return `${intPart}.${fracPart}0`;
  if (fracPart.length > maxFrac) return `${intPart}.${fracPart.slice(0, maxFrac)}`;
  return s;
}

/** Subtract two non-negative decimal strings, string-arithmetic only. */
function subtractDecimals(a: string, b: string): string {
  const parse = (v: string) => {
    const s = /^-?\d+(\.\d+)?$/.test(v) ? v : "0";
    const neg = s.startsWith("-");
    const [i, f = ""] = (neg ? s.slice(1) : s).split(".");
    return { neg, i, f };
  };
  const pa = parse(a);
  const pb = parse(b);
  const fracLen = Math.max(pa.f.length, pb.f.length);
  const ten = BigInt(10);
  const fracMask = ten ** BigInt(fracLen);
  const ai = BigInt(pa.i) * fracMask + BigInt(pa.f.padEnd(fracLen, "0") || "0");
  const bi = BigInt(pb.i) * fracMask + BigInt(pb.f.padEnd(fracLen, "0") || "0");
  const diff = (pa.neg ? -ai : ai) - (pb.neg ? -bi : bi);
  const negOut = diff < BigInt(0);
  const abs = negOut ? -diff : diff;
  const intPart = (abs / fracMask).toString();
  const fracPart = (abs % fracMask).toString().padStart(fracLen, "0");
  return `${negOut ? "-" : ""}${intPart}${fracLen > 0 ? "." + fracPart : ""}`;
}

/** Add two non-negative decimal strings, string-arithmetic only. */
function addDecimals(a: string, b: string): string {
  const parse = (v: string) => {
    const s = /^\d+(\.\d+)?$/.test(v) ? v : "0";
    const [i, f = ""] = s.split(".");
    return { i, f };
  };
  const pa = parse(a);
  const pb = parse(b);
  const fracLen = Math.max(pa.f.length, pb.f.length);
  const fracMask = BigInt(10) ** BigInt(fracLen);
  const ai = BigInt(pa.i) * fracMask + BigInt(pa.f.padEnd(fracLen, "0") || "0");
  const bi = BigInt(pb.i) * fracMask + BigInt(pb.f.padEnd(fracLen, "0") || "0");
  const sum = ai + bi;
  const intPart = (sum / fracMask).toString();
  const fracPart = (sum % fracMask).toString().padStart(fracLen, "0");
  return fracLen > 0 ? `${intPart}.${fracPart}` : intPart;
}

/** Multiply two non-negative decimal strings exactly (BigInt, string output). */
function multiplyDecimals(a: string, b: string): string {
  const parse = (v: string) => {
    const s = /^\d+(\.\d+)?$/.test(v) ? v : "0";
    const [i, f = ""] = s.split(".");
    return { i, f };
  };
  const pa = parse(a);
  const pb = parse(b);
  const scale = pa.f.length + pb.f.length;
  const ai = BigInt(pa.i + pa.f) * BigInt(pb.i + pb.f);
  const raw = ai.toString().padStart(scale + 1, "0");
  const intPart = raw.slice(0, raw.length - scale);
  const fracPart = raw.slice(raw.length - scale).replace(/0+$/, "");
  return fracPart === "" ? intPart : `${intPart}.${fracPart}`;
}

/** Divide a non-negative decimal string by 100 exactly (string output).
    a = D / 10^|f|  →  a/100 = D / 10^(|f|+2), so shift the point two places left. */
function divideDecimalBy100(a: string): string {
  const s = /^\d+(\.\d+)?$/.test(a) ? a : "0";
  const [i, f = ""] = s.split(".");
  const all = i + f;
  const L = Math.max(all.length, f.length + 3);
  const padded = all.padStart(L, "0");
  const point = L - f.length - 2;
  const intOut = (padded.slice(0, point) || "0").replace(/^0+/, "") || "0";
  const fracOut = padded.slice(point).replace(/0+$/, "");
  return fracOut === "" ? intOut : `${intOut}.${fracOut}`;
}

/** Format a decimal-string as Indian-locale currency without Number() precision loss.
    Preserves up to 6 fractional digits (DECIMAL(23,6) allocation values). */
function formatDecimalAsCurrency(value: unknown): string {
  if (value == null || value === "") return "—";
  const s = typeof value === "string" ? value : String(value);
  if (s === "" || s === "null" || s === "undefined") return "—";
  const negative = s.startsWith("-");
  const absS = negative ? s.slice(1) : s;
  const [intStr, fracStr = "00"] = absS.split(".");
  const frac = fracStr.length <= 2 ? (fracStr + "00").slice(0, 2) : fracStr.slice(0, 6);
  const digits = intStr.replace(/^0+/, "") || "0";
  if (digits.length <= 3) {
    return `${negative ? "-" : ""}₹${digits}.${frac}`;
  }
  const lastThree = digits.slice(-3);
  const remaining = digits.slice(0, -3);
  const restWithCommas = remaining.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}₹${restWithCommas},${lastThree}.${frac}`;
}

function formatMonths(value: unknown): string {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(2);
}

const SECTION_STYLES = {
  blue: "border-blue-200/80 bg-blue-50/50",
  amber: "border-amber-200/80 bg-amber-50/50",
  purple: "border-purple-200/80 bg-purple-50/50",
  green: "border-emerald-200/80 bg-emerald-50/40",
  zinc: "border-zinc-200 bg-zinc-50/60",
} as const;

function Section({
  icon,
  title,
  helper,
  accent,
  children,
}: {
  icon: ReactNode;
  title: string;
  helper?: string;
  accent: keyof typeof SECTION_STYLES;
  children: ReactNode;
}) {
  return (
    <section
      className={cn("rounded-xl border p-4 sm:p-5", SECTION_STYLES[accent])}
    >
      <h4 className="flex items-center gap-2 text-lg font-semibold text-zinc-800">
        {icon}
        {title}
      </h4>
      {helper && <p className="mt-1 text-sm text-zinc-600">{helper}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function CalcField({
  label,
  value,
  formula,
  tone = "calc",
}: {
  label: string;
  value: string;
  formula?: string;
  tone?: "calc" | "recorded";
}) {
  const recorded = tone === "recorded";
  return (
    <div className="space-y-1.5">
      <span className="flex items-center gap-1.5 text-base font-medium text-zinc-700">
        {label}
        {recorded && (
          <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs font-semibold text-zinc-600">
            recorded
          </span>
        )}
        <Lock
          aria-hidden
          className={cn(
            "h-4 w-4 shrink-0",
            recorded ? "text-zinc-400" : "text-emerald-600"
          )}
        />
      </span>
      <div
        aria-readonly
        className={cn(
          "flex h-11 items-center rounded-lg border px-3 font-mono text-base font-medium",
          recorded
            ? "border-zinc-300 bg-zinc-100 text-zinc-800"
            : "border-emerald-200 bg-emerald-50 text-emerald-900"
        )}
      >
        {value}
        {recorded && (
          <span className="ml-2 font-sans text-xs font-medium text-zinc-500">
            previously saved
          </span>
        )}
      </div>
      {formula && (
        <p
          className={cn(
            "text-xs font-normal",
            recorded ? "text-zinc-600" : "text-emerald-800/80"
          )}
        >
          {formula}
        </p>
      )}
    </div>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1.5">
      <span className="text-base font-medium text-zinc-700">{label}</span>
      <div className="flex h-11 items-center rounded-lg border border-zinc-200 bg-white/80 px-3 font-mono text-base text-zinc-800">
        {value}
      </div>
    </div>
  );
}

export function FundFlowForm({ project, onClose, embedded }: FundFlowFormProps) {
  const router = useRouter();
  const [form, setForm] = useState({
    teamLeaderExp: toMoneyString(project.fundFlow?.teamLeaderExp),
    residentialEngineerExp: toMoneyString(
      project.fundFlow?.residentialEngineerExp
    ),
    designEngineerExp: toMoneyString(project.fundFlow?.designEngineerExp),
    siteEngineerExp: toMoneyString(project.fundFlow?.siteEngineerExp),
    miscExp: toMoneyString(project.fundFlow?.miscExp),
    totalProjectCost: toMoneyString(
      project.fundFlow?.totalProjectCost ?? project.estimatedCost
    ),
    completedWorkAmt: toMoneyString(project.fundFlow?.completedWorkAmt),
    feePercentage:
      project.fundFlow?.feePercentage != null
        ? String(project.fundFlow.feePercentage)
        : "",
    proposedDueBillAmount: toMoneyString(
      project.fundFlow?.proposedDueBillAmount
    ),
    feeReceived: toMoneyString(project.fundFlow?.feeReceived),
    startMonth:
      project.fundFlow?.distributionStartYear != null &&
      project.fundFlow?.distributionStartMonth != null
        ? `${project.fundFlow.distributionStartYear}-${String(
            project.fundFlow.distributionStartMonth
          ).padStart(2, "0")}`
        : "",
  });
  const [submitting, setSubmitting] = useState(false);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<Record<string, unknown> | null>(null);

  const [monthlyLoading, setMonthlyLoading] = useState(false);
  const [monthlyAllocations, setMonthlyAllocations] = useState<
    Record<string, string>
  >({});
  const [monthlyUnavailable, setMonthlyUnavailable] = useState<
    Record<string, { reason: string }>
  >({});
  const [monthlyTotal, setMonthlyTotal] = useState<string | null>(null);
  const [monthlySaving, setMonthlySaving] = useState(false);

  // Monthly income plan (Phase 1) state
  const [planInstallments, setPlanInstallments] = useState(() =>
    String(wholeMonthPlanCount(project.targetTimeLimitMonths) ?? "1")
  );
  // The plan starts from the same Start month selected in this form —
  // never a silent window default.
  const planStart = form.startMonth;
  const [planPreview, setPlanPreview] = useState<MonthlyPlanPreview | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planSaving, setPlanSaving] = useState(false);
  /** Months the user chose to replace — key "YYYY-M" -> true = replace. */
  const [planReplace, setPlanReplace] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setDetailLoading(true);
      try {
        const result = await getFundFlowByProjectId(project.id);
        if (!cancelled && result.success && result.data) {
          setDetailData(result.data as Record<string, unknown>);
        }
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setMonthlyLoading(true);
      try {
        const result = await getMonthlyAllocations(project.id);
        if (!cancelled && result.success && result.data) {
          const data = result.data as {
            allocations: {
              month: number;
              year: number;
              amount: { toString: () => string } | null;
              unavailable?: boolean;
              unavailableReason?: string;
            }[];
            total: { toString: () => string } | null;
          };
          const map: Record<string, string> = {};
          const unavailableMap: Record<string, { reason: string }> = {};
          for (const a of data.allocations) {
            const key = `${a.year}-${String(a.month).padStart(2, "0")}`;
            if (a.unavailable) {
              unavailableMap[key] = {
                reason: a.unavailableReason ?? "Unavailable for editing",
              };
            } else {
              map[key] = decimalToInputString(a.amount);
            }
          }
          setMonthlyAllocations(map);
          setMonthlyUnavailable(unavailableMap);
          setMonthlyTotal(
            data.total != null ? decimalToInputString(data.total) : null
          );
        }
      } finally {
        if (!cancelled) setMonthlyLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  const remainingWorkAmt = useMemo(() => {
    const total = Number(form.totalProjectCost) || 0;
    const completed = Number(form.completedWorkAmt) || 0;
    return total - completed;
  }, [form.totalProjectCost, form.completedWorkAmt]);

  // Staff Exp. = Team Leader/PM + Residential + Design + Site + Misc.
  // For legacy records with no stored breakdown and none entered, show the
  // preserved stored total adjusted by the Misc Exp delta — mirroring the
  // server-side rule so the display never suggests a different total.
  const staffExpTotal = useMemo(() => {
    const ff = project.fundFlow;
    const componentKeys = [
      "teamLeaderExp",
      "residentialEngineerExp",
      "designEngineerExp",
      "siteEngineerExp",
    ] as const;
    const storedBreakdown =
      ff != null &&
      componentKeys.some((k) => {
        const v = toMoneyString(ff[k]);
        return v !== "" && Number(v) !== 0;
      });
    const enteredBreakdown = componentKeys.some((k) => {
      const v = form[k].trim();
      return /^\d+(\.\d+)?$/.test(v) && Number(v) !== 0;
    });
    if (!storedBreakdown && !enteredBreakdown && ff != null) {
      const storedStaff = toMoneyString(ff.staffExp) || "0";
      const storedMisc = toMoneyString(ff.miscExp) || "0";
      const miscV = form.miscExp.trim();
      const miscIn = /^\d+(\.\d+)?$/.test(miscV) ? miscV : storedMisc;
      return subtractDecimals(addDecimals(storedStaff, miscIn), storedMisc);
    }
    let t = "0";
    for (const k of [
      "teamLeaderExp",
      "residentialEngineerExp",
      "designEngineerExp",
      "siteEngineerExp",
      "miscExp",
    ] as const) {
      const v = form[k].trim();
      if (/^\d+(\.\d+)?$/.test(v)) t = addDecimals(t, v);
    }
    return t;
  }, [form, project]);

  // Total Fee = Total Project Cost × Fee percentage / 100 — exact
  // string-decimal preview; the server recomputes and stores the Decimal.
  const totalFee = useMemo(() => {
    const pct = form.feePercentage.trim();
    if (!/^\d+(\.\d+)?$/.test(pct)) return String(project.totalFee ?? "0");
    return divideDecimalBy100(multiplyDecimals(form.totalProjectCost || "0", pct));
  }, [form.feePercentage, form.totalProjectCost, project.totalFee]);

  // When no valid fee percentage is entered, the displayed Total Fee is the
  // previously recorded project fee — not a freshly calculated value.
  const feePctValid = useMemo(
    () => /^\d+(\.\d+)?$/.test(form.feePercentage.trim()),
    [form.feePercentage]
  );

  const remainingFee = useMemo(() => {
    // String-based decimal subtraction — totalFee is DECIMAL(23,6);
    // Number() loses precision beyond 15 significant digits.
    const rawReceived = form.feeReceived.trim() || "0";
    const received = /^-?\d+(\.\d+)?$/.test(rawReceived) ? rawReceived : "0";
    return subtractDecimals(totalFee, received);
  }, [totalFee, form.feeReceived]);

  // Display-only live hint for the plan inputs. The authoritative amounts
  // come from the server-side plan preview (computeEqualInstallments).
  const planPerMonthHint = useMemo(() => {
    if (planPreview?.perMonth != null) {
      return formatDecimalAsCurrency(planPreview.perMonth);
    }
    const n = Math.floor(Number(planInstallments));
    if (!remainingFee || !Number.isFinite(n) || n < 1) return "—";
    const per = Number(remainingFee) / n;
    if (!Number.isFinite(per)) return "—";
    return formatDecimalAsCurrency(per.toFixed(6));
  }, [remainingFee, planInstallments, planPreview]);

  function updateField(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function loadMonthlyAllocations() {
    setMonthlyLoading(true);
    try {
      const result = await getMonthlyAllocations(project.id);
      if (result.success && result.data) {
        const data = result.data as {
          allocations: {
            month: number;
            year: number;
            amount: { toString: () => string } | null;
            unavailable?: boolean;
            unavailableReason?: string;
          }[];
          total: { toString: () => string } | null;
        };
        const map: Record<string, string> = {};
        const unavailableMap: Record<string, { reason: string }> = {};
        for (const a of data.allocations) {
          const key = `${a.year}-${String(a.month).padStart(2, "0")}`;
          if (a.unavailable) {
            unavailableMap[key] = {
              reason: a.unavailableReason ?? "Unavailable for editing",
            };
          } else {
            map[key] = decimalToInputString(a.amount);
          }
        }
        setMonthlyAllocations(map);
        setMonthlyUnavailable(unavailableMap);
        setMonthlyTotal(
          data.total != null ? decimalToInputString(data.total) : null
        );
      }
    } finally {
      setMonthlyLoading(false);
    }
  }

  function planInput() {
    if (!planStart) return null;
    const [startYear, startMonth] = planStart.split("-").map(Number);
    return {
      projectId: project.id,
      basis: "REMAINING_FEE" as PlanBasis,
      schedule: "EVEN",
      installments: Math.max(
        1,
        Math.min(24, Math.floor(Number(planInstallments)) || 1)
      ),
      startMonth,
      startYear,
      replace: Object.keys(planReplace).filter((k) => planReplace[k]),
    };
  }

  // The monthly plan must reflect SAVED figures — the preview reads the
  // persisted Fund Flow record, so any unsaved financial edit would
  // silently generate a schedule from stale values.
  const unsavedFinancialChanges = useMemo(() => {
    const ff = project.fundFlow;
    const num = (v: string) => {
      const t = v.trim();
      return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
    };
    const moneyKeys = [
      "teamLeaderExp",
      "residentialEngineerExp",
      "designEngineerExp",
      "siteEngineerExp",
      "miscExp",
      "totalProjectCost",
      "completedWorkAmt",
      "proposedDueBillAmount",
      "feeReceived",
    ] as const;
    if (ff == null) {
      return (
        moneyKeys.some((k) => form[k].trim() !== "") ||
        form.feePercentage.trim() !== "" ||
        form.startMonth.trim() !== ""
      );
    }
    for (const k of moneyKeys) {
      const formV = num(form[k]) ?? 0;
      const storedV = Number(toMoneyString(ff[k])) || 0;
      if (Math.abs(formV - storedV) > 1e-9) return true;
    }
    const pct = form.feePercentage.trim();
    const formPct = pct === "" ? null : Number(pct);
    const storedPct = ff.feePercentage == null ? null : Number(ff.feePercentage);
    if (formPct !== storedPct) return true;
    const storedStart =
      ff.distributionStartYear != null && ff.distributionStartMonth != null
        ? `${ff.distributionStartYear}-${String(
            ff.distributionStartMonth
          ).padStart(2, "0")}`
        : "";
    if ((form.startMonth.trim() || "") !== storedStart) return true;
    return false;
  }, [form, project.fundFlow]);

  async function handlePreviewPlan() {
    setPlanPreview(null);
    setPlanReplace({});
    setError("");
    if (unsavedFinancialChanges) {
      setError(
        "Save the Fund Flow changes first — the monthly plan is generated from the saved remaining fee."
      );
      return;
    }
    const input = planInput();
    if (!input) {
      setError(
        "Select a Start month under Time / Duration and save before preparing the monthly plan."
      );
      return;
    }
    setPlanLoading(true);
    try {
      const result = await previewMonthlyPlan(input);
      if (!result.success) {
        setError(result.error ?? "Could not prepare the plan.");
        return;
      }
      setPlanPreview(result.data ?? null);
      // Default every conflict to "keep" — replacement is opt-in only.
      setPlanReplace({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare the plan.");
    } finally {
      setPlanLoading(false);
    }
  }

  /** Resulting total for the planned months after the user's keep/replace choices. */
  function planResultTotal(): string | null {
    if (!planPreview) return null;
    let total = "0";
    for (const item of planPreview.items) {
      const key = `${item.year}-${item.month}`;
      let v: string | null = null;
      if (item.status === "create") v = item.plannedAmount;
      else if (item.status === "keep" || (item.status === "conflict" && !planReplace[key]))
        v = item.existingAmount;
      else if (item.status === "conflict" && planReplace[key]) v = item.plannedAmount;
      if (v != null) total = addDecimals(total, v);
    }
    return total;
  }

  async function handleConfirmPlan() {
    setPlanSaving(true);
    setError("");
    try {
      const input = planInput();
      if (!input) {
        setError(
          "Select a Start month above and save before preparing the monthly plan."
        );
        return;
      }
      const result = await applyMonthlyPlan(input);
      if (!result.success) {
        setError(result.error ?? "Could not save the plan.");
        toast.error(result.error ?? "Could not save the plan.");
        return;
      }
      const created = result.data?.created ?? 0;
      const replaced = result.data?.replaced ?? 0;
      const parts: string[] = [];
      if (created > 0) parts.push(`${created} month${created === 1 ? "" : "s"} filled in`);
      if (replaced > 0) parts.push(`${replaced} replaced with the calculated amount`);
      toast.success(`Monthly plan saved — ${parts.join(", ") || "no changes"}.`);
      setPlanPreview(null);
      setPlanReplace({});
      await loadMonthlyAllocations();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save the plan.";
      setError(msg);
      toast.error(msg);
    } finally {
      setPlanSaving(false);
    }
  }

  async function saveMonthlyAllocation(month: number, year: number, value: string) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const trimmed = value.trim();

    // Blank input is a no-op: do not delete or overwrite existing data.
    if (trimmed === "") {
      await loadMonthlyAllocations();
      return;
    }

    setMonthlySaving(true);
    try {
      // If the project was created in Masters and has no FundFlow row yet,
      // initialize its FundFlow row first so individual month entry works.
      if (!project.fundFlow) {
        const initRes = await upsertFundFlow({
          projectId: project.id,
          totalProjectCost: Number(form.totalProjectCost) || 0,
        } as unknown as Parameters<typeof upsertFundFlow>[0]);
        if (!initRes.success) {
          toast.error(initRes.error ?? "Failed to initialize fund flow.");
          await loadMonthlyAllocations();
          return;
        }
      }
      const result = await upsertMonthlyAllocation({
        projectId: project.id,
        month,
        year,
        amount: trimmed,
      });
      if (!result.success) {
        toast.error(result.error ?? "Failed to save monthly allocation.");
        // Restore committed state
        await loadMonthlyAllocations();
        return;
      }
      toast.success("Monthly allocation saved");
      await loadMonthlyAllocations();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unexpected error.";
      toast.error(msg);
      await loadMonthlyAllocations();
    } finally {
      setMonthlySaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const [startY, startM] = form.startMonth
        ? form.startMonth.split("-").map(Number)
        : [null, null];
      const payload = {
        projectId: project.id,
        teamLeaderExp: Number(form.teamLeaderExp) || 0,
        residentialEngineerExp: Number(form.residentialEngineerExp) || 0,
        designEngineerExp: Number(form.designEngineerExp) || 0,
        siteEngineerExp: Number(form.siteEngineerExp) || 0,
        miscExp: Number(form.miscExp) || 0,
        totalProjectCost: Number(form.totalProjectCost) || 0,
        completedWorkAmt: Number(form.completedWorkAmt) || 0,
        feePercentage:
          form.feePercentage.trim() !== ""
            ? Number(form.feePercentage)
            : undefined,
        proposedDueBillAmount: Number(form.proposedDueBillAmount) || 0,
        feeReceived: Number(form.feeReceived) || 0,
        distributionStartMonth: startM ?? undefined,
        distributionStartYear: startY ?? undefined,
      };

      const result = await upsertFundFlow(
        payload as unknown as Parameters<typeof upsertFundFlow>[0]
      );

      if (!result.success) {
        setError(result.error ?? "Failed to save fund flow.");
        toast.error(result.error ?? "Failed to save fund flow.");
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setError(msg);
      toast.error(msg);
      return;
    } finally {
      setSubmitting(false);
    }

    toast.success("Fund flow saved successfully");
    router.refresh();
    onClose();
  }

  const reconciliationAvailable = detailData?.reconciliationAvailable === true;

  const body = (
    <>
      {!embedded && (
        <DialogHeader className="border-b px-4 pb-3 pt-4">
          <DialogTitle>Edit fund flow</DialogTitle>
          <DialogDescription>
            Update financial numbers for {project.name}.
          </DialogDescription>
        </DialogHeader>
      )}

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            {/* LEFT — financial entry fields */}
            <div className="min-w-0 space-y-5">
          <Section
            accent="blue"
            icon={<Users aria-hidden className="h-5 w-5 text-blue-600" />}
            title="Staff Exp."
            helper="Calculated automatically from the five expense fields."
          >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="teamLeaderExp">Team Leader/Project Manager (₹)</Label>
              <Input
                id="teamLeaderExp"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.teamLeaderExp}
                onChange={(e) => updateField("teamLeaderExp", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="residentialEngineerExp">Residential Engineer (₹)</Label>
              <Input
                id="residentialEngineerExp"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.residentialEngineerExp}
                onChange={(e) => updateField("residentialEngineerExp", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="designEngineerExp">Design Engineer (₹)</Label>
              <Input
                id="designEngineerExp"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.designEngineerExp}
                onChange={(e) => updateField("designEngineerExp", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="siteEngineerExp">Site Engineer (₹)</Label>
              <Input
                id="siteEngineerExp"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.siteEngineerExp}
                onChange={(e) => updateField("siteEngineerExp", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="miscExp">Misc Exp (₹)</Label>
              <Input
                id="miscExp"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.miscExp}
                onChange={(e) => updateField("miscExp", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <CalcField
              label="Staff Exp. (₹)"
              value={staffExpTotal}
              formula="Calculated automatically from the five expense fields."
            />
          </div>
          </Section>

          <Section
            accent="amber"
            icon={<Wallet aria-hidden className="h-5 w-5 text-amber-600" />}
            title="Work Amounts"
          >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="totalProjectCost">Total Project Cost (₹)</Label>
              <Input
                id="totalProjectCost"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.totalProjectCost}
                onChange={(e) => updateField("totalProjectCost", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="completedWorkAmt">completed work amt (₹)</Label>
              <Input
                id="completedWorkAmt"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.completedWorkAmt}
                onChange={(e) => updateField("completedWorkAmt", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <CalcField
              label="remaining work amt (₹)"
              value={`₹${remainingWorkAmt.toLocaleString("en-IN", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}`}
              formula="= Total Project Cost − completed work amt"
            />
          </div>
          </Section>

          <Section
            accent="purple"
            icon={<Percent aria-hidden className="h-5 w-5 text-purple-600" />}
            title="Fee Details"
          >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="feePercentage">Fee percentage (%)</Label>
              <Input
                id="feePercentage"
                type="number"
                    onKeyDown={blockNegativeKeys}
                step="0.000001"
                min="0"
                max="100"
                className="h-11 text-base"
                value={form.feePercentage}
                onChange={(e) => updateField("feePercentage", sanitizeNonNegativeValue(e.target.value))}
                placeholder="e.g. 0.22727"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="proposedDueBillAmount">Proposed / Agency Bill Amount (₹)</Label>
              <Input
                id="proposedDueBillAmount"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.proposedDueBillAmount}
                onChange={(e) => updateField("proposedDueBillAmount", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="feeReceived">fee recvd (₹)</Label>
              <Input
                id="feeReceived"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                className="h-11 text-base"
                value={form.feeReceived}
                onChange={(e) => updateField("feeReceived", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
            <CalcField
              label="Total Fee (₹)"
              value={formatDecimalAsCurrency(totalFee)}
              tone={feePctValid ? "calc" : "recorded"}
              formula={
                feePctValid
                  ? "= Total Project Cost × Fee percentage ÷ 100"
                  : "This fee was recorded previously. Enter a fee percentage to enable automatic calculation."
              }
            />
            <CalcField
              label="remaing fee (₹)"
              value={formatDecimalAsCurrency(remainingFee)}
              formula="= Total Fee − fee recvd"
            />
          </div>
          </Section>

          <Section
            accent="blue"
            icon={<CalendarDays aria-hidden className="h-5 w-5 text-blue-600" />}
            title="Time / Duration"
            helper="Project dates come from the Project information tab. The Start month is set here and is used by the Monthly Income Plan."
          >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoTile
              label="Date of Work Order"
              value={formatDateIST(project.workOrderDate)}
            />
            <InfoTile
              label="Time Limit (in Month)"
              value={formatMonths(project.timeLimitMonths)}
            />
            <InfoTile
              label="Grace period (months)"
              value={formatMonths(project.additionalTimeMonths)}
            />
            <InfoTile
              label="Target Time Limit (In Month)"
              value={formatMonths(project.targetTimeLimitMonths)}
            />
            <InfoTile
              label="Stipulated Date of Completion"
              value={formatDateIST(project.stipulatedCompletionDate)}
            />
            <InfoTile
              label="Target Date of Completion"
              value={formatDateIST(project.targetCompletionDate)}
            />
            <div className="space-y-1.5">
              <Label className="text-base" htmlFor="startMonth">Start month</Label>
              <Input
                id="startMonth"
                type="month"
                className="h-11 text-base"
                value={form.startMonth}
                onChange={(e) => {
                  updateField("startMonth", e.target.value);
                  setPlanPreview(null);
                }}
              />
              <p className="text-xs font-normal text-zinc-600">
                Select the first month from which monthly fee allocation should
                begin.
              </p>
            </div>
          </div>
          </Section>
            </div>

            {/* RIGHT — monthly plan */}
            <div className="min-w-0 space-y-5">

          <Section
            accent="green"
            icon={<TrendingUp aria-hidden className="h-5 w-5 text-emerald-600" />}
            title="Monthly Income Plan"
            helper="Apr 2026 – Mar 2028"
          >
          <div className="space-y-4">
            {monthlyLoading && (
              <Loader2 className="inline h-4 w-4 animate-spin text-zinc-500" />
            )}
            <p className="text-sm text-zinc-600">
              Spread the remaining fee (Total Fee − fee recvd) evenly over a
              number of whole months, starting from the saved Start month —
              the same style used in the customer workbook. You review the
              amounts before anything is saved; existing saved months are only
              replaced if you explicitly choose to.
            </p>

            {/* Fee vs saved allocations summary */}
            <div className="grid grid-cols-1 gap-2 rounded-md border border-zinc-200 bg-white p-3 text-sm sm:grid-cols-3">
              <div>
                <div className="text-xs text-zinc-500">Total project fee</div>
                <div className="font-mono font-medium">
                  {formatDecimalAsCurrency(String(project.totalFee))}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Saved monthly total</div>
                <div className="font-mono font-medium">
                  {monthlyTotal != null
                    ? formatDecimalAsCurrency(monthlyTotal)
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">
                  Difference (fee − saved)
                </div>
                <div className="font-mono font-medium">
                  {monthlyTotal != null
                    ? formatDecimalAsCurrency(
                        subtractDecimals(String(project.totalFee), monthlyTotal)
                      )
                    : "—"}
                </div>
              </div>
            </div>
            {/* Plan inputs — Remaining fee / months / monthly amount */}
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <CalcField
                  label="Remaining fee (₹)"
                  value={formatDecimalAsCurrency(remainingFee)}
                />
                <div className="space-y-1.5">
                  <Label className="text-base" htmlFor="plan-months">
                    No. of months
                  </Label>
                  <input
                    id="plan-months"
                    type="number"
                    onKeyDown={blockNegativeKeys}
                    min={1}
                    max={24}
                    step={1}
                    className="h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-right font-mono text-base"
                    value={planInstallments}
                    onChange={(e) => {
                      setPlanInstallments(sanitizeNonNegativeValue(e.target.value));
                      setPlanPreview(null);
                    }}
                  />
                </div>
                <CalcField
                  label="Monthly amount (₹)"
                  value={planPerMonthHint}
                  formula="Last month adjusts for rounding."
                />
              </div>
              <p className="text-sm text-zinc-600">
                The remaining fee is divided across the selected monthly
                installments, starting from the Start month under
                &ldquo;Time / Duration&rdquo;. Review the amounts before saving.
              </p>
              {project.targetTimeLimitMonths != null &&
                !Number.isInteger(
                  Number(project.targetTimeLimitMonths)
                ) && (
                  <p className="rounded-md bg-amber-50 p-2.5 text-sm text-amber-800">
                    Target Time Limit (In Month) is{" "}
                    {String(project.targetTimeLimitMonths)} — not a whole
                    number. The workbook resolves this to{" "}
                    {wholeMonthPlanCount(project.targetTimeLimitMonths)}{" "}
                    whole months; adjust the &ldquo;No. of months&rdquo; field
                    if needed, then save before preparing the plan.
                  </p>
                )}
              {!planStart && (
                <p className="rounded-md bg-amber-50 p-2.5 text-sm text-amber-800">
                  Select the Start month and number of installments, then
                  prepare the monthly plan. The Start month is chosen under
                  &ldquo;Time / Duration&rdquo; on the left (save the form to
                  keep it).
                </p>
              )}

              <Button
                type="button"
                size="lg"
                className="h-12 w-full text-base"
                onClick={handlePreviewPlan}
                disabled={planLoading || monthlyLoading || !planStart}
              >
                {planLoading && (
                  <Loader2 className="mr-1.5 h-5 w-5 animate-spin" />
                )}
                Prepare Monthly Plan
              </Button>
            </div>

            {!planPreview && !planLoading && (
              <div className="rounded-lg border border-dashed border-zinc-300 bg-white/60 px-4 py-6 text-center text-sm text-zinc-500">
                Select the Start month and number of installments, then prepare
                the monthly plan.
              </div>
            )}

            {/* Plan preview */}
            {planPreview && (
              <div className="rounded-lg border border-emerald-200 bg-white p-4 space-y-3">
                {planPreview.unavailableReason ? (
                  <p className="text-sm text-amber-700">
                    {planPreview.unavailableReason}
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-zinc-700">
                      {planPreview.basisLabel}:{" "}
                      <span className="font-mono font-medium">
                        {formatDecimalAsCurrency(planPreview.basisAmount)}
                      </span>
                      {planPreview.perMonth != null ? (
                        <>
                          {" — each month gets "}
                          <span className="font-mono font-medium">
                            {formatDecimalAsCurrency(planPreview.perMonth)}
                          </span>
                          {` (${planPreview.basisLabel.toLowerCase().includes("received") ? "received" : "fee"} ÷ ${planPreview.installments}).`}
                        </>
                      ) : (
                        " — amounts vary per month, see the list below."
                      )}
                    </p>
                    <div className="rounded-md border border-zinc-200">
                      <div className="grid grid-cols-[2rem_1fr_auto_auto] gap-x-4 border-b bg-zinc-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                        <span>#</span>
                        <span>Month</span>
                        <span className="text-right">Amount</span>
                        <span className="w-52 text-right">Status</span>
                      </div>
                      <div className="max-h-56 overflow-y-auto">
                      <div className="grid grid-cols-[2rem_1fr_auto_auto] gap-x-4 gap-y-1 p-3 text-base">
                        {planPreview.items.map((item, idx) => {
                          const key = `${item.year}-${item.month}`;
                          if (item.status === "conflict") {
                            const replacing = !!planReplace[key];
                            return (
                              <div
                                key={key}
                                className="col-span-4 rounded bg-amber-50 px-2 py-1.5"
                              >
                                <div className="flex flex-wrap items-baseline gap-x-3">
                                  <span className="font-medium text-zinc-800">
                                    {item.label}
                                  </span>
                                  <span className="font-mono text-xs text-zinc-600">
                                    saved {formatDecimalAsCurrency(item.existingAmount)}
                                  </span>
                                  <span className="font-mono text-xs text-amber-800">
                                    calculated {formatDecimalAsCurrency(item.plannedAmount)}
                                  </span>
                                  <span className="text-xs text-zinc-500">
                                    ({item.calcNote})
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                                  <label className="inline-flex items-center gap-1.5">
                                    <input
                                      type="radio"
                                      name={`plan-${key}`}
                                      checked={!replacing}
                                      onChange={() =>
                                        setPlanReplace((p) => ({ ...p, [key]: false }))
                                      }
                                    />
                                    Keep {formatDecimalAsCurrency(item.existingAmount)}
                                  </label>
                                  <label className="inline-flex items-center gap-1.5">
                                    <input
                                      type="radio"
                                      name={`plan-${key}`}
                                      checked={replacing}
                                      onChange={() =>
                                        setPlanReplace((p) => ({ ...p, [key]: true }))
                                      }
                                    />
                                    Replace with {formatDecimalAsCurrency(item.plannedAmount)}
                                  </label>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <div key={key} className="col-span-4 grid grid-cols-subgrid items-baseline">
                              <span className="text-zinc-400">{idx + 1}</span>
                              <span className="font-medium text-zinc-700">
                                {item.label}
                              </span>
                              <span className="text-right font-mono">
                                {item.plannedAmount != null
                                  ? formatDecimalAsCurrency(item.plannedAmount)
                                  : "—"}
                              </span>
                              <span
                                className={`w-52 text-right text-xs ${
                                  item.status === "create"
                                    ? "text-emerald-700"
                                    : item.status === "keep"
                                      ? "text-zinc-500"
                                      : "text-amber-700"
                                }`}
                              >
                                {item.note}
                                {planPreview.schedule !== "EVEN" && (
                                  <span className="block text-zinc-500">
                                    {item.calcNote}
                                  </span>
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-500">
                      {planPreview.createCount} month
                      {planPreview.createCount === 1 ? "" : "s"} will be filled
                      {planPreview.keepCount > 0 &&
                        `, ${planPreview.keepCount} already correct`}
                      {planPreview.conflictCount > 0 &&
                        `, ${planPreview.conflictCount} different value${planPreview.conflictCount === 1 ? "" : "s"} to review above`}
                      {planPreview.blockedCount > 0 &&
                        `, ${planPreview.blockedCount} left untouched (older record)`}
                      {planPreview.outsideCount > 0 &&
                        `, ${planPreview.outsideCount} outside the plan window`}
                      .
                    </p>
                    <p className="text-sm">
                      <span className="text-zinc-600">
                        Total after your choices:{" "}
                      </span>
                      <span className="font-mono font-medium">
                        {formatDecimalAsCurrency(planResultTotal())}
                      </span>
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="lg"
                        onClick={handleConfirmPlan}
                        disabled={
                          planSaving ||
                          (planPreview.createCount === 0 &&
                            !Object.values(planReplace).some(Boolean))
                        }
                      >
                        {planSaving && (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        )}
                        Confirm &amp; save monthly plan
                      </Button>
                      <Button
                        type="button"
                        size="lg"
                        variant="outline"
                        onClick={() => setPlanPreview(null)}
                        disabled={planSaving}
                      >
                        Cancel
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}

            <p className="text-xs text-zinc-500">
              Recorded monthly amounts from customer workbook. Kept separate from
              invoiced and settlement figures.
            </p>

            <details className="space-y-2 rounded-md border border-zinc-200 p-2 [&[open]>summary]:mb-2">
              <summary className="cursor-pointer select-none text-xs font-medium uppercase tracking-wide text-zinc-500">
                Advanced — edit individual months
              </summary>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {MONTHLY_ALLOCATION_WINDOW.map(({ year, month, label }) => {
                const key = `${year}-${String(month).padStart(2, "0")}`;
                const isUnavailable = monthlyUnavailable[key] != null;
                return (
                  <div key={`i-${year}-${month}`} className="space-y-0.5">
                    <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                      {label}
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={monthlySaving || isUnavailable}
                      className={
                        isUnavailable
                          ? "h-8 w-full cursor-not-allowed rounded border border-zinc-200 bg-zinc-100 px-1 text-center text-xs text-zinc-500"
                          : "h-8 w-full rounded border border-zinc-200 px-1 text-right font-mono text-xs focus:border-zinc-400 focus:outline-none disabled:bg-zinc-100"
                      }
                      value={
                        isUnavailable
                          ? "—"
                          : (monthlyAllocations[key] ?? "")
                      }
                      title={
                        isUnavailable
                          ? monthlyUnavailable[key].reason
                          : undefined
                      }
                      onChange={
                        isUnavailable
                          ? undefined
                          : (e) => {
                              setMonthlyAllocations((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }));
                            }
                      }
                      onBlur={
                        isUnavailable
                          ? undefined
                          : (e) => {
                              saveMonthlyAllocation(month, year, e.target.value);
                            }
                      }
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-end gap-2 text-xs font-medium text-zinc-700">
              <span>Total</span>
              <span className="font-mono">
                {monthlyTotal != null
                  ? formatDecimalAsCurrency(monthlyTotal)
                  : "—"}
              </span>
            </div>
            </details>
          </div>
          </Section>

          {/* Legacy financial overview — kept intact, but it is NOT the
              source for monthly fee allocations (those come from the saved
              remaing fee above). */}
          <details className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 [&[open]>summary]:mb-3">
            <summary className="flex cursor-pointer select-none items-center gap-2 text-base font-semibold text-zinc-700">
              <Landmark aria-hidden className="h-5 w-5 text-zinc-500" />
              Advanced Financial Reconciliation
              {detailLoading && (
                <Loader2 className="ml-2 inline h-4 w-4 animate-spin text-zinc-500" />
              )}
            </summary>
            <p className="mt-1 text-sm text-zinc-500">
              Additional invoice and settlement information. These figures do
              not control monthly fee allocation.
            </p>
            <div className="mt-3 space-y-3">
              <p className="text-xs text-zinc-500">
                The monthly plan above is calculated from the{" "}
                <span className="font-medium">Calculated Total Fee</span>, the{" "}
                <span className="font-medium">remaing fee</span> and the{" "}
                <span className="font-medium">saved monthly allocations</span>.
                The figures below are a legacy{" "}
                <span className="font-medium">invoice reconciliation</span>{" "}
                overview (invoices, recorded cheques, contractor RA-bill WIP
                expenses) — they are never used to calculate monthly fee
                allocations.
              </p>

              {reconciliationAvailable ? (
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-md border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">Contract fee</p>
                    <p className="font-mono font-medium">
                      {formatMoney(detailData!.totalContractFee)}
                    </p>
                  </div>
                  <div className="rounded-md border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">Total invoiced</p>
                    <p className="font-mono font-medium">
                      {formatMoney(detailData!.totalInvoiced)}
                    </p>
                  </div>
                  <div className="rounded-md border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">Invoice settlement</p>
                    <p className="font-mono font-medium">
                      {formatMoney(detailData!.totalSettlement)}
                    </p>
                  </div>
                  <div className="rounded-md border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">Recorded cheque</p>
                    <p className="font-mono font-medium">
                      {formatMoney(detailData!.totalRecordedCheque)}
                    </p>
                  </div>
                  <div className="rounded-md border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">Outstanding (settlement basis)</p>
                    <p className="font-mono font-medium">
                      {formatMoney(detailData!.outstandingPerSettlement)}
                    </p>
                  </div>
                  <div className="rounded-md border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">Legacy fee received</p>
                    <p className="font-mono font-medium">
                      {formatMoney(detailData!.legacyFeeReceived)}
                    </p>
                  </div>
                  <div className="rounded-md border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">Contractor RA-bill project expenses (WIP)</p>
                    <p className="font-mono font-medium">
                      {formatMoney(detailData!.wipRaBillProjectExpense)}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-zinc-500">Reconciliation data unavailable.</p>
              )}

              {reconciliationAvailable && typeof detailData!.recordedCashLabel === "string" && (
                <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-700">
                  {detailData!.recordedCashLabel as string}
                </p>
              )}
            </div>
          </details>
            </div>
          </div>

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, "Editing fund flow")} askingAi={askingAi} aiResponse={aiResponse} />
          </div>

          <div className="flex flex-col-reverse gap-2 border-t bg-popover px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
            <Button
              type="button"
              variant="outline"
              className="h-11 px-6 text-base"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" className="h-11 px-6 text-base" disabled={submitting}>
              {submitting && (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              )}
              Save Fund Flow
            </Button>
          </div>
        </form>
    </>
  );

  if (embedded) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {body}
      </div>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90dvh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        {body}
      </DialogContent>
    </Dialog>
  );
}
