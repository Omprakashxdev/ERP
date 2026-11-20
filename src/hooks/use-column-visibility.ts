"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ColumnVisibilityMap,
  GridColumnDef,
  readVisibilityOverrides,
  resolveVisibility,
  toggleOverrides,
  writeVisibilityOverrides,
} from "@/lib/column-visibility";

export interface UseColumnVisibility {
  isVisible: (key: string) => boolean;
  toggleColumn: (key: string) => void;
  showAll: () => void;
  resetDefaults: () => void;
  visibleCount: number;
  hiddenCount: number;
}

/**
 * Per-user, per-grid column visibility persisted to localStorage.
 * Starts from defaults (SSR/first-render safe), then hydrates stored
 * overrides in useEffect to avoid hydration mismatches.
 */
export function useColumnVisibility(
  tableKey: string,
  columns: GridColumnDef[]
): UseColumnVisibility {
  const [overrides, setOverrides] = useState<ColumnVisibilityMap>({});

  useEffect(() => {
    const stored = readVisibilityOverrides(tableKey);
    if (stored) setOverrides(stored);
  }, [tableKey]);

  const visible = useMemo(
    () => resolveVisibility(columns, overrides),
    [columns, overrides]
  );

  const persist = useCallback(
    (next: ColumnVisibilityMap) => {
      setOverrides(next);
      writeVisibilityOverrides(tableKey, next);
    },
    [tableKey]
  );

  const isVisible = useCallback((key: string) => visible[key] ?? true, [visible]);

  const toggleColumn = useCallback(
    (key: string) => persist(toggleOverrides(columns, overrides, key)),
    [columns, overrides, persist]
  );

  const showAll = useCallback(() => {
    const next: ColumnVisibilityMap = {};
    for (const c of columns) if (!c.locked) next[c.key] = true;
    persist(next);
  }, [columns, persist]);

  const resetDefaults = useCallback(() => persist({}), [persist]);

  const visibleCount = columns.filter((c) => visible[c.key]).length;

  return {
    isVisible,
    toggleColumn,
    showAll,
    resetDefaults,
    visibleCount,
    hiddenCount: columns.length - visibleCount,
  };
}
