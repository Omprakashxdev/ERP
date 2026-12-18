import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { rollupByKey } from "@/lib/progress-rollup";
import { roomsInScope } from "@/lib/progress-scopes";
import {
  apiError,
  apiOk,
  requireMobileUser,
  requireSiteScope,
  siteIdOf,
} from "@/lib/mobile/api";
import { hotspotJson, hotspotSelect, planJson, planSelect } from "@/lib/mobile/visual-plan";
import { z } from "zod";

const paramsSchema = z.object({ wingId: z.string().min(1) });

/** GET /api/mobile/v1/wings/:wingId/floors — floors + per-floor progress. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ wingId: string }> }
) {
  const auth = await requireMobileUser(req);
  if (!auth.ok) return auth.res;

  const { wingId } = paramsSchema.parse(await params);
  const siteId = await siteIdOf("wing", wingId);
  if (!siteId) return apiError(404, "NOT_FOUND", "Wing not found.");
  const scope = await requireSiteScope(auth.user.id, siteId);
  if (!scope.ok) return scope.res;

  const [wing, floors, rooms] = await Promise.all([
    prisma.progressWing.findUnique({
      where: { id: wingId },
      select: { visualPlan: { select: planSelect } },
    }),
    prisma.progressFloor.findMany({
      where: { wingId },
      orderBy: [{ displayOrder: "asc" }, { floorIdentifier: "asc" }],
      select: {
        id: true,
        floorIdentifier: true,
        displayName: true,
        displayOrder: true,
        isActive: true,
        hotspot: { select: hotspotSelect },
        _count: { select: { flats: true } },
      },
    }),
    roomsInScope({ wingId }),
  ]);
  const progressByFloor = rollupByKey(rooms, (r) => r.flat.floorId);
  const planId = wing?.visualPlan?.isActive ? wing.visualPlan.id : null;

  return apiOk({
    visualPlan: planJson(wing?.visualPlan),
    items: floors.map((f) => ({
      id: f.id,
      floorIdentifier: f.floorIdentifier,
      displayName: f.displayName,
      displayOrder: f.displayOrder,
      isActive: f.isActive,
      flatsCount: f._count.flats,
      progress: progressByFloor.get(f.id) ?? null,
      hotspot: hotspotJson(f.hotspot, planId),
    })),
  });
}
