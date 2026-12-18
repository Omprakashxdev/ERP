"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  deleteVisualPlan,
  uploadVisualPlan,
} from "@/lib/actions/progress-visual-plan";
import { withBasePath } from "@/lib/base-path";
import {
  ImagePlus,
  Images,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";

export interface PlanListItem {
  id: string;
  name: string;
  level: "SITE" | "WING" | "FLOOR" | "FLAT";
  width: number;
  height: number;
  fileSize: number;
  contentHash: string;
  contentUrl: string;
  hotspotsCount: number;
  usedBy: { sites: number; wings: number; floors: number; flats: number };
  updatedAt: string;
}

const LEVEL_LABELS: Record<PlanListItem["level"], string> = {
  SITE: "Site Master Plan (for mapping Wings)",
  WING: "Wing / Block Elevation (for mapping Floors)",
  FLOOR: "Floor Plan (for mapping Flats)",
  FLAT: "Flat Layout (for mapping Rooms)",
};

const LEVEL_ORDER: PlanListItem["level"][] = ["SITE", "WING", "FLOOR", "FLAT"];

function usageText(u: PlanListItem["usedBy"]): string {
  const total = u.sites + u.wings + u.floors + u.flats;
  if (!total) return "Not used yet";
  const parts: string[] = [];
  if (u.sites) parts.push(`${u.sites} Site${u.sites > 1 ? "s" : ""}`);
  if (u.wings) parts.push(`${u.wings} Wing${u.wings > 1 ? "s" : ""}`);
  if (u.floors) parts.push(`${u.floors} Floor${u.floors > 1 ? "s" : ""}`);
  if (u.flats) parts.push(`${u.flats} Flat${u.flats > 1 ? "s" : ""}`);
  return `Used on ${parts.join(", ")}`;
}

export function SiteVisualPlans({
  siteId,
  plans,
  canManage,
}: {
  siteId: string;
  plans: PlanListItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<string>("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const shown = useMemo(
    () =>
      (filter ? plans.filter((p) => p.level === filter) : plans).sort(
        (a, b) =>
          LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) ||
          a.name.localeCompare(b.name)
      ),
    [plans, filter]
  );

  async function doDelete(id: string) {
    setDeleting(true);
    const res = await deleteVisualPlan(id);
    setDeleting(false);
    if (!res.success) {
      toast.error(res.error);
      return;
    }
    toast.success("Drawing deleted");
    setConfirmDelete(null);
    router.refresh();
  }

  return (
    <Card className="shadow-sm" id="visual-plans">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-zinc-800">
            <Images className="h-5 w-5 text-blue-600" />
            Visual Plans ({plans.length})
          </CardTitle>
          <Select value={filter} onValueChange={(v) => setFilter(v ?? "")}>
            <SelectTrigger className="h-10 w-72 text-sm">
              <SelectValue placeholder="All drawing levels" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All drawing levels</SelectItem>
              {LEVEL_ORDER.map((l) => (
                <SelectItem key={l} value={l}>
                  {LEVEL_LABELS[l]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {canManage && <UploadPlanForm siteId={siteId} onDone={() => router.refresh()} />}

        {!shown.length ? (
          <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-8 text-center text-[15px] text-zinc-500">
            {plans.length
              ? "No drawings at this level yet."
              : "No drawings uploaded yet — add the site master plan first, then elevations, floor plans and flat layouts."}
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((p) => {
              const used =
                p.usedBy.sites + p.usedBy.wings + p.usedBy.floors + p.usedBy.flats;
              return (
                <div
                  key={p.id}
                  className="overflow-hidden rounded-xl border border-zinc-200 bg-white"
                >
                  { }
                  <img
                    src={withBasePath(`${p.contentUrl}?v=${p.contentHash}`)}
                    alt={p.name}
                    className="h-40 w-full bg-zinc-100 object-contain"
                    loading="lazy"
                  />
                  <div className="space-y-2 px-3.5 py-3">
                    <p className="truncate text-[15px] font-semibold text-zinc-900" title={p.name}>
                      {p.name}
                    </p>
                    <p className="text-[13px] text-zinc-500">
                      {LEVEL_LABELS[p.level].split(" (")[0]} · {p.width}×{p.height}px ·{" "}
                      {(p.fileSize / 1024 / 1024).toFixed(1)} MB
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant="outline"
                        className={
                          used
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                            : "border-zinc-300 bg-zinc-50 text-zinc-500"
                        }
                      >
                        {usageText(p.usedBy)}
                      </Badge>
                      {p.hotspotsCount > 0 && (
                        <span className="text-[12px] font-medium text-blue-700">
                          {p.hotspotsCount} zone{p.hotspotsCount > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    {canManage &&
                      (used === 0 ? (
                        confirmDelete === p.id ? (
                          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2">
                            <span className="flex-1 text-[13px] font-medium text-red-700">
                              Delete this drawing?
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-8 px-3 text-xs"
                              onClick={() => doDelete(p.id)}
                              disabled={deleting}
                            >
                              {deleting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                "Yes, delete"
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 px-3 text-xs"
                              onClick={() => setConfirmDelete(null)}
                            >
                              Keep
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 w-full gap-1.5 text-sm text-red-600 hover:text-red-700"
                            onClick={() => setConfirmDelete(p.id)}
                          >
                            <Trash2 className="h-4 w-4" /> Delete Drawing
                          </Button>
                        )
                      ) : (
                        <p
                          className="rounded-lg bg-zinc-50 px-2.5 py-2 text-center text-[13px] text-zinc-500"
                          title="Unassign this drawing from every node before deleting"
                        >
                          In use — remove its assignments to delete
                        </p>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ───────────────────────── upload form ───────────────────────────── */

function UploadPlanForm({
  siteId,
  onDone,
}: {
  siteId: string;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [level, setLevel] = useState<string>("SITE");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function pick(f: File | null) {
    setError(null);
    setFile(null);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
      setError("Please upload a PNG, JPG, or WebP image — PDFs are not supported.");
      return;
    }
    if (f.size > 15 * 1024 * 1024) {
      setError("This image is larger than 15 MB — please export a smaller copy.");
      return;
    }
    setFile(f);
    setPreview(URL.createObjectURL(f));
    if (!name) setName(f.name.replace(/\.[^.]+$/, ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Please choose a drawing image first.");
      return;
    }
    if (!name.trim()) {
      setError("Please give the drawing a name.");
      return;
    }
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("name", name.trim());
    fd.append("level", level);
    const res = await uploadVisualPlan(siteId, fd);
    setBusy(false);
    if (!res.success) {
      setError(res.error ?? "Upload failed — please try again.");
      return;
    }
    toast.success(`Uploaded "${name.trim()}"`);
    setName("");
    setFile(null);
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
    onDone();
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4"
    >
      <p className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-zinc-800">
        <ImagePlus className="h-5 w-5 text-blue-600" /> Upload New Drawing
      </p>
      <div className="grid gap-4 lg:grid-cols-[2fr_3fr_auto]">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="vp-name" className="text-[14px]">Drawing name</Label>
            <Input
              id="vp-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder='e.g. "Typical Floor Plan"'
              className="h-11 text-[15px]"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[14px]">Drawing level</Label>
            <Select value={level} onValueChange={(v) => setLevel(v ?? "SITE")}>
              <SelectTrigger className="h-11 w-full text-[15px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEVEL_ORDER.map((l) => (
                  <SelectItem key={l} value={l}>
                    {LEVEL_LABELS[l]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-[14px]">Image file (PNG, JPG or WebP — max 15 MB)</Label>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
          <div className="flex items-start gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => inputRef.current?.click()}
              className="h-11 shrink-0 gap-2 text-[15px]"
            >
              <Upload className="h-4 w-4" />
              {file ? "Change image…" : "Choose image…"}
            </Button>
            {preview ? (
               
              <img
                src={preview}
                alt="Preview"
                className="h-24 flex-1 rounded-lg border border-zinc-200 bg-white object-contain"
              />
            ) : (
              <p className="py-3 text-[14px] text-zinc-500">
                {file ? file.name : "No image chosen yet"}
              </p>
            )}
          </div>
          {file && !preview && (
            <p className="text-[13px] text-zinc-500">{file.name}</p>
          )}
        </div>
        <div className="flex items-end">
          <Button
            type="submit"
            disabled={busy || !file}
            className="h-11 gap-2 px-6 text-[15px]"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            Upload Drawing
          </Button>
        </div>
      </div>
      {error && (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[14px] font-medium text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
