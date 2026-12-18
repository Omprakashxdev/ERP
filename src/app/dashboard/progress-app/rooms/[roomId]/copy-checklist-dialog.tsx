"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  getChecklistCopyTargets,
  copyRoomChecklistToRooms,
  CopyTarget,
} from "@/lib/actions/progress-room-work";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";

/**
 * "Copy Checklist & Quantities to Other Flats" — lists same-name rooms in
 * this site, flags ones that already recorded progress, and only replaces
 * those when the admin explicitly confirms.
 */
export function CopyChecklistDialog({
  sourceRoomId,
  open,
  onClose,
}: {
  sourceRoomId: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [targets, setTargets] = useState<CopyTarget[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [overwrite, setOverwrite] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setSelected(new Set());
    setOverwrite(false);
    getChecklistCopyTargets(sourceRoomId).then((res) => {
      setLoading(false);
      if (res.success && res.data) {
        const list = (res.data as { targets: CopyTarget[] }).targets;
        setTargets(list);
        // Pre-select clean rooms; ones with progress stay unticked.
        setSelected(
          new Set(list.filter((t) => t.startedActivities === 0).map((t) => t.roomId))
        );
      } else {
        toast.error(res.error ?? "Could not load rooms.");
      }
    });
  }, [open, sourceRoomId]);

  const selectedTargets = targets.filter((t) => selected.has(t.roomId));
  const risky = selectedTargets.filter((t) => t.startedActivities > 0);

  function toggle(roomId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(roomId)) next.delete(roomId);
      else next.add(roomId);
      return next;
    });
  }

  async function submit() {
    setSubmitting(true);
    const res = await copyRoomChecklistToRooms({
      sourceRoomId,
      targetRoomIds: [...selected],
      overwrite: overwrite && risky.length > 0,
    });
    setSubmitting(false);
    if (!res.success) {
      toast.error(res.error ?? "Copy failed.");
      return;
    }
    const { copied, skipped } = res.data as {
      copied: number;
      skipped: { roomId: string; reason: string }[];
    };
    toast.success(
      skipped.length
        ? `Copied to ${copied} room${copied === 1 ? "" : "s"} · ${skipped.length} skipped (had progress).`
        : `Copied to ${copied} room${copied === 1 ? "" : "s"}.`
    );
    onClose();
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Copy checklist to other rooms</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Copies this room&apos;s work items, quantities, units and QA
            checkpoints to matching rooms in this site. Their progress starts
            fresh.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading rooms…
          </div>
        ) : targets.length === 0 ? (
          <p className="py-4 text-sm text-zinc-500">
            No other rooms with the same name were found in this site.
          </p>
        ) : (
          <>
            <ul className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-zinc-200 p-2">
              {targets.map((t) => {
                const hasProgress = t.startedActivities > 0;
                return (
                  <li key={t.roomId}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2.5 hover:bg-zinc-50">
                      <input
                        type="checkbox"
                        checked={selected.has(t.roomId)}
                        onChange={() => toggle(t.roomId)}
                        className="h-5 w-5 accent-zinc-900"
                      />
                      <span className="flex-1 text-sm text-zinc-800">
                        Wing {t.wingCode} · Floor {t.floorIdentifier} · Flat{" "}
                        {t.flatNumber}
                        <span className="text-zinc-400"> — {t.roomName}</span>
                      </span>
                      {hasProgress ? (
                        <span className="flex items-center gap-1 text-xs font-medium text-amber-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {t.startedActivities}/{t.totalActivities} started
                        </span>
                      ) : t.hasChecklist ? (
                        <span className="text-xs text-zinc-400">
                          has checklist
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-300">empty</span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>

            {risky.length > 0 && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={overwrite}
                  onChange={(e) => setOverwrite(e.target.checked)}
                  className="mt-0.5 h-5 w-5 accent-amber-700"
                />
                <span className="text-xs text-amber-800">
                  {risky.length} selected room{risky.length === 1 ? "" : "s"}{" "}
                  already {risky.length === 1 ? "has" : "have"} recorded
                  progress. Tick this to replace their checklists anyway —
                  otherwise they will be skipped.
                </span>
              </label>
            )}
          </>
        )}

        <div className="flex justify-end gap-2 border-t pt-4">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={submitting || selected.size === 0}
          >
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Copy to {selected.size} room{selected.size === 1 ? "" : "s"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
