import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProgressSiteStatus } from "@prisma/client";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import {
  PMC_HELPER_TEXT,
  serviceTypeLabel,
  workTypeLabel,
} from "@/lib/progress-site-meta";
import {
  getProgressSiteById,
  getProgressAppProjects,
  getSiteSetupLifecycle,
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
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Building2, MapPin, ArrowLeft, Layers, Map } from "lucide-react";
import { SiteDetailActions } from "./site-detail-actions";
import { SetupLifecycleCoach } from "@/components/progress-app/setup-lifecycle-coach";
import { HierarchyChildren } from "../../hierarchy-children";
import { ProgressSummaryCard } from "../../progress-summary-card";
import { QuantityRollupCard } from "@/components/progress-app/quantity-rollup-card";
import { RollupLike } from "../../progress-bar";
import { SiteAssignments } from "./site-assignments";
import { PhotoGallery } from "../../photo-gallery";
import { SiteVisualPlans } from "./visual-plans";
import { VisualPlanMapper } from "../../visual-plan-mapper";

export const metadata = {
  title: "Site — Progress App — SAEC ERP",
};

const STATUS_STYLES: Record<ProgressSiteStatus, string> = {
  PLANNED: "bg-sky-50 text-sky-700 border-sky-200",
  ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ON_HOLD: "bg-amber-50 text-amber-700 border-amber-200",
  COMPLETED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  ARCHIVED: "bg-zinc-100 text-zinc-500 border-zinc-200",
};

