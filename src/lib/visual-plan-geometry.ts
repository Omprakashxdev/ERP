/**
 * Pure geometry helpers for the web visual-plan mapper.
 * All coordinates are normalized to [0, 1] relative to the rendered
 * image box — identical math works at any zoom/pan level.
 */

export type PlanPoint = [number, number];

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Convert a pointer event into normalized image coordinates using the
 * SVG overlay's rendered rect (post-zoom/post-pan accurate).
 */
export function pointerToNormalized(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): PlanPoint {
  if (rect.width <= 0 || rect.height <= 0) return [0, 0];
  return [
    clamp01((clientX - rect.left) / rect.width),
    clamp01((clientY - rect.top) / rect.height),
  ];
}

/** Normalize any two corners into the canonical 4-point RECT winding. */
export function rectToPoints(a: PlanPoint, b: PlanPoint): PlanPoint[] {
  const x1 = Math.min(a[0], b[0]);
  const y1 = Math.min(a[1], b[1]);
  const x2 = Math.max(a[0], b[0]);
  const y2 = Math.max(a[1], b[1]);
  return [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ];
}

/**
 * Centroid of a polygon (area-weighted); falls back to the vertex
 * average for degenerate/zero-area shapes.
 */
export function polygonCentroid(points: PlanPoint[]): PlanPoint {
  if (points.length === 0) return [0.5, 0.5];
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    const cross = x1 * y2 - x2 * y1;
    area += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    const sx = points.reduce((s, p) => s + p[0], 0) / points.length;
    const sy = points.reduce((s, p) => s + p[1], 0) / points.length;
    return [clamp01(sx), clamp01(sy)];
  }
  return [clamp01(cx / (3 * area)), clamp01(cy / (3 * area))];
}

/** Axis-aligned centroid of a rectangle given by 2 or 4 points. */
export function rectCentroid(points: PlanPoint[]): PlanPoint {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [
    clamp01((Math.min(...xs) + Math.max(...xs)) / 2),
    clamp01((Math.min(...ys) + Math.max(...ys)) / 2),
  ];
}

/**
 * Minimum normalized drag distance to count as a real zone — guards
 * against a trembling click wiping out an existing mapping.
 */
export const MIN_DRAG_SPAN = 0.01;

/** True when the drag between two points covers a meaningful area. */
export function isMeaningfulDrag(a: PlanPoint, b: PlanPoint): boolean {
  return (
    Math.abs(a[0] - b[0]) >= MIN_DRAG_SPAN &&
    Math.abs(a[1] - b[1]) >= MIN_DRAG_SPAN
  );
}

/** Points array → SVG polygon points string for viewBox="0 0 1 1". */
export function pointsToSvg(points: PlanPoint[]): string {
  return points.map(([x, y]) => `${x},${y}`).join(" ");
}

/** Ray-cast point-in-polygon test on normalized coordinates. */
export function pointInPolygon(pt: PlanPoint, polygon: PlanPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (
      yi > pt[1] !== yj > pt[1] &&
      pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/* ──────────── reshape-mode helpers (interactive handle drags) ──────────── */

/** Smallest allowed box side — a reshape can never collapse or invert. */
export const MIN_BOX_SPAN = 0.02;

export interface RectBounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Bounding box of a 4-point rect zone (tolerant of winding/rounding). */
export function rectBoundsOf(points: PlanPoint[]): RectBounds {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    x1: Math.min(...xs),
    y1: Math.min(...ys),
    x2: Math.max(...xs),
    y2: Math.max(...ys),
  };
}

/** Bounds → canonical 4-point RECT points. */
export function boundsToPoints(b: RectBounds): PlanPoint[] {
  return [
    [b.x1, b.y1],
    [b.x2, b.y1],
    [b.x2, b.y2],
    [b.x1, b.y2],
  ];
}

/** The 8 reshape handles of a rectangle, in normalized coords. */
export type RectHandle = "nw" | "ne" | "se" | "sw" | "n" | "e" | "s" | "w";

export function rectHandlePoints(b: RectBounds): Record<RectHandle, PlanPoint> {
  const mx = (b.x1 + b.x2) / 2;
  const my = (b.y1 + b.y2) / 2;
  return {
    nw: [b.x1, b.y1],
    n: [mx, b.y1],
    ne: [b.x2, b.y1],
    e: [b.x2, my],
    se: [b.x2, b.y2],
    s: [mx, b.y2],
    sw: [b.x1, b.y2],
    w: [b.x1, my],
  };
}

/**
 * Drag one handle of a rect to `to`. The dragged edge/corner is clamped
 * so the box keeps at least MIN_BOX_SPAN on both axes and can never
 * leave [0, 1] or invert.
 */
export function resizeRect(
  bounds: RectBounds,
  handle: RectHandle,
  to: PlanPoint
): RectBounds {
  const [px, py] = to;
  const b = { ...bounds };
  if (handle.includes("w")) b.x1 = Math.min(Math.max(px, 0), b.x2 - MIN_BOX_SPAN);
  if (handle.includes("e")) b.x2 = Math.max(Math.min(px, 1), b.x1 + MIN_BOX_SPAN);
  if (handle.includes("n")) b.y1 = Math.min(Math.max(py, 0), b.y2 - MIN_BOX_SPAN);
  if (handle.includes("s")) b.y2 = Math.max(Math.min(py, 1), b.y1 + MIN_BOX_SPAN);
  return b;
}

/**
 * Translate a whole shape by (dx, dy), clamped as ONE rigid motion so
 * every vertex stays inside [0, 1] without deforming the shape.
 */
export function translatePoints(
  points: PlanPoint[],
  dx: number,
  dy: number
): PlanPoint[] {
  if (points.length === 0) return points;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const cdx = Math.min(Math.max(dx, -Math.min(...xs)), 1 - Math.max(...xs));
  const cdy = Math.min(Math.max(dy, -Math.min(...ys)), 1 - Math.max(...ys));
  return points.map(([x, y]) => [x + cdx, y + cdy]);
}

/** Move one polygon vertex to `to` (clamped into [0, 1]). */
export function movePolygonVertex(
  points: PlanPoint[],
  index: number,
  to: PlanPoint
): PlanPoint[] {
  return points.map((p, i) =>
    i === index ? ([clamp01(to[0]), clamp01(to[1])] as PlanPoint) : p
  );
}

/** Midpoint of polygon edge starting at `index` (wraps to vertex 0). */
export function edgeMidpoint(points: PlanPoint[], index: number): PlanPoint {
  const a = points[index];
  const b = points[(index + 1) % points.length];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** Insert a new vertex at `at` on the edge starting at `index`. */
export function insertPolygonVertex(
  points: PlanPoint[],
  index: number,
  at: PlanPoint
): PlanPoint[] {
  const next = [...points];
  next.splice(index + 1, 0, [clamp01(at[0]), clamp01(at[1])]);
  return next;
}

/** Remove a vertex — refuses to go below a triangle. */
export function removePolygonVertex(
  points: PlanPoint[],
  index: number
): PlanPoint[] {
  if (points.length <= 3) return points;
  return points.filter((_, i) => i !== index);
}
