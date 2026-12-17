import { z } from "zod";
import {
  ProgressVisualPlanLevel,
  ProgressHotspotTargetType,
  ProgressHotspotShape,
} from "@prisma/client";
import { cleanedString, cuid } from "./shared";

/* ───────────────── Visual plan metadata (Brick 5) ─────────────────── */

export const visualPlanUploadSchema = z.object({
  siteId: cuid,
  name: cleanedString(200),
  level: z.nativeEnum(ProgressVisualPlanLevel),
});

export type VisualPlanUploadInput = z.infer<typeof visualPlanUploadSchema>;

export const assignVisualPlanSchema = z.object({
  targetType: z.enum(["SITE", "WING", "FLOOR", "FLAT"]),
  targetId: cuid,
  // null unassigns the current plan from the node.
  visualPlanId: cuid.nullable(),
});

export type AssignVisualPlanInput = z.infer<typeof assignVisualPlanSchema>;

/* ─────────────────────────── Hotspot geometry ─────────────────────── */

// Strictly inside [0, 1] — points exactly on the edge are rejected so
// zones never sit flush against the image boundary by accident.
const coord = z
  .number({ error: "Coordinate must be a number" })
  .refine((v) => Number.isFinite(v) && v >= 0 && v <= 1, {
    message: "Coordinates must be normalized to the 0–1 range",
  });

export const planPointSchema = z.tuple([coord, coord]);

const MIN_POLYGON_POINTS = 3;
const MAX_POLYGON_POINTS = 40;

export const hotspotGeometrySchema = z
  .object({
    shape: z.nativeEnum(ProgressHotspotShape),
    // RECT accepts 2 corner points (top-left + bottom-right) or the full
    // 4-corner set; POLYGON takes 3–40 vertices.
    points: z.array(planPointSchema).min(2).max(MAX_POLYGON_POINTS),
    labelAnchor: planPointSchema,
  })
  .superRefine((value, ctx) => {
    if (value.shape === "RECT" && value.points.length !== 2 && value.points.length !== 4) {
      ctx.addIssue({
        code: "custom",
        path: ["points"],
        message: "RECT hotspots need 2 corners or the full 4-point box",
      });
    }
    if (value.shape === "POLYGON" && value.points.length < MIN_POLYGON_POINTS) {
      ctx.addIssue({
        code: "custom",
        path: ["points"],
        message: `POLYGON hotspots need at least ${MIN_POLYGON_POINTS} vertices`,
      });
    }
  })
  .transform((value) => ({
    ...value,
    // Normalize RECT corners into the canonical 4-point winding so the
    // stored geometry is always the same shape the renderer expects.
    points:
      value.shape === "RECT" && value.points.length === 2
        ? rectCorners(value.points[0], value.points[1])
        : value.points,
  }));

function rectCorners(
  a: [number, number],
  b: [number, number]
): [number, number][] {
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

export type HotspotGeometryInput = z.infer<typeof hotspotGeometrySchema>;

export const upsertHotspotSchema = z.object({
  planId: cuid,
  targetType: z.nativeEnum(ProgressHotspotTargetType),
  targetId: cuid,
  geometry: hotspotGeometrySchema,
});

export type UpsertHotspotInput = z.infer<typeof upsertHotspotSchema>;

export const deleteHotspotSchema = z.object({
  targetType: z.nativeEnum(ProgressHotspotTargetType),
  targetId: cuid,
});

export type DeleteHotspotInput = z.infer<typeof deleteHotspotSchema>;

export const cloneVisualLayoutSchema = z.object({
  level: z.enum(["FLOOR", "FLAT"]),
  sourceId: cuid,
  targetIds: z.array(cuid).min(1).max(200),
});

export type CloneVisualLayoutInput = z.infer<typeof cloneVisualLayoutSchema>;

export const planIdSchema = cuid;
export const siteIdSchema = cuid;
