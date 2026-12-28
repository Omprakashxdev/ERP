"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProgressActivityStatus } from "@prisma/client";
import { BOQ_UNITS, BoqUnit } from "@/lib/schemas/progress-activity";
import {
  addRoomWorkItem,
  updateRoomActivityPlan,
  addActivityCheckItem,
  removeActivityCheckItem,
  toggleActivityCheckItem,
} from "@/lib/actions/progress-room-work";
import { transitionRoomActivityStatus } from "@/lib/actions/progress-activity";
import { CopyChecklistDialog } from "./copy-checklist-dialog";
import { toast } from "sonner";
import { CheckSquare, Square, ChevronDown, ChevronRight, ClipboardList, Copy, ListChecks, Loader2, Pencil, Plus, X, Lock } from "lucide-react";

/* Customer STATUS DASH BOARD legend — solid high-contrast pills. */
export const ACTIVITY_STATUS_STYLES: Record<ProgressActivityStatus, string> = {
  NOT_STARTED: "bg-slate-500 text-white border-slate-500",
  IN_PROGRESS: "bg-amber-600 text-white border-amber-600",
  ON_HOLD: "bg-red-600 text-white border-red-600",
  COMPLETED: "bg-green-600 text-white border-green-600",
};

export const ACTIVITY_STATUS_LABELS: Record<ProgressActivityStatus, string> = {
  NOT_STARTED: "No work",
  IN_PROGRESS: "Ongoing",
  ON_HOLD: "On hold",
  COMPLETED: "Completed",
};

export interface CheckItemData {
  id: string;
  title: string;
  sortOrder: number;
  isChecked: boolean;
  checkedAt: string | null;
  remarks: string | null;
  checkedByName: string | null;
}

export interface ActivityData {
  id: string;
  activityNameSnapshot: string;
  descriptionSnapshot: string | null;
  displayOrder: number;
  status: ProgressActivityStatus;
  /** Optimistic concurrency token for status transitions. */
  revision: number;
  quantity: string | null;
  unit: string | null;
  startDate: string | null;
  endDate: string | null;
  checkItems: CheckItemData[];
  /** Next-day edit lock for the viewing user (see progress-edit-lock). */
  isLockedForUser?: boolean;
  editableUntil?: string | null;
  lockReason?: string | null;
}