const STATUS_LABELS: Record<ProgressSiteStatus, string> = {
  PLANNED: "Planned",
  ACTIVE: "Active",
  ON_HOLD: "On hold",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div>
      <span className="text-zinc-500 block text-xs uppercase tracking-wider font-semibold">
        {label}
      </span>
      <span className="text-sm font-medium text-zinc-900">{value ?? "—"}</span>
    </div>
  );
}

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

  const site = siteResult.data as {
    id: string;
    siteCode: string;
    siteName: string;
    description?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    locationNotes?: string | null;
    status: ProgressSiteStatus;
    coverImagePath?: string | null;
    projectId?: string | null;
    workType?: string | null;
    serviceType?: string | null;
    createdAt: string | Date;
    updatedAt: string | Date;
    project?: { id: string; name: string; abbreviation?: string | null } | null;
    createdBy?: { id: string; name: string | null; email: string | null } | null;
  };

  const projects =
    projectsResult && projectsResult.success ? (projectsResult.data ?? []) : [];
  const wings = wingsResult.success ? (wingsResult.data ?? []) : [];
  const lifecycle = setupResult.success ? setupResult.data : null;
  const rollup = (
    progressResult.success ? progressResult.data : null
  ) as RollupLike | null;
  const progressMap = (
    childProgress.success ? childProgress.data : {}
  ) as Record<string, RollupLike>;

  const coordinates =
    site.latitude != null && site.longitude != null
      ? `${site.latitude.toFixed(6)}, ${site.longitude.toFixed(6)}`
      : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/progress-app">
            <Button variant="outline" size="sm" className="h-8 w-8 p-0">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          {site.coverImagePath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/site-covers/${site.id}?v=${encodeURIComponent(site.coverImagePath)}`}
              alt={`${site.siteName} cover`}
              className="h-14 w-14 shrink-0 rounded-lg border border-zinc-200 object-cover shadow-sm"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-white shadow-sm">
              <Building2 className="h-6 w-6" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
                {site.siteName}
              </h1>
              <Badge variant="outline" className={STATUS_STYLES[site.status]}>
                {STATUS_LABELS[site.status]}
              </Badge>
              <Badge variant="outline" className="border-zinc-300 bg-white text-[13px] text-zinc-800">
                {workTypeLabel(site.workType)}
              </Badge>
              {serviceTypeLabel(site.serviceType) && (
                <Badge
                  variant="outline"
                  className="border-sky-200 bg-sky-50 text-[13px] text-sky-800"
                  title={site.serviceType === "PMC" ? PMC_HELPER_TEXT : undefined}
                >
                  {serviceTypeLabel(site.serviceType)}
                </Badge>
              )}
            </div>
            <p className="text-sm text-zinc-500">
              <span className="font-mono">{site.siteCode}</span>
              {site.city || site.state
                ? ` · ${[site.city, site.state].filter(Boolean).join(", ")}`
                : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="#visual-plans">
            <Button size="sm">
              <Map className="mr-1.5 h-3.5 w-3.5" />
              Visual Plans &amp; Zones
            </Button>
          </Link>
          <Link href="#site-structure">
            <Button variant="outline" size="sm">
              <Layers className="mr-1.5 h-3.5 w-3.5" />
              Manage Site Structure
            </Button>
          </Link>
          {canManage && (
            <SiteDetailActions
              site={serialize(site) as never}
              projects={serialize(projects) as never}
            />
          )}
        </div>
      </div>

      {lifecycle && (
        <SetupLifecycleCoach lifecycle={lifecycle} canManage={canManage} />
      )}

      {site.description && (
        <Card className="shadow-sm">
          <CardContent className="p-4">
            <p className="text-sm text-zinc-700">{site.description}</p>
          </CardContent>
        </Card>
      )}

      <Card className="shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-zinc-700">
            Site details
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            <DetailRow label="Site code" value={site.siteCode} />
            <DetailRow
              label="Status"
              value={STATUS_LABELS[site.status]}
            />
            <DetailRow
              label="Linked project"
              value={site.project?.name}
            />
            <DetailRow label="City" value={site.city} />
            <DetailRow label="State" value={site.state} />
            <DetailRow
              label="Created by"
              value={site.createdBy?.name ?? site.createdBy?.email}
            />
            <DetailRow label="Created" value={formatDate(site.createdAt)} />
            <DetailRow
              label="Last updated"
              value={formatDate(site.updatedAt)}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold text-zinc-700">
            <MapPin className="h-4 w-4" />
            Location
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailRow label="Address" value={site.address} />
            <DetailRow label="Coordinates" value={coordinates} />
            <DetailRow label="Location notes" value={site.locationNotes} />
          </div>
        </CardContent>
      </Card>

      {rollup && <ProgressSummaryCard title="Site progress" rollup={rollup} />}

      <QuantityRollupCard
        scope={{ siteId: site.id }}
        views={["wing", "floor", "flat", "room"]}
        title={site.siteName}
      />

      <div id="site-structure">
        <HierarchyChildren
          kind="wing"
          parentId={site.id}
          rows={serialize(wings) as never}
          canManage={canManage}
          progressMap={progressMap}
        />
      </div>

      <div id="visual-plans" className="scroll-mt-6">
        <SiteVisualPlans
          siteId={site.id}
          plans={
            serialize(plansResult.data?.items ?? []) as never
          }
          canManage={canManage}
        />
      </div>

      {mapperResult.success && mapperResult.data && (
        <div id="zone-mapper" className="scroll-mt-6">
        <VisualPlanMapper
          parentType="SITE"
          parentId={site.id}
          childType="WING"
          siteId={site.id}
          plan={serialize(mapperResult.data.plan) as never}
          availablePlans={serialize(mapperResult.data.availablePlans) as never}
          items={serialize(mapperResult.data.children) as never}
          canManage={canManage}
        />
        </div>
      )}

      <div id="site-assignments">
        <SiteAssignments
        siteId={site.id}
        assignments={
          serialize(
            assignmentsResult.success ? assignmentsResult.data : []
          ) as never
        }
        history={
          serialize(historyResult.success ? historyResult.data : []) as never
        }
        users={
          serialize(
            usersResult && usersResult.success ? usersResult.data : []
          ) as never
        }
        canManage={canManage}
        />
      </div>

      <PhotoGallery
        photos={
          serialize(photosResult.success ? photosResult.data : []) as never
        }
      />
    </div>
  );
}
