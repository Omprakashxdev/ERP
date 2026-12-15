"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Asset, AssetStatus } from "@prisma/client";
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
import {
  createAsset,
  updateAsset,
} from "@/lib/actions/asset";
import { findAssetDuplicates } from "@/lib/actions/duplicates";
import { DuplicateConfirmDialog } from "@/components/duplicate-confirm-dialog";
import type { DuplicateMatch } from "@/lib/duplicate-check";
import { FileUploadField } from "@/components/ui/file-upload-field";
import { AssetImagesField } from "@/components/asset-images";
import type { MasterData } from "@/lib/master-data";
import { blockNegativeKeys, sanitizeNonNegativeValue } from "@/lib/non-negative-input";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ErrorBanner, useErrorHandler } from "@/components/error-handling";

interface AssetFormProps {
  asset?: Asset;
  mode: "create" | "edit";
  masters?: MasterData;
  staff?: { id: string; name: string }[];
  regions?: { id: string; name: string }[];
  onClose: () => void;
}

const nonNegative = sanitizeNonNegativeValue;

function toQuantityString(value: unknown): string {
  if (value == null) return "";
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

function emptyToNull(value: string): string | null {
  return value.trim() || null;
}

function getInitialForm(asset?: Asset) {
  if (!asset) {
    return {
      name: "",
      category: "",
      make: "",
      model: "",
      yearOfPurchase: "",
      quantity: "1.00",
      securityCode: "",
      billWarrantyPath: "",
      watermark: "",
      images: [] as string[],
      assigneeType: "" as "PERSON" | "OFFICE" | "",
      assignee: "",
      assigneeStaffId: "",
      assignedQuantity: "",
      responsiblePerson: "",
      responsiblePersonId: "",
      regionId: "",
      office: "",
      status: AssetStatus.AVAILABLE,
      remarks: "",
    };
  }
  return {
    name: asset.name,
    category: asset.category ?? "",
    make: asset.make ?? "",
    model: asset.model ?? "",
    yearOfPurchase: asset.yearOfPurchase ? String(asset.yearOfPurchase) : "",
    quantity: toQuantityString(asset.quantity),
    securityCode: asset.securityCode ?? "",
    billWarrantyPath: asset.billWarrantyPath ?? "",
    watermark: asset.watermark ?? "",
    images: asset.images ?? [],
    assigneeType: (asset.assigneeType as "PERSON" | "OFFICE") ?? "",
    assignee: asset.assignee ?? "",
    assigneeStaffId: (asset as any).currentHolderId ?? "",
    assignedQuantity: toQuantityString(asset.assignedQuantity),
    responsiblePerson: asset.responsiblePerson ?? "",
    responsiblePersonId: (asset as any).responsiblePersonId ?? "",
    regionId: (asset as any).regionId ?? "",
    office: (asset as any).office ?? "",
    status: asset.status,
    remarks: asset.remarks ?? "",
  };
}

export function AssetForm({
  asset,
  mode,
  masters,
  staff = [],
  regions = [],
  onClose,
}: AssetFormProps) {
  const router = useRouter();
  const isEdit = mode === "edit";

  const [form, setForm] = useState(() => getInitialForm(asset));
  const [submitting, setSubmitting] = useState(false);
  const [dupMatches, setDupMatches] = useState<DuplicateMatch[] | null>(null);
  const { error, setError, askAi, askingAi, aiResponse } = useErrorHandler();

  function updateField<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K]
  ) {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (
        (key === "assignee" || key === "assignedQuantity") &&
        prev.status === AssetStatus.AVAILABLE
      ) {
        if (next.assignee || Number(next.assignedQuantity) > 0) {
          next.status = AssetStatus.ASSIGNED;
        }
      }
      return next;
    });
  }

  function buildPayload() {
    const base = {
      name: form.name,
      category: emptyToNull(form.category),
      make: emptyToNull(form.make),
      model: emptyToNull(form.model),
      yearOfPurchase: form.yearOfPurchase ? Number(form.yearOfPurchase) : null,
      quantity: form.quantity || null,
      securityCode: emptyToNull(form.securityCode),
      billWarrantyPath: emptyToNull(form.billWarrantyPath),
      watermark: emptyToNull(form.watermark),
      images: form.images,
      assigneeType: form.assigneeType || null,
      assignee:
        form.assigneeType === "PERSON" && form.assigneeStaffId
          ? staff.find((st) => st.id === form.assigneeStaffId)?.name ?? form.assignee
          : emptyToNull(form.assignee),
      assigneeStaffId:
        form.assigneeType === "PERSON" ? form.assigneeStaffId || null : null,
      assignedQuantity: form.assignedQuantity || null,
      responsiblePerson: emptyToNull(form.responsiblePerson),
      responsiblePersonId: emptyToNull(form.responsiblePersonId),
      regionId: emptyToNull(form.regionId),
      office: emptyToNull(form.office),
      status: form.status,
      remarks: emptyToNull(form.remarks),
    };

    if (isEdit) {
      return { id: asset!.id, ...base };
    }
    return base;
  }

  async function handleSubmit(e?: React.FormEvent, skipDupCheck = false) {
    e?.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      if (!skipDupCheck) {
        const dup = await findAssetDuplicates({
          name: form.name,
          category: form.category,
          excludeId: isEdit ? asset!.id : undefined,
        });
        if (dup.success && (dup.data?.matches.length ?? 0) > 0) {
          setDupMatches(dup.data!.matches);
          setSubmitting(false);
          return;
        }
      }
      const payload = buildPayload();
      const result = isEdit
        ? await updateAsset(
            payload as unknown as Parameters<typeof updateAsset>[0]
          )
        : await createAsset(
            payload as unknown as Parameters<typeof createAsset>[0]
          );

      if (!result.success) {
        setError(result.error ?? "Failed to save asset.");
        toast.error(result.error ?? "Failed to save asset.");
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

    toast.success(mode === "create" ? "Asset created successfully" : "Asset updated successfully");
    router.refresh();
    onClose();
  }

  const title = isEdit ? "Edit asset" : "New asset";
  const description = isEdit
    ? "Update asset details, assignment, and status."
    : "Register a new asset with item code, category, and warranty details.";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col overflow-hidden">
          <div className="max-h-[60vh] overflow-y-auto py-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="name">Name / Description</Label>
                <Input
                  id="name"
                  value={form.name}
                  onChange={(e) => updateField("name", e.target.value)}
                  placeholder="Asset name or property description"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="category">Category</Label>
                {masters && masters.assetCategories.length > 0 ? (
                  <Select
                    value={form.category}
                    onValueChange={(v) => updateField("category", v ?? "")}
                  >
                    <SelectTrigger id="category">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {masters.assetCategories.map((c) => (
                        <SelectItem key={c.id} value={c.name}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="category"
                    value={form.category}
                    onChange={(e) => updateField("category", e.target.value)}
                    placeholder="e.g. Furniture, Electronics"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="status">Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) =>
                    updateField("status", v as AssetStatus)
                  }
                >
                  <SelectTrigger id="status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(AssetStatus).map((s) => (
                      <SelectItem key={s} value={s}>
                        {s.toLowerCase().replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="make">Make</Label>
                {masters && masters.assetMakes.length > 0 ? (
                  <Select
                    value={form.make}
                    onValueChange={(v) => updateField("make", v ?? "")}
                  >
                    <SelectTrigger id="make">
                      <SelectValue placeholder="Select make" />
                    </SelectTrigger>
                    <SelectContent>
                      {masters.assetMakes.map((m) => (
                        <SelectItem key={m.id} value={m.name}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="make"
                    value={form.make}
                    onChange={(e) => updateField("make", e.target.value)}
                    placeholder="Manufacturer"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="model">Model</Label>
                {masters && masters.assetModels.length > 0 ? (
                  <Select
                    value={form.model}
                    onValueChange={(v) => updateField("model", v ?? "")}
                  >
                    <SelectTrigger id="model">
                      <SelectValue placeholder="Select model" />
                    </SelectTrigger>
                    <SelectContent>
                      {masters.assetModels
                        .filter((m) => !form.make || m.makeId === masters.assetMakes.find((mk) => mk.name === form.make)?.id)
                        .map((m) => (
                          <SelectItem key={m.id} value={m.name}>
                            {m.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="model"
                    value={form.model}
                    onChange={(e) => updateField("model", e.target.value)}
                    placeholder="Model number"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="yearOfPurchase">Year of purchase</Label>
                <Input
                  id="yearOfPurchase"
                  type="number"
                  value={form.yearOfPurchase}
                  onChange={(e) => updateField("yearOfPurchase", e.target.value)}
                  placeholder="e.g. 2023"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="regionId">Region</Label>
                <Select
                  value={form.regionId}
                  onValueChange={(v) => updateField("regionId", v ?? "")}
                >
                  <SelectTrigger id="regionId">
                    <SelectValue placeholder="Select region">
                      {(v: string) =>
                        !v ? "Select region" : regions.find((r) => r.id === v)?.name ?? "Select region"
                      }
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

              <div className="space-y-1.5">
                <Label htmlFor="office">Office / Location</Label>
                <Input
                  id="office"
                  value={form.office}
                  onChange={(e) => updateField("office", e.target.value)}
                  placeholder="e.g. Head Office / Rajkot Branch"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="quantity">Quantity</Label>
                <Input
                  id="quantity"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.quantity}
                  onKeyDown={blockNegativeKeys}
                  onChange={(e) => updateField("quantity", nonNegative(e.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="securityCode">Security code</Label>
                <Input
                  id="securityCode"
                  value={form.securityCode}
                  onChange={(e) => updateField("securityCode", e.target.value)}
                  placeholder="Asset security or serial code"
                />
              </div>

              <div className="space-y-1.5">
                <FileUploadField
                  id="assets"
                  label="Bill / warranty path"
                  value={form.billWarrantyPath}
                  onChange={(v) => updateField("billWarrantyPath", v)}
                  placeholder="Upload scanned bill or warranty copy"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="assigneeType">Assign to</Label>
                <Select
                  value={form.assigneeType}
                  onValueChange={(v) =>
                    updateField("assigneeType", v as "PERSON" | "OFFICE" | "")
                  }
                >
                  <SelectTrigger id="assigneeType">
                    <SelectValue placeholder="Select assignee type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Unassigned</SelectItem>
                    <SelectItem value="PERSON">Person</SelectItem>
                    <SelectItem value="OFFICE">Office</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="assignee">Assignee name</Label>
                {form.assigneeType === "PERSON" && staff.length > 0 ? (
                  <Select
                    value={form.assigneeStaffId}
                    onValueChange={(v) => updateField("assigneeStaffId", v ?? "")}
                  >
                    <SelectTrigger id="assignee">
                      <SelectValue placeholder="Select staff member">
                        {(v: string) =>
                          staff.find((st) => st.id === v)?.name ??
                          "Select staff member"
                        }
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
                ) : (
                  <Input
                    id="assignee"
                    value={form.assignee}
                    onChange={(e) => updateField("assignee", e.target.value)}
                    placeholder={form.assigneeType === "OFFICE" ? "Office name" : "Person or office name"}
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="assignedQuantity">Assigned quantity</Label>
                <Input
                  id="assignedQuantity"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.assignedQuantity}
                  onKeyDown={blockNegativeKeys}
                  onChange={(e) => updateField("assignedQuantity", nonNegative(e.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="responsiblePerson">Responsible person</Label>
                {staff.length > 0 ? (
                  <Select
                    value={form.responsiblePersonId || form.responsiblePerson}
                    onValueChange={(v) => {
                      const picked = staff.find((st) => st.id === v);
                      updateField("responsiblePersonId", picked ? v : "");
                      updateField("responsiblePerson", picked ? picked.name : (v ?? ""));
                    }}
                  >
                    <SelectTrigger id="responsiblePerson">
                      <SelectValue placeholder="Select responsible person">
                        {(v: string) =>
                          !v
                            ? "Select responsible person"
                            : staff.find((st) => st.id === v)?.name ?? v
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">None</SelectItem>
                      {staff.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="responsiblePerson"
                    value={form.responsiblePerson}
                    onChange={(e) => updateField("responsiblePerson", e.target.value)}
                    placeholder="Name of responsible person"
                  />
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="watermark">Watermark</Label>
                <Input
                  id="watermark"
                  value={form.watermark}
                  onChange={(e) => updateField("watermark", e.target.value)}
                  placeholder='e.g. "SAEC Property - IT/Keyboard/7"'
                />
                <p className="text-xs text-zinc-500">
                  Optional: Type text to stamp onto every uploaded image
                  (enter this before selecting images).
                </p>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <AssetImagesField
                  images={form.images}
                  onChange={(imgs) => updateField("images", imgs)}
                  watermark={form.watermark}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="remarks">Remarks</Label>
                <Textarea
                  id="remarks"
                  value={form.remarks}
                  onChange={(e) => updateField("remarks", e.target.value)}
                  placeholder="Additional notes or follow-up remarks…"
                  className="min-h-16"
                />
              </div>
            </div>
          </div>

          <ErrorBanner error={error} onAskAi={(e) => askAi(e, mode === "create" ? "Creating asset" : "Editing asset")} askingAi={askingAi} aiResponse={aiResponse} />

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
              {isEdit ? "Save Changes" : "Create Asset"}
            </Button>
          </div>
        </form>
        <DuplicateConfirmDialog
          open={dupMatches !== null}
          matches={dupMatches ?? []}
          entityLabel="asset"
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
