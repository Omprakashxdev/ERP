"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { GridColumnDef } from "@/lib/column-visibility";
import { UseColumnVisibility } from "@/hooks/use-column-visibility";
import { Columns3, Lock } from "lucide-react";

interface ColumnVisibilityMenuProps {
  columns: GridColumnDef[];
  visibility: UseColumnVisibility;
}

/**
 * "Columns" toolbar control — a dropdown of checkboxes to show/hide
 * optional grid columns. Locked columns render checked + disabled with
 * a Required marker. Closes on outside click or Escape.
 */
export function ColumnVisibilityMenu({ columns, visibility }: ColumnVisibilityMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        title="Customize visible columns"
        className="gap-1.5"
      >
        <Columns3 className="h-3.5 w-3.5" />
        Columns
        {visibility.hiddenCount > 0 && (
          <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
            {visibility.visibleCount}/{columns.length}
          </span>
        )}
      </Button>

      {open && (
        <div className="absolute right-0 z-50 mt-1 w-60 rounded-lg border border-zinc-200 bg-white p-2 shadow-lg">
          <p className="px-1.5 pb-1.5 text-xs font-medium text-zinc-500">
            Customize columns
          </p>
          <div className="max-h-72 space-y-0.5 overflow-y-auto">
            {columns.map((col) => {
              const checked = visibility.isVisible(col.key);
              return (
                <label
                  key={col.key}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-zinc-50 ${
                    col.locked ? "cursor-not-allowed opacity-70" : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-zinc-800"
                    checked={checked}
                    disabled={col.locked}
                    onChange={() => visibility.toggleColumn(col.key)}
                  />
                  <span className="flex-1 truncate">{col.label}</span>
                  {col.locked && (
                    <span className="flex items-center gap-0.5 text-[10px] text-zinc-400">
                      <Lock className="h-3 w-3" />
                      Required
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-between gap-2 border-t border-zinc-100 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={visibility.showAll}
            >
              Show all
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={visibility.resetDefaults}
            >
              Reset
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
