"use client";

import { formatMoney } from "@/lib/format-money";
import { resolveClientAfterProjectPick } from "@/lib/project-picker";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ContractorBillWithComputed } from "@/types/contractor-bills";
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
import { documentDisplayName } from "@/components/ui/file-upload-field";
import { createContractorBill, updateContractorBill } from "@/lib/actions/contractor-bill";
import { findContractorBillDuplicates } from "@/lib/actions/duplicates";
import { DuplicateConfirmDialog } from "@/components/duplicate-confirm-dialog";
import type { DuplicateMatch } from "@/lib/duplicate-check";
import {
  addContractorBillAttachments,
  listContractorBillAttachments,
  removeContractorBillAttachment,
} from "@/lib/actions/contractor-bill-attachments";
import {
  CONTRACTOR_BILL_ATTACHMENT_ACCEPT,
  CONTRACTOR_BILL_ATTACHMENT_MODULE,
  ContractorBillAttachmentItem,
} from "@/lib/contractor-bill-attachments";
import {
  QueuedAttachmentCopy,
  queueAttachmentCopies,
  toQueuedAttachment,
  uploadAttachmentCopies,
} from "@/lib/tender-attachment-copy";
import { withBasePath } from "@/lib/base-path";
import { Loader2, Paperclip, Eye, X } from "lucide-react";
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

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function getInitialForm(bill?: ContractorBillWithComputed, projectId?: string) {
  if (!bill) {
    return {
      projectId: projectId ?? "",
      scheme: "",
      raBillNumber: "",
      chequeAmount: "",
      sd: "",
      itTds: "",
      totalBillAmount: "",
      igst: "",
      sgst: "",
      cgst: "",
      billDate: "",
      receiveDate: "",
      remarks: "",
      billCopyPath: "",
    };
  }
  return {
    projectId: bill.projectId,
    scheme: bill.scheme,
    raBillNumber: bill.raBillNumber ?? "",
    chequeAmount: toMoneyString(bill.chequeAmount),
    sd: toMoneyString(bill.sd),
    itTds: toMoneyString(bill.itTds),
    totalBillAmount: toMoneyString(bill.totalBillAmount),
    igst: toMoneyString(bill.igst),
    sgst: toMoneyString(bill.sgst),
    cgst: toMoneyString(bill.cgst),
    billDate: toInputDate(bill.billDate),
    receiveDate: toInputDate(bill.receiveDate),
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
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  const [attachmentQueue, setAttachmentQueue] = useState<QueuedAttachmentCopy[]>(
    []
  );
  const [savedAttachments, setSavedAttachments] = useState<
    ContractorBillAttachmentItem[]
  >([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!bill?.id) return;
    listContractorBillAttachments(bill.id).then((res) => {
      if (res.success) setSavedAttachments(res.data?.attachments ?? []);
    });
  }, [bill?.id]);

  const receivedAmount = useMemo(() => {
    const cheque = Number(form.chequeAmount) || 0;
    const sd = Number(form.sd) || 0;
    const itTds = Number(form.itTds) || 0;
    return cheque + sd + itTds;
  }, [form.chequeAmount, form.sd, form.itTds]);

  const invoiceTotal =
    (Number(form.totalBillAmount) || 0) +
    (Number(form.igst) || 0) +
    (Number(form.sgst) || 0) +
    (Number(form.cgst) || 0);

  function updateField<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleAttachmentSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    const { accepted, rejected } = queueAttachmentCopies(
      attachmentQueue,
      picked
    );
    if (accepted.length > 0) {
      setAttachmentQueue((prev) => [
        ...prev,
        ...accepted.map(toQueuedAttachment),
      ]);
    }
    setAttachmentError(
      rejected.length > 0
        ? rejected.map((r) => `${r.name}: ${r.reason}`).join(" ")
        : null
    );
  }

  function removeQueuedAttachment(key: string) {
    setAttachmentQueue((prev) => prev.filter((f) => f.key !== key));
  }

  async function handleRemoveSavedAttachment(attachmentId: string) {
    const res = await removeContractorBillAttachment(attachmentId);
    if (res.success) {
      setSavedAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      toast.success("Certificate copy removed");
    } else {
      toast.error(res.error ?? "Could not remove certificate copy");
    }
  }

  async function uploadQueuedAttachments(contractorBillId: string) {
    return uploadAttachmentCopies(contractorBillId, attachmentQueue, {
      upload: async (queued) => {
        const formData = new FormData();
        formData.append("file", queued.file);
        formData.append("module", CONTRACTOR_BILL_ATTACHMENT_MODULE);
        const res = await fetch(withBasePath("/api/upload"), {
          method: "POST",
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Upload failed");
        return {
          path: data.path as string,
          filename: (data.filename as string) ?? queued.name,
        };
      },
      link: (id, rows) => addContractorBillAttachments(id, rows),
    });
  }

  function buildPayload() {
    const base = {
      scheme: form.scheme.trim(),
      raBillNumber: emptyToNull(form.raBillNumber),
      chequeAmount: form.chequeAmount || undefined,
      sd: form.sd || undefined,
      itTds: form.itTds || undefined,
      totalBillAmount: form.totalBillAmount || null,
      igst: form.igst || undefined,
      sgst: form.sgst || undefined,
      cgst: form.cgst || undefined,
      billDate: form.billDate || null,
      receiveDate: form.receiveDate || null,
      remarks: emptyToNull(form.remarks),
      billCopyPath: emptyToNull(form.billCopyPath),
    };

    if (isEdit) {
      return { id: bill!.id, ...base };
    }
    return { ...base, projectId: form.projectId };
  }

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      if (!skipDupCheck) {
        const dup = await findContractorBillDuplicates({
          projectId: form.projectId,
          raBillNumber: form.raBillNumber,
          billDate: form.billDate,
          totalBillAmount: form.totalBillAmount,
          excludeId: isEdit ? bill!.id : undefined,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setSubmitting(false);
          return;
        }
      }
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

      const savedBillId = isEdit ? bill?.id : result.data?.id;
      if (savedBillId && attachmentQueue.length > 0) {
        const outcome = await uploadQueuedAttachments(savedBillId);
        if (outcome.failed.length > 0) {
          toast.warning(
            `Bill saved, but ${outcome.failed.length} certificate cop${
              outcome.failed.length > 1 ? "ies" : "y"
            } could not be uploaded: ${outcome.failed
              .map((f) => f.name)
              .join(", ")}. Retry from Edit bill.`
          );
        }
        setAttachmentQueue([]);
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
            <Label htmlFor="totalConsultancyFeeApproved">Total Consultancy Fee Approved (₹)</Label>
            <div
              id="totalConsultancyFeeApproved"
              className="flex h-9 items-center rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-700"
            >
              {isEdit
                ? formatMoney(bill?.project?.totalConsultancyFeeApproved ?? null)
                : selectedProject
                  ? formatMoney(selectedProject.totalConsultancyFeeApproved ?? null)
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
              <Label htmlFor="raBillNumber">Consultancy Bill Number</Label>
              <Select
                value={form.raBillNumber || "__none"}
                onValueChange={(v) =>
                  updateField("raBillNumber", !v || v === "__none" ? "" : v)
                }
              >
                <SelectTrigger id="raBillNumber" className="w-full">
                  <SelectValue placeholder="Select bill number">
                    {(value: string) => (value === "__none" ? "None" : value)}
                  </SelectValue>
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

          <div className="space-y-3 rounded-md border border-zinc-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <Label>Bill Certificate Copy</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => attachmentInputRef.current?.click()}
              >
                <Paperclip className="mr-1.5 h-4 w-4" />
                {attachmentQueue.length > 0 ||
                savedAttachments.length > 0 ||
                form.billCopyPath
                  ? "+ Add More"
                  : "Add Bill Certificate Copy"}
              </Button>
              <input
                ref={attachmentInputRef}
                type="file"
                multiple
                accept={CONTRACTOR_BILL_ATTACHMENT_ACCEPT}
                className="hidden"
                onChange={handleAttachmentSelect}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              PDF, JPG, PNG, DOC, DOCX, XLS or XLSX — up to 10 MB each.
              Attach one or more files; they upload when you save.
            </p>
            {form.billCopyPath && (
              <ul className="space-y-1.5">
                <li className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-sm">
                  <a
                    href={withBasePath(
                      `/api/contractor-bill-documents?path=${encodeURIComponent(
                        form.billCopyPath
                      )}`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-w-0 items-center gap-1.5 text-blue-600 hover:underline"
                    title="View existing bill copy"
                  >
                    <Eye className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {documentDisplayName(form.billCopyPath)}
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={() => updateField("billCopyPath", "")}
                    aria-label="Remove existing bill copy"
                    className="text-muted-foreground hover:text-red-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              </ul>
            )}
            {savedAttachments.length > 0 && (
              <ul className="space-y-1.5">
                {savedAttachments.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-sm"
                  >
                    <a
                      href={withBasePath(
                        `/api/contractor-bill-documents?path=${encodeURIComponent(
                          a.path
                        )}`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-w-0 items-center gap-1.5 text-blue-600 hover:underline"
                      title={`View ${a.fileName}`}
                    >
                      <Eye className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {a.label?.trim() || a.fileName}
                      </span>
                    </a>
                    <span className="flex shrink-0 items-center gap-2">
                      {a.fileSize != null && (
                        <span className="text-xs text-muted-foreground">
                          {formatFileSize(a.fileSize)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveSavedAttachment(a.id)}
                        aria-label={`Remove ${a.fileName}`}
                        className="text-muted-foreground hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {attachmentQueue.length > 0 && (
              <ul className="space-y-1.5">
                {attachmentQueue.map((f) => (
                  <li
                    key={f.key}
                    className="flex items-center justify-between gap-2 rounded border border-dashed border-zinc-300 px-3 py-1.5 text-sm"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{f.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {formatFileSize(f.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeQueuedAttachment(f.key)}
                        aria-label={`Remove ${f.name}`}
                        className="text-muted-foreground hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {attachmentError && (
              <p className="text-xs text-red-600">{attachmentError}</p>
            )}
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

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="igst">IGST (₹)</Label>
              <Input
                id="igst"
                type="number"
                onKeyDown={blockNegativeKeys}
                min="0"
                step="0.01"
                value={form.igst}
                onChange={(e) =>
                  updateField("igst", sanitizeNonNegativeValue(e.target.value))
                }
                placeholder="0.00"
              />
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
                onChange={(e) =>
                  updateField("sgst", sanitizeNonNegativeValue(e.target.value))
                }
                placeholder="0.00"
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
                onChange={(e) =>
                  updateField("cgst", sanitizeNonNegativeValue(e.target.value))
                }
                placeholder="0.00"
              />
            </div>
          </div>

          <p className="text-[11px] text-zinc-500">
            Invoice total (incl. GST):{" "}
            <span className="font-mono font-medium text-zinc-700">
              ₹{invoiceTotal.toLocaleString("en-IN", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </p>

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

          <Separator />

          <div className="text-sm">
            <div className="rounded-md bg-zinc-50 p-3">
              <p className="text-xs text-zinc-500">Received (Cheque + SD + IT/TDS)</p>
              <p className="font-mono font-medium">
                ₹{receivedAmount.toLocaleString("en-IN", {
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
        <DuplicateConfirmDialog
          open={dupMatches !== null}
          matches={dupMatches ?? []}
          entityLabel="bill"
          saving={submitting}
          onCancel={() => setDupMatches(null)}
          onConfirm={() => {
            setDupMatches(null);
            void handleSubmit(undefined, true);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
