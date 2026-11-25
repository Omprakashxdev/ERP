"use client";

import { calcNinePercentGst } from "@/lib/contractor-bill-calc";
import { formatMoney } from "@/lib/format-money";
import { resolveClientAfterProjectPick } from "@/lib/project-picker";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DueBillStatus, ContractorBillWithComputed } from "@/types/contractor-bills";
import { buildContractorRaBillOptions } from "@/lib/queries/contractor-bills";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { FileUploadField } from "@/components/ui/file-upload-field";
import { createContractorBill, updateContractorBill } from "@/lib/actions/contractor-bill";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";
import { blockNegativeKeys, sanitizeNonNegativeValue } from "@/lib/non-negative-input";
import { ProjectBillProgressCards } from "@/components/project-bill-progress-cards";
import { ProjectBillProgressEntry } from "@/lib/project-bill-progress";


interface ContractorBillFormProps {
  bill?: ContractorBillWithComputed;
  mode: "create" | "edit";
  projects: {
    id: string;
    name: string;
    clientId?: string | null;
    estimatedCost?: string | number | null;
    totalConsultancyFeeApproved?: string | number | null;
  }[];
  projectBills?: ProjectBillProgressEntry[];
  clients?: { id: string; name: string }[];
  agencyRaBillNumbers?: string[];
  onClose: () => void;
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

function emptyToNull(value: string): string | null {
  return value.trim() || null;
}

function getInitialForm(bill?: ContractorBillWithComputed, projectId?: string) {
  if (!bill) {
    return {
      projectId: projectId ?? "",
      scheme: "",
      raBillNumber: "",
      grossAmount: "",
      sgst: "",
      cgst: "",
      chequeAmount: "",
      sd: "",
      itTds: "",
      totalBillAmount: "",
      billDate: "",
      receiveDate: "",
      status: DueBillStatus.PENDING,
      remarks: "",
      billCopyPath: "",
    };
  }
  return {
    projectId: bill.projectId,
    scheme: bill.scheme,
    raBillNumber: bill.raBillNumber ?? "",
    grossAmount: toMoneyString(bill.grossAmount),
    sgst: toMoneyString(bill.sgst),
    cgst: toMoneyString(bill.cgst),
    chequeAmount: toMoneyString(bill.chequeAmount),
    sd: toMoneyString(bill.sd),
    itTds: toMoneyString(bill.itTds),
    totalBillAmount: toMoneyString(bill.totalBillAmount),
    billDate: toInputDate(bill.billDate),
    receiveDate: toInputDate(bill.receiveDate),
    status: bill.status,
    remarks: bill.remarks ?? "",
    billCopyPath: bill.billCopyPath ?? "",
  };
}

export function ContractorBillForm({ bill, mode, projects, clients = [], agencyRaBillNumbers = [], projectBills = [], onClose }: ContractorBillFormProps) {
  const router = useRouter();
  const isEdit = mode === "edit";

  const [form, setForm] = useState(() => getInitialForm(bill));
  const [clientId, setClientId] = useState(
    () => projects.find((p) => p.id === bill?.projectId)?.clientId ?? ""
  );

  const filteredProjects = clientId
    ? projects.filter((p) => p.clientId === clientId)
    : projects;
  const selectedProject = projects.find((p) => p.id === form.projectId);
  const [submitting, setSubmitting] = useState(false);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  const billAmount = useMemo(() => {
    const gross = Number(form.grossAmount) || 0;
    const sgst = Number(form.sgst) || 0;
    const cgst = Number(form.cgst) || 0;
    return gross + sgst + cgst;
  }, [form.grossAmount, form.sgst, form.cgst]);

  const receivedAmount = useMemo(() => {
    const cheque = Number(form.chequeAmount) || 0;
    const sd = Number(form.sd) || 0;
    const itTds = Number(form.itTds) || 0;
    return cheque + sd + itTds;
  }, [form.chequeAmount, form.sd, form.itTds]);

  const pendingAmount = useMemo(() => {
    return Math.max(0, billAmount - receivedAmount);
  }, [billAmount, receivedAmount]);

  function updateField<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function buildPayload() {
    const base = {
      scheme: form.scheme.trim(),
      raBillNumber: emptyToNull(form.raBillNumber),
      grossAmount: form.grossAmount || undefined,
      sgst: form.sgst || undefined,
      cgst: form.cgst || undefined,
      chequeAmount: form.chequeAmount || undefined,
      sd: form.sd || undefined,
      itTds: form.itTds || undefined,
      totalBillAmount: form.totalBillAmount || null,
      billDate: form.billDate || null,
      receiveDate: form.receiveDate || null,
      status: form.status,
      remarks: emptyToNull(form.remarks),
      billCopyPath: emptyToNull(form.billCopyPath),
    };

    if (isEdit) {
      return { id: bill!.id, ...base };
    }
    return { ...base, projectId: form.projectId };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const payload = buildPayload();
      const result = isEdit
        ? await updateContractorBill(
            payload as unknown as Parameters<typeof updateContractorBill>[0]
          )
        : await createContractorBill(
            payload as unknown as Parameters<typeof createContractorBill>[0]
          );

      if (!result.success) {
        setError(result.error ?? "Failed to save bill.");
        toast.error(result.error ?? "Failed to save bill.");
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

    toast.success(mode === "create" ? "Consultancy bill created successfully" : "Consultancy bill updated successfully");
    router.refresh();
    onClose();
  }

  const title = isEdit ? "Edit Consultancy Bill" : "New Consultancy Bill";
  const description = isEdit
    ? "Update consultancy billing and receipt details."
    : "Add a new consultancy bill against a project.";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {!isEdit && (
            <div className="space-y-1.5">
              <Label htmlFor="client">Client</Label>
              <Select
                value={clientId || "__all__"}
                onValueChange={(v) => {
                  const next = v === "__all__" ? "" : (v ?? "");
                  setClientId(next);
                  if (next && form.projectId) {
                    const cur = projects.find((p) => p.id === form.projectId);
                    if (cur?.clientId !== next) updateField("projectId", "");
                  }
                }}
              >
                <SelectTrigger id="client">
                  <SelectValue placeholder="All clients">
                    {(value: string) =>
                      value === "__all__" || !value
                        ? "All clients"
                        : clients.find((c) => c.id === value)?.name ?? "All clients"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All clients</SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {!isEdit && (
            <div className="space-y-1.5">
              <Label htmlFor="project">Project</Label>
              <Select
                value={form.projectId}
                onValueChange={(v) => {
                  const next = v ?? "";
                  updateField("projectId", next);
                  const picked = projects.find((p) => p.id === next);
                  setClientId((prev) =>
                    resolveClientAfterProjectPick(prev, picked?.clientId)
                  );
                }}
              >
                <SelectTrigger id="project">
                  <SelectValue placeholder="Select project">
                    {(value: string) => projects.find((p) => p.id === value)?.name ?? "Select project"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {filteredProjects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="projectEstimatedCost">Project Estimated Cost (₹)</Label>
            <div
              id="projectEstimatedCost"
              className="flex h-9 items-center rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-700"
            >
              {isEdit
                ? formatMoney(bill?.project?.estimatedCost ?? null)
                : selectedProject
                  ? formatMoney(selectedProject.estimatedCost ?? null)
                  : "—"}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="scheme">Scheme</Label>
              <Input
                id="scheme"
                value={form.scheme}
                onChange={(e) => updateField("scheme", e.target.value)}
                placeholder="e.g. 1st RA"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="raBillNumber">RA Bill Number</Label>
              <Select
                value={form.raBillNumber || "__none"}
                onValueChange={(v) =>
                  updateField("raBillNumber", !v || v === "__none" ? "" : v)
                }
              >
                <SelectTrigger id="raBillNumber" className="w-full">
                  <SelectValue placeholder="Select RA bill number" />
                </SelectTrigger>
                <SelectContent>
                  {buildContractorRaBillOptions(
                    agencyRaBillNumbers,
                    mode === "edit" ? form.raBillNumber : null
                  ).map((o) => (
                    <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="status">Status</Label>
              <Select
                value={form.status}
                onValueChange={(v) => updateField("status", v as DueBillStatus)}
              >
                <SelectTrigger id="status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(DueBillStatus).map((s) => (
                    <SelectItem key={s} value={s}>
                      {s.toLowerCase().replace(/_/g, " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="billDate">Bill date</Label>
              <Input
                id="billDate"
                type="date"
                value={form.billDate}
                onChange={(e) => updateField("billDate", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="receiveDate">Receive date</Label>
              <Input
                id="receiveDate"
                type="date"
                value={form.receiveDate}
                onChange={(e) => updateField("receiveDate", e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="grossAmount">Gross (₹)</Label>
              <Input
                id="grossAmount"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                value={form.grossAmount}
                onChange={(e) => updateField("grossAmount", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>

            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 w-full text-xs"
                title="Fill SGST and CGST at 9% of Gross each, as per the Excel format"
                onClick={() => {
                  const gst = calcNinePercentGst(Number(form.grossAmount) || 0);
                  setForm((prev) => ({ ...prev, sgst: gst, cgst: gst }));
                }}
              >
                Fill 9% GST
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sgst">SGST (₹)</Label>
              <Input
                id="sgst"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                value={form.sgst}
                onChange={(e) => updateField("sgst", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cgst">CGST (₹)</Label>
              <Input
                id="cgst"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                value={form.cgst}
                onChange={(e) => updateField("cgst", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="totalBillAmount">Total Bill Amount (₹)</Label>
              <Input
                id="totalBillAmount"
                type="number"
                onKeyDown={blockNegativeKeys}
                min="0"
                step="0.01"
                value={form.totalBillAmount}
                onChange={(e) =>
                  updateField(
                    "totalBillAmount",
                    sanitizeNonNegativeValue(e.target.value)
                  )
                }
                placeholder="e.g. 500000.00"
              />
            </div>
          </div>

          {form.projectId ? (
            <ProjectBillProgressCards
              baseEstimationCost={selectedProject?.totalConsultancyFeeApproved ?? bill?.project?.totalConsultancyFeeApproved ?? null}
              existingBills={projectBills.filter(
                (b) => b.projectId === form.projectId
              )}
              editingBillId={isEdit ? bill?.id : null}
              currentBillAmount={Number(form.totalBillAmount) || 0}
              baseMissingHint="Consultancy fee not yet approved on this project"
            />
          ) : null}

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="chequeAmount">Cheque (₹)</Label>
              <Input
                id="chequeAmount"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                value={form.chequeAmount}
                onChange={(e) => updateField("chequeAmount", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sd">SD (₹)</Label>
              <Input
                id="sd"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                value={form.sd}
                onChange={(e) => updateField("sd", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="itTds">IT / TDS (₹)</Label>
              <Input
                id="itTds"
                type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                step="0.01"
                value={form.itTds}
                onChange={(e) => updateField("itTds", sanitizeNonNegativeValue(e.target.value))}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="remarks">Remarks</Label>
            <Textarea
              id="remarks"
              value={form.remarks}
              onChange={(e) => updateField("remarks", e.target.value)}
              placeholder="Status notes or deduction details…"
              className="min-h-16"
            />
          </div>

          <FileUploadField
            id="contractor-bills"
            label="Bill copy / document"
            value={form.billCopyPath}
            onChange={(v) => updateField("billCopyPath", v)}
            placeholder="Upload scanned bill copy or enter path"
          />

          <Separator />

          <div className="grid grid-cols-3 gap-4 text-sm">
            <div className="rounded-md bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Bill amount</p>
              <p className="font-mono font-medium">
                ₹{billAmount.toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </p>
            </div>
            <div className="rounded-md bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Received</p>
              <p className="font-mono font-medium">
                ₹{receivedAmount.toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </p>
            </div>
            <div className="rounded-md bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Pending</p>
              <p className="font-mono font-medium">
                ₹{pendingAmount.toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </p>
            </div>
          </div>

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, mode === "create" ? "Creating consultancy bill" : "Editing consultancy bill")} askingAi={askingAi} aiResponse={aiResponse} />

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              )}
              {isEdit ? "Save Changes" : "Create Consultancy Bill"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
