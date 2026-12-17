import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  apiError,
  requireMobileUser,
  requireSiteScope,
} from "@/lib/mobile/api";
import { readPlanFile } from "@/lib/progress-plans";

const paramsSchema = z.object({ planId: z.string().min(1) });

/**
 * GET /api/mobile/v1/plans/:planId/content — bearer-authenticated plan
 * bytes for assigned field staff. 404 (never 403) when the plan is
 * missing, inactive, or the user has no canView assignment on the
 * owning site. ETag = contentHash; If-None-Match short-circuits to 304.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ planId: string }> }
) {
  const auth = await requireMobileUser(req);
  if (!auth.ok) return auth.res;

  const { planId } = paramsSchema.parse(await params);
  const plan = await prisma.progressVisualPlan.findUnique({
    where: { id: planId },
    select: {
      siteId: true,
      storageKey: true,
      contentHash: true,
      mimeType: true,
      isActive: true,
    },
  });
  if (!plan || !plan.isActive) {
    return apiError(404, "NOT_FOUND", "Plan not found.");
  }

  const scope = await requireSiteScope(auth.user.id, plan.siteId);
  if (!scope.ok) return scope.res;

  const etag = `"${plan.contentHash}"`;
  if (req.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag } });
  }

  const bytes = await readPlanFile(plan.storageKey);
  if (!bytes) {
    return apiError(404, "NOT_FOUND", "Plan content is unavailable.");
  }
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": plan.mimeType,
      "Content-Length": String(bytes.length),
      ETag: etag,
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
