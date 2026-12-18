"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  JourneyLog,
  JourneyApprovalStatus,
  Vehicle,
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
import {
  createJourneyLog,
  updateJourneyLog,
  getProjectNameSuggestions,
} from "@/lib/actions/vehicle-log-book";
import { FileUploadField } from "@/components/ui/file-upload-field";
import { findJourneyLogDuplicates } from "@/lib/actions/duplicates";
import { DuplicateConfirmDialog } from "@/components/duplicate-confirm-dialog";
import type { DuplicateMatch } from "@/lib/duplicate-check";
import { Loader2, X, Plus } from "lucide-react";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";
import { blockNegativeKeys, sanitizeNonNegativeValue } from "@/lib/non-negative-input";

type FuelFillForm = {
  expense: string;
  litres: string;
  rate: string;
  billPath: string;
  odometerPhotoPath: string;
};

type FuelFillRow = {
  expense?: unknown;
  litres?: unknown;
  rate?: unknown;
  billPath?: string | null;
  odometerPhotoPath?: string | null;
};

interface JourneyLogFormProps {
  journeyLog?: JourneyLog & { vehicle?: Vehicle; photos?: { path: string }[]; stops?: { location: string }[]; fuelFills?: FuelFillRow[]; approvedBy?: { id: string; name: string } | null };
  vehicles: { id: string; registrationNumber: string }[];
  staff: { id: string; name: string }[];
  cities?: { id: string; name: string }[];
  mode: "create" | "edit";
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

function getInitialForm(journeyLog: JourneyLog | undefined, cities: { name: string }[] = []) {
  if (!journeyLog) {
    return {
      vehicleId: "",
      journeyDate: toInputDate(new Date()),
      timeIn: "",
      timeOut: "",
      fromLocation: "",
      toLocation: "",
      stops: [] as string[],
      startKm: "",
      endKm: "",
      totalKm: "",
      startKmPhotoPath: "",
      endKmPhotoPath: "",
      fuelFills: [] as FuelFillForm[],
      serviceParticulars: "",
      serviceExpense: "",
      serviceBillPath: "",
      serviceOdometerPhotoPath: "",
      maintenanceParticulars: "",
      maintenanceExpense: "",
      maintenanceBillPath: "",
      maintenanceOdometerPhotoPath: "",
      taxParticulars: "",
      taxExpense: "",
      taxReceiptPath: "",
      fastagBalance: "",
      personsTravelling: "",
      travellerStaffIds: [] as string[],
      driverName: "",
      driverAllowanceDetails: "",
      purpose: "",
      remarks: "",
      approvalStatus: JourneyApprovalStatus.PENDING,
      rejectedReason: "",
      approvedById: "",
      photos: [] as string[],
    };
  }
  return {
    vehicleId: journeyLog.vehicleId,
    journeyDate: toInputDate(journeyLog.journeyDate),
    timeIn: (journeyLog as any).timeIn ?? "",
    timeOut: (journeyLog as any).timeOut ?? "",
    fromLocation: journeyLog.fromLocation 
      ? (cities.some(c => c.name === journeyLog.fromLocation) ? journeyLog.fromLocation : "__other__" + journeyLog.fromLocation)
      : "",
    toLocation: journeyLog.toLocation
      ? (cities.some(c => c.name === journeyLog.toLocation) ? journeyLog.toLocation : "__other__" + journeyLog.toLocation)
      : "",
    stops: ((journeyLog as any).stops?.map((s: { location: string }) =>
      cities.some((c) => c.name === s.location)
        ? s.location
        : "__other__" + s.location
    ) ?? []) as string[],
    startKm: toMoneyString(journeyLog.startKm),
    endKm: toMoneyString(journeyLog.endKm),
    totalKm: toMoneyString(journeyLog.totalKm),
    startKmPhotoPath: journeyLog.startKmPhotoPath ?? "",
    endKmPhotoPath: journeyLog.endKmPhotoPath ?? "",
    fuelFills: ((journeyLog as any).fuelFills?.length
      ? (journeyLog as any).fuelFills.map((f: FuelFillRow) => ({
          expense: toMoneyString(f.expense),
          litres: toMoneyString(f.litres),
          rate: toMoneyString(f.rate),
          billPath: f.billPath ?? "",
          odometerPhotoPath: f.odometerPhotoPath ?? "",
        }))
      : // Legacy record saved before multi-fill — surface its scalar
        // values as a single prefilled fill so nothing appears lost.
        journeyLog.fuelExpense ||
          (journeyLog as any).fuelLitre ||
          (journeyLog as any).fuelRate ||
          journeyLog.fuelBillPath
        ? [
            {
              expense: toMoneyString(journeyLog.fuelExpense),
              litres: toMoneyString((journeyLog as any).fuelLitre),
              rate: toMoneyString((journeyLog as any).fuelRate),
              billPath: journeyLog.fuelBillPath ?? "",
              odometerPhotoPath:
                (journeyLog as any).fuelOdometerPhotoPath ?? "",
            },
          ]
        : []) as FuelFillForm[],
    serviceParticulars: journeyLog.serviceParticulars ?? "",
    serviceExpense: toMoneyString(journeyLog.serviceExpense),
    serviceBillPath: journeyLog.serviceBillPath ?? "",
    serviceOdometerPhotoPath: (journeyLog as any).serviceOdometerPhotoPath ?? "",
    maintenanceParticulars: journeyLog.maintenanceParticulars ?? "",
    maintenanceExpense: toMoneyString(journeyLog.maintenanceExpense),
    maintenanceBillPath: journeyLog.maintenanceBillPath ?? "",
    maintenanceOdometerPhotoPath: (journeyLog as any).maintenanceOdometerPhotoPath ?? "",
    taxParticulars: (journeyLog as any).taxParticulars ?? "",
    taxExpense: toMoneyString(journeyLog.taxExpense),
    taxReceiptPath: journeyLog.taxReceiptPath ?? "",
    fastagBalance: toMoneyString((journeyLog as any).fastagBalance),
    personsTravelling: journeyLog.personsTravelling ?? "",
    travellerStaffIds:
      (journeyLog as any).travellers?.map((t: any) => t.staffId) ?? [],
    driverName: journeyLog.driverName ?? "",
    driverAllowanceDetails: (journeyLog as any).driverAllowanceDetails ?? "",
    purpose: journeyLog.purpose ?? "",
    remarks: journeyLog.remarks ?? "",
    approvalStatus: journeyLog.approvalStatus,
    rejectedReason: journeyLog.rejectedReason ?? "",
    approvedById: journeyLog.approvedById ?? "",
    photos: (journeyLog as any).photos?.map((p: any) => p.path) ?? [],
  };
}

export function JourneyLogForm({
  journeyLog,
  vehicles,
  staff,
  cities = [],
  mode,
  onClose,
}: JourneyLogFormProps) {
  const router = useRouter();
  const isEdit = mode === "edit";

  const [form, setForm] = useState(() => getInitialForm(journeyLog, cities));
  const [newPhoto, setNewPhoto] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();
  const [projectNames, setProjectNames] = useState<string[]>([]);

  useEffect(() => {
    getProjectNameSuggestions().then((res) => {
      if (res.success) setProjectNames(res.data ?? []);
    });
  }, []);

  const computedTotalKm = useMemo(() => {
    const start = Number(form.startKm);
    const end = Number(form.endKm);
    if (Number.isFinite(start) && Number.isFinite(end)) {
      return (end - start).toFixed(2);
    }
    return "";
  }, [form.startKm, form.endKm]);

  function updateField<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function removePhoto(index: number) {
    setForm((prev) => ({
      ...prev,
      photos: prev.photos.filter((_: string, i: number) => i !== index),
    }));
  }

  function addStop() {
    setForm((prev) => ({ ...prev, stops: [...prev.stops, ""] }));
  }

  function updateStop(index: number, value: string) {
    setForm((prev) => ({
      ...prev,
      stops: prev.stops.map((s, i) => (i === index ? value : s)),
    }));
  }

  function removeStop(index: number) {
    setForm((prev) => ({
      ...prev,
      stops: prev.stops.filter((_, i) => i !== index),
    }));
  }

  function addFuelFill() {
    setForm((prev) => ({
      ...prev,
      fuelFills: [
        ...prev.fuelFills,
        { expense: "", litres: "", rate: "", billPath: "", odometerPhotoPath: "" },
      ],
    }));
  }

  function updateFuelFill<K extends keyof FuelFillForm>(
    index: number,
    key: K,
    value: FuelFillForm[K]
  ) {
    setForm((prev) => ({
      ...prev,
      fuelFills: prev.fuelFills.map((f, i) =>
        i === index ? { ...f, [key]: value } : f
      ),
    }));
  }

  function removeFuelFill(index: number) {
    setForm((prev) => ({
      ...prev,
      fuelFills: prev.fuelFills.filter((_, i) => i !== index),
    }));
  }

  function buildPayload() {
    const base = {
      vehicleId: form.vehicleId,
      journeyDate: form.journeyDate || undefined,
      timeIn: emptyToNull(form.timeIn),
      timeOut: emptyToNull(form.timeOut),
      fromLocation: emptyToNull(form.fromLocation.replace(/^__other__/, "")) ?? "",
      toLocation: emptyToNull(form.toLocation.replace(/^__other__/, "")) ?? "",
      stops: form.stops
        .map((s) => ({ location: s.replace(/^__other__/, "").trim() }))
        .filter((s) => s.location !== ""),
      startKm: form.startKm || null,
      endKm: form.endKm || null,
      totalKm: computedTotalKm || null,
      startKmPhotoPath: emptyToNull(form.startKmPhotoPath),
      endKmPhotoPath: emptyToNull(form.endKmPhotoPath),
      fuelFills: form.fuelFills
        .map((f) => ({
          expense: f.expense || null,
          litres: f.litres || null,
          rate: f.rate || null,
          billPath: emptyToNull(f.billPath),
          odometerPhotoPath: emptyToNull(f.odometerPhotoPath),
        }))
        .filter(
          (f) =>
            f.expense != null ||
            f.litres != null ||
            f.rate != null ||
            f.billPath != null ||
            f.odometerPhotoPath != null
        ),
      serviceParticulars: emptyToNull(form.serviceParticulars),
      serviceExpense: form.serviceExpense || null,
      serviceBillPath: emptyToNull(form.serviceBillPath),
      serviceOdometerPhotoPath: emptyToNull(form.serviceOdometerPhotoPath),
      maintenanceParticulars: emptyToNull(form.maintenanceParticulars),
      maintenanceExpense: form.maintenanceExpense || null,
      maintenanceBillPath: emptyToNull(form.maintenanceBillPath),
      maintenanceOdometerPhotoPath: emptyToNull(form.maintenanceOdometerPhotoPath),
      taxParticulars: emptyToNull(form.taxParticulars),
      taxExpense: form.taxExpense || null,
      taxReceiptPath: emptyToNull(form.taxReceiptPath),
      fastagBalance: form.fastagBalance || null,
      personsTravelling: emptyToNull(form.personsTravelling),
      travellerStaffIds: form.travellerStaffIds,
      driverName: emptyToNull(form.driverName),
      driverAllowanceDetails: emptyToNull(form.driverAllowanceDetails),
      purpose: emptyToNull(form.purpose),
      remarks: emptyToNull(form.remarks),
      approvalStatus: form.approvalStatus,
      rejectedReason:
        form.approvalStatus === "REJECTED"
          ? emptyToNull(form.rejectedReason)
          : null,
      approvedById: emptyToNull(form.approvedById),
      photos: form.photos.length > 0 ? form.photos : undefined,
    };

    if (isEdit) {
      return { id: journeyLog!.id, ...base };
    }
    return base;
  }

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      if (!skipDupCheck) {
        const dup = await findJourneyLogDuplicates({
          vehicleId: form.vehicleId,
          journeyDate: form.journeyDate,
          fromLocation: form.fromLocation.replace(/^__other__/, ""),
          toLocation: form.toLocation.replace(/^__other__/, ""),
          excludeId: isEdit ? journeyLog!.id : undefined,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setSubmitting(false);
          return;
        }
      }
      const start = Number(form.startKm);
      const end = Number(form.endKm);
      if (
        form.startKm !== "" &&
        form.endKm !== "" &&
        Number.isFinite(start) &&
        Number.isFinite(end) &&
        end < start
      ) {
        throw new Error("End KM cannot be less than Start KM");
      }
      const payload = buildPayload();
      const result = isEdit
        ? await updateJourneyLog(
            payload as unknown as Parameters<typeof updateJourneyLog>[0]
          )
        : await createJourneyLog(
            payload as unknown as Parameters<typeof createJourneyLog>[0]
          );

      if (!result.success) {
        setError(result.error ?? "Failed to save journey log.");
        toast.error(result.error ?? "Failed to save journey log.");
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

    toast.success(mode === "create" ? "Journey log created successfully" : "Journey log updated successfully");
    router.refresh();
    onClose();
  }

  const title = isEdit ? "Edit journey log" : "New journey log";
  const description = isEdit
    ? "Update journey details, expenses, and approval status."
    : "Record a new journey with route, KM readings, and expenses.";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col overflow-hidden">
          <div className="max-h-[60vh] overflow-y-auto py-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="vehicleId">Vehicle</Label>
                <Select
                  value={form.vehicleId}
                  onValueChange={(v) => updateField("vehicleId", v ?? "")}
                >
                  <SelectTrigger id="vehicleId">
                    <SelectValue placeholder="Select vehicle">
                      {(value: string) => vehicles.find((v) => v.id === value)?.registrationNumber ?? journeyLog?.vehicle?.registrationNumber ?? "Select vehicle"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {form.vehicleId &&
                      !vehicles.some((v) => v.id === form.vehicleId) &&
                      journeyLog?.vehicle && (
                        <SelectItem value={form.vehicleId} disabled>
                          {journeyLog.vehicle.registrationNumber} (preserved)
                        </SelectItem>
                      )}
                    {vehicles.map((vehicle) => (
                      <SelectItem key={vehicle.id} value={vehicle.id}>
                        {vehicle.registrationNumber}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="journeyDate">Journey date</Label>
                <Input
                  id="journeyDate"
                  type="date"
                  value={form.journeyDate}
                  onChange={(e) => updateField("journeyDate", e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="timeIn">Time in</Label>
                <Input
                  id="timeIn"
                  type="time"
                  value={form.timeIn}
                  onChange={(e) => updateField("timeIn", e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="timeOut">Time out</Label>
                <Input
                  id="timeOut"
                  type="time"
                  value={form.timeOut}
                  onChange={(e) => updateField("timeOut", e.target.value)}
                />
              </div>

              {isEdit && (
                <div className="space-y-1.5">
                  <Label htmlFor="approvalStatus">Approval status</Label>
                  <Select
                    value={form.approvalStatus}
                    onValueChange={(v) =>
                      updateField("approvalStatus", v as JourneyApprovalStatus)
                    }
                  >
                    <SelectTrigger id="approvalStatus">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(JourneyApprovalStatus).map((s) => (
                        <SelectItem key={s} value={s}>
                          {s.toLowerCase().replace(/_/g, " ")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="fromLocation">From</Label>
                {cities.length > 0 ? (
                  <Select
                    value={form.fromLocation.startsWith("__other__") ? "__other__" : form.fromLocation}
                    onValueChange={(v) => {
                      if (v === "__other__") {
                        updateField("fromLocation", "__other__");
                      } else {
                        updateField("fromLocation", v ?? "");
                      }
                    }}
                  >
                    <SelectTrigger id="fromLocation">
                      <SelectValue placeholder="Select city" />
                    </SelectTrigger>
                    <SelectContent>
                      {cities.map((c) => (
                        <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                      ))}
                      <SelectItem value="__other__">Other (type manually)</SelectItem>
                    </SelectContent>
                  </Select>
                ) : null}
                {cities.length === 0 || form.fromLocation.startsWith("__other__") ? (
                  <Input
                    id="fromLocationText"
                    value={form.fromLocation.replace(/^__other__/, "")}
                    onChange={(e) => updateField("fromLocation", "__other__" + e.target.value)}
                    placeholder="Start location"
                  />
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="toLocation">To</Label>
                {cities.length > 0 ? (
                  <Select
                    value={form.toLocation.startsWith("__other__") ? "__other__" : form.toLocation}
                    onValueChange={(v) => {
                      if (v === "__other__") {
                        updateField("toLocation", "__other__");
                      } else {
                        updateField("toLocation", v ?? "");
                      }
                    }}
                  >
                    <SelectTrigger id="toLocation">
                      <SelectValue placeholder="Select city" />
                    </SelectTrigger>
                    <SelectContent>
                      {cities.map((c) => (
                        <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                      ))}
                      <SelectItem value="__other__">Other (type manually)</SelectItem>
                    </SelectContent>
                  </Select>
                ) : null}
                {cities.length === 0 || form.toLocation.startsWith("__other__") ? (
                  <Input
                    id="toLocationText"
                    value={form.toLocation.replace(/^__other__/, "")}
                    onChange={(e) => updateField("toLocation", "__other__" + e.target.value)}
                    placeholder="End location"
                  />
                ) : null}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <Label>Intermediate stops</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addStop}
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    <Plus className="h-3 w-3" />
                    Add stop
                  </Button>
                </div>
                {form.stops.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    Optional — add cities the vehicle passed through between From and To.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {form.stops.map((stop, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <span className="w-4 shrink-0 text-xs font-medium text-zinc-400">
                          {index + 1}.
                        </span>
                        <div className="flex-1">
                          {cities.length > 0 && !stop.startsWith("__other__") ? (
                            <Select
                              value={stop}
                              onValueChange={(v) => {
                                if (v === "__other__") {
                                  updateStop(index, "__other__");
                                } else {
                                  updateStop(index, v ?? "");
                                }
                              }}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Select city" />
                              </SelectTrigger>
                              <SelectContent>
                                {cities.map((c) => (
                                  <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                                ))}
                                <SelectItem value="__other__">Other (type manually)</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              value={stop.replace(/^__other__/, "")}
                              onChange={(e) =>
                                updateStop(index, "__other__" + e.target.value)
                              }
                              placeholder={`Stop ${index + 1} location`}
                            />
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeStop(index)}
                          className="h-7 w-7 shrink-0 p-0 text-zinc-400 hover:text-rose-600"
                          title="Remove stop"
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="startKm">Start KM</Label>
                <Input
                  id="startKm"
                  type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                  step="0.01"
                  value={form.startKm}
                  onChange={(e) => updateField("startKm", sanitizeNonNegativeValue(e.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="endKm">End KM</Label>
                <Input
                  id="endKm"
                  type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                  step="0.01"
                  value={form.endKm}
                  onChange={(e) => updateField("endKm", sanitizeNonNegativeValue(e.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="totalKm">Total KM</Label>
                <Input
                  id="totalKm"
                  type="number"
                  step="0.01"
                  value={computedTotalKm}
                  readOnly
                  className="bg-zinc-50"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <FileUploadField
                  id="journey-startKm-photo"
                  label="Start KM odometer photo"
                  value={form.startKmPhotoPath}
                  onChange={(v) => updateField("startKmPhotoPath", v)}
                  accept=".jpg,.jpeg,.png,.pdf"
                  placeholder="Upload odometer photo at start of journey"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <FileUploadField
                  id="journey-endKm-photo"
                  label="End KM odometer photo"
                  value={form.endKmPhotoPath}
                  onChange={(v) => updateField("endKmPhotoPath", v)}
                  accept=".jpg,.jpeg,.png,.pdf"
                  placeholder="Upload odometer photo at end of journey"
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <Label>Fuel fills</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addFuelFill}
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    <Plus className="h-3 w-3" />
                    Add fuel fill
                  </Button>
                </div>
                {form.fuelFills.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    Optional — add a fill each time the vehicle was refuelled.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {form.fuelFills.map((fill, index) => (
                      <div
                        key={index}
                        className="rounded-lg border border-zinc-200 p-3 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-zinc-500">
                            Fill {index + 1}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeFuelFill(index)}
                            className="h-6 w-6 p-0 text-zinc-400 hover:text-rose-600"
                            title="Remove fill"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="space-y-1.5">
                            <Label htmlFor={`fuel-expense-${index}`}>
                              Expense (₹)
                            </Label>
                            <Input
                              id={`fuel-expense-${index}`}
                              type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                              step="0.01"
                              value={fill.expense}
                              onChange={(e) =>
                                updateFuelFill(index, "expense", sanitizeNonNegativeValue(e.target.value))
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`fuel-litres-${index}`}>
                              Litres
                            </Label>
                            <Input
                              id={`fuel-litres-${index}`}
                              type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                              step="0.01"
                              value={fill.litres}
                              onChange={(e) =>
                                updateFuelFill(index, "litres", sanitizeNonNegativeValue(e.target.value))
                              }
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`fuel-rate-${index}`}>
                              Rate (₹ / L)
                            </Label>
                            <Input
                              id={`fuel-rate-${index}`}
                              type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                              step="0.01"
                              value={fill.rate}
                              onChange={(e) =>
                                updateFuelFill(index, "rate", sanitizeNonNegativeValue(e.target.value))
                              }
                            />
                          </div>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <FileUploadField
                            id={`fuel-bill-${index}`}
                            label="Fuel bill"
                            value={fill.billPath}
                            onChange={(v) => updateFuelFill(index, "billPath", v)}
                            accept=".jpg,.jpeg,.png,.pdf"
                            placeholder="Upload petrol / diesel bill"
                          />
                          <FileUploadField
                            id={`fuel-odometer-${index}`}
                            label="Odometer photo"
                            value={fill.odometerPhotoPath}
                            onChange={(v) =>
                              updateFuelFill(index, "odometerPhotoPath", v)
                            }
                            accept=".jpg,.jpeg,.png,.pdf"
                            placeholder="Upload odometer photo at fuel station"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="serviceParticulars">Service particulars</Label>
                <Input
                  id="serviceParticulars"
                  value={form.serviceParticulars}
                  onChange={(e) => updateField("serviceParticulars", e.target.value)}
                  placeholder="Description of service"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="serviceExpense">Service expense (₹)</Label>
                <Input
                  id="serviceExpense"
                  type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                  step="0.01"
                  value={form.serviceExpense}
                  onChange={(e) => updateField("serviceExpense", sanitizeNonNegativeValue(e.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <FileUploadField
                  id="journey-service-bill"
                  label="Service bill"
                  value={form.serviceBillPath}
                  onChange={(v) => updateField("serviceBillPath", v)}
                  accept=".jpg,.jpeg,.png,.pdf"
                  placeholder="Upload service bill"
                />
              </div>

              <div className="space-y-1.5">
                <FileUploadField
                  id="journey-service-odometer"
                  label="Service odometer photo"
                  value={form.serviceOdometerPhotoPath}
                  onChange={(v) => updateField("serviceOdometerPhotoPath", v)}
                  accept=".jpg,.jpeg,.png,.pdf"
                  placeholder="Upload odometer photo at service"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="maintenanceParticulars">Maintenance particulars</Label>
                <Input
                  id="maintenanceParticulars"
                  value={form.maintenanceParticulars}
                  onChange={(e) => updateField("maintenanceParticulars", e.target.value)}
                  placeholder="Description of maintenance"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="maintenanceExpense">Maintenance expense (₹)</Label>
                <Input
                  id="maintenanceExpense"
                  type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                  step="0.01"
                  value={form.maintenanceExpense}
                  onChange={(e) => updateField("maintenanceExpense", sanitizeNonNegativeValue(e.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <FileUploadField
                  id="journey-maintenance-bill"
                  label="Maintenance bill"
                  value={form.maintenanceBillPath}
                  onChange={(v) => updateField("maintenanceBillPath", v)}
                  accept=".jpg,.jpeg,.png,.pdf"
                  placeholder="Upload maintenance bill"
                />
              </div>

              <div className="space-y-1.5">
                <FileUploadField
                  id="journey-maintenance-odometer"
                  label="Maintenance odometer photo"
                  value={form.maintenanceOdometerPhotoPath}
                  onChange={(v) => updateField("maintenanceOdometerPhotoPath", v)}
                  accept=".jpg,.jpeg,.png,.pdf"
                  placeholder="Upload odometer photo at maintenance"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="taxParticulars">Tax / toll particulars</Label>
                <Input
                  id="taxParticulars"
                  value={form.taxParticulars}
                  onChange={(e) => updateField("taxParticulars", e.target.value)}
                  placeholder="e.g. Fastag recharge, Toll tax, Highway tax"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="taxExpense">Tax / toll expense (₹)</Label>
                <Input
                  id="taxExpense"
                  type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                  step="0.01"
                  value={form.taxExpense}
                  onChange={(e) => updateField("taxExpense", sanitizeNonNegativeValue(e.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fastagBalance">Fastag balance (₹)</Label>
                <Input
                  id="fastagBalance"
                  type="number"
                    onKeyDown={blockNegativeKeys}
                    min="0"
                  step="0.01"
                  value={form.fastagBalance}
                  onChange={(e) => updateField("fastagBalance", sanitizeNonNegativeValue(e.target.value))}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <FileUploadField
                  id="journey-tax-receipt"
                  label="Tax / toll receipt"
                  value={form.taxReceiptPath}
                  onChange={(v) => updateField("taxReceiptPath", v)}
                  accept=".jpg,.jpeg,.png,.pdf"
                  placeholder="Upload tax receipt / Fastag statement"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="personsTravellingSelect">Persons travelling (Staff Master)</Label>
                <Select
                  value=""
                  onValueChange={(v) => {
                    const name = staff.find((st) => st.id === v)?.name;
                    if (!name) return;
                    const names = form.personsTravelling
                      .split(",")
                      .map((n) => n.trim())
                      .filter(Boolean);
                    if (!names.includes(name)) {
                      updateField(
                        "personsTravelling",
                        [...names, name].join(", ")
                      );
                    }
                    if (!form.travellerStaffIds.includes(v)) {
                      updateField(
                        "travellerStaffIds",
                        [...form.travellerStaffIds, v] as any
                      );
                    }
                  }}
                >
                  <SelectTrigger id="personsTravellingSelect" className="w-full">
                    <SelectValue placeholder="Add a staff member" />
                  </SelectTrigger>
                  <SelectContent>
                    {staff.map((st) => (
                      <SelectItem key={st.id} value={st.id}>
                        {st.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  id="personsTravelling"
                  value={form.personsTravelling}
                  onChange={(e) => updateField("personsTravelling", e.target.value)}
                  placeholder="Travelling persons (comma separated)"
                />
                {form.travellerStaffIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(form.travellerStaffIds as string[]).map((sid: string) => {
                      const st = staff.find((x) => x.id === sid);
                      return (
                        <span
                          key={sid}
                          className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs"
                        >
                          {st?.name ?? sid}
                          <button
                            type="button"
                            className="text-zinc-500 hover:text-zinc-700"
                            onClick={() =>
                              updateField(
                                "travellerStaffIds",
                                (form.travellerStaffIds as string[]).filter((x: string) => x !== sid) as any
                              )
                            }
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="driverName">Driver name</Label>
                <Input
                  id="driverName"
                  value={form.driverName}
                  onChange={(e) => updateField("driverName", e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="driverAllowanceDetails">Driver allowance details</Label>
                <Input
                  id="driverAllowanceDetails"
                  value={form.driverAllowanceDetails}
                  onChange={(e) => updateField("driverAllowanceDetails", e.target.value)}
                  placeholder="e.g. ₹300 per day"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="purpose">Purpose of travel</Label>
                <Input
                  id="purpose"
                  list="journey-project-names"
                  value={form.purpose}
                  onChange={(e) => updateField("purpose", e.target.value)}
                  placeholder="e.g. Site visit, Client meeting, WIP / New Business"
                />
                <datalist id="journey-project-names">
                  {projectNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="remarks">Remarks (if any)</Label>
                <Input
                  id="remarks"
                  value={form.remarks}
                  onChange={(e) => updateField("remarks", e.target.value)}
                  placeholder="Any additional remarks (if any)"
                />
              </div>

              {form.approvalStatus === "REJECTED" && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="rejectedReason">Rejected reason</Label>
                  <Input
                    id="rejectedReason"
                    value={form.rejectedReason}
                    onChange={(e) => updateField("rejectedReason", e.target.value)}
                    placeholder="Reason for rejection"
                  />
                </div>
              )}

              {isEdit && form.approvalStatus !== "PENDING" && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="approvedById">Approved by (travelling authority)</Label>
                  <Select
                    value={form.approvedById}
                    onValueChange={(v) => updateField("approvedById", v ?? "")}
                  >
                    <SelectTrigger id="approvedById">
                      <SelectValue placeholder="Select approving authority">
                        {(value: string) =>
                          value
                            ? staff.find((s) => s.id === value)?.name ?? "Select approving authority"
                            : "Select approving authority"
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">No approver</SelectItem>
                      {staff.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1.5 sm:col-span-2">
                <FileUploadField
                  id="journey-photo"
                  label="Attach photo / document"
                  value={newPhoto}
                  onChange={(path) => {
                    if (path) {
                      setForm((prev) => ({
                        ...prev,
                        photos: [...prev.photos, path],
                      }));
                      setNewPhoto("");
                    }
                  }}
                  accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                  placeholder="Click browse to attach a photo or document"
                />
                {form.photos.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {form.photos.map((photo: string, index: number) => (
                      <div
                        key={index}
                        className="flex items-center justify-between rounded-md border border-zinc-200 px-3 py-1.5 text-xs"
                      >
                        <span className="truncate">{photo}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() => removePhoto(index)}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, mode === "create" ? "Creating journey log" : "Editing journey log")} askingAi={askingAi} aiResponse={aiResponse} />

          <div className="flex justify-end gap-2 pt-4">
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
              {isEdit ? "Save Changes" : "Create Journey Log"}
            </Button>
          </div>
        </form>
        <DuplicateConfirmDialog
          open={dupMatches !== null}
          matches={dupMatches ?? []}
          entityLabel="journey log"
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
