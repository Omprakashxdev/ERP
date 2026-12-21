import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { rollupRooms } from "@/lib/progress-rollup";
import { roomsInScope } from "@/lib/progress-scopes";
import { apiError, apiOk, requireMobileUser, requireSiteScope } from "@/lib/mobile/api";
import { planJson, planSelect } from "@/lib/mobile/visual-plan";
import { z } from "zod";
import { serviceTypeLabel, workTypeLabel } from "@/lib/progress-site-meta";

const paramsSchema = z.object({ siteId: z.string().min(1) });

/** GET /api/mobile/v1/sites/:siteId — site detail + progress + child counts. */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ siteId: string }> }
) {
  const auth = await requireMobileUser(req);
  if (!auth.ok) return auth.res;

  const { siteId } = paramsSchema.parse(await params);
  const scope = await requireSiteScope(auth.user.id, siteId);
  if (!scope.ok) return scope.res;

  const site = await prisma.progressSite.findUnique({
    where: { id: siteId },
    select: {
      id: true,
      siteCode: true,
      siteName: true,
      status: true,
      description: true,
      address: true,
      city: true,
      state: true,
      coverImagePath: true,
      workType: true,
      serviceType: true,
      visualPlan: { select: planSelect },
      _count: { select: { wings: true } },
    },
  });
  if (!site) return apiError(404, "NOT_FOUND", "Site not found.");
  const { visualPlan, ...siteFields } = site;

  const rooms = await roomsInScope({ siteId });
  return apiOk({
    site: {
      ...siteFields,
      wingsCount: site._count.wings,
      workType: site.workType ?? "BLD",
      workTypeLabel: workTypeLabel(site.workType),
      serviceTypeLabel: serviceTypeLabel(site.serviceType),
      coverUrl: site.coverImagePath
        ? `/api/mobile/v1/sites/${site.id}/cover`
        : null,
      visualPlan: planJson(visualPlan),
      _count: undefined,
    },
    permissions: scope.assignment,
    progress: rollupRooms(rooms),
  });
}
