import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import {
  getProgressFlatById,
  getProgressRooms,
} from "@/lib/actions/progress-hierarchy";
import {
  getScopeProgress,
  getChildrenProgress,
} from "@/lib/actions/progress-activity";
import { getProgressPhotos } from "@/lib/actions/progress-photos";
import {
  getCloneSiblings,
  getVisualMapperData,
} from "@/lib/actions/progress-visual-plan";
import { serialize } from "@/lib/utils";
import { RollupLike } from "../../progress-bar";
import { FlatWorkspace } from "@/components/progress-workspace/flat-workspace";

export const metadata = {
  title: "Flat — Progress App — SAEC ERP",
};

interface FlatDetailPageProps {
  params: Promise<{ flatId: string }>;
}

export default async function FlatDetailPage({ params }: FlatDetailPageProps) {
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

  const { flatId } = await params;
  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const [flatResult, roomsResult, progressResult, childProgress, photosResult, mapperResult, siblingsResult] =
    await Promise.all([
      getProgressFlatById(flatId),
      getProgressRooms(flatId),
      getScopeProgress({ flatId }),
      getChildrenProgress("room", flatId),
      getProgressPhotos({ flatId }),
      getVisualMapperData({ parentType: "FLAT", parentId: flatId }),
      canManage
        ? getCloneSiblings({ level: "FLAT", sourceId: flatId })
        : Promise.resolve(null),
    ]);

  if (!flatResult.success || !flatResult.data) {
    notFound();
  }

  const flat = flatResult.data as {
    id: string;
    flatNumber: string;
    flatType?: string | null;
    displayOrder: number;
    isActive: boolean;
    floor: {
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
  };

  return (
    <div className="mx-auto max-w-7xl">
      <Suspense fallback={null}>
        <FlatWorkspace
          flat={serialize(flat) as never}
          rooms={serialize(roomsResult.success ? roomsResult.data ?? [] : []) as never}
          progressMap={serialize(
            childProgress.success ? childProgress.data ?? {} : {}
          ) as never}
          rollup={serialize(progressResult.success ? progressResult.data : null) as RollupLike | null as never}
          photos={serialize(photosResult.success ? photosResult.data ?? [] : []) as never}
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
          cloneSourceSuffix={siblingsResult?.data?.sourceSuffix ?? null}
          cloneSourceFlatType={siblingsResult?.data?.sourceFlatType ?? null}
          canManage={canManage}
        />
      </Suspense>
    </div>
  );
}