function fmtDeadline(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function dateInputValue(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

/* ─────────────────────── QA checkpoint panel ─────────────────────── */

function QaPanel({
  activity,
  canManage,
  onChanged,
}: {
  activity: ActivityData;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [newTitle, setNewTitle] = useState("");
  const [pending, startTransition] = useTransition();
  const [toggling, setToggling] = useState<Set<string>>(new Set());
  const checked = activity.checkItems.filter((c) => c.isChecked).length;
  const canToggle = canManage && !activity.isLockedForUser;

  function toggle(ci: CheckItemData) {
    if (toggling.has(ci.id)) return;
    setToggling((prev) => new Set(prev).add(ci.id));
    startTransition(async () => {
      const res = await toggleActivityCheckItem({
        activityId: activity.id,
        checkItemId: ci.id,
        isChecked: !ci.isChecked,
      });
      setToggling((prev) => {
        const next = new Set(prev);
        next.delete(ci.id);
        return next;
      });
      if (!res.success) {
        toast.error(res.error ?? "Could not update checkpoint.");
        return;
      }
      const act = (res.data as { activity?: { autoCompleted?: boolean; transition?: string; checkedCount?: number; totalCheckItems?: number } })
        ?.activity;
      if (act?.autoCompleted) {
        toast.success(
          `${activity.activityNameSnapshot} marked 100% Completed — all ${act.totalCheckItems} sub-checks done`
        );
      } else if (act?.transition === "AUTO_START") {
        toast.success(`${activity.activityNameSnapshot} is now Ongoing`);
      } else if (act?.transition === "AUTO_REVERT") {
        toast.success(
          `${activity.activityNameSnapshot} reopened — ${act.checkedCount}/${act.totalCheckItems} sub-checks ticked`
        );
      }
      onChanged();
    });
  }

  function addPoint() {
    const title = newTitle.trim();
    if (!title) return;
    startTransition(async () => {
      const res = await addActivityCheckItem({
        activityId: activity.id,
        title,
      });
      if (!res.success) {
        toast.error(res.error ?? "Could not add checkpoint.");
        return;
      }
      setNewTitle("");
      onChanged();
    });
  }

  async function removePoint(id: string) {
    const res = await removeActivityCheckItem(id);
    if (!res.success) {
      toast.error(res.error ?? "Could not remove checkpoint.");
      return;
    }
    onChanged();
  }

  return (
    <div className="border-t border-zinc-100 bg-zinc-50/50 px-4 py-3">
      <ul className="space-y-1.5">
        {activity.checkItems.map((ci) => (
          <li key={ci.id} className="flex items-center gap-2.5 text-sm">
            {canToggle ? (
              <button
                type="button"
                onClick={() => toggle(ci)}
                disabled={pending}
                className="-m-1 shrink-0 rounded p-1 hover:bg-zinc-100 disabled:opacity-50"
                aria-label={`${ci.isChecked ? "Untick" : "Tick"} ${ci.title}`}
              >
                {ci.isChecked ? (
                  <CheckSquare className="h-5 w-5 text-green-600" />
                ) : (
                  <Square className="h-5 w-5 text-zinc-400" />
                )}
              </button>
            ) : ci.isChecked ? (
              <CheckSquare className="h-5 w-5 shrink-0 text-green-600" />
            ) : (
              <Square className="h-5 w-5 shrink-0 text-zinc-300" />
            )}
            <span
              className={
                ci.isChecked
                  ? "text-zinc-500 line-through decoration-zinc-300"
                  : "text-zinc-800"
              }
            >
              {ci.title}
            </span>
            {ci.isChecked && (
              <span className="text-xs text-zinc-500">
                {ci.checkedByName ?? "site"} · {fmtDate(ci.checkedAt)}
                {ci.remarks ? ` · ${ci.remarks}` : ""}
              </span>
            )}
            {canManage && !ci.isChecked && (
              <button
                type="button"
                onClick={() => removePoint(ci.id)}
                className="ml-auto rounded p-1 text-zinc-300 hover:bg-red-50 hover:text-red-600"
                aria-label={`Remove ${ci.title}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
        {activity.checkItems.length === 0 && (
          <li className="text-xs text-zinc-500">
            No checkpoints yet
            {canManage ? " — add the first one below." : "."}
          </li>
        )}
      </ul>
      {canManage && (
        <div className="mt-2.5 flex items-center gap-2">
          <Input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addPoint()}
            placeholder="Add a QA checkpoint…"
            className="h-9 max-w-xs text-sm"
            disabled={pending}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addPoint}
            disabled={pending || !newTitle.trim()}
          >
            {pending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Add
          </Button>
        </div>
      )}
      <p className="mt-2 text-[11px] text-zinc-500">
        {checked}/{activity.checkItems.length} ticked — site engineers tick
        these from the mobile app once the item is Ongoing.
      </p>
    </div>
  );
}

/* ────────────────── Edit plan (qty / unit / dates) ────────────────── */

function EditPlanDialog({
  activity,
  open,
  onClose,
  onSaved,
}: {
  activity: ActivityData;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [quantity, setQuantity] = useState(activity.quantity ?? "");
  const [unit, setUnit] = useState(activity.unit ?? "");
  const [startDate, setStartDate] = useState(dateInputValue(activity.startDate));
  const [endDate, setEndDate] = useState(dateInputValue(activity.endDate));
  const [submitting, setSubmitting] = useState(false);

  async function save() {
    setSubmitting(true);
    const res = await updateRoomActivityPlan({
      activityId: activity.id,
      quantity: quantity === "" ? null : quantity,
      unit: unit === "" ? null : (unit as BoqUnit),
      startDate: startDate === "" ? null : startDate,
      endDate: endDate === "" ? null : endDate,
    });
    setSubmitting(false);
    if (!res.success) {
      toast.error(res.error ?? "Could not save.");
      return;
    }
    toast.success("Work item updated.");
    onClose();
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{activity.activityNameSnapshot}</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Planned quantity, unit and schedule for this room.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="plan-qty" className="text-xs">
              Quantity
            </Label>
            <Input
              id="plan-qty"
              inputMode="decimal"
              placeholder="e.g. 123.45"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Unit</Label>
            <Select value={unit} onValueChange={(v) => setUnit(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder="—" />
              </SelectTrigger>
              <SelectContent>
                {BOQ_UNITS.map((u) => (
                  <SelectItem key={u} value={u}>
                    {u}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plan-start" className="text-xs">
              Start date
            </Label>
            <Input
              id="plan-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plan-end" className="text-xs">
              End date
            </Label>
            <Input
              id="plan-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        </div>
        <p className="text-[11px] text-zinc-500">
          Dates also set themselves automatically when the item is started or
          completed on site — you can correct them here.
        </p>
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={save} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ─────────────────────── Add work item dialog ────────────────────── */

function AddWorkItemDialog({
  roomId,
  open,
  onClose,
  onSaved,
}: {
  roomId: string;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [checkPoints, setCheckPoints] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function save() {
    setSubmitting(true);
    const res = await addRoomWorkItem({
      roomId,
      name,
      quantity: quantity === "" ? null : quantity,
      unit: unit === "" ? null : (unit as BoqUnit),
      checkItems: checkPoints
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setSubmitting(false);
    if (!res.success) {
      toast.error(res.error ?? "Could not add work item.");
      return;
    }
    toast.success(`Added "${name.trim()}".`);
    setName("");
    setQuantity("");
    setUnit("");
    setCheckPoints("");
    onClose();
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add work item</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Appends a new item to this room&apos;s checklist.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="wi-name" className="text-xs">
              Item name
            </Label>
            <Input
              id="wi-name"
              placeholder="e.g. Plaster"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="wi-qty" className="text-xs">
                Quantity
              </Label>
              <Input
                id="wi-qty"
                inputMode="decimal"
                placeholder="optional"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Unit</Label>
              <Select value={unit} onValueChange={(v) => setUnit(v ?? "")}>
                <SelectTrigger>
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  {BOQ_UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wi-checks" className="text-xs">
              QA checkpoints — one per line (optional)
            </Label>
            <textarea
              id="wi-checks"
              rows={3}
              value={checkPoints}
              onChange={(e) => setCheckPoints(e.target.value)}
              placeholder={"Check line levels\nSurface finish\nCuring"}
              className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm shadow-xs focus:border-zinc-400 focus:outline-none"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={save} disabled={submitting || !name.trim()}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Add item
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ─────────────────────────── Main panel ─────────────────────────── */

export function RoomChecklistPanel({
  roomId,
  activities,
  canManage,
}: {
  roomId: string;
  activities: ActivityData[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editTarget, setEditTarget] = useState<ActivityData | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [statusBusy, setStatusBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const refresh = () => router.refresh();

  function changeStatus(a: ActivityData, status: ProgressActivityStatus) {
    if (status === a.status || statusBusy === a.id) return;
    setStatusBusy(a.id);
    startTransition(async () => {
      const res = await transitionRoomActivityStatus({
        roomActivityId: a.id,
        status,
        expectedRevision: a.revision,
        eventId: `web-${crypto.randomUUID()}`,
      });
      setStatusBusy(null);
      if (!res.success) {
        toast.error(res.error ?? "Could not update status.");
        return;
      }
      // Ongoing → the sub-checklist is where the work happens next —
      // open it under the row without another click.
      if (status === "IN_PROGRESS" && a.checkItems.length > 0) {
        setExpanded((prev) => new Set(prev).add(a.id));
      }
      if (status === "COMPLETED") {
        toast.success(`${a.activityNameSnapshot} marked Completed.`);
      } else {
        toast.success(`${a.activityNameSnapshot} → ${ACTIVITY_STATUS_LABELS[status]}`);
      }
      refresh();
    });
  }

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add work item
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCopyOpen(true)}>
            <Copy className="mr-1.5 h-3.5 w-3.5" />
            Copy to other rooms
          </Button>
        </div>
      )}

      <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
        {activities.map((a) => {
          const isOpen = expanded.has(a.id);
          const checked = a.checkItems.filter((c) => c.isChecked).length;
          const pct =
            a.checkItems.length > 0
              ? Math.round((checked / a.checkItems.length) * 100)
              : null;
          const canEditStatus = canManage && !a.isLockedForUser;
          return (
            <li key={a.id} className="bg-white">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <span className="w-6 text-right text-[15px] tabular-nums text-zinc-500">
                  {a.displayOrder + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-zinc-900">
                    {a.activityNameSnapshot}
                  </p>
                  <p className="mt-0.5 text-[13px] text-zinc-500">
                    Started {fmtDate(a.startDate)} · Completed{" "}
                    {fmtDate(a.endDate)}
                  </p>
                  {a.isLockedForUser ? (
                    <p
                      className="mt-1 flex items-center gap-1 text-[13px] font-medium text-zinc-700"
                      title={a.lockReason ?? undefined}
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden />
                      Locked for field staff · contact Project Manager
                    </p>
                  ) : a.editableUntil ? (
                    <p className="mt-1 text-[13px] text-zinc-600">
                      Site Engineer can edit until {fmtDeadline(a.editableUntil)}
                    </p>
                  ) : null}
                </div>
                {a.quantity || a.unit ? (
                  <span className="rounded-md bg-zinc-100 px-2.5 py-1 text-[14px] font-semibold tabular-nums text-zinc-700">
                    {a.quantity ?? "—"} {a.unit ?? ""}
                  </span>
                ) : canManage ? (
                  <span className="text-[13px] text-zinc-300">no qty</span>
                ) : null}
                <Badge
                  variant="outline"
                  className={ACTIVITY_STATUS_STYLES[a.status]}
                >
                  {ACTIVITY_STATUS_LABELS[a.status]}
                </Badge>
                {canEditStatus && (
                  <span className="flex items-center gap-1">
                    {statusBusy === a.id && (
                      <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
                    )}
                    {a.status !== "IN_PROGRESS" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 border-amber-600 px-2.5 text-[13px] font-semibold text-amber-700 hover:bg-amber-50"
                        disabled={statusBusy !== null}
                        onClick={() =>
                          changeStatus(a, "IN_PROGRESS")
                        }
                      >
                        Ongoing
                      </Button>
                    )}
                    {a.status !== "ON_HOLD" &&
                      a.status !== "NOT_STARTED" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-9 border-red-600 px-2.5 text-[13px] font-semibold text-red-700 hover:bg-red-50"
                          disabled={statusBusy !== null}
                          onClick={() =>
                            changeStatus(a, "ON_HOLD")
                          }
                        >
                          On hold
                        </Button>
                      )}
                    {a.status !== "COMPLETED" &&
                      (a.checkItems.length > 0 ? (
                        <span
                          className="max-w-[200px] text-right text-[11px] leading-tight text-zinc-400"
                          title={`Auto-completes at 100% once all ${a.checkItems.length} sub-checks are done`}
                        >
                          Auto-completes at 100% once all{" "}
                          {a.checkItems.length} sub-checks are done
                        </span>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-9 border-green-600 px-2.5 text-[13px] font-semibold text-green-700 hover:bg-green-50"
                          disabled={statusBusy !== null}
                          onClick={() =>
                            changeStatus(a, "COMPLETED")
                          }
                        >
                          Completed
                        </Button>
                      ))}
                    {(a.status === "COMPLETED" ||
                      a.status === "ON_HOLD") && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 px-2.5 text-[13px] text-zinc-500"
                        disabled={statusBusy !== null}
                        onClick={() =>
                          changeStatus(a, "NOT_STARTED")
                        }
                      >
                        No work
                      </Button>
                    )}
                  </span>
                )}
                {canManage && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0"
                    onClick={() => setEditTarget(a)}
                    aria-label={`Edit ${a.activityNameSnapshot}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => toggle(a.id)}
                  className="flex items-center gap-1 rounded-md px-2.5 py-2 text-[14px] font-medium text-zinc-500 hover:bg-zinc-100"
                >
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                  <ListChecks className="h-3.5 w-3.5" />
                  Sub-Checklist ({checked}/{a.checkItems.length})
                  {pct !== null && ` · ${pct}%`}
                </button>
              </div>
              {isOpen && (
                <QaPanel
                  activity={a}
                  canManage={canManage}
                  onChanged={refresh}
                />
              )}
            </li>
          );
        })}
      </ul>

      {activities.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-200 bg-zinc-50/60 py-10 text-center">
          <ClipboardList className="h-10 w-10 text-zinc-300" />
          <p className="mt-3 text-sm font-medium text-zinc-700">
            Checklist assigned but empty.
          </p>
          <p className="mt-1 max-w-sm text-xs text-zinc-500">
            Add the first work item with the button above.
          </p>
        </div>
      )}

      {editTarget && (
        <EditPlanDialog
          activity={editTarget}
          open
          onClose={() => setEditTarget(null)}
          onSaved={refresh}
        />
      )}
      <AddWorkItemDialog
        roomId={roomId}
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSaved={refresh}
      />
      <CopyChecklistDialog
        sourceRoomId={roomId}
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
      />
    </div>
  );
}
