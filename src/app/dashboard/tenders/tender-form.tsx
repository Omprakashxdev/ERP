"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  TenderStatus,
  Tender,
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { findStateByName, getCitiesForState, locationValue } from "@/lib/location-options";
import { Separator } from "@/components/ui/separator";
import {
  createTender,
  updateTender,
  getTenderLinkedTasks,
} from "@/lib/actions/tender";
import type { MasterData } from "@/lib/master-data";
import { FileUploadField } from "@/components/ui/file-upload-field";
import { ChevronDown, Eye, Loader2, Paperclip, X } from "lucide-react";
import { formatLinkedTaskDisplayTitle } from "@/lib/linked-task-title";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";
import { blockNegativeKeys, sanitizeNonNegativeValue } from "@/lib/non-negative-input";
import {
  addTenderAttachments,
  listTenderAttachments,
  removeTenderAttachment,
} from "@/lib/actions/tender-attachments";
import {
  ATTACHMENT_COPY_ACCEPT,
  ATTACHMENT_COPY_MODULE,
  TENDER_DOCUMENT_MODULE,
  QueuedAttachmentCopy,
  TenderAttachmentItem,
  queueAttachmentCopies,
  toQueuedAttachment,
  uploadAttachmentCopies,
} from "@/lib/tender-attachment-copy";
import { withBasePath } from "@/lib/base-path";
import { findTenderDuplicates } from "@/lib/actions/duplicates";
import { DuplicateConfirmDialog } from "@/components/duplicate-confirm-dialog";
import type { DuplicateMatch } from "@/lib/duplicate-check";

