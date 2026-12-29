"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  ProjectStatus,
  ProjectRole,
  Role,
} from "@prisma/client";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { createProject, updateProject } from "@/lib/actions/project";
import { findProjectDuplicates } from "@/lib/actions/duplicates";
import { DuplicateConfirmDialog } from "@/components/duplicate-confirm-dialog";
import type { DuplicateMatch } from "@/lib/duplicate-check";
import { getRegions } from "@/lib/actions/region";
import { getClients } from "@/lib/actions/client";
import { getStaff } from "@/lib/actions/staff";
import { getMasterList } from "@/lib/actions/masters";
import type { FundFlowWithComputed } from "@/types/fund-flow";
import { cn } from "@/lib/utils";
import { Plus, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";
import { blockNegativeKeys, sanitizeNonNegativeValue } from "@/lib/non-negative-input";
import {
  calculateConsultancyFeeFromPercentage,
  calculateConsultancyPercentageFromFee,
} from "@/lib/project-consultancy-fee";

interface ProjectFormProps {
  project?: FundFlowWithComputed;
  mode: "create" | "edit";
  onClose: () => void;
  /** Render content without the Dialog wrapper (embedded inside a parent dialog). */
  embedded?: boolean;
}

interface MasterData {
  regions: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  staff: { id: string; name: string | null }[];
  typeMasters: { id: string; name: string }[];
}

interface AssignmentRow {
  staffId: string;
  role: ProjectRole;
  allocation: string;
}

interface FeeStageRow {
  stageName: string;
  percentage: string;
  amount: string;
  dueDate: string;
}

function toInputDate(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toMoneyString(value: unknown): string {
  if (value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

/** Decimal-string-preserving formatter for DECIMAL(23,6) fields (totalFee). */
function toHighPrecisionMoneyString(value: unknown): string {
  if (value == null) return "";
  const s = String(value);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return "";
  const [intPart, fracPart = ""] = s.split(".");
  return fracPart.length > 0 ? `${intPart}.${fracPart}` : `${intPart}.00`;
}

/** Display a DECIMAL(23,6) fee string with Indian grouping, preserving up to 6
    fractional digits without Number() precision loss. */
function formatHighPrecisionMoney(value: string): string {
  const s = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return "0.00";
  const negative = s.startsWith("-");
  const [intStr, fracStr = ""] = (negative ? s.slice(1) : s).split(".");
  const frac =
    fracStr.length <= 2 ? fracStr.padEnd(2, "0") : fracStr.slice(0, 6);
  const digits = intStr.replace(/^0+/, "") || "0";
  const grouped =
    digits.length <= 3
      ? digits
      : `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${digits.slice(-3)}`;
  return `${negative ? "-" : ""}${grouped}.${frac}`;
}

function toMonthsString(value: unknown): string {
  if (value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

function emptyToNull(value: string): string | null {
  return value.trim() || null;
}

function getInitialForm(project?: FundFlowWithComputed) {
  if (!project) {
    return {
      regionId: "",
      clientId: "",
      name: "",
      abbreviation: "",
      address: "",
      agreementDate: "",
      workOrderDate: "",
      timeLimitMonths: "",
      additionalTimeMonths: "",
      targetTimeLimitMonths: "",
      stipulatedCompletionDate: "",
      targetCompletionDate: "",
      estimatedCost: "",
      totalConsultancyFeeApproved: "",
      consultancyFeePercentage: "",
      status: ProjectStatus.ACTIVE,
      workType: "",
      serviceType: "",
    };
  }
  return {
    regionId: project.regionId,
    clientId: project.clientId,
    name: project.name,
    abbreviation: project.abbreviation ?? "",
    address: project.address ?? "",
    agreementDate: toInputDate(project.agreementDate),
    workOrderDate: toInputDate(project.workOrderDate),
    timeLimitMonths: toMonthsString(project.timeLimitMonths),
    additionalTimeMonths: toMonthsString(project.additionalTimeMonths),
    targetTimeLimitMonths: toMonthsString(project.targetTimeLimitMonths),
    stipulatedCompletionDate: toInputDate(project.stipulatedCompletionDate),
    targetCompletionDate: toInputDate(project.targetCompletionDate),
    estimatedCost: toMoneyString(project.estimatedCost),
    totalConsultancyFeeApproved: toMoneyString(
      project.totalConsultancyFeeApproved
    ),
    consultancyFeePercentage: toMoneyString(project.consultancyFeePercentage),
    status: project.status,
    workType: project.workType,
    serviceType: project.serviceType,
  };
}

function getInitialAssignments(project?: FundFlowWithComputed): AssignmentRow[] {
  if (!project) return [];
  return project.assignments.map((a) => ({
    staffId: a.staff.id,
    role: a.role as ProjectRole,
    allocation: a.allocation ? Number(a.allocation).toFixed(2) : "",
  }));
}

function getInitialFeeStages(project?: FundFlowWithComputed): FeeStageRow[] {
  if (!project) return [];
  return project.feeStages.map((s) => ({
    stageName: s.stageName,
    percentage: s.percentage ? Number(s.percentage).toFixed(2) : "",
    amount: toMoneyString(s.amount),
    dueDate: toInputDate(s.dueDate),
  }));
}

/** Excel Fund Flow method: WO + (months × 30.416 days), truncated to date. */
function excelDatePlusMonths(dateStr: string, months: number): string {
  if (!dateStr || !Number.isFinite(months)) return "";
  const base = new Date(`${dateStr}T00:00:00Z`);
  const shifted = new Date(base.getTime() + months * 30.416 * 86400000);
  return shifted.toISOString().slice(0, 10);
}

export function ProjectForm({ project, mode, onClose, embedded }: ProjectFormProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const isEdit = mode === "edit";

  const [master, setMaster] = useState<MasterData>({
    regions: [],
    clients: [],
    staff: [],
    typeMasters: [],
  });
  const [masterLoading, setMasterLoading] = useState(true);

  const [form, setForm] = useState(() => getInitialForm(project));
  const [initialForm] = useState(() => getInitialForm(project));

  // Automatic fields (Excel-confirmed): Grace period is manual;
  // Target Time Limit = TL + Grace; both completion dates use the
  // 30.416-days-per-month method. Recomputed only when the driver
  // fields change — editing unrelated fields never re-dates history.
  const driversChanged =
    form.workOrderDate !== initialForm.workOrderDate ||
    form.timeLimitMonths !== initialForm.timeLimitMonths ||
    form.additionalTimeMonths !== initialForm.additionalTimeMonths;
  const autoFields = useMemo(() => {
    const tl = parseFloat(form.timeLimitMonths);
    const grace = parseFloat(form.additionalTimeMonths || "0") || 0;
    if (!form.workOrderDate || !Number.isFinite(tl)) return null;
    const targetTl = tl + grace;
    return {
      targetTimeLimitMonths: String(Number(targetTl.toFixed(4))),
      stipulatedCompletionDate: excelDatePlusMonths(form.workOrderDate, tl),
      targetCompletionDate: excelDatePlusMonths(form.workOrderDate, targetTl),
    };
  }, [form.workOrderDate, form.timeLimitMonths, form.additionalTimeMonths]);

  const shownTargetTimeLimit =
    driversChanged && autoFields
      ? autoFields.targetTimeLimitMonths
      : form.targetTimeLimitMonths;
  const shownStipulatedDate =
    driversChanged && autoFields
      ? autoFields.stipulatedCompletionDate
      : form.stipulatedCompletionDate;
  const shownTargetDate =
    driversChanged && autoFields
      ? autoFields.targetCompletionDate
      : form.targetCompletionDate;
  const [assignments, setAssignments] = useState(() =>
    getInitialAssignments(project)
  );
  const [feeStages, setFeeStages] = useState(() => getInitialFeeStages(project));
  const [submitting, setSubmitting] = useState(false);
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();
  const [activeTab, setActiveTab] = useState("details");

  useEffect(() => {
    async function load() {
      const [regionsRes, clientsRes, staffRes, typeMastersRes] =
        await Promise.all([
          getRegions(),
          getClients(),
          getStaff(),
          getMasterList("typeMaster"),
        ]);
      const typeMasters = (typeMastersRes.data ?? []) as {
        id: string;
        name: string;
      }[];
      setMaster({
        regions: (regionsRes.data ?? []) as { id: string; name: string }[],
        clients: (clientsRes.data ?? []) as { id: string; name: string }[],
        staff: (staffRes.data ?? []) as { id: string; name: string | null }[],
        typeMasters,
      });
      setMasterLoading(false);
      const stored = project?.serviceType;
      if (stored) {
        const canonical = typeMasters.find(
          (t) => t.name.toLowerCase() === stored.toLowerCase()
        );
        if (canonical && canonical.name !== stored) {
          updateField("serviceType", canonical.name);
        }
      }
    }
    load();
  }, []);

  const open = true;

  function updateField<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleNumberInput(
    key: "timeLimitMonths" | "additionalTimeMonths" | "targetTimeLimitMonths",
    value: string
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleEstimatedCostChange(value: string) {
    setForm((prev) => {
      const next = { ...prev, estimatedCost: value };
      const fee = calculateConsultancyFeeFromPercentage(
        value,
        prev.consultancyFeePercentage
      );
      if (fee !== null) next.totalConsultancyFeeApproved = fee.toFixed(2);
      return next;
    });
  }

  function handleConsultancyPercentageChange(value: string) {
    setForm((prev) => {
      const next = { ...prev, consultancyFeePercentage: value };
      const fee = calculateConsultancyFeeFromPercentage(
        prev.estimatedCost,
        value
      );
      if (fee !== null) next.totalConsultancyFeeApproved = fee.toFixed(2);
      return next;
    });
  }

  function handleConsultancyFeeChange(value: string) {
    setForm((prev) => {
      const next = { ...prev, totalConsultancyFeeApproved: value };
      const pct = calculateConsultancyPercentageFromFee(
        prev.estimatedCost,
        value
      );
      if (pct !== null) next.consultancyFeePercentage = pct.toFixed(2);
      return next;
    });
  }

  function addAssignment() {
    setAssignments((prev) => [
      ...prev,
      {
        staffId: master.staff[0]?.id ?? "",
        role: ProjectRole.TEAM_LEADER,
        allocation: "",
      },
    ]);
  }

  function updateAssignment(index: number, patch: Partial<AssignmentRow>) {
    setAssignments((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  }

  function removeAssignment(index: number) {
    setAssignments((prev) => prev.filter((_, i) => i !== index));
  }

  function addFeeStage() {
    setFeeStages((prev) => [
      ...prev,
      { stageName: "", percentage: "", amount: "", dueDate: "" },
    ]);
  }

  function updateFeeStage(index: number, patch: Partial<FeeStageRow>) {
    setFeeStages((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...patch };
        const totalFeeNum = parseFloat(project?.totalFee?.toString() ?? "");
        if (!isNaN(totalFeeNum) && totalFeeNum > 0) {
          if ("percentage" in patch && patch.percentage !== undefined && patch.percentage !== "") {
            const pct = parseFloat(patch.percentage);
            if (!isNaN(pct)) {
              next.amount = ((totalFeeNum * pct) / 100).toFixed(2);
            }
          } else if ("amount" in patch && patch.amount !== undefined && patch.amount !== "") {
            const amt = parseFloat(patch.amount);
            if (!isNaN(amt)) {
              next.percentage = ((amt / totalFeeNum) * 100).toFixed(2);
            }
          }
        }
        return next;
      })
    );
  }

  function removeFeeStage(index: number) {
    setFeeStages((prev) => prev.filter((_, i) => i !== index));
  }

  function buildPayload() {
    const base = {
      name: form.name.trim(),
      clientId: form.clientId,
      abbreviation: emptyToNull(form.abbreviation),
      address: emptyToNull(form.address),
      agreementDate: form.agreementDate || null,
      workOrderDate: form.workOrderDate || null,
      timeLimitMonths: form.timeLimitMonths || undefined,
      additionalTimeMonths: form.additionalTimeMonths || null,
      targetTimeLimitMonths: shownTargetTimeLimit || null,
      stipulatedCompletionDate: shownStipulatedDate || null,
      targetCompletionDate: shownTargetDate || null,
      estimatedCost: form.estimatedCost || undefined,
      totalConsultancyFeeApproved: form.totalConsultancyFeeApproved || null,
      consultancyFeePercentage: form.consultancyFeePercentage || null,
      status: form.status,
      workType: form.workType,
      serviceType: form.serviceType,
      assignments:
        assignments.length > 0
          ? assignments
              .filter((a) => a.staffId && a.role)
              .map((a) => ({
                staffId: a.staffId,
                role: a.role,
                allocation: a.allocation ? Number(a.allocation) : null,
              }))
          : undefined,
      feeStages:
        feeStages.length > 0
          ? feeStages
              .filter((s) => s.stageName.trim())
              .map((s) => ({
                stageName: s.stageName.trim(),
                percentage: s.percentage ? Number(s.percentage) : null,
                amount: s.amount || undefined,
                dueDate: s.dueDate || null,
              }))
          : undefined,
    };

    if (isEdit) {
      return { id: project!.id, ...base };
    }
    return { ...base, regionId: form.regionId };
  }

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      if (!skipDupCheck) {
        const dup = await findProjectDuplicates({
          name: form.name,
          clientId: form.clientId,
          excludeId: isEdit ? project!.id : undefined,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setSubmitting(false);
          return;
        }
      }
      const payload = buildPayload();
      const result = isEdit
        ? await updateProject(
            payload as unknown as Parameters<typeof updateProject>[0]
          )
        : await createProject(
            payload as unknown as Parameters<typeof createProject>[0]
          );

      if (!result.success) {
        setError(result.error ?? "Failed to save project.");
        toast.error(result.error ?? "Failed to save project.");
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

    toast.success(mode === "create" ? "Project created successfully" : "Project updated successfully");
    router.refresh();
    onClose();
  }

  const title = isEdit ? "Edit project" : "New project";
  const description = isEdit
    ? "Update project details, staff assignments, and fee stages."
    : "Create a new project in the centralized Project Master.";

  const body = (
    <>
      {!embedded && (
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
      )}

        {masterLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-zinc-500" />
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className={cn(
              "flex flex-col overflow-hidden",
              embedded && "min-h-0 flex-1"
            )}
          >
            <Tabs
              value={activeTab}
              onValueChange={(v) => setActiveTab(v ?? "details")}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <TabsList className="grid h-auto w-full grid-cols-3">
                <TabsTrigger value="details" className="h-11 text-base">Details</TabsTrigger>
                <TabsTrigger value="staff" className="h-11 text-base">Staff</TabsTrigger>
                <TabsTrigger value="fees" className="h-11 text-base">Fee Stages</TabsTrigger>
              </TabsList>

              <TabsContent
                value="details"
                keepMounted
                className={cn(
                  "overflow-y-auto py-4 [&[hidden]]:hidden",
                  embedded ? "min-h-0 flex-1" : "max-h-[55vh]"
                )}
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
                  {isEdit ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="region-readonly">Region</Label>
                      <Input
                        id="region-readonly"
                        value={
                          project?.region?.name ??
                          master.regions.find((r) => r.id === form.regionId)?.name ??
                          "—"
                        }
                        readOnly
                        disabled
                        className="bg-zinc-50"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="region">Region</Label>
                      <Select
                        value={form.regionId}
                        onValueChange={(v) => updateField("regionId", v ?? "")}
                      >
                        <SelectTrigger id="region">
                          <SelectValue placeholder="Select region">
                            {(value: string) => master.regions.find((r) => r.id === value)?.name ?? "Select region"}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {master.regions.map((r) => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="client">Client</Label>
                      <a
                        href="/dashboard/masters?tab=clients"
                        target="_blank"
                        className="text-xs text-zinc-500 hover:text-zinc-900 hover:underline"
                      >
                        Manage clients →
                      </a>
                    </div>
                    <Select
                      value={form.clientId}
                      onValueChange={(v) => updateField("clientId", v ?? "")}
                    >
                      <SelectTrigger id="client">
                        <SelectValue placeholder="Select client">
                          {(value: string) => master.clients.find((c) => c.id === value)?.name ?? "Select client"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {master.clients.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="name">Project name</Label>
                    <Input
                      id="name"
                      value={form.name}
                      onChange={(e) => updateField("name", e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="abbreviation">Abbreviation</Label>
                    <Input
                      id="abbreviation"
                      value={form.abbreviation}
                      onChange={(e) =>
                        updateField("abbreviation", e.target.value)
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="address">Address</Label>
                    <Input
                      id="address"
                      value={form.address}
                      onChange={(e) =>
                        updateField("address", e.target.value)
                      }
                      placeholder="Project site address (optional)"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="status">Status</Label>
                    <Select
                      value={form.status}
                      onValueChange={(v) =>
                        updateField("status", v as ProjectStatus)
                      }
                    >
                      <SelectTrigger id="status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.values(ProjectStatus).map((s) => (
                          <SelectItem key={s} value={s}>
                            {s.toLowerCase().replace(/_/g, " ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="workType">Work type</Label>
                    <Input
                      id="workType"
                      value={form.workType}
                      onChange={(e) => updateField("workType", e.target.value)}
                      placeholder="e.g. Building, Road, Water"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="serviceType">Service type</Label>
                      {session?.user?.role === Role.ADMIN && (
                        <a
                          href="/dashboard/masters?tab=typeMaster"
                          target="_blank"
                          className="text-xs text-zinc-500 hover:text-zinc-900 hover:underline"
                        >
                          Manage options in Masters → Type Master
                        </a>
                      )}
                    </div>
                    <Select
                      value={form.serviceType || "none"}
                      onValueChange={(v) =>
                        updateField("serviceType", v === "none" ? "" : (v ?? ""))
                      }
                    >
                      <SelectTrigger id="serviceType">
                        <SelectValue placeholder="Select service type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        {master.typeMasters.map((t) => (
                          <SelectItem key={t.id} value={t.name}>
                            {t.name}
                          </SelectItem>
                        ))}
                        {form.serviceType &&
                          !master.typeMasters.some(
                            (t) =>
                              t.name.toLowerCase() ===
                              form.serviceType.toLowerCase()
                          ) && (
                            <SelectItem value={form.serviceType}>
                              {form.serviceType} (legacy)
                            </SelectItem>
                          )}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="workOrderDate">Date of Work Order</Label>
                    <Input
                      id="workOrderDate"
                      type="date"
                      value={form.workOrderDate}
                      onChange={(e) =>
                        updateField("workOrderDate", e.target.value)
                      }
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="agreementDate">Agreement date</Label>
                    <Input
                      id="agreementDate"
                      type="date"
                      value={form.agreementDate}
                      onChange={(e) =>
                        updateField("agreementDate", e.target.value)
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="timeLimitMonths">
                      Time Limit (in Month)
                    </Label>
                    <Input
                      id="timeLimitMonths"
                      type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                      step="0.01"
                      value={form.timeLimitMonths}
                      onChange={(e) =>
                        handleNumberInput("timeLimitMonths", sanitizeNonNegativeValue(e.target.value))
                      }
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="additionalTimeMonths">
                      Grace period (months)
                    </Label>
                    <Input
                      id="additionalTimeMonths"
                      type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                      step="0.01"
                      value={form.additionalTimeMonths}
                      onChange={(e) =>
                        handleNumberInput("additionalTimeMonths", sanitizeNonNegativeValue(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="targetTimeLimitMonths">
                      Target Time Limit (In Month) — automatic
                    </Label>
                    <Input
                      id="targetTimeLimitMonths"
                      type="number"
                      step="0.01"
                      value={shownTargetTimeLimit}
                      readOnly
                      disabled
                      className="font-mono bg-zinc-50"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="stipulatedCompletionDate">
                      Stipulated Date of Completion — automatic
                    </Label>
                    <Input
                      id="stipulatedCompletionDate"
                      type="date"
                      value={shownStipulatedDate}
                      readOnly
                      disabled
                      className="font-mono bg-zinc-50"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="targetCompletionDate">
                      Target Date of Completion — automatic
                    </Label>
                    <Input
                      id="targetCompletionDate"
                      type="date"
                      value={shownTargetDate}
                      readOnly
                      disabled
                      className="font-mono bg-zinc-50"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="estimatedCost">Estimated cost (₹)</Label>
                    <Input
                      id="estimatedCost"
                      type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                      step="0.01"
                      value={form.estimatedCost}
                      onChange={(e) =>
                        handleEstimatedCostChange(sanitizeNonNegativeValue(e.target.value))
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="consultancyFeePercentage">
                      Consultancy Fee Percentage (%)
                    </Label>
                    <Input
                      id="consultancyFeePercentage"
                      type="number"
                      onKeyDown={blockNegativeKeys}
                      min="0"
                      max="100"
                      step="0.01"
                      value={form.consultancyFeePercentage}
                      onChange={(e) =>
                        handleConsultancyPercentageChange(
                          sanitizeNonNegativeValue(e.target.value)
                        )
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="totalConsultancyFeeApproved">
                      Total Consultancy Fee Approved (₹)
                    </Label>
                    <Input
                      id="totalConsultancyFeeApproved"
                      type="number"
                      onKeyDown={blockNegativeKeys}
                      min="0"
                      step="0.01"
                      value={form.totalConsultancyFeeApproved}
                      onChange={(e) =>
                        handleConsultancyFeeChange(
                          sanitizeNonNegativeValue(e.target.value)
                        )
                      }
                    />
                  </div>

                </div>
              </TabsContent>

              <TabsContent
                value="staff"
                keepMounted
                className={cn(
                  "overflow-y-auto py-4 [&[hidden]]:hidden",
                  embedded ? "min-h-0 flex-1" : "max-h-[55vh]"
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-medium">Staff assignments</h4>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={addAssignment}
                      disabled={master.staff.length === 0}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      Add assignment
                    </Button>
                  </div>

                  {assignments.length === 0 && (
                    <p className="text-sm text-zinc-500">
                      No assignments yet. Click &quot;Add assignment&quot; to define project roles.
                    </p>
                  )}

                  {assignments.map((row, index) => (
                    <div
                      key={index}
                      className="grid grid-cols-[1fr,1fr,auto,auto] items-end gap-2"
                    >
                      <div className="space-y-1.5">
                        <Label className="text-xs">Staff</Label>
                        <Select
                          value={row.staffId}
                          onValueChange={(v) =>
                            updateAssignment(index, { staffId: v ?? "" })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select staff">
                              {(value: string) => master.staff.find((s) => s.id === value)?.name ?? "Select staff"}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {master.staff.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name ?? s.id}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs">Role</Label>
                        <Select
                          value={row.role}
                          onValueChange={(v) =>
                            updateAssignment(index, { role: v as ProjectRole })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.values(ProjectRole).map((r) => (
                              <SelectItem key={r} value={r}>
                                {r.toLowerCase().replace(/_/g, " ")}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs">Allocation</Label>
                        <Input
                          type="number"
                    onKeyDown={blockNegativeKeys}
                          step="0.01"
                          min="0"
                          max="1"
                          value={row.allocation}
                          onChange={(e) =>
                            updateAssignment(index, { allocation: sanitizeNonNegativeValue(e.target.value) })
                          }
                          placeholder="0–1"
                        />
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => removeAssignment(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </div>
                  ))}
                </div>
              </TabsContent>

              <TabsContent
                value="fees"
                keepMounted
                className={cn(
                  "overflow-y-auto py-4 [&[hidden]]:hidden",
                  embedded ? "min-h-0 flex-1" : "max-h-[55vh]"
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-medium">Fee stages</h4>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={addFeeStage}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      Add stage
                    </Button>
                  </div>

                  {feeStages.length === 0 && (
                    <p className="text-sm text-zinc-500">
                      No fee stages yet. Click &quot;Add stage&quot; to define billing milestones.
                    </p>
                  )}

                  {feeStages.map((row, index) => (
                    <div
                      key={index}
                      className="grid grid-cols-[1fr,auto,auto,auto,auto] items-end gap-2"
                    >
                      <div className="space-y-1.5">
                        <Label className="text-xs">Stage name</Label>
                        <Input
                          value={row.stageName}
                          onChange={(e) =>
                            updateFeeStage(index, { stageName: e.target.value })
                          }
                          placeholder="e.g. Mobilization"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs">%</Label>
                        <Input
                          type="number"
                    onKeyDown={blockNegativeKeys}
                          step="0.01"
                          min="0"
                          max="100"
                          className="w-20"
                          value={row.percentage}
                          onChange={(e) =>
                            updateFeeStage(index, { percentage: sanitizeNonNegativeValue(e.target.value) })
                          }
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs">Amount (₹)</Label>
                        <Input
                          type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                          step="0.01"
                          className="w-28"
                          value={row.amount}
                          onChange={(e) =>
                            updateFeeStage(index, { amount: sanitizeNonNegativeValue(e.target.value) })
                          }
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs">Due date</Label>
                        <Input
                          type="date"
                          value={row.dueDate}
                          onChange={(e) =>
                            updateFeeStage(index, { dueDate: e.target.value })
                          }
                        />
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => removeFeeStage(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </div>
                  ))}

                  {feeStages.length > 0 && (() => {
                    const totalStagePercentage = feeStages.reduce(
                      (s, r) => s + (parseFloat(r.percentage) || 0),
                      0
                    );
                    const totalStageAmount = feeStages.reduce(
                      (s, r) => s + (parseFloat(r.amount) || 0),
                      0
                    );
                    const is100 = Math.abs(totalStagePercentage - 100) < 0.1;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-zinc-50 p-2.5 text-xs">
                        <div className="flex items-center gap-4">
                          <span>
                            Total Stages:{" "}
                            <strong
                              className={
                                is100
                                  ? "font-semibold text-emerald-600"
                                  : "font-semibold text-amber-600"
                              }
                            >
                              {totalStagePercentage.toFixed(1)}%
                            </strong>
                          </span>
                          <span>
                            Stages Amount:{" "}
                            <strong className="font-mono font-semibold text-zinc-900">
                              ₹{totalStageAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </strong>
                          </span>
                        </div>
                        <div className="text-zinc-500">
                          Project Total Fee:{" "}
                          <span className="font-mono font-medium text-zinc-800">
                            ₹{formatHighPrecisionMoney(
                              project?.totalFee?.toString() || "0"
                            )}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </TabsContent>
            </Tabs>

            <Separator className="my-4" />

            <ErrorBanner error={error} onAskAi={(e) => askAi(e, mode === "create" ? "Creating project" : "Editing project")} askingAi={askingAi} aiResponse={aiResponse} />

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                )}
                {isEdit ? "Save Changes" : "Create Project"}
              </Button>
            </div>
          </form>
        )}
      <DuplicateConfirmDialog
        open={dupMatches !== null}
        matches={dupMatches ?? []}
        entityLabel="project"
        saving={submitting}
        onCancel={() => setDupMatches(null)}
        onConfirm={() => {
          setDupMatches(null);
          void handleSubmit(undefined, true);
        }}
      />
    </>
  );

  if (embedded) {
    return (
      <div className="flex min-h-0 flex-1 flex-col px-1">
        {body}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        {body}
      </DialogContent>
    </Dialog>
  );
}
