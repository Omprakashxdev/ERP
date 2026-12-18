"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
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
import { BOQ_UNITS, BoqUnit } from "@/lib/schemas/progress-activity";
import { createInlineRoomChecklist } from "@/lib/actions/progress-room-work";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronRight,
  ListChecks,
  Loader2,
  Plus,
  X,
} from "lucide-react";

const QUICK_ITEMS = [
  "Plaster",
  "Flooring",
  "Paint",
  "Door",
  "Window",
  "Electric",
  "Masonry",
] as const;

interface DraftItem {
  name: string;
  quantity: string;
  unit: string;
  checkItems: string[];
  expanded: boolean;
}

const blankItem = (): DraftItem => ({
  name: "",
  quantity: "",
  unit: "",
  checkItems: [],
  expanded: false,
});

/** Self-contained trigger button + dialog for the room empty state. */
export function CreateChecklistButton({ roomId }: { roomId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        Create checklist here
      </Button>
      <InlineChecklistBuilder
        roomId={roomId}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/**
 * "+ Create Checklist Here" — builds the room's whole checklist without
 * leaving the room page: quick standard items or custom names, BOQ fields,
 * per-item QA checkpoints, optional save-as-template.
 */
export function InlineChecklistBuilder({
  roomId,
  open,
  onClose,
}: {
  roomId: string;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [items, setItems] = useState<DraftItem[]>([]);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function reset() {
    setItems([]);
    setSaveAsTemplate(false);
    setTemplateName("");
  }

  function updateItem(idx: number, patch: Partial<DraftItem>) {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, ...patch } : it))
    );
  }

  function quickAdd(name: string) {
    setItems((prev) =>
      prev.some((it) => it.name === name)
        ? prev
        : [...prev, { ...blankItem(), name }]
    );
  }

  async function save() {
    const valid = items.filter((it) => it.name.trim());
    setSubmitting(true);
    const res = await createInlineRoomChecklist({
      roomId,
      items: valid.map((it) => ({
        name: it.name.trim(),
        quantity: it.quantity === "" ? null : it.quantity,
        unit: it.unit === "" ? null : (it.unit as BoqUnit),
        checkItems: it.checkItems.filter((c) => c.trim()),
      })),
      saveAsTemplate,
      templateName: templateName.trim() || null,
    });
    setSubmitting(false);
    if (!res.success) {
      toast.error(res.error ?? "Could not create checklist.");
      return;
    }
    toast.success(`Checklist created — ${valid.length} work items.`);
    reset();
    onClose();
    router.refresh();
  }

  const validCount = items.filter((it) => it.name.trim()).length;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create checklist here</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Add this room&apos;s work items with quantities and QA
            checkpoints — no need to set up a template first.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          <div>
            <p className="mb-1.5 text-xs font-medium text-zinc-500">
              Quick add standard items
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ITEMS.map((name) => {
                const added = items.some((it) => it.name === name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => quickAdd(name)}
                    disabled={added}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      added
                        ? "border-zinc-200 bg-zinc-100 text-zinc-400"
                        : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-900 hover:text-zinc-900"
                    }`}
                  >
                    {added ? "✓ " : "+ "}
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          <ul className="space-y-2">
            {items.map((item, idx) => (
              <li
                key={idx}
                className="rounded-lg border border-zinc-200 bg-zinc-50/40 p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={item.name}
                    onChange={(e) =>
                      updateItem(idx, { name: e.target.value })
                    }
                    placeholder="Item name (e.g. Plaster)"
                    className="h-9 min-w-40 flex-1 bg-white text-sm"
                  />
                  <Input
                    value={item.quantity}
                    onChange={(e) =>
                      updateItem(idx, { quantity: e.target.value })
                    }
                    inputMode="decimal"
                    placeholder="Qty"
                    className="h-9 w-24 bg-white text-sm"
                  />
                  <Select
                    value={item.unit}
                    onValueChange={(v) => updateItem(idx, { unit: v ?? "" })}
                  >
                    <SelectTrigger className="h-9 w-24 bg-white">
                      <SelectValue placeholder="Unit" />
                    </SelectTrigger>
                    <SelectContent>
                      {BOQ_UNITS.map((u) => (
                        <SelectItem key={u} value={u}>
                          {u}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <button
                    type="button"
                    onClick={() =>
                      updateItem(idx, { expanded: !item.expanded })
                    }
                    className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-100"
                  >
                    {item.expanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                    <ListChecks className="h-3.5 w-3.5" />
                    QA ({item.checkItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded p-1.5 text-zinc-300 hover:bg-red-50 hover:text-red-600"
                    aria-label={`Remove ${item.name || "item"}`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {item.expanded && (
                  <div className="mt-2.5 space-y-1.5 border-t border-zinc-200 pt-2.5 pl-2">
                    {item.checkItems.map((ci, ciIdx) => (
                      <div key={ciIdx} className="flex items-center gap-2">
                        <Input
                          value={ci}
                          onChange={(e) =>
                            updateItem(idx, {
                              checkItems: item.checkItems.map((c, i) =>
                                i === ciIdx ? e.target.value : c
                              ),
                            })
                          }
                          placeholder="e.g. Check line levels"
                          className="h-8 flex-1 bg-white text-sm"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateItem(idx, {
                              checkItems: item.checkItems.filter(
                                (_, i) => i !== ciIdx
                              ),
                            })
                          }
                          className="rounded p-1 text-zinc-300 hover:text-red-600"
                          aria-label="Remove checkpoint"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() =>
                        updateItem(idx, {
                          checkItems: [...item.checkItems, ""],
                        })
                      }
                    >
                      <Plus className="mr-1 h-3 w-3" />
                      Add checkpoint
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setItems((prev) => [...prev, blankItem()])}
          >
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add item
          </Button>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-zinc-200 bg-zinc-50/60 px-3 py-2.5">
            <input
              type="checkbox"
              checked={saveAsTemplate}
              onChange={(e) => setSaveAsTemplate(e.target.checked)}
              className="mt-0.5 h-5 w-5 accent-zinc-900"
            />
            <span className="flex-1 text-xs text-zinc-600">
              <span className="font-medium text-zinc-800">
                Also save as a reusable checklist template
              </span>
              {" "}— use it on other rooms later.
              {saveAsTemplate && (
                <Input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="Template name (optional)"
                  className="mt-2 h-8 bg-white text-sm"
                />
              )}
            </span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 border-t pt-4">
          <Label className="text-xs font-normal text-zinc-400">
            {validCount} work item{validCount === 1 ? "" : "s"} ready
          </Label>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                reset();
                onClose();
              }}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button onClick={save} disabled={submitting || validCount === 0}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create checklist
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
