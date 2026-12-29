"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, TriangleAlert } from "lucide-react";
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
import { syncWingFloors } from "@/lib/actions/progress-hierarchy";
import { buildFloorSpec, floorSortKey } from "@/lib/progress-floor-gen";
import { ApartmentTower, TowerFloor } from "../../apartment-tower";
import { EditorDrawer } from "@/components/progress-workspace/ui";

export interface ExistingFloorInfo {
  floorIdentifier: string;
  displayName?: string | null;
  flatsCount: number;
}

/**
 * "Configure Floors" — pick a floor count + optional basement / ground /
 * terrace levels, preview the tower live, then sync. Rendered inside the
 * shared EditorDrawer so the form never expands permanently on the page.
 * Sync only ever adds missing floors; existing floors outside the spec
 * are preserved.
 */
export function ConfigureFloors({
  wingId,
  existing,
  canManage,
  open,
  onClose,
}: {
  wingId: string;
  existing: ExistingFloorInfo[];
  canManage: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();

  // Prefill controls from the floors already on this wing.
  const initial = useMemo(() => {
    let floors = 0;
    let basements = 0;
    let ground = false;
    let terrace = false;
    for (const f of existing) {
      const key = floorSortKey(f.floorIdentifier, f.displayName);
      if (key === Number.MAX_SAFE_INTEGER) terrace = true;
      else if (key < 0) basements = Math.max(basements, -key);
      else if (key === 0) ground = true;
      else if (key < Number.MAX_SAFE_INTEGER - 1)
        floors = Math.max(floors, key);
    }
    return { floors: Math.max(floors, 1), basements, ground, terrace };
  }, [existing]);

  const [floors, setFloors] = useState(initial.floors);
  const [basements, setBasements] = useState(initial.basements);
  const [ground, setGround] = useState(initial.ground || existing.length === 0);
  const [terrace, setTerrace] = useState(initial.terrace);
  const [customCount, setCustomCount] = useState(
    initial.floors > 50 ? String(initial.floors) : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [nextFloorHref, setNextFloorHref] = useState<string | null>(null);

  const effectiveFloors =
    customCount.trim() !== ""
      ? Math.max(0, Math.min(200, Math.floor(Number(customCount) || 0)))
      : floors;

  const spec = useMemo(
    () =>
      buildFloorSpec({
        floors: effectiveFloors,
        basements,
        ground,
        terrace,
      }),
    [effectiveFloors, basements, ground, terrace]
  );

  const previewFloors: TowerFloor[] = spec.map((s) => ({
    key: s.identifier,
    floorIdentifier: s.identifier,
    displayName: s.displayName,
    percent: null,
  }));

  // Existing floors that the spec would NOT include — surfaced as a
  // warning because sync never deletes them.
  const desiredIds = new Set(spec.map((s) => s.identifier.toUpperCase()));
  const preserved = existing.filter(
    (f) => !desiredIds.has(f.floorIdentifier.toUpperCase())
  );
  const preservedWithFlats = preserved.filter((f) => f.flatsCount > 0);

  async function handleSync() {
    setSubmitting(true);
    try {
      const res = await syncWingFloors({
        wingId,
        floors: effectiveFloors,
        basements,
        ground,
        terrace,
      });
      if (!res.success || !res.data) {
        toast.error(res.error ?? "Could not generate floors.");
        return;
      }
      const d = res.data;
      setNextFloorHref(
        d.nextFloorId ? `/dashboard/progress-app/floors/${d.nextFloorId}` : null
      );
      if (d.created === 0 && d.preservedExtra === 0) {
        toast.success("All floors already exist — nothing to add.");
      } else {
        toast.success(
          d.created > 0
            ? `${d.created} floor${d.created === 1 ? "" : "s"} added.`
            : "Floors synced.",
          {
            description:
              d.preservedExtra > 0
                ? `${d.preservedExtra} existing floor${d.preservedExtra === 1 ? "" : "s"} outside this layout kept${d.preservedWithFlats > 0 ? ` (${d.preservedWithFlats} with flats)` : ""}.`
                : undefined,
          }
        );
      }
      router.refresh();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <EditorDrawer
      open={open}
      onClose={onClose}
      title="Configure Floors"
      description="Pick the building layout — floors are created automatically, so no elevation drawing is needed."
      footer={
        <>
          <button
            type="button"
            className="pw-btn"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="pw-btn-primary"
            onClick={handleSync}
            disabled={submitting || spec.length === 0 || !canManage}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Generate Floors
          </button>
        </>
      }
    >
      <div className="pw-field">
        <label>Number of floors</label>
        <Select
          value={customCount.trim() !== "" ? "custom" : String(floors)}
          onValueChange={(v) => {
            if (v === "custom") {
              setCustomCount(String(Math.max(floors, 51)));
            } else {
              setCustomCount("");
              setFloors(Number(v));
            }
          }}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Pick floors" />
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: 50 }, (_, i) => i + 1).map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} {n === 1 ? "floor" : "floors"}
              </SelectItem>
            ))}
            <SelectItem value="custom">More than 50…</SelectItem>
          </SelectContent>
        </Select>
        {customCount.trim() !== "" && (
          <Input
            type="number"
            min={51}
            max={200}
            value={customCount}
            onChange={(e) => setCustomCount(e.target.value)}
            className="mt-2"
            placeholder="Type any number up to 200"
          />
        )}
      </div>

      <div className="pw-field">
        <label>Basements</label>
        <Select
          value={String(basements)}
          onValueChange={(v) => setBasements(Number(v ?? 0))}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">None</SelectItem>
            <SelectItem value="1">1 basement (Floor -1)</SelectItem>
            <SelectItem value="2">2 basements (Floor -2, -1)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="pw-field">
        <label className="flex cursor-pointer items-center gap-2 font-normal">
          <input
            type="checkbox"
            checked={ground}
            onChange={(e) => setGround(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 accent-[#0F766E]"
          />
          Include Ground Floor (Floor 0)
        </label>
        <label className="mt-2 flex cursor-pointer items-center gap-2 font-normal">
          <input
            type="checkbox"
            checked={terrace}
            onChange={(e) => setTerrace(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 accent-[#0F766E]"
          />
          Include Terrace
        </label>
      </div>

      {preserved.length > 0 && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This layout leaves out {preserved.length} existing floor
            {preserved.length === 1 ? "" : "s"} (
            {preserved.map((f) => f.displayName || f.floorIdentifier).join(", ")}
            ). They will <strong>not</strong> be deleted
            {preservedWithFlats.length > 0
              ? ` — ${preservedWithFlats.length} of them already hold flats.`
              : "."}
          </span>
        </p>
      )}

      {!canManage && (
        <p className="text-xs text-zinc-500">
          You need manage permissions to generate floors.
        </p>
      )}

      {nextFloorHref && (
        <div className="motion-safe:animate-in motion-safe:fade-in flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm font-medium text-emerald-900">
          <span>Saved! Next step: upload a Floor Plan and map its flats.</span>
          <Button
            size="sm"
            className="h-9 px-3 font-semibold"
            onClick={() => router.push(nextFloorHref)}
          >
            Map Floor Plan →
          </Button>
        </div>
      )}

      {/* live preview — only ever inside the drawer */}
      <div>
        <ApartmentTower
          floors={previewFloors}
          maxHeight={380}
          minBandHeight={36}
        />
        <p className="mt-2 text-center text-xs text-zinc-500">
          Live preview · {spec.length} level{spec.length === 1 ? "" : "s"}
        </p>
      </div>
    </EditorDrawer>
  );
}
