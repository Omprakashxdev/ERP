"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import { createTadaClaim, updateTadaClaim, submitTadaClaim } from "@/lib/actions/tada-bills";
import { findTadaClaimDuplicates } from "@/lib/actions/duplicates";
import { DuplicateConfirmDialog } from "@/components/duplicate-confirm-dialog";
import type { DuplicateMatch } from "@/lib/duplicate-check";
import { FileUploadField } from "@/components/ui/file-upload-field";
import { blockNegativeKeys, sanitizeNonNegativeValue } from "@/lib/non-negative-input";
import { Plus, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";
import { TADA_UNLINKED_STAFF_MESSAGE } from "@/lib/tada-scope";

interface StaffOption {
  id: string;
  name: string;
  regionId?: string | null;
}

interface RegionOption {
  id: string;
  name: string;
}

interface CityOption {
  id: string;
  name: string;
}

interface TadaClaimEditData {
  id: string;
  staffId: string;
  tourPurpose: string;
  fromDate: Date | string;
  toDate: Date | string;
  location: string;
  travelExpense: unknown;
  accommodationExp: unknown;
  foodExpense: unknown;
  localConveyance: unknown;
  otherExpense: unknown;
  totalClaimAmount: unknown;
  approvedAmount: unknown;
  advanceAmount: unknown;
  status: string;
  staff: { name: string };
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

const nonNegative = sanitizeNonNegativeValue;

export function TadaClaimFormDialog({
  staff,
  regions,
  cities,
  isAdmin = true,
  currentStaff = null,
}: {
  staff: StaffOption[];
  regions: RegionOption[];
  cities: CityOption[];
  isAdmin?: boolean;
  currentStaff?: StaffOption | null;
}) {
  const employeeLocked = !isAdmin;
  const blockedUnlinked = employeeLocked && !currentStaff;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  const [staffId, setStaffId] = useState(employeeLocked ? currentStaff?.id ?? "" : "");
  const [tourPurpose, setTourPurpose] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [regionId, setRegionId] = useState(employeeLocked ? currentStaff?.regionId ?? "" : "");
  const [location, setLocation] = useState("");
  const [travelExpense, setTravelExpense] = useState("0");
  const [accommodationExp, setAccommodationExp] = useState("0");
  const [foodExpense, setFoodExpense] = useState("0");
  const [localConveyance, setLocalConveyance] = useState("0");
  const [otherExpense, setOtherExpense] = useState("0");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [billCopyPath, setBillCopyPath] = useState("");
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (!skipDupCheck) {
        const dup = await findTadaClaimDuplicates({
          staffId,
          fromDate,
          toDate,
          location,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setLoading(false);
          return;
        }
      }
      const res = await createTadaClaim({
        staffId,
        tourPurpose,
        fromDate: new Date(fromDate),
        toDate: new Date(toDate),
        location,
        regionId: regionId || undefined,
        travelExpense,
        accommodationExp,
        foodExpense,
        localConveyance,
        otherExpense,
        advanceAmount: advanceAmount || undefined,
        billCopyPath: billCopyPath || undefined,
      } as never);

      if (res.success) {
        toast.success("TADA claim saved as draft — submit it when ready");
        setOpen(false);
        window.location.reload();
      } else {
        setError(res.error ?? "Failed to create claim");
        toast.error(res.error ?? "Failed to create claim");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={
        <Button size="sm">
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          New Claim
        </Button>
      } />
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New TADA Claim</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-employee">Employee</Label>
              {employeeLocked ? (
                currentStaff ? (
                  <Input
                    id="tada-bills-employee"
                    value={currentStaff.name}
                    readOnly
                    disabled
                    className="h-8"
                  />
                ) : (
                  <p className="text-xs text-red-600">{TADA_UNLINKED_STAFF_MESSAGE}</p>
                )
              ) : (
              <Select value={staffId} onValueChange={(v) => {
                setStaffId(v ?? "");
                const emp = staff.find(s => s.id === v);
                if (emp?.regionId) setRegionId(emp.regionId);
              }}>
                <SelectTrigger id="tada-bills-employee" className="w-full" size="sm">
                  <SelectValue placeholder="Select employee">
                    {(value: string) => staff.find((s) => s.id === value)?.name ?? "Select employee"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {staff.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-region">Region</Label>
              <Select value={regionId} onValueChange={(v) => setRegionId(v ?? "")} disabled>
                <SelectTrigger id="tada-bills-region" className="w-full" size="sm">
                  <SelectValue placeholder="Select region">
                    {(value: string) => regions.find((r) => r.id === value)?.name ?? "Select region"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {regions.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-location-city">Location (City)</Label>
              {cities && cities.length > 0 ? (
                <Select value={location} onValueChange={(v) => setLocation(v ?? "")}>
                  <SelectTrigger id="tada-bills-location-city" className="w-full" size="sm">
                    <SelectValue placeholder="Select city" />
                  </SelectTrigger>
                  <SelectContent>
                    {cities.map((c) => (
                      <SelectItem key={c.id} value={c.name}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Morbi / Rajkot / Surat"
                  required
                />
              )}
            </div>
            <div className="col-span-2 space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-tour-purpose">Exp Summary</Label>
              <Textarea
                id="tada-bills-tour-purpose"
                value={tourPurpose}
                onChange={(e) => setTourPurpose(e.target.value)}
                required
                rows={2}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-from-date">From Date</Label>
              <Input id="tada-bills-from-date"
                type="date"
                min="2026-01-01"
                max={toInputDate(new Date())}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-to-date">To Date</Label>
              <Input id="tada-bills-to-date"
                type="date"
                min={fromDate || "2026-01-01"}
                max={toInputDate(new Date())}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t pt-3">
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-travel">Travel ₹</Label>
              <Input id="tada-bills-travel"
                type="number"
                step="0.01"
                min="0"
                onKeyDown={blockNegativeKeys}
                value={travelExpense}
                onChange={(e) => setTravelExpense(nonNegative(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-accommodation">Accommodation ₹</Label>
              <Input id="tada-bills-accommodation"
                type="number"
                step="0.01"
                min="0"
                onKeyDown={blockNegativeKeys}
                value={accommodationExp}
                onChange={(e) => setAccommodationExp(nonNegative(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-food">Food ₹</Label>
              <Input id="tada-bills-food"
                type="number"
                step="0.01"
                min="0"
                onKeyDown={blockNegativeKeys}
                value={foodExpense}
                onChange={(e) => setFoodExpense(nonNegative(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-local-conveyance">Local Conveyance ₹</Label>
              <Input id="tada-bills-local-conveyance"
                type="number"
                step="0.01"
                min="0"
                onKeyDown={blockNegativeKeys}
                value={localConveyance}
                onChange={(e) => setLocalConveyance(nonNegative(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-other">Other ₹</Label>
              <Input id="tada-bills-other"
                type="number"
                step="0.01"
                min="0"
                onKeyDown={blockNegativeKeys}
                value={otherExpense}
                onChange={(e) => setOtherExpense(nonNegative(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-advance">Advance ₹</Label>
              <Input id="tada-bills-advance"
                type="number"
                step="0.01"
                min="0"
                onKeyDown={blockNegativeKeys}
                value={advanceAmount}
                onChange={(e) => setAdvanceAmount(nonNegative(e.target.value))}
              />
            </div>
          </div>

          {(() => {
            const total =
              (Number(travelExpense) || 0) +
              (Number(accommodationExp) || 0) +
              (Number(foodExpense) || 0) +
              (Number(localConveyance) || 0) +
              (Number(otherExpense) || 0);
            const adv = Number(advanceAmount) || 0;
            const net = total - adv;
            return (
              <div className="rounded-md bg-zinc-50 p-2.5 text-sm space-y-1.5 border border-zinc-200">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-zinc-500 font-medium">Total Claim Amount</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    ₹{total.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-zinc-200/60">
                  <span className="text-xs font-medium text-zinc-600">
                    {net > 0
                      ? "Net Payable to Employee"
                      : net < 0
                      ? "Refundable to Company"
                      : "Balance (Settled)"}
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      net > 0
                        ? "text-emerald-700"
                        : net < 0
                        ? "text-amber-700"
                        : "text-zinc-600"
                    }`}
                  >
                    ₹{Math.abs(net).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    {net > 0 ? " (Company to Pay)" : net < 0 ? " (Employee to Refund)" : ""}
                  </span>
                </div>
              </div>
            );
          })()}

          <FileUploadField
            id="tada-bills"
            label="Bill copy / supporting documents"
            value={billCopyPath}
            onChange={setBillCopyPath}
            placeholder="Upload bill copy or enter path"
          />

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, "Creating TADA claim")} askingAi={askingAi} aiResponse={aiResponse} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={loading || blockedUnlinked}>
              {loading && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Save as Draft
            </Button>
          </div>
        </form>
        <DuplicateConfirmDialog
          open={dupMatches !== null}
          matches={dupMatches ?? []}
          entityLabel="claim"
          saving={loading}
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

export function TadaClaimEditForm({
  claim,
  staff,
  regions,
  cities,
  isAdmin = true,
  currentStaff = null,
  onClose,
}: {
  claim: TadaClaimEditData;
  staff: StaffOption[];
  regions: RegionOption[];
  cities: CityOption[];
  isAdmin?: boolean;
  currentStaff?: StaffOption | null;
  onClose: () => void;
}) {
  const employeeLocked = !isAdmin;
  // Only drafts and claims returned for correction stay editable — the
  // server enforces the same statuses.
  const locked =
    claim.status !== "DRAFT" &&
    claim.status !== "MANAGER_REJECTED" &&
    claim.status !== "ACCOUNTS_QUERY";
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  const [form, setForm] = useState({
    staffId: claim.staffId,
    tourPurpose: claim.tourPurpose,
    fromDate: toInputDate(claim.fromDate),
    toDate: toInputDate(claim.toDate),
    location: claim.location,
    regionId: (claim as { regionId?: string }).regionId ?? "",
    travelExpense: toMoneyString(claim.travelExpense) || "0",
    accommodationExp: toMoneyString(claim.accommodationExp) || "0",
    foodExpense: toMoneyString(claim.foodExpense) || "0",
    localConveyance: toMoneyString(claim.localConveyance) || "0",
    otherExpense: toMoneyString(claim.otherExpense) || "0",
    advanceAmount: toMoneyString(claim.advanceAmount),
    billCopyPath: (claim as { billCopyPath?: string }).billCopyPath ?? "",
  });

  function updateField<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      if (!skipDupCheck) {
        const dup = await findTadaClaimDuplicates({
          staffId: form.staffId,
          fromDate: form.fromDate,
          toDate: form.toDate,
          location: form.location,
          excludeId: claim.id,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setSubmitting(false);
          return;
        }
      }
      const res = await updateTadaClaim({
        id: claim.id,
        staffId: form.staffId,
        tourPurpose: form.tourPurpose,
        fromDate: form.fromDate ? new Date(form.fromDate) : undefined,
        toDate: form.toDate ? new Date(form.toDate) : undefined,
        location: form.location,
        regionId: form.regionId || undefined,
        travelExpense: form.travelExpense || "0",
        accommodationExp: form.accommodationExp || "0",
        foodExpense: form.foodExpense || "0",
        localConveyance: form.localConveyance || "0",
        otherExpense: form.otherExpense || "0",
        advanceAmount: form.advanceAmount || undefined,
        billCopyPath: form.billCopyPath || undefined,
      } as never);

      if (!res.success) {
        setError(res.error ?? "Failed to update claim");
        toast.error(res.error ?? "Failed to update claim");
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

    toast.success("TADA claim updated successfully");
    router.refresh();
    onClose();
  }

  // Draft flow: persist the edits, then transition DRAFT -> SUBMITTED in
  // one click so reviewers never see an unsaved version.
  async function handleSaveAndSubmit(e: React.MouseEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const saved = await updateTadaClaim({
        id: claim.id,
        staffId: form.staffId,
        tourPurpose: form.tourPurpose,
        fromDate: form.fromDate ? new Date(form.fromDate) : undefined,
        toDate: form.toDate ? new Date(form.toDate) : undefined,
        location: form.location,
        regionId: form.regionId || undefined,
        travelExpense: form.travelExpense || "0",
        accommodationExp: form.accommodationExp || "0",
        foodExpense: form.foodExpense || "0",
        localConveyance: form.localConveyance || "0",
        otherExpense: form.otherExpense || "0",
        advanceAmount: form.advanceAmount || undefined,
        billCopyPath: form.billCopyPath || undefined,
      } as never);

      if (!saved.success) {
        setError(saved.error ?? "Failed to update claim");
        toast.error(saved.error ?? "Failed to update claim");
        return;
      }

      const res = await submitTadaClaim(claim.id);
      if (!res.success) {
        setError(res.error ?? "Failed to submit claim");
        toast.error(res.error ?? "Failed to submit claim");
        return;
      }
      if (res.data?.warning) toast.warning(res.data.warning);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setError(msg);
      toast.error(msg);
      return;
    } finally {
      setSubmitting(false);
    }

    toast.success("TADA claim submitted for approval");
    router.refresh();
    onClose();
  }

  const totalClaim =
    (Number(form.travelExpense) || 0) +
    (Number(form.accommodationExp) || 0) +
    (Number(form.foodExpense) || 0) +
    (Number(form.localConveyance) || 0) +
    (Number(form.otherExpense) || 0);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>{locked ? "TADA Claim" : "Edit TADA Claim"}</DialogTitle>
          <DialogDescription>
            {locked
              ? `Claim for ${claim.staff?.name ?? "employee"} — ${
                  claim.status.replace(/_/g, " ")
                }`
              : `Update claim for ${claim.staff?.name ?? "employee"}`}
          </DialogDescription>
        </DialogHeader>
        {locked && (
          <p className="rounded-md bg-zinc-50 border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-500">
            This claim is {claim.status.replace(/_/g, " ")} and can no longer be
            edited.
          </p>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col overflow-hidden">
          <div className="max-h-[60vh] overflow-y-auto space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-employee-2">Employee</Label>
                {employeeLocked ? (
                  <Input
                    id="tada-bills-employee-2"
                    value={claim.staff?.name ?? currentStaff?.name ?? ""}
                    readOnly
                    disabled
                    className="h-8"
                  />
                ) : (
                <Select
                  value={form.staffId}
                  onValueChange={(v) => {
                    updateField("staffId", v ?? "");
                    const emp = staff.find(s => s.id === v);
                    if (emp?.regionId) updateField("regionId", emp.regionId);
                  }}
                >
                  <SelectTrigger id="tada-bills-employee-2" className="w-full" size="sm">
                    <SelectValue placeholder="Select employee">
                      {(value: string) => staff.find((s) => s.id === value)?.name ?? "Select employee"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {staff.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-region-2">Region</Label>
                <Select
                  value={form.regionId}
                  onValueChange={(v) => updateField("regionId", v ?? "")}
                  disabled
                >
                  <SelectTrigger id="tada-bills-region-2" className="w-full" size="sm">
                    <SelectValue placeholder="Select region">
                      {(value: string) => regions.find((r) => r.id === value)?.name ?? "Select region"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {regions.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-location-city-2">Location (City)</Label>
                {cities && cities.length > 0 ? (
                  <Select
                    value={form.location}
                    onValueChange={(v) => updateField("location", v ?? "")}
                  >
                    <SelectTrigger id="tada-bills-location-city-2" className="w-full" size="sm">
                      <SelectValue placeholder="Select city" />
                    </SelectTrigger>
                    <SelectContent>
                      {cities.map((c) => (
                        <SelectItem key={c.id} value={c.name}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    value={form.location}
                    onChange={(e) => updateField("location", e.target.value)}
                    placeholder="e.g. Morbi / Rajkot / Surat"
                    required
                  />
                )}
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-tour-purpose-2">Exp Summary</Label>
              <Textarea
                id="tada-bills-tour-purpose-2"
                value={form.tourPurpose}
                onChange={(e) => updateField("tourPurpose", e.target.value)}
                required
                rows={2}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-from-date-2">From Date</Label>
                <Input id="tada-bills-from-date-2"
                  type="date"
                  min="2026-01-01"
                  max={toInputDate(new Date())}
                  value={form.fromDate}
                  onChange={(e) => updateField("fromDate", e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-to-date-2">To Date</Label>
                <Input id="tada-bills-to-date-2"
                  type="date"
                  min={form.fromDate || "2026-01-01"}
                  max={toInputDate(new Date())}
                  value={form.toDate}
                  onChange={(e) => updateField("toDate", e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 border-t pt-3">
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-travel-2">Travel ₹</Label>
                <Input id="tada-bills-travel-2"
                  type="number"
                  step="0.01"
                  min="0"
                  onKeyDown={blockNegativeKeys}
                  value={form.travelExpense}
                  onChange={(e) => updateField("travelExpense", nonNegative(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-accommodation-2">Accommodation ₹</Label>
                <Input id="tada-bills-accommodation-2"
                  type="number"
                  step="0.01"
                  min="0"
                  onKeyDown={blockNegativeKeys}
                  value={form.accommodationExp}
                  onChange={(e) => updateField("accommodationExp", nonNegative(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-food-2">Food ₹</Label>
                <Input id="tada-bills-food-2"
                  type="number"
                  step="0.01"
                  min="0"
                  onKeyDown={blockNegativeKeys}
                  value={form.foodExpense}
                  onChange={(e) => updateField("foodExpense", nonNegative(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-local-conveyance-2">Local Conveyance ₹</Label>
                <Input id="tada-bills-local-conveyance-2"
                  type="number"
                  step="0.01"
                  min="0"
                  onKeyDown={blockNegativeKeys}
                  value={form.localConveyance}
                  onChange={(e) => updateField("localConveyance", nonNegative(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-other-2">Other ₹</Label>
                <Input id="tada-bills-other-2"
                  type="number"
                  step="0.01"
                  min="0"
                  onKeyDown={blockNegativeKeys}
                  value={form.otherExpense}
                  onChange={(e) => updateField("otherExpense", nonNegative(e.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" htmlFor="tada-bills-advance-2">Advance ₹</Label>
                <Input id="tada-bills-advance-2"
                  type="number"
                  step="0.01"
                  min="0"
                  onKeyDown={blockNegativeKeys}
                  value={form.advanceAmount}
                  onChange={(e) => updateField("advanceAmount", nonNegative(e.target.value))}
                />
              </div>
            </div>

            <div className="rounded-md bg-zinc-50 p-2.5 text-sm space-y-1.5 border border-zinc-200">
              <div className="flex justify-between items-center">
                <span className="text-xs text-zinc-500 font-medium">Amount Claimed</span>
                <span className="font-mono font-semibold text-zinc-900">
                  ₹{totalClaim.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </span>
              </div>
              {claim.approvedAmount != null && (
                <div className="flex justify-between items-center">
                  <span className="text-xs text-zinc-500 font-medium">Amount Approved</span>
                  <span
                    className={`font-mono font-semibold ${
                      Number(claim.approvedAmount) < totalClaim
                        ? "text-amber-700"
                        : "text-emerald-700"
                    }`}
                  >
                    ₹{Number(claim.approvedAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}
              {(() => {
                const adv = Number(form.advanceAmount) || 0;
                const basis =
                  claim.approvedAmount != null
                    ? Number(claim.approvedAmount)
                    : totalClaim;
                const net = basis - adv;
                return (
                  <div className="flex justify-between items-center pt-1 border-t border-zinc-200/60">
                    <span className="text-xs font-medium text-zinc-600">
                      {net > 0
                        ? "Net Payable to Employee"
                        : net < 0
                        ? "Refundable to Company"
                        : "Balance (Settled)"}
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        net > 0
                          ? "text-emerald-700"
                          : net < 0
                          ? "text-amber-700"
                          : "text-zinc-600"
                      }`}
                    >
                      ₹{Math.abs(net).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      {net > 0 ? " (Company to Pay)" : net < 0 ? " (Employee to Refund)" : ""}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>

          <FileUploadField
            id="tada-bills"
            label="Bill copy / supporting documents"
            value={form.billCopyPath}
            onChange={(v) => updateField("billCopyPath", v)}
            placeholder="Upload bill copy or enter path"
          />

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, "Editing TADA claim")} askingAi={askingAi} aiResponse={aiResponse} />

          <div className="flex justify-end gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            {!locked && (
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Save Changes
              </Button>
            )}
            {claim.status === "DRAFT" && (
              <Button
                type="button"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700"
                disabled={submitting}
                onClick={handleSaveAndSubmit}
              >
                <Send className="mr-1.5 h-3.5 w-3.5" />
                Submit Claim
              </Button>
            )}
          </div>
        </form>
        <DuplicateConfirmDialog
          open={dupMatches !== null}
          matches={dupMatches ?? []}
          entityLabel="claim"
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

export function TadaApprovalActions({
  claim,
  onClose,
}: {
  claim: TadaClaimEditData;
  onClose: () => void;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();
  const [remarks, setRemarks] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const claimed = Number(claim.totalClaimAmount) || 0;
  const advance = Number(claim.advanceAmount) || 0;
  const [approvedInput, setApprovedInput] = useState(
    toMoneyString(claim.approvedAmount) || claimed.toFixed(2)
  );

  // Stages that settle the payable amount — the approver may type a lower
  // figure for partial approval. Reject/query and mark-paid stages keep the
  // already-settled amount untouched.
  const settlesAmount =
    claim.status === "SUBMITTED" ||
    claim.status === "MANAGER_APPROVED" ||
    claim.status === "ACCOUNTS_VERIFIED";

  const approvedNum = Number(approvedInput);
  const approvedInvalid =
    approvedInput.trim() === "" ||
    Number.isNaN(approvedNum) ||
    approvedNum < 0 ||
    approvedNum > claimed;
  const settlement = approvedNum - advance;

  async function handleAction(
    action:
      | "manager_approve"
      | "manager_reject"
      | "accounts_verify"
      | "accounts_query"
      | "finance_approve"
      | "mark_paid"
  ) {
    setSubmitting(true);
    setError(null);

    const { processTadaApproval } = await import("@/lib/actions/tada-bills");
    const res = await processTadaApproval({
      id: claim.id,
      action,
      approvedAmount:
        settlesAmount &&
        (action === "manager_approve" ||
          action === "accounts_verify" ||
          action === "finance_approve")
          ? approvedInput
          : undefined,
      remarks: remarks || undefined,
      paymentMode: paymentMode || undefined,
    } as never);

    setSubmitting(false);

    if (!res.success) {
      setError(res.error ?? "Failed to process approval");
      toast.error(res.error ?? "Failed to process approval");
      return;
    }

    toast.success("Approval processed successfully");
    router.refresh();
    onClose();
  }

  const actions: { label: string; action: Parameters<typeof handleAction>[0]; variant: "default" | "outline" | "destructive"; needsAmount?: boolean }[] = [];

  if (claim.status === "SUBMITTED") {
    actions.push({ label: "Manager Approve", action: "manager_approve", variant: "default", needsAmount: true });
    actions.push({ label: "Manager Reject", action: "manager_reject", variant: "destructive" });
  } else if (claim.status === "MANAGER_APPROVED") {
    actions.push({ label: "Accounts Verify", action: "accounts_verify", variant: "default", needsAmount: true });
    actions.push({ label: "Accounts Query", action: "accounts_query", variant: "outline" });
  } else if (claim.status === "ACCOUNTS_VERIFIED") {
    actions.push({ label: "Finance Approve", action: "finance_approve", variant: "default", needsAmount: true });
  } else if (claim.status === "FINANCE_APPROVED") {
    actions.push({ label: "Mark Paid", action: "mark_paid", variant: "default" });
  }

  if (actions.length === 0) return null;

  const inr = (n: number) =>
    `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Approval — {claim.staff?.name ?? "Employee"}</DialogTitle>
          <DialogDescription>
            Current status: <span className="font-medium">{claim.status.replace(/_/g, " ")}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="rounded-md bg-zinc-50 p-3 text-sm space-y-1.5 border border-zinc-200">
            <div className="flex justify-between items-start gap-2">
              <span className="text-xs text-zinc-500 font-medium">Expense Summary</span>
              <span className="text-xs text-zinc-700 text-right max-w-56 truncate">
                {claim.tourPurpose}
              </span>
            </div>
            <div className="flex justify-between items-center pt-1 border-t border-zinc-200/60">
              <span className="text-xs text-zinc-500 font-medium">Amount Claimed</span>
              <span className="font-mono font-semibold text-zinc-900">{inr(claimed)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-xs text-zinc-500 font-medium">Advance Taken</span>
              <span className="font-mono font-semibold text-zinc-900">
                {claim.advanceAmount != null ? inr(advance) : "—"}
              </span>
            </div>
          </div>

          {settlesAmount ? (
            <>
              <div className="space-y-1">
                <Label className="text-xs font-medium" htmlFor="tada-approved-amount">
                  Amount Approved (₹)
                </Label>
                <Input
                  id="tada-approved-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  max={claimed}
                  className="min-h-[40px] text-base font-mono"
                  value={approvedInput}
                  onChange={(e) => setApprovedInput(nonNegative(e.target.value))}
                />
                {approvedInvalid ? (
                  <p className="text-xs text-red-600">
                    Enter an amount between ₹0.00 and the claimed {inr(claimed)}.
                  </p>
                ) : (
                  <p className="text-xs text-zinc-500">
                    Pre-filled with the full claimed amount — lower it for a
                    partial approval.
                  </p>
                )}
              </div>

              {!approvedInvalid && (
                <div className="flex justify-between items-center rounded-md bg-zinc-50 border border-zinc-200 px-3 py-2">
                  <span className="text-xs font-medium text-zinc-600">
                    {settlement >= 0 ? "Net Payable to Employee" : "Refundable to Company"}
                  </span>
                  <span
                    className={`font-mono font-semibold text-sm ${
                      settlement >= 0 ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {inr(Math.abs(settlement))}
                    {settlement < 0 ? " (Employee to Refund)" : ""}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="flex justify-between items-center rounded-md bg-zinc-50 border border-zinc-200 px-3 py-2">
              <span className="text-xs font-medium text-zinc-600">Final Approved Amount</span>
              <span className="font-mono font-semibold text-sm text-zinc-900">
                {claim.approvedAmount != null ? inr(Number(claim.approvedAmount)) : inr(claimed)}
              </span>
            </div>
          )}

          {claim.status === "FINANCE_APPROVED" && (
            <div className="space-y-1">
              <Label className="text-xs" htmlFor="tada-bills-payment-mode">Payment Mode</Label>
              <Input id="tada-bills-payment-mode"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                placeholder="e.g. Bank Transfer, Salary"
              />
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs">Remarks</Label>
            <Textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              rows={2}
              placeholder="Approval / rejection remarks…"
            />
          </div>

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, "TADA approval action")} askingAi={askingAi} aiResponse={aiResponse} />

          <div className="flex flex-wrap gap-2">
            {actions.map((a) => (
              <Button
                key={a.action}
                variant={a.variant}
                size="sm"
                disabled={submitting || (a.needsAmount && approvedInvalid)}
                onClick={() => handleAction(a.action)}
              >
                {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                {a.label}
              </Button>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
