import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import {
  getProgressWingById,
  getProgressFloors,
} from "@/lib/actions/progress-hierarchy";
import {
  getScopeProgress,
  getChildrenProgress,
} from "@/lib/actions/progress-activity";
import { serialize } from "@/lib/utils";
import { RollupLike } from "../../progress-bar";
import { WingWorkspace } from "@/components/progress-workspace/wing-workspace";

export const metadata = {
  title: "Wing — Progress App — SAEC ERP",
};

interface WingDetailPageProps {
  params: Promise<{ wingId: string }>;
}

export default async function WingDetailPage({ params }: WingDetailPageProps) {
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

  const { wingId } = await params;
  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const [wingResult, floorsResult, progressResult, childProgress] =
    await Promise.all([
      getProgressWingById(wingId),
      getProgressFloors(wingId),
      getScopeProgress({ wingId }),
      getChildrenProgress("floor", wingId),
    ]);

  if (!wingResult.success || !wingResult.data) {
    notFound();
  }

  const wing = wingResult.data as {
    id: string;
    code: string;
    name: string;
    description?: string | null;
    displayOrder: number;
    isActive: boolean;
    site: { id: string; siteCode: string; siteName: string };
    _count: { floors: number };
  };

  return (
    <div className="mx-auto max-w-7xl">
      <Suspense fallback={null}>
        <WingWorkspace
          wing={serialize(wing) as never}
          floors={serialize(floorsResult.success ? floorsResult.data ?? [] : []) as never}
          progressMap={serialize(
            childProgress.success ? childProgress.data ?? {} : {}
          ) as never}
          rollup={serialize(progressResult.success ? progressResult.data : null) as RollupLike | null as never}
          canManage={canManage}
        />
      </Suspense>
    </div>
  );
}
