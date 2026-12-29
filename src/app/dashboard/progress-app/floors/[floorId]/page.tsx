import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import {
  getProgressFloorById,
  getProgressFlats,
} from "@/lib/actions/progress-hierarchy";
import {
  getScopeProgress,
  getChildrenProgress,
} from "@/lib/actions/progress-activity";
import {
  getCloneSiblings,
  getVisualMapperData,
} from "@/lib/actions/progress-visual-plan";
import { serialize } from "@/lib/utils";
import { RollupLike } from "../../progress-bar";
import { FloorWorkspace } from "@/components/progress-workspace/floor-workspace";

export const metadata = {
  title: "Floor — Progress App — SAEC ERP",
};

interface FloorDetailPageProps {
  params: Promise<{ floorId: string }>;
}

export default async function FloorDetailPage({
  params,
}: FloorDetailPageProps) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "progressApp",
      "read",
      session.user.id
    ))
  ) {
    redirect("/dashboard");
  }

  const { floorId } = await params;
  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const [floorResult, flatsResult, progressResult, childProgress, mapperResult, siblingsResult] =
    await Promise.all([
      getProgressFloorById(floorId),
      getProgressFlats(floorId),
      getScopeProgress({ floorId }),
      getChildrenProgress("flat", floorId),
      getVisualMapperData({ parentType: "FLOOR", parentId: floorId }),
      canManage
        ? getCloneSiblings({ level: "FLOOR", sourceId: floorId })
        : Promise.resolve(null),
    ]);

  if (!floorResult.success || !floorResult.data) {
    notFound();
  }

  const floor = floorResult.data as {
    id: string;
    floorIdentifier: string;
    displayName?: string | null;
    wing: {
      id: string;
      code: string;
      name: string;
      site: { id: string; siteCode: string; siteName: string };
    };
  };

  return (
    <div className="mx-auto max-w-7xl">
      <Suspense fallback={null}>
        <FloorWorkspace
          floor={serialize(floor) as never}
          flats={serialize(flatsResult.success ? flatsResult.data ?? [] : []) as never}
          progressMap={serialize(
            childProgress.success ? childProgress.data ?? {} : {}
          ) as never}
          rollup={serialize(progressResult.success ? progressResult.data : null) as RollupLike | null as never}
          mapper={serialize(
            mapperResult.success
              ? {
                  siteId: mapperResult.data!.siteId,
                  plan: mapperResult.data!.plan,
                  availablePlans: mapperResult.data!.availablePlans,
                  children: mapperResult.data!.children,
                }
              : null
          ) as never}
          cloneSiblings={serialize(siblingsResult?.data?.siblings ?? []) as never}
          canManage={canManage}
        />
      </Suspense>
    </div>
  );
}
