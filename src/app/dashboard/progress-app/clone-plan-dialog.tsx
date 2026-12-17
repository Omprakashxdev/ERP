"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  cloneVisualLayoutToSiblings,
  type CloneSibling,
} from "@/lib/actions/progress-visual-plan";
import { CheckCircle2, Copy, Loader2 } from "lucide-react";

interface CloneLayoutDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  level: "FLOOR" | "FLAT";
  sourceId: string;
  siblings: CloneSibling[];
  /** Source wing code for the "all in this wing" helper. */
  sourceWingCode?: string;
  /** Last-2-digit suffix of the source flat number (e.g. "01" for 101). */
  sourceSuffix?: string | null;
  sourceFlatType?: string | null;
}

const CHECK_CLS = "h-5 w-5 shrink-0 accent-blue-600";

export function CloneLayoutDialog({
  open,
  onOpenChange,
  level,
  sourceId,
  siblings,
  sourceWingCode,
  sourceSuffix,
  sourceFlatType,
}: CloneLayoutDialogProps) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  const groups = useMemo(() => {
    const m = new Map<string, CloneSibling[]>();
    for (const s of siblings) {
      const arr = m.get(s.group) ?? [];
      arr.push(s);
      m.set(s.group, arr);
    }
    return [...m.entries()];
  }, [siblings]);

  const suffixMatches = useMemo(
    () =>
      sourceSuffix
        ? siblings.filter((s) => s.label.match(/(\d+)\s*$/)?.[1].endsWith(sourceSuffix))
        : [],
    [siblings, sourceSuffix]
  );
  const typeMatches = useMemo(
    () =>
      sourceFlatType
        ? siblings.filter((s) => s.detail === sourceFlatType)
        : [],
    [siblings, sourceFlatType]
  );
  const wingMatches = useMemo(
    () =>
      sourceWingCode
        ? siblings.filter((s) => s.group.startsWith(`Wing ${sourceWingCode}`))
        : [],
    [siblings, sourceWingCode]
  );

  function toggle(id: string) {
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function addAll(list: CloneSibling[]) {
    setPicked((p) => new Set([...p, ...list.map((s) => s.id)]));
  }

  async function run() {
    if (!picked.size) return;
    setBusy(true);
    const res = await cloneVisualLayoutToSiblings({
      level,
      sourceId,
      targetIds: [...picked],
    });
    setBusy(false);
    if (!res.success || !res.data) {
      toast.error(res.error ?? "Copy failed — please try again.");
      return;
    }
    const { updatedCount, matchedHotspots, skippedTargets } = res.data;
    const noun = level === "FLOOR" ? "floors" : "flats";
    const zones = level === "FLOOR" ? "flat" : "room";
    setSummary(
      `Copied layout to ${updatedCount} ${noun} (${matchedHotspots} ${zones} zones mapped)` +
        (skippedTargets.length ? ` · ${skippedTargets.length} skipped` : "")
    );
    router.refresh();
  }

  const helperRow =
    level === "FLOOR" ? (
      <label className="flex items-center gap-2.5 rounded-lg border border-zinc-200 px-3 py-2.5 text-[15px] font-medium text-zinc-800 hover:bg-zinc-50">
        <input
          type="checkbox"
          className={CHECK_CLS}
          checked={wingMatches.length > 0 && wingMatches.every((s) => picked.has(s.id))}
          onChange={(e) =>
            e.target.checked
              ? addAll(wingMatches)
              : setPicked((p) => new Set([...p].filter((id) => !wingMatches.some((s) => s.id === id))))
          }
        />
        Select all floors in this wing ({wingMatches.length})
      </label>
    ) : (
      <div className="grid gap-2 sm:grid-cols-3">
        {sourceSuffix && (
          <label className="flex items-center gap-2.5 rounded-lg border border-zinc-200 px-3 py-2.5 text-[15px] font-medium text-zinc-800 hover:bg-zinc-50">
            <input
              type="checkbox"
              className={CHECK_CLS}
              checked={suffixMatches.length > 0 && suffixMatches.every((s) => picked.has(s.id))}
              onChange={(e) =>
                e.target.checked
                  ? addAll(suffixMatches)
                  : setPicked((p) => new Set([...p].filter((id) => !suffixMatches.some((s) => s.id === id))))
              }
            />
            All *{sourceSuffix} flats ({suffixMatches.length})
          </label>
        )}
        {sourceFlatType && (
          <label className="flex items-center gap-2.5 rounded-lg border border-zinc-200 px-3 py-2.5 text-[15px] font-medium text-zinc-800 hover:bg-zinc-50">
            <input
              type="checkbox"
              className={CHECK_CLS}
              checked={typeMatches.length > 0 && typeMatches.every((s) => picked.has(s.id))}
              onChange={(e) =>
                e.target.checked
                  ? addAll(typeMatches)
                  : setPicked((p) => new Set([...p].filter((id) => !typeMatches.some((s) => s.id === id))))
              }
            />
            Same type: {sourceFlatType} ({typeMatches.length})
          </label>
        )}
        <label className="flex items-center gap-2.5 rounded-lg border border-zinc-200 px-3 py-2.5 text-[15px] font-medium text-zinc-800 hover:bg-zinc-50">
          <input
            type="checkbox"
            className={CHECK_CLS}
            checked={wingMatches.length > 0 && wingMatches.every((s) => picked.has(s.id))}
            onChange={(e) =>
              e.target.checked
                ? addAll(wingMatches)
                : setPicked((p) => new Set([...p].filter((id) => !wingMatches.some((s) => s.id === id))))
            }
          />
          All in this wing ({wingMatches.length})
        </label>
      </div>
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          setSummary(null);
          onOpenChange(v);
        }
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg">
            {level === "FLOOR"
              ? "Copy Layout & Flat Boxes to Other Floors"
              : "Copy Layout & Room Boxes to Similar Flats"}
          </DialogTitle>
          <DialogDescription className="text-[15px]">
            The assigned drawing and its mapped zones will be copied to every
            {level === "FLOOR" ? " floor" : " flat"} you tick. Existing drawings
            on those {level === "FLOOR" ? "floors" : "flats"} will be replaced.
          </DialogDescription>
        </DialogHeader>

        {summary ? (
          <div className="flex items-start gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-4">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            <p className="text-[16px] font-semibold text-emerald-800">{summary}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {helperRow}
            <div className="max-h-72 space-y-4 overflow-y-auto rounded-lg border border-zinc-200 p-3">
              {groups.map(([group, rows]) => (
                <div key={group}>
                  <p className="mb-1.5 text-[13px] font-semibold uppercase tracking-wide text-zinc-500">
                    {group}
                  </p>
                  <div className="space-y-1">
                    {rows.map((s) => (
                      <label
                        key={s.id}
                        className="flex items-center gap-3 rounded-lg px-2.5 py-2.5 text-[15px] font-medium text-zinc-900 hover:bg-zinc-50"
                      >
                        <input
                          type="checkbox"
                          className={CHECK_CLS}
                          checked={picked.has(s.id)}
                          onChange={() => toggle(s.id)}
                        />
                        <span className="flex-1">{s.label}</span>
                        {s.detail && (
                          <span className="text-[13px] text-zinc-500">{s.detail}</span>
                        )}
                        {s.hasPlan && (
                          <Badge
                            variant="outline"
                            className="border-amber-300 bg-amber-50 text-[12px] text-amber-700"
                          >
                            Has existing plan — will be replaced
                          </Badge>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              {!siblings.length && (
                <p className="py-6 text-center text-[15px] text-zinc-500">
                  No other {level === "FLOOR" ? "floors" : "flats"} exist in this
                  site yet.
                </p>
              )}
            </div>
          </div>
        )}

        <DialogFooter>
          {summary ? (
            <Button
              type="button"
              onClick={() => onOpenChange(false)}
              className="h-10 px-5 text-sm"
            >
              Done
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={busy}
                className="h-10 px-4 text-sm"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={run}
                disabled={busy || !picked.size}
                className="h-10 gap-1.5 px-5 text-sm"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                Copy to {picked.size || ""} selected
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
