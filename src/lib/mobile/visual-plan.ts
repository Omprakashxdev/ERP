import { parseHotspotGeometry } from "@/lib/progress-plans";

/**
 * Mobile wire shapes for visual plans — additive fields only, so every
 * older client build safely ignores them.
 */

export interface PlanRow {
  id: string;
  name: string;
  level: string;
  contentHash: string;
  width: number;
  height: number;
  mimeType: string;
  isActive: boolean;
  updatedAt: Date;
}

export const planSelect = {
  id: true,
  name: true,
  level: true,
  contentHash: true,
  width: true,
  height: true,
  mimeType: true,
  isActive: true,
  updatedAt: true,
} as const;

/** null when the node has no plan or the plan was deactivated. */
export function planJson(plan: PlanRow | null | undefined) {
  if (!plan || !plan.isActive) return null;
  return {
    id: plan.id,
    name: plan.name,
    level: plan.level,
    contentHash: plan.contentHash,
    width: plan.width,
    height: plan.height,
    mimeType: plan.mimeType,
    contentUrl: `/api/mobile/v1/plans/${plan.id}/content`,
    updatedAt: plan.updatedAt.toISOString(),
  };
}

export interface HotspotRow {
  planId: string;
  shape: string;
  pointsText: string;
  labelX: number;
  labelY: number;
}

export const hotspotSelect = {
  planId: true,
  shape: true,
  pointsText: true,
  labelX: true,
  labelY: true,
} as const;

/**
 * The child's zone is revealed ONLY when it was drawn on the parent's
 * currently assigned plan — zones from a previously assigned plan must
 * never render on a different image.
 */
export function hotspotJson(
  hotspot: HotspotRow | null | undefined,
  parentPlanId: string | null | undefined
) {
  if (!hotspot || !parentPlanId || hotspot.planId !== parentPlanId) {
    return null;
  }
  const g = parseHotspotGeometry(hotspot);
  if (!g) return null;
  return { shape: g.shape, points: g.points, labelAnchor: g.labelAnchor };
}
