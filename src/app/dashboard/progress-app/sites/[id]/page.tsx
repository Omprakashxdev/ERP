import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import {
  getProgressSiteById,
  getProgressAppProjects,
  getSiteSetupLifecycle,
  getSiteSetupCounts,
} from "@/lib/actions/progress-site";
import { getProgressWings } from "@/lib/actions/progress-hierarchy";
import {
  getScopeProgress,
  getChildrenProgress,
} from "@/lib/actions/progress-activity";
import {
  getAssignableUsers,
  getSiteAssignmentHistory,
  getSiteAssignments,
} from "@/lib/actions/progress-assignments";
import { getProgressPhotos } from "@/lib/actions/progress-photos";
import {
  getVisualMapperData,
  listSiteVisualPlans,
} from "@/lib/actions/progress-visual-plan";
import { serialize } from "@/lib/utils";
import { SiteWorkspace } from "@/components/progress-workspace/site-workspace";

export const metadata = {
  title: "Site — Progress App — SAEC ERP",
};

interface SiteDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function SiteDetailPage({ params }: SiteDetailPageProps) {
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

  const { id } = await params;
  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const [
    siteResult,
    setupResult,
    countsResult,
    projectsResult,
    wingsResult,
    progressResult,
    childProgress,
    assignmentsResult,
    historyResult,
    usersResult,
    photosResult,
    plansResult,
    mapperResult,
  ] = await Promise.all([
    getProgressSiteById(id),
    getSiteSetupLifecycle(id),
    getSiteSetupCounts(id),
    canManage ? getProgressAppProjects() : Promise.resolve(null),
    getProgressWings(id),
    getScopeProgress({ siteId: id }),
    getChildrenProgress("wing", id),
    getSiteAssignments(id),
    getSiteAssignmentHistory(id),
    canManage ? getAssignableUsers() : Promise.resolve(null),
    getProgressPhotos({ siteId: id }),
    listSiteVisualPlans(id),
    getVisualMapperData({ parentType: "SITE", parentId: id }),
  ]);

  if (!siteResult.success || !siteResult.data) {
    notFound();
  }

  const projects =
    projectsResult && projectsResult.success ? (projectsResult.data ?? []) : [];

  return (
    <div className="mx-auto max-w-7xl">
      <Suspense fallback={null}>
        <SiteWorkspace
          site={serialize(siteResult.data) as never}
          canManage={canManage}
          projects={serialize(projects) as never}
          wings={serialize(wingsResult.success ? wingsResult.data ?? [] : []) as never}
          progressMap={serialize(
            childProgress.success ? childProgress.data ?? {} : {}
          ) as never}
          rollup={serialize(progressResult.success ? progressResult.data : null) as never}
          counts={serialize(countsResult.success ? countsResult.data : null) as never}
          lifecycle={serialize(setupResult.success ? setupResult.data : null) as never}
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
          plans={serialize(plansResult.data?.items ?? []) as never}
          photos={serialize(photosResult.success ? photosResult.data ?? [] : []) as never}
          assignments={serialize(
            assignmentsResult.success ? assignmentsResult.data ?? [] : []
          ) as never}
          history={serialize(historyResult.success ? historyResult.data ?? [] : []) as never}
          users={serialize(
            usersResult && usersResult.success ? usersResult.data ?? [] : []
          ) as never}
        />
      </Suspense>
    </div>
  );
}
