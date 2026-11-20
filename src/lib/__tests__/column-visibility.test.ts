import { describe, it, expect } from "vitest";
import {
  GridColumnDef,
  defaultVisibility,
  resolveVisibility,
  parseStoredVisibility,
  readVisibilityOverrides,
  writeVisibilityOverrides,
  toggleOverrides,
  columnStorageKey,
} from "@/lib/column-visibility";

const COLS: GridColumnDef[] = [
  { key: "id", label: "ID", locked: true },
  { key: "name", label: "Name", locked: true },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "notes", label: "Notes", defaultVisible: false },
  { key: "actions", label: "Actions", locked: true },
];

function mockStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    _map: map,
  };
}

describe("column-visibility core", () => {
  it("computes defaults honoring defaultVisible", () => {
    const d = defaultVisibility(COLS);
    expect(d).toEqual({
      id: true, name: true, email: true, phone: true, notes: false, actions: true,
    });
  });

  it("toggles optional columns on and off", () => {
    let ov: Record<string, boolean> = {};
    ov = toggleOverrides(COLS, ov, "email");
    expect(resolveVisibility(COLS, ov).email).toBe(false);
    ov = toggleOverrides(COLS, ov, "email");
    expect(resolveVisibility(COLS, ov).email).toBe(true);
  });

  it("locked columns can never be hidden by toggle", () => {
    const ov = toggleOverrides(COLS, {}, "actions");
    expect(resolveVisibility(COLS, ov).actions).toBe(true);
    expect(toggleOverrides(COLS, {}, "id")).toEqual({});
  });

  it("locked columns stay visible even with tampered storage", () => {
    const vis = resolveVisibility(COLS, { id: false, actions: false, email: false });
    expect(vis.id).toBe(true);
    expect(vis.actions).toBe(true);
    expect(vis.email).toBe(false);
  });

  it("ignores unknown/stale keys in stored overrides", () => {
    const vis = resolveVisibility(COLS, { removedCol: false, email: false });
    expect(vis.removedCol).toBeUndefined();
    expect(vis.email).toBe(false);
  });

  it("parses stored payloads safely", () => {
    expect(parseStoredVisibility(null)).toBeNull();
    expect(parseStoredVisibility("not json")).toBeNull();
    expect(parseStoredVisibility('["a"]')).toBeNull();
    expect(parseStoredVisibility('{"email":false,"junk":"x"}')).toEqual({ email: false });
  });

  it("round-trips through storage", () => {
    const store = mockStorage();
    writeVisibilityOverrides("tenders", { email: false }, store);
    expect(store._map.get(columnStorageKey("tenders"))).toBe('{"email":false}');
    expect(readVisibilityOverrides("tenders", store)).toEqual({ email: false });
    expect(readVisibilityOverrides("other-grid", store)).toBeNull();
  });

  it("keeps visible/hidden counts accurate", () => {
    const vis = resolveVisibility(COLS, { email: false, phone: false });
    const visibleCount = COLS.filter((c) => vis[c.key]).length;
    const hiddenCount = COLS.length - visibleCount;
    expect(visibleCount).toBe(3); // id, name, actions
    expect(hiddenCount).toBe(3); // email, phone, notes (default hidden)
  });
});
