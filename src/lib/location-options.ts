export interface StateOption {
  id: string;
  name: string;
}

export interface CityOption {
  id: string;
  name: string;
  stateId?: string | null;
}

// Master names are compared after trimming, collapsing inner whitespace and
// lower-casing, so "Gujarat ", " gujarat" and "Gujarat" all match.
export function normalizeLocationName(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function findStateByName<S extends StateOption>(
  states: S[],
  name: string | null | undefined
): S | undefined {
  const key = normalizeLocationName(name);
  if (!key) return undefined;
  return states.find((s) => normalizeLocationName(s.name) === key);
}

// Canonical stored value for a state/city option — trimmed display name.
export function locationValue(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

// Cities for the selected state. Cities linked to the state come first; if the
// state has no linked cities yet (masters imported without a state link), the
// unassigned cities are offered instead so the user is never blocked. A saved
// city that is no longer in the list is preserved so edit mode never clears it.
export function getCitiesForState<C extends CityOption>(
  cities: C[],
  states: StateOption[],
  stateName: string | null | undefined,
  preservedCity?: string | null
): { id: string; name: string; preserved?: boolean }[] {
  let options: { id: string; name: string; preserved?: boolean }[];
  if (!normalizeLocationName(stateName) || states.length === 0) {
    options = cities.map((c) => ({ id: c.id, name: locationValue(c.name) }));
  } else {
    const state = findStateByName(states, stateName);
    const linked = state ? cities.filter((c) => c.stateId === state.id) : [];
    const pool = linked.length > 0 ? linked : cities.filter((c) => !c.stateId);
    options = pool.map((c) => ({ id: c.id, name: locationValue(c.name) }));
  }
  options.sort((a, b) => a.name.localeCompare(b.name));

  const keep = preservedCity ? locationValue(preservedCity) : "";
  if (
    keep &&
    !options.some((o) => normalizeLocationName(o.name) === normalizeLocationName(keep))
  ) {
    options.push({ id: `preserved:${keep}`, name: keep, preserved: true });
  }
  return options;
}
