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

import {
  MIN_BOX_SPAN,
  rectBoundsOf,
  boundsToPoints,
  rectHandlePoints,
  resizeRect,
  translatePoints,
  movePolygonVertex,
  edgeMidpoint,
  insertPolygonVertex,
  removePolygonVertex,
} from "../visual-plan-geometry";

const BOX = rectToPoints([0.2, 0.3], [0.6, 0.7]);

describe("rectBoundsOf / boundsToPoints", () => {
  it("round-trips a rect losslessly", () => {
    const b = rectBoundsOf(BOX);
    expect(b).toEqual({ x1: 0.2, y1: 0.3, x2: 0.6, y2: 0.7 });
    expect(boundsToPoints(b)).toEqual(BOX);
  });
});

describe("rectHandlePoints", () => {
  it("yields all 8 handles in the right places", () => {
    const h = rectHandlePoints(rectBoundsOf(BOX));
    expect(h.nw).toEqual([0.2, 0.3]);
    expect(h.se).toEqual([0.6, 0.7]);
    expect(h.n[0]).toBeCloseTo(0.4);
    expect(h.n[1]).toBe(0.3);
    expect(h.e[0]).toBe(0.6);
    expect(h.e[1]).toBeCloseTo(0.5);
  });
});

describe("resizeRect — corner handles", () => {
  it("se corner resizes both axes", () => {
    const b = resizeRect(rectBoundsOf(BOX), "se", [0.8, 0.9]);
    expect(b).toEqual({ x1: 0.2, y1: 0.3, x2: 0.8, y2: 0.9 });
  });
  it("nw corner moves only the top-left", () => {
    const b = resizeRect(rectBoundsOf(BOX), "nw", [0.1, 0.15]);
    expect(b).toEqual({ x1: 0.1, y1: 0.15, x2: 0.6, y2: 0.7 });
  });
  it("never inverts — se dragged past nw clamps to min span", () => {
    const b = resizeRect(rectBoundsOf(BOX), "se", [0.05, 0.1]);
    expect(b.x2).toBeCloseTo(0.2 + MIN_BOX_SPAN);
    expect(b.y2).toBeCloseTo(0.3 + MIN_BOX_SPAN);
  });
  it("clamps to the [0,1] canvas", () => {
    const b = resizeRect(rectBoundsOf(BOX), "se", [1.4, -0.2]);
    expect(b.x2).toBe(1);
    expect(b.y2).toBe(0.3 + MIN_BOX_SPAN);
  });
});

describe("resizeRect — edge handles", () => {
  it("e stretches only width", () => {
    const b = resizeRect(rectBoundsOf(BOX), "e", [0.9, 0.01]);
    expect(b).toEqual({ x1: 0.2, y1: 0.3, x2: 0.9, y2: 0.7 });
  });
  it("w edge clamped at the left canvas edge", () => {
    const b = resizeRect(rectBoundsOf(BOX), "w", [-0.5, 0.5]);
    expect(b.x1).toBe(0);
    expect(b.x2).toBe(0.6);
  });
  it("n edge cannot cross the south edge", () => {
    const b = resizeRect(rectBoundsOf(BOX), "n", [0.4, 0.95]);
    expect(b.y1).toBeCloseTo(0.7 - MIN_BOX_SPAN);
    expect(b.y2).toBe(0.7);
  });
});

describe("translatePoints", () => {
  const SQUARE = [
    [0.1, 0.1],
    [0.4, 0.1],
    [0.4, 0.4],
    [0.1, 0.4],
  ] as [number, number][];
  it("moves a shape freely inside the canvas", () => {
    const out = translatePoints(SQUARE, 0.2, 0.1);
    expect(out[0][0]).toBeCloseTo(0.3);
    expect(out[0][1]).toBeCloseTo(0.2);
    expect(out[2][0]).toBeCloseTo(0.6);
    expect(out[2][1]).toBeCloseTo(0.5);
  });
  it("clamps the whole translation at edges — shape keeps its size", () => {
    const out = translatePoints(SQUARE, 0.9, -0.9);
    expect(out[0][0]).toBe(0.7); // 1 - maxX(0.4)
    expect(out[0][1]).toBe(0);
    expect(out[2][0]).toBe(1);
    expect(out[2][0] - out[0][0]).toBeCloseTo(0.3); // width preserved
  });
  it("returns empty for empty", () => {
    expect(translatePoints([], 1, 1)).toEqual([]);
  });
});

describe("polygon vertex editing", () => {
  const L = [
    [0.1, 0.1],
    [0.5, 0.1],
    [0.5, 0.5],
    [0.3, 0.5],
    [0.3, 0.3],
    [0.1, 0.3],
  ] as [number, number][];
  it("movePolygonVertex drags one corner, clamps to canvas", () => {
    const out = movePolygonVertex(L, 2, [0.9, 1.4]);
    expect(out[2]).toEqual([0.9, 1]);
    expect(out[3]).toEqual([0.3, 0.5]); // others untouched
    expect(out).toHaveLength(6);
  });
  it("edgeMidpoint wraps around the last edge", () => {
    const mid = edgeMidpoint(L, 5);
    expect(mid[0]).toBeCloseTo(0.1);
    expect(mid[1]).toBeCloseTo(0.2);
  });
  it("insertPolygonVertex adds a point on the chosen edge", () => {
    const out = insertPolygonVertex(L, 0, [0.3, 0.1]);
    expect(out).toHaveLength(7);
    expect(out[1]).toEqual([0.3, 0.1]);
    expect(out[2]).toEqual([0.5, 0.1]);
  });
  it("removePolygonVertex deletes a vertex", () => {
    const out = removePolygonVertex(L, 4);
    expect(out).toHaveLength(5);
    expect(out[4]).toEqual([0.1, 0.3]);
  });
  it("removePolygonVertex refuses to go below a triangle", () => {
    const tri = [
      [0, 0],
      [0.5, 0],
      [0.25, 0.5],
    ] as [number, number][];
    expect(removePolygonVertex(tri, 1)).toEqual(tri);
  });
});