interface TenderFormProps {
  tender?: Tender;
  mode: "create" | "edit";
  masters?: MasterData;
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
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getInitialForm(tender?: Tender) {
  if (!tender) {
    return {
      status: TenderStatus.UNDER_PREPARATION,
      tenderDate: "",
      name: "",
      tenderId: "",
      department: "",
      state: "",
      city: "",
      platform: "",
      concernAuthorityId: "",
      clientId: "",
      workName: "",
      workType: "",
      serviceType: "",
      preBidMeetingDate: "",
      preBidMeetingAttended: false,
      biddingLastDate: "",
      dateOfOpening: "",
      tenderFeeAmount: "",
      tenderFeeDate: "",
      tenderFeeMode: "",
      tenderFeeInstrumentNumber: "",
      emdAmount: "",
      emdDate: "",
      emdMode: "",
      emdInstrumentNumber: "",
      emdReturnCollectionDate: "",
      securityDepositAmount: "",
      securityDepositDate: "",
      securityDepositMode: "",
      securityDepositInstrumentNumber: "",
      securityDepositAmountDate: "",
      l1DocumentPath: "",
      l2DocumentPath: "",
      l3DocumentPath: "",
      negotiationMeeting: "",
      advertisementCopyPath: "",
      remarks: "",
    };
  }
  return {
    status: tender.status,
    tenderDate: toInputDate(tender.tenderDate),
    name: tender.name,
    tenderId: tender.tenderId ?? "",
    department: tender.department ?? "",
    state: tender.state ?? "",
    city: tender.city ?? "",
    platform: tender.platform ?? "",
    concernAuthorityId: tender.concernAuthorityId ?? "",
    clientId: tender.clientId ?? "",
    workName: tender.workName ?? "",
    workType: tender.workType ?? "",
    serviceType: tender.serviceType ?? "",
    preBidMeetingDate: toInputDate(tender.preBidMeetingDate),
    preBidMeetingAttended: tender.preBidMeetingAttended,
    biddingLastDate: toInputDate(tender.biddingLastDate),
    dateOfOpening: toInputDate(tender.dateOfOpening),
    tenderFeeAmount: toMoneyString(tender.tenderFeeAmount),
    tenderFeeDate: toInputDate(tender.tenderFeeDate),
    tenderFeeMode: tender.tenderFeeMode ?? "",
    tenderFeeInstrumentNumber: tender.tenderFeeInstrumentNumber ?? "",
    emdAmount: toMoneyString(tender.emdAmount),
    emdDate: toInputDate(tender.emdDate),
    emdMode: tender.emdMode ?? "",
    emdInstrumentNumber: tender.emdInstrumentNumber ?? "",
    emdReturnCollectionDate: toInputDate(tender.emdReturnCollectionDate),
    securityDepositAmount: toMoneyString(tender.securityDepositAmount),
    securityDepositDate: toInputDate(tender.securityDepositDate),
    securityDepositMode: tender.securityDepositMode ?? "",
    securityDepositInstrumentNumber: tender.securityDepositInstrumentNumber ?? "",
    securityDepositAmountDate: toInputDate(tender.securityDepositAmountDate),
    l1DocumentPath: tender.l1DocumentPath ?? "",
    l2DocumentPath: tender.l2DocumentPath ?? "",
    l3DocumentPath: tender.l3DocumentPath ?? "",
    negotiationMeeting: tender.negotiationMeeting ?? "",
    advertisementCopyPath: tender.advertisementCopyPath ?? "",
    remarks: tender.remarks ?? "",
  };
}

export function TenderForm({ tender, mode, masters, onClose }: TenderFormProps) {
  const router = useRouter();
  const isEdit = mode === "edit";

  const [form, setForm] = useState(() => getInitialForm(tender));
  const [activeTab, setActiveTab] = useState("details");
  const [submitting, setSubmitting] = useState(false);
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);
  const [attachmentQueue, setAttachmentQueue] = useState<QueuedAttachmentCopy[]>([]);
  const [savedAttachments, setSavedAttachments] = useState<TenderAttachmentItem[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const [documentQueue, setDocumentQueue] = useState<QueuedAttachmentCopy[]>([]);
  const [savedDocuments, setSavedDocuments] = useState<TenderAttachmentItem[]>([]);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEdit || !tender?.id) return;
    listTenderAttachments(tender.id, "ATTACHMENT_COPY").then((res) => {
      if (res.success) setSavedAttachments(res.data?.attachments ?? []);
    });
    listTenderAttachments(tender.id, "DOCUMENT").then((res) => {
      if (res.success) setSavedDocuments(res.data?.attachments ?? []);
    });
  }, [isEdit, tender?.id]);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  function updateField<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function buildPayload() {
    const base = {
      status: form.status,
      tenderDate: form.tenderDate || undefined,
      name: form.name,
      tenderId: emptyToNull(form.tenderId),
      department: emptyToNull(form.department),
      state: emptyToNull(form.state),
      city: emptyToNull(form.city),
      platform: emptyToNull(form.platform),
      concernAuthorityId: form.concernAuthorityId || null,
      clientId: form.clientId || null,
      workName: emptyToNull(form.workName),
      workType: form.workType || null,
      serviceType: form.serviceType || null,
      preBidMeetingDate: form.preBidMeetingDate || null,
      preBidMeetingAttended: form.preBidMeetingAttended,
      biddingLastDate: form.biddingLastDate || null,
      dateOfOpening: form.dateOfOpening || null,
      tenderFeeAmount: form.tenderFeeAmount || null,
      tenderFeeDate: form.tenderFeeDate || null,
      tenderFeeMode: emptyToNull(form.tenderFeeMode),
      tenderFeeInstrumentNumber: emptyToNull(form.tenderFeeInstrumentNumber),
      emdAmount: form.emdAmount || null,
      emdDate: form.emdDate || null,
      emdMode: emptyToNull(form.emdMode),
      emdInstrumentNumber: emptyToNull(form.emdInstrumentNumber),
      emdReturnCollectionDate: form.emdReturnCollectionDate || null,
      securityDepositAmount: form.securityDepositAmount || null,
      securityDepositDate: form.securityDepositDate || null,
      securityDepositMode: emptyToNull(form.securityDepositMode),
      securityDepositInstrumentNumber: emptyToNull(form.securityDepositInstrumentNumber),
      securityDepositAmountDate: form.securityDepositAmountDate || null,
      l1DocumentPath: emptyToNull(form.l1DocumentPath),
      l2DocumentPath: emptyToNull(form.l2DocumentPath),
      l3DocumentPath: emptyToNull(form.l3DocumentPath),
      negotiationMeeting: emptyToNull(form.negotiationMeeting),
      advertisementCopyPath: emptyToNull(form.advertisementCopyPath),
      remarks: emptyToNull(form.remarks),
    };

    if (isEdit) {
      return { id: tender!.id, ...base };
    }
    return base;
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
    const res = await removeTenderAttachment(attachmentId);
    if (res.success) {
      setSavedAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      toast.success("Attachment removed");
    } else {
      toast.error(res.error ?? "Could not remove attachment");
    }
  }

  async function uploadQueuedAttachments(tenderId: string) {
    return uploadAttachmentCopies(tenderId, attachmentQueue, {
      upload: async (queued) => {
        const formData = new FormData();
        formData.append("file", queued.file);
        formData.append("module", ATTACHMENT_COPY_MODULE);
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
      link: (id, rows) => addTenderAttachments(id, rows),
    });
  }

  function handleDocumentSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    const { accepted, rejected } = queueAttachmentCopies(
      documentQueue,
      picked
    );
    if (accepted.length > 0) {
      setDocumentQueue((prev) => [
        ...prev,
        ...accepted.map(toQueuedAttachment),
      ]);
    }
    setDocumentError(
      rejected.length > 0
        ? rejected.map((r) => `${r.name}: ${r.reason}`).join(" ")
        : null
    );
  }

  function updateQueuedDocumentLabel(key: string, label: string) {
    setDocumentQueue((prev) =>
      prev.map((f) => (f.key === key ? { ...f, label } : f))
    );
  }

  function removeQueuedDocument(key: string) {
    setDocumentQueue((prev) => prev.filter((f) => f.key !== key));
  }

  async function handleRemoveSavedDocument(attachmentId: string) {
    const res = await removeTenderAttachment(attachmentId);
    if (res.success) {
      setSavedDocuments((prev) => prev.filter((a) => a.id !== attachmentId));
      toast.success("Document removed");
    } else {
      toast.error(res.error ?? "Could not remove document");
    }
  }

  async function uploadQueuedDocuments(tenderId: string) {
    return uploadAttachmentCopies(tenderId, documentQueue, {
      upload: async (queued) => {
        const formData = new FormData();
        formData.append("file", queued.file);
        formData.append("module", TENDER_DOCUMENT_MODULE);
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
      link: (id, rows) =>
        addTenderAttachments(
          id,
          rows.map((r) => ({ ...r, category: "DOCUMENT" as const }))
        ),
    });
  }

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);

    // Enforce chronological date logic rules
    if (form.biddingLastDate && form.dateOfOpening && form.dateOfOpening < form.biddingLastDate) {
      const msg = `Date of opening (${form.dateOfOpening}) cannot be earlier than the bidding last date (${form.biddingLastDate}).`;
      setError(msg);
      toast.error(msg);
      setSubmitting(false);
      return;
    }
    if (form.preBidMeetingDate && form.biddingLastDate && form.preBidMeetingDate > form.biddingLastDate) {
      const msg = `Pre-bid meeting date (${form.preBidMeetingDate}) cannot be after the bidding last date (${form.biddingLastDate}).`;
      setError(msg);
      toast.error(msg);
      setSubmitting(false);
      return;
    }
    if (form.emdDate && form.emdReturnCollectionDate && form.emdReturnCollectionDate < form.emdDate) {
      const msg = `EMD return/collection date (${form.emdReturnCollectionDate}) cannot be earlier than the EMD deposit date (${form.emdDate}).`;
      setError(msg);
      toast.error(msg);
      setSubmitting(false);
      return;
    }

    try {
      if (!skipDupCheck) {
        const dup = await findTenderDuplicates({
          name: form.name,
          tenderId: form.tenderId,
          excludeId: isEdit ? tender!.id : undefined,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setSubmitting(false);
          return;
        }
      }
      const payload = buildPayload();
      const result = isEdit
        ? await updateTender(
            payload as unknown as Parameters<typeof updateTender>[0]
          )
        : await createTender(
            payload as unknown as Parameters<typeof createTender>[0]
          );

      if (!result.success) {
        setError(result.error ?? "Failed to save tender.");
        toast.error(result.error ?? "Failed to save tender.");
        return;
      }

      const savedTenderId = isEdit ? tender?.id : result.data?.id;
      if (savedTenderId && attachmentQueue.length > 0) {
        const outcome = await uploadQueuedAttachments(savedTenderId);
        if (outcome.failed.length > 0) {
          toast.warning(
            `Tender saved, but ${outcome.failed.length} attachment${
              outcome.failed.length > 1 ? "s" : ""
            } could not be uploaded: ${outcome.failed
              .map((f) => f.name)
              .join(", ")}. Retry from Edit tender.`
          );
        }
        setAttachmentQueue([]);
      }
      if (savedTenderId && documentQueue.length > 0) {
        const outcome = await uploadQueuedDocuments(savedTenderId);
        if (outcome.failed.length > 0) {
          toast.warning(
            `Tender saved, but ${outcome.failed.length} document${
              outcome.failed.length > 1 ? "s" : ""
            } could not be uploaded: ${outcome.failed
              .map((f) => f.name)
              .join(", ")}. Retry from Edit tender.`
          );
        }
        setDocumentQueue([]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setError(msg);
      toast.error(msg);
      return;
    } finally {
      setSubmitting(false);
    }

    toast.success(mode === "create" ? "Tender created successfully" : "Tender updated successfully");
    router.refresh();
    onClose();
  }

  const title = isEdit ? "Edit tender" : "New tender";
  const description = isEdit
    ? "Update tender details, timeline, fees, and price comparison."
    : "Record a new tender opportunity and track it through bidding.";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
        >
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v ?? "details")}
            className="flex flex-col flex-1 min-h-0 overflow-hidden"
          >
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="timeline">Timeline & Fees</TabsTrigger>
              <TabsTrigger value="documents">Documents</TabsTrigger>
              <TabsTrigger value="comparison">Price Comparison</TabsTrigger>
            </TabsList>

            <TabsContent
              value="details"
              className="flex-1 min-h-0 overflow-y-auto py-4 pr-1"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="name">Tender name</Label>
                  <Textarea
                    id="name"
                    rows={3}
                    maxLength={1000}
                    value={form.name}
                    onChange={(e) => updateField("name", e.target.value)}
                    placeholder="Name of tender applied"
                  />
                  <p className="text-right text-xs text-muted-foreground">
                    {form.name.length} / 1000
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="status">Status</Label>
                  <Select
                    value={form.status}
                    onValueChange={(v) =>
                      updateField("status", v as TenderStatus)
                    }
                  >
                    <SelectTrigger id="status" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(TenderStatus).map((s) => (
                        <SelectItem key={s} value={s}>
                          {s.toLowerCase().replace(/_/g, " ")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenderDate">Tender date</Label>
                  <Input
                    id="tenderDate"
                    type="date"
                    value={form.tenderDate}
                    onChange={(e) => updateField("tenderDate", e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenderId">Tender ID</Label>
                  <Input
                    id="tenderId"
                    value={form.tenderId}
                    onChange={(e) => updateField("tenderId", e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="department">Department</Label>
                  {masters && masters.departments.length > 0 ? (
                    <Select
                      value={form.department}
                      onValueChange={(v) => updateField("department", v ?? "")}
                    >
                      <SelectTrigger id="department" className="w-full">
                        <SelectValue placeholder="Select department" />
                      </SelectTrigger>
                      <SelectContent>
                        {masters.departments.map((d) => (
                          <SelectItem key={d.id} value={d.name}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="department"
                      value={form.department}
                      onChange={(e) => updateField("department", e.target.value)}
                      placeholder="Name of department"
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="clientId">Client</Label>
                  <Select
                    value={form.clientId || "none"}
                    onValueChange={(v) =>
                      updateField("clientId", v === "none" || !v ? "" : v)
                    }
                  >
                    <SelectTrigger id="clientId" className="w-full">
                      <SelectValue placeholder="Select client">
                        {(v: string) =>
                          v === "none" || !v
                            ? "Select client"
                            : masters?.clients?.find((c) => c.id === v)?.name ??
                              "Select client"
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No client</SelectItem>
                      {(masters?.clients ?? []).map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="state">State</Label>
                  {masters && masters.states.length > 0 ? (
                    <Select
                      value={
                        findStateByName(masters.states, form.state)
                          ? locationValue(findStateByName(masters.states, form.state)!.name)
                          : form.state
                      }
                      onValueChange={(v) => {
                        const next = v ?? "";
                        if (next !== form.state) updateField("city", "");
                        updateField("state", next);
                      }}
                    >
                      <SelectTrigger id="state" className="w-full">
                        <SelectValue placeholder="Select state">
                          {(value: string) => value || "Select state"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {masters.states.map((s) => (
                          <SelectItem key={s.id} value={locationValue(s.name)}>
                            {locationValue(s.name)}
                          </SelectItem>
                        ))}
                        {form.state && !findStateByName(masters.states, form.state) && (
                          <SelectItem value={form.state} disabled>
                            {form.state} (preserved)
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="state"
                      value={form.state}
                      onChange={(e) => updateField("state", e.target.value)}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="city">City</Label>
                  {masters && masters.cities.length > 0 ? (
                    <Select
                      value={form.city}
                      onValueChange={(v) => updateField("city", v ?? "")}
                    >
                      <SelectTrigger id="city" className="w-full">
                        <SelectValue placeholder="Select city">
                          {(value: string) => value || "Select city"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {getCitiesForState(masters.cities, masters.states, form.state, form.city).map((c) => (
                          <SelectItem key={c.id} value={c.name} disabled={c.preserved}>
                            {c.preserved ? `${c.name} (preserved)` : c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="city"
                      value={form.city}
                      onChange={(e) => updateField("city", e.target.value)}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="platform">Platform</Label>
                  {masters && masters.platforms.length > 0 ? (
                    <Select
                      value={form.platform}
                      onValueChange={(v) => updateField("platform", v ?? "")}
                    >
                      <SelectTrigger id="platform" className="w-full">
                        <SelectValue placeholder="Select platform" />
                      </SelectTrigger>
                      <SelectContent>
                        {masters.platforms.map((p) => (
                          <SelectItem key={p.id} value={p.name}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="platform"
                      value={form.platform}
                      onChange={(e) => updateField("platform", e.target.value)}
                      placeholder="e.g. npro.gov.in"
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="concernAuthorityId">
                    Concerned authority (responsible person)
                  </Label>
                  <Select
                    value={form.concernAuthorityId || "none"}
                    onValueChange={(v) =>
                      updateField("concernAuthorityId", v === "none" ? "" : (v ?? ""))
                    }
                  >
                    <SelectTrigger id="concernAuthorityId" className="w-full">
                      <SelectValue placeholder="Select responsible person">
                        {(v: string) =>
                          v === "none" || !v
                            ? "Select responsible person"
                            : masters?.staffList?.find((st) => st.id === v)?.name ??
                              "Select responsible person"
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No responsible person</SelectItem>
                      {(masters?.staffList ?? []).map((st) => (
                        <SelectItem key={st.id} value={st.id}>
                          {st.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-zinc-500">
                    Deadline reminders create a follow-up task for this person.
                  </p>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="workName">Name of work (Work Master)</Label>
                  {masters?.workMasters && masters.workMasters.length > 0 ? (
                    <Select
                      value={form.workName}
                      onValueChange={(v) => updateField("workName", v || "")}
                    >
                      <SelectTrigger id="workName" className="w-full">
                        <SelectValue placeholder="Select work category" />
                      </SelectTrigger>
                      <SelectContent>
                        {masters.workMasters.map((w) => (
                          <SelectItem key={w.id} value={w.name}>
                            {w.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="workName"
                      value={form.workName}
                      onChange={(e) => updateField("workName", e.target.value)}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="workType">Type of work (Type Master)</Label>
                  <Select
                    value={form.workType || "none"}
                    onValueChange={(v) =>
                      updateField("workType", v === "none" ? "" : (v || ""))
                    }
                  >
                    <SelectTrigger id="workType" className="w-full">
                      <SelectValue placeholder="Select type from Type Master" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {masters?.typeMasters && masters.typeMasters.length > 0 ? (
                        masters.typeMasters.map((tm) => (
                          <SelectItem key={tm.id} value={tm.name}>
                            {tm.name}
                          </SelectItem>
                        ))
                      ) : (
                        masters?.workMasters?.map((wt) => (
                          <SelectItem key={wt.id} value={wt.name}>
                            {wt.name}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="serviceType">Service type (PMC / TPI)</Label>
                    <div className="flex flex-wrap gap-1">
                      {["PMC", "TPI", "EPC", "Consultancy"].map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            updateField("serviceType", t);
                            if (!form.workType) updateField("workType", t);
                          }}
                          className={`text-xs px-1.5 py-0.5 rounded border transition-colors ${
                            form.serviceType === t
                              ? "bg-zinc-900 text-white border-zinc-900"
                              : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 border-zinc-200"
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Input
                    id="serviceType"
                    value={form.serviceType}
                    placeholder="e.g. PMC / TPI"
                    onChange={(e) => updateField("serviceType", e.target.value)}
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent
              value="timeline"
              className="flex-1 min-h-0 overflow-y-auto py-4 pr-1"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="preBidMeetingDate">Pre-bid meeting date</Label>
                  <Input
                    id="preBidMeetingDate"
                    type="date"
                    max={form.biddingLastDate || undefined}
                    value={form.preBidMeetingDate}
                    onChange={(e) =>
                      updateField("preBidMeetingDate", e.target.value)
                    }
                  />
                  {form.preBidMeetingDate && form.biddingLastDate && form.preBidMeetingDate > form.biddingLastDate && (
                    <p className="text-xs text-red-600 font-medium">
                      ⚠️ Pre-bid meeting must be on or before bidding deadline ({form.biddingLastDate})
                    </p>
                  )}
                </div>

                <div className="flex items-center space-x-2 pt-6">
                  <input
                    id="preBidMeetingAttended"
                    type="checkbox"
                    checked={form.preBidMeetingAttended}
                    onChange={(e) =>
                      updateField("preBidMeetingAttended", e.target.checked)
                    }
                    className="h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                  />
                  <label
                    htmlFor="preBidMeetingAttended"
                    className="text-sm font-medium leading-none"
                  >
                    Pre-bid meeting attended
                  </label>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="biddingLastDate">Bidding last date</Label>
                  <Input
                    id="biddingLastDate"
                    type="date"
                    value={form.biddingLastDate}
                    onChange={(e) =>
                      updateField("biddingLastDate", e.target.value)
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dateOfOpening">Date of opening</Label>
                  <Input
                    id="dateOfOpening"
                    type="date"
                    min={form.biddingLastDate || undefined}
                    value={form.dateOfOpening}
                    onChange={(e) => updateField("dateOfOpening", e.target.value)
                    }
                  />
                  {form.dateOfOpening && form.biddingLastDate && form.dateOfOpening < form.biddingLastDate && (
                    <p className="text-xs text-red-600 font-medium">
                      ⚠️ Opening date must be on or after bidding deadline ({form.biddingLastDate})
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenderFeeAmount">Tender fee amount (₹)</Label>
                  <Input
                    id="tenderFeeAmount"
                    type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                    step="0.01"
                    value={form.tenderFeeAmount}
                    onChange={(e) =>
                      updateField("tenderFeeAmount", sanitizeNonNegativeValue(e.target.value))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenderFeeDate">Tender fee date</Label>
                  <Input
                    id="tenderFeeDate"
                    type="date"
                    value={form.tenderFeeDate}
                    onChange={(e) => updateField("tenderFeeDate", e.target.value)
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenderFeeMode">Tender fee mode</Label>
                  <Input
                    id="tenderFeeMode"
                    value={form.tenderFeeMode}
                    onChange={(e) => updateField("tenderFeeMode", e.target.value)
                    }
                    placeholder="e.g. Online / DD"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenderFeeInstrumentNumber">Tender Fee Instrument Number</Label>
                  <Input
                    id="tenderFeeInstrumentNumber"
                    value={form.tenderFeeInstrumentNumber}
                    onChange={(e) => updateField("tenderFeeInstrumentNumber", e.target.value)}
                    maxLength={100}
                    placeholder="e.g. DD / UTR number"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emdAmount">EMD amount (₹)</Label>
                  <Input
                    id="emdAmount"
                    type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                    step="0.01"
                    value={form.emdAmount}
                    onChange={(e) => updateField("emdAmount", sanitizeNonNegativeValue(e.target.value))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emdDate">EMD date</Label>
                  <Input
                    id="emdDate"
                    type="date"
                    value={form.emdDate}
                    onChange={(e) => updateField("emdDate", e.target.value)
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emdMode">EMD mode</Label>
                  <Input
                    id="emdMode"
                    value={form.emdMode}
                    onChange={(e) => updateField("emdMode", e.target.value)
                    }
                    placeholder="e.g. BG / DD"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emdInstrumentNumber">EMD Instrument Number</Label>
                  <Input
                    id="emdInstrumentNumber"
                    value={form.emdInstrumentNumber}
                    onChange={(e) => updateField("emdInstrumentNumber", e.target.value)}
                    maxLength={100}
                    placeholder="e.g. DD / BG / UTR number"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emdReturnCollectionDate">EMD return/collection date</Label>
                  <Input
                    id="emdReturnCollectionDate"
                    type="date"
                    min={form.emdDate || undefined}
                    value={form.emdReturnCollectionDate}
                    onChange={(e) =>
                      updateField("emdReturnCollectionDate", e.target.value)
                    }
                  />
                  {form.emdReturnCollectionDate && form.emdDate && form.emdReturnCollectionDate < form.emdDate && (
                    <p className="text-xs text-red-600 font-medium">
                      ⚠️ Return date cannot be earlier than EMD deposit date ({form.emdDate})
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2 border-t border-zinc-200 pt-4">
                  <h3 className="text-sm font-medium text-zinc-700">
                    Security Deposit
                  </h3>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="securityDepositAmount">
                    Security Deposit Amount (₹)
                  </Label>
                  <Input
                    id="securityDepositAmount"
                    type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                    step="0.01"
                    value={form.securityDepositAmount}
                    onChange={(e) =>
                      updateField("securityDepositAmount", sanitizeNonNegativeValue(e.target.value))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="securityDepositDate">
                    Security Deposit Date
                  </Label>
                  <Input
                    id="securityDepositDate"
                    type="date"
                    value={form.securityDepositDate}
                    onChange={(e) =>
                      updateField("securityDepositDate", e.target.value)
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="securityDepositMode">
                    Security Deposit Mode
                  </Label>
                  <Input
                    id="securityDepositMode"
                    value={form.securityDepositMode}
                    onChange={(e) =>
                      updateField("securityDepositMode", e.target.value)
                    }
                    placeholder="e.g. BG / DD / FDR"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="securityDepositInstrumentNumber">Security Deposit Instrument Number</Label>
                  <Input
                    id="securityDepositInstrumentNumber"
                    value={form.securityDepositInstrumentNumber}
                    onChange={(e) => updateField("securityDepositInstrumentNumber", e.target.value)}
                    maxLength={100}
                    placeholder="e.g. BG / DD / FDR number"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="securityDepositAmountDate">
                    Security Deposit EMD Return & Collection Date
                  </Label>
                  <Input
                    id="securityDepositAmountDate"
                    type="date"
                    value={form.securityDepositAmountDate}
                    onChange={(e) =>
                      updateField("securityDepositAmountDate", e.target.value)
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-md border border-zinc-200 p-4">
                <div className="flex items-center justify-between gap-2">
                  <Label>Attachment Copy</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => attachmentInputRef.current?.click()}
                  >
                    <Paperclip className="mr-1.5 h-4 w-4" />
                    {attachmentQueue.length > 0 || savedAttachments.length > 0
                      ? "+ Add More Attachment"
                      : "Add Attachment Copy"}
                  </Button>
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    multiple
                    accept={ATTACHMENT_COPY_ACCEPT}
                    className="hidden"
                    onChange={handleAttachmentSelect}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  PDF, JPG, PNG, DOC, DOCX, XLS or XLSX — up to 10 MB each.
                  Attach one or more files; they upload when you save.
                </p>
                {savedAttachments.length > 0 && (
                  <ul className="space-y-1.5">
                    {savedAttachments.map((a) => (
                      <li
                        key={a.id}
                        className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-sm"
                      >
                        <a
                          href={withBasePath(
                            `/api/tender-documents?path=${encodeURIComponent(
                              a.path
                            )}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-w-0 items-center gap-1.5 text-blue-600 hover:underline"
                          title={`View ${a.fileName}`}
                        >
                          <Eye className="h-4 w-4 shrink-0" />
                          <span className="truncate">{a.fileName}</span>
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
            </TabsContent>

            <TabsContent
              value="comparison"
              className="flex-1 min-h-0 overflow-y-auto py-4 pr-1"
            >
              <div className="space-y-6">
                {[
                  { level: "L1", key: "l1DocumentPath" },
                  { level: "L2", key: "l2DocumentPath" },
                  { level: "L3", key: "l3DocumentPath" },
                ].map(({ level, key }) => (
                  <FileUploadField
                    key={level}
                    id={`tender-${level.toLowerCase()}-document`}
                    label={`${level} Stage Document`}
                    value={form[key as keyof typeof form] as string}
                    onChange={(v) =>
                      updateField(key as keyof typeof form, v)
                    }
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.ppt,.pptx"
                    placeholder={`Upload ${level} stage document`}
                  />
                ))}

                <div className="space-y-1.5">
                  <Label htmlFor="negotiationMeeting">Negotiation meeting details</Label>
                  <Textarea
                    id="negotiationMeeting"
                    value={form.negotiationMeeting}
                    onChange={(e) =>
                      updateField("negotiationMeeting", e.target.value)
                    }
                    className="min-h-16"
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent
              value="documents"
              className="flex-1 min-h-0 overflow-y-auto py-4 pr-1"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
                <div className="space-y-1.5 sm:col-span-2">
                  <FileUploadField
                    id="tender-advertisement"
                    label="Advertisement copy"
                    value={form.advertisementCopyPath}
                    onChange={(v) => updateField("advertisementCopyPath", v)}
                    placeholder="Upload advertisement copy or enter path"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="remarks">Remarks</Label>
                  <Textarea
                    id="remarks"
                    value={form.remarks}
                    onChange={(e) => updateField("remarks", e.target.value)
                    }
                    placeholder="Status notes or follow-up remarks…"
                    className="min-h-16"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-md border border-zinc-200 p-4">
                <div className="flex items-center justify-between gap-2">
                  <Label>Additional Documents</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => documentInputRef.current?.click()}
                  >
                    <Paperclip className="mr-1.5 h-4 w-4" />
                    {documentQueue.length > 0 || savedDocuments.length > 0
                      ? "+ Upload More Documents"
                      : "Add Document"}
                  </Button>
                  <input
                    ref={documentInputRef}
                    type="file"
                    multiple
                    accept={ATTACHMENT_COPY_ACCEPT}
                    className="hidden"
                    onChange={handleDocumentSelect}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  PDF, JPG, PNG, DOC, DOCX, XLS or XLSX — up to 10 MB each.
                  Attach one or more documents; they upload when you save.
                </p>
                {savedDocuments.length > 0 && (
                  <ul className="space-y-1.5">
                    {savedDocuments.map((a) => (
                      <li
                        key={a.id}
                        className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-sm"
                      >
                        <a
                          href={withBasePath(
                            `/api/tender-documents?path=${encodeURIComponent(
                              a.path
                            )}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-w-0 items-center gap-1.5 text-blue-600 hover:underline"
                          title={`View ${a.label || a.fileName}`}
                        >
                          <Eye className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            {a.label || a.fileName}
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
                            onClick={() => handleRemoveSavedDocument(a.id)}
                            aria-label={`Remove ${a.label || a.fileName}`}
                            className="text-muted-foreground hover:text-red-600"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {documentQueue.length > 0 && (
                  <ul className="space-y-1.5">
                    {documentQueue.map((f) => (
                      <li
                        key={f.key}
                        className="space-y-1.5 rounded border border-dashed border-zinc-300 px-3 py-1.5 text-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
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
                              onClick={() => removeQueuedDocument(f.key)}
                              aria-label={`Remove ${f.name}`}
                              className="text-muted-foreground hover:text-red-600"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </span>
                        </div>
                        <Input
                          value={f.label ?? ""}
                          onChange={(e) =>
                            updateQueuedDocumentLabel(f.key, e.target.value)
                          }
                          maxLength={120}
                          placeholder="Optional label (e.g. Corrigendum 1, Technical Bid)"
                          className="h-8 text-xs"
                        />
                      </li>
                    ))}
                  </ul>
                )}
                {documentError && (
                  <p className="text-xs text-red-600">{documentError}</p>
                )}
              </div>
            </TabsContent>
          </Tabs>

          <Separator className="my-4" />

          {isEdit && <TenderLinkedTasksPanel tenderId={tender!.id} tenderName={tender!.name} />}

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, mode === "create" ? "Creating tender" : "Editing tender")} askingAi={askingAi} aiResponse={aiResponse} />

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
              {isEdit ? "Save Changes" : "Create Tender"}
            </Button>
          </div>
        </form>
        <DuplicateConfirmDialog
          open={dupMatches !== null}
          matches={dupMatches ?? []}
          entityLabel="tender"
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

/** Collapsible list of the deadline follow-up tasks linked to this tender. */
function TenderLinkedTasksPanel({
  tenderId,
  tenderName,
}: {
  tenderId: string;
  tenderName: string;
}) {
  const [tasks, setTasks] = useState<
    { id: string; title: string; status: string; dueDate: string | Date | null; assignedTo: { name: string } | null }[] | null
  >(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    getTenderLinkedTasks(tenderId).then((res) => {
      setTasks(res.success ? (res.data as never) : []);
    });
  }, [tenderId]);

  if (!tasks || tasks.length === 0) return null;

  return (
    <div className="rounded-md border border-zinc-200 bg-zinc-50">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <span className="flex items-center gap-2 text-xs font-medium">
          Linked follow-up tasks
          <span className="rounded-full bg-zinc-200 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700">
            {tasks.length}
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-zinc-500">
          Track in Tasks
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>
      {open && (
        <div className="border-t border-zinc-200 px-3 py-2">
          <ul className="max-h-48 space-y-1 overflow-y-auto pr-1">
            {tasks.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm"
              >
                <span
                  className="min-w-0 flex-1 truncate font-medium"
                  title={t.title}
                >
                  {formatLinkedTaskDisplayTitle(t.title, tenderName)}
                </span>
                <span className="whitespace-nowrap text-xs text-zinc-500">
                  {t.dueDate
                    ? `due ${new Date(t.dueDate).toLocaleDateString("en-IN")}`
                    : "no date"}
                  {" · "}
                  {t.status.replace(/_/g, " ").toLowerCase()}
                  {t.assignedTo?.name ? ` · ${t.assignedTo.name}` : ""}
                </span>
              </li>
            ))}
          </ul>
          <p className="pt-1.5 text-xs text-zinc-500">
            Track progress and approval in the Tasks module.
          </p>
        </div>
      )}
    </div>
  );
}
