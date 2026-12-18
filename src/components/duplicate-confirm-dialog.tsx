"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Loader2 } from "lucide-react";
import type { DuplicateMatch } from "@/lib/duplicate-check";

interface DuplicateConfirmDialogProps {
  open: boolean;
  matches: DuplicateMatch[];
  entityLabel?: string;
  saving?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DuplicateConfirmDialog({
  open,
  matches,
  entityLabel = "entry",
  saving = false,
  onConfirm,
  onCancel,
}: DuplicateConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            Possible duplicate {entityLabel}
          </DialogTitle>
          <DialogDescription>
            {matches.length === 1
              ? `An existing ${entityLabel} looks similar to the one you are saving.`
              : `${matches.length} existing ${entityLabel}s look similar to the one you are saving.`}{" "}
            Save anyway only if this is genuinely a different {entityLabel}.
          </DialogDescription>
        </DialogHeader>

        <ul className="max-h-56 space-y-1.5 overflow-y-auto">
          {matches.map((m) => (
            <li
              key={m.id}
              className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
            >
              {m.summary}
            </li>
          ))}
        </ul>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={saving}
          >
            Go back
          </Button>
          <Button type="button" onClick={onConfirm} disabled={saving}>
            {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            Save anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
