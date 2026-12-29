import { redirect } from "next/navigation";
import { ProgressSiteStatus } from "@prisma/client";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { isProgressClientViewer } from "@/lib/progress-access";
import {
  getProgressSites,
  getProgressAppProjects,
} from "@/lib/actions/progress-site";
import { serialize } from "@/lib/utils";
import { ProgressSiteFilterInput } from "@/lib/schemas/progress-site";
import { FileSpreadsheet } from "lucide-react";
import { SitesList } from "@/components/progress-workspace/sites-list";
import {
  SERVICE_TYPES,
  WORK_TYPES,
  type ServiceType,
  type WorkType,
} from "@/lib/progress-site-meta";

export const metadata = {
  title: "Progress App — SAEC ERP",
};

interface ProgressAppPageProps {
  searchParams: Promise<{
    search?: string;
    status?: string;
    workType?: string;
    serviceType?: string;
    page?: string;
  }>;
}

function parseStatus(value: string | undefined): ProgressSiteStatus | undefined {
  if (!value) return undefined;
  return (Object.values(ProgressSiteStatus) as string[]).includes(value)
    ? (value as ProgressSiteStatus)
    : undefined;
}

export default async function ProgressAppPage({
  searchParams,
}: ProgressAppPageProps) {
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

  // Client View-Only users never see edit / create / upload controls.
  const canManage =
    !(await isProgressClientViewer(session.user)) &&
    (await hasPermissionWithOverrides(session.user.role, "progressApp", "create", session.user.id));

  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1"));
  const pageSize = 25;

  const filter: ProgressSiteFilterInput = {
    search: params.search,
    status: parseStatus(params.status),
    workType: (WORK_TYPES as readonly string[]).includes(params.workType ?? "")
      ? (params.workType as WorkType)
      : undefined,
    serviceType: (SERVICE_TYPES as readonly string[]).includes(params.serviceType ?? "")
      ? (params.serviceType as ServiceType)
      : undefined,
  };

  const [sitesResult, projectsResult] = await Promise.all([
    getProgressSites(filter, page, pageSize),
    canManage ? getProgressAppProjects() : Promise.resolve(null),
  ]);

  const rows = sitesResult.success ? (sitesResult.data?.rows ?? []) : [];
  const total = sitesResult.success ? (sitesResult.data?.total ?? 0) : 0;
  const totalPages = Math.ceil(total / pageSize);
  const projects =
    projectsResult && projectsResult.success
      ? (projectsResult.data ?? [])
      : [];

  return (
    <div className="mx-auto max-w-7xl">
      {sitesResult.success ? (
        <SitesList
          rows={serialize(rows) as never}
          page={page}
          total={total}
          totalPages={totalPages}
          filter={filter}
          canManage={canManage}
          projects={serialize(projects) as never}
        />
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white py-16 text-center">
          <FileSpreadsheet className="h-12 w-12 text-zinc-300" />
          <h3 className="mt-4 text-lg font-medium">Failed to load sites</h3>
          <p className="mt-1 max-w-sm text-sm text-zinc-500">
            {sitesResult.error ?? "An unexpected error occurred."}
          </p>
        </div>
      )}
    </div>
  );
}
