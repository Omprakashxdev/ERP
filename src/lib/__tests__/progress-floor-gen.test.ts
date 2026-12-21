/**
 * Dynamic Apartment floor generator — spec ordering, identifier
 * conventions, non-destructive sync diffs, and human labels.
 */
import { describe, it, expect } from "vitest";
import {
  buildFloorSpec,
  diffFloorSpec,
  floorSortKey,
  floorDisplayLabel,
  towerBandLabel,
} from "../progress-floor-gen";

describe("buildFloorSpec", () => {
  it("5 floors + ground → 0,1..5 bottom-to-top", () => {
    const spec = buildFloorSpec({
      floors: 5,
      basements: 0,
      ground: true,
      terrace: false,
    });
    expect(spec.map((s) => s.identifier)).toEqual([
      "0", "1", "2", "3", "4", "5",
    ]);
    expect(spec.map((s) => s.displayName)).toEqual([
      "Floor 0", "Floor 1", "Floor 2", "Floor 3", "Floor 4", "Floor 5",
    ]);
  });

  it("14 floors + 2 basements + ground + terrace → full order", () => {
    const spec = buildFloorSpec({
      floors: 14,
      basements: 2,
      ground: true,
      terrace: true,
    });
    expect(spec.map((s) => s.identifier)).toEqual([
      "B2", "B1", "0",
      "1", "2", "3", "4", "5", "6", "7",
      "8", "9", "10", "11", "12", "13", "14",
      "T",
    ]);
    expect(spec[0].displayName).toBe("Floor -2");
    expect(spec[spec.length - 1].displayName).toBe("Terrace");
    // sortKeys strictly increasing bottom→top
    for (let i = 1; i < spec.length; i++) {
      expect(spec[i].sortKey).toBeGreaterThan(spec[i - 1].sortKey);
    }
  });

  it("no ground floor → skips 0", () => {
    const spec = buildFloorSpec({
      floors: 3,
      basements: 1,
      ground: false,
      terrace: false,
    });
    expect(spec.map((s) => s.identifier)).toEqual(["B1", "1", "2", "3"]);
  });
});

describe("diffFloorSpec — non-destructive sync", () => {
  const existing = [
    { floorIdentifier: "0", displayName: null },
    { floorIdentifier: "1", displayName: "Floor 1" },
    { floorIdentifier: "2", displayName: "Floor 2" },
  ];

  it("only adds missing floors; existing keep their rows", () => {
    const spec = buildFloorSpec({
      floors: 5,
      basements: 0,
      ground: true,
      terrace: true,
    });
    const { toCreate, extras } = diffFloorSpec(spec, existing);
    expect(toCreate.map((s) => s.identifier)).toEqual(["3", "4", "5", "T"]);
    expect(extras).toEqual([]);
  });

  it("shrinking the count NEVER returns floors for deletion", () => {
    const spec = buildFloorSpec({
      floors: 1,
      basements: 0,
      ground: true,
      terrace: false,
    });
    const { toCreate, extras } = diffFloorSpec(spec, existing);
    expect(toCreate).toEqual([]);
    // Floor 2 falls outside the spec — preserved, not deleted.
    expect(extras.map((f) => f.floorIdentifier)).toEqual(["2"]);
  });

  it("identifier matching is case-insensitive", () => {
    const spec = buildFloorSpec({
      floors: 0,
      basements: 0,
      ground: false,
      terrace: true,
    });
    const { toCreate, extras } = diffFloorSpec(spec, [
      { floorIdentifier: "t", displayName: "Terrace" },
    ]);
    expect(toCreate).toEqual([]);
    expect(extras).toEqual([]);
  });
});

describe("floorSortKey / labels", () => {
  it("orders basements < ground < uppers < terrace", () => {
    expect(floorSortKey("B2")).toBeLessThan(floorSortKey("B1"));
    expect(floorSortKey("B1")).toBeLessThan(floorSortKey("0"));
    expect(floorSortKey("0")).toBeLessThan(floorSortKey("3"));
    expect(floorSortKey("T")).toBeGreaterThan(floorSortKey("50"));
  });

  it("bare numeric names become 'Floor N'; names kept", () => {
    expect(floorDisplayLabel("0", null)).toBe("Floor 0");
    expect(floorDisplayLabel("7", "7")).toBe("Floor 7");
    expect(floorDisplayLabel("B1", "Floor -1")).toBe("Floor -1");
    expect(floorDisplayLabel("G", "Podium Level")).toBe("Podium Level");
    expect(floorDisplayLabel("T", null)).toBe("Terrace");
  });

  it("tower band pads single digits — 'Floor 04'", () => {
    expect(towerBandLabel("4", null)).toBe("Floor 04");
    expect(towerBandLabel("14", null)).toBe("Floor 14");
    expect(towerBandLabel("B1", null)).toBe("Floor -1");
    expect(towerBandLabel("T", "Terrace")).toBe("Terrace");
  });
});
