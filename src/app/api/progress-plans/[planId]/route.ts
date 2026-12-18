import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { readPlanFile } from "@/lib/progress-plans";

const paramsSchema = z.object({ planId: z.string().min(1) });

/**
 * GET /api/progress-plans/:planId — ERP session-authenticated visual
 * plan bytes for the admin mapper. storageKey is server-generated and
 * realpath-contained; contentHash is a strong ETag.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ planId: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const role = (session.user as { role?: string }).role ?? "STAFF";
  if (!(await hasPermissionWithOverrides(role as never, "progressApp", "read"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { planId } = paramsSchema.parse(await params);
  const plan = await prisma.progressVisualPlan.findUnique({
    where: { id: planId },
    select: { storageKey: true, contentHash: true, mimeType: true, isActive: true },
  });
  if (!plan?.isActive) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const etag = `"${plan.contentHash}"`;
  if (req.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag } });
  }

  const bytes = await readPlanFile(plan.storageKey);
  if (!bytes) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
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
