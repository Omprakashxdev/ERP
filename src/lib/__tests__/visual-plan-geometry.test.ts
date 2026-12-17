import { describe, it, expect } from "vitest";
import {
  clamp01,
  pointerToNormalized,
  rectToPoints,
  polygonCentroid,
  rectCentroid,
  isMeaningfulDrag,
  MIN_DRAG_SPAN,
  pointsToSvg,
} from "../visual-plan-geometry";

describe("clamp01", () => {
  it("clamps below/above range and passes valid values", () => {
    expect(clamp01(-0.4)).toBe(0);
    expect(clamp01(0.42)).toBeCloseTo(0.42);
    expect(clamp01(1.7)).toBe(1);
  });
  it("handles non-finite input", () => {
    expect(clamp01(NaN)).toBe(0);
    expect(clamp01(Infinity)).toBe(0);
  });
});

describe("pointerToNormalized", () => {
  const rect = { left: 100, top: 50, width: 800, height: 400 };
  it("maps corners and centre correctly", () => {
    expect(pointerToNormalized(100, 50, rect)).toEqual([0, 0]);
    expect(pointerToNormalized(900, 450, rect)).toEqual([1, 1]);
    const [x, y] = pointerToNormalized(500, 250, rect);
    expect(x).toBeCloseTo(0.5);
    expect(y).toBeCloseTo(0.5);
  });
  it("clamps pointers outside the image box", () => {
    expect(pointerToNormalized(50, 20, rect)).toEqual([0, 0]);
    expect(pointerToNormalized(950, 500, rect)).toEqual([1, 1]);
  });
  it("returns origin for a degenerate rect", () => {
    expect(pointerToNormalized(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual([0, 0]);
  });
  it("stays correct under zoom — rect reflects rendered size", () => {
    const zoomed = { left: -400, top: -200, width: 2400, height: 1200 };
    const [x, y] = pointerToNormalized(800, 400, zoomed);
    expect(x).toBeCloseTo(0.5);
    expect(y).toBeCloseTo(0.5);
  });
});

describe("rectToPoints", () => {
  it("normalizes corners in any drag direction", () => {
    const pts = rectToPoints([0.8, 0.7], [0.2, 0.3]);
    expect(pts).toEqual([
      [0.2, 0.3],
      [0.8, 0.3],
      [0.8, 0.7],
      [0.2, 0.7],
    ]);
  });
  it("keeps normal top-left → bottom-right drags", () => {
    const pts = rectToPoints([0.1, 0.1], [0.5, 0.6]);
    expect(pts[0]).toEqual([0.1, 0.1]);
    expect(pts[2]).toEqual([0.5, 0.6]);
    expect(pts).toHaveLength(4);
  });
});

describe("polygonCentroid", () => {
  it("computes the centroid of a square", () => {
    const c = polygonCentroid([
      [0.2, 0.2],
      [0.6, 0.2],
      [0.6, 0.6],
      [0.2, 0.6],
    ]);
    expect(c[0]).toBeCloseTo(0.4);
    expect(c[1]).toBeCloseTo(0.4);
  });
  it("computes the centroid of a triangle", () => {
    const c = polygonCentroid([
      [0, 0],
      [0.6, 0],
      [0.3, 0.6],
    ]);
    expect(c[0]).toBeCloseTo(0.3, 5);
    expect(c[1]).toBeCloseTo(0.2, 5);
  });
  it("falls back to vertex average for degenerate shapes", () => {
    const c = polygonCentroid([
      [0.2, 0.2],
      [0.4, 0.4],
      [0.6, 0.6],
    ]);
    expect(c[0]).toBeCloseTo(0.4);
    expect(c[1]).toBeCloseTo(0.4);
  });
  it("handles empty input", () => {
    expect(polygonCentroid([])).toEqual([0.5, 0.5]);
  });
});

describe("rectCentroid", () => {
  it("returns the centre of a 4-point rect", () => {
    const c = rectCentroid(
      rectToPoints([0.1, 0.2], [0.5, 0.8])
    );
    expect(c[0]).toBeCloseTo(0.3);
    expect(c[1]).toBeCloseTo(0.5);
  });
});

describe("isMeaningfulDrag", () => {
  it("rejects sub-1% jitter drags", () => {
    expect(
      isMeaningfulDrag([0.5, 0.5], [0.5 + MIN_DRAG_SPAN / 2, 0.5 + MIN_DRAG_SPAN / 2])
    ).toBe(false);
  });
  it("rejects a hairline drag on one axis only", () => {
    expect(isMeaningfulDrag([0.5, 0.5], [0.9, 0.501])).toBe(false);
  });
  it("accepts a real box", () => {
    expect(isMeaningfulDrag([0.2, 0.2], [0.5, 0.5])).toBe(true);
  });
});

describe("pointsToSvg", () => {
  it("serializes to SVG polygon syntax", () => {
    expect(
      pointsToSvg([
        [0.1, 0.2],
        [0.5, 0.6],
      ])
    ).toBe("0.1,0.2 0.5,0.6");
  });
});
