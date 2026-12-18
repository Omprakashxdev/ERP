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
