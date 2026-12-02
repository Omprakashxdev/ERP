import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { getTadaClaims } from "@/lib/actions/tada-bills";
import { getStaff } from "@/lib/actions/staff";
import { serialize } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { TadaClaimTable } from "./tada-bills-table";
import { TadaBillsFilters } from "./tada-bills-filters";
import { TadaBillsSkeleton } from "./tada-bills-skeleton";
import { TadaClaimFilterInput } from "@/lib/schemas/tada-bills";
import { Card, CardContent } from "@/components/ui/card";
import { ReceiptText, Plus } from "lucide-react";
import { TadaClaimFormDialog } from "./tada-bills-form";
import { BulkImportDialog } from "@/components/bulk-import-dialog";
import { ModuleHeader } from "@/components/module-header";
import { isTadaAdmin } from "@/lib/tada-scope";
import { resolveStaffForUser } from "@/lib/in-out-visibility";
import { resolveTadaScope } from "@/lib/tada-visibility";

interface TadaBillsPageProps {
  searchParams: Promise<{
    search?: string;
    staffId?: string;
    status?: string;
    page?: string;
  }>;
}

export default async function TadaBillsPage({ searchParams }: TadaBillsPageProps) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "tadaBills",
      "read",
      session.user.id
    ))
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1"));
  const pageSize = 25;

  const filter: TadaClaimFilterInput = {
    search: params.search,
    staffId: params.staffId,
    status: params.status as never,
  };

  const [claimsResult, staffResult, regions, cities] = await Promise.all([
    getTadaClaims(filter, page, pageSize),
    getStaff(),
    prisma.region.findMany({ orderBy: { name: "asc" } }),
    prisma.city.findMany({ orderBy: { name: "asc" } }),
  ]);

  const claims = claimsResult.success ? claimsResult.data!.rows : [];
  const total = claimsResult.success ? claimsResult.data!.total : 0;
  const allStaff = staffResult.success ? staffResult.data! : [];

  // Non-admins only ever see (and file for) their own linked Staff record;
  // the full staff list is never sent to their browser.
  const isAdmin = isTadaAdmin(session.user);
  const linkedStaff = isAdmin ? null : await resolveStaffForUser(session.user);
  const currentStaff = linkedStaff
    ? { id: linkedStaff.id, name: linkedStaff.name, regionId: linkedStaff.regionId }
    : null;
  const staff = isAdmin ? allStaff : currentStaff ? [currentStaff] : [];

  // Reporting managers may filter between themselves and their direct reports
  // only — the company-wide staff list never reaches a non-admin browser.
  const tadaScope = isAdmin ? null : await resolveTadaScope(session.user);
  const teamStaffIds = tadaScope?.teamStaffIds ?? [];
  const teamStaff = teamStaffIds.length
    ? await prisma.staff.findMany({
        where: { id: { in: teamStaffIds } },
        select: { id: true, name: true, regionId: true },
        orderBy: { name: "asc" },
      })
    : [];
  const filterStaff = isAdmin ? allStaff : [...staff, ...teamStaff];

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <ModuleHeader
        icon={ReceiptText}
        title="TADA Bills"
        description="Travel and daily allowance claims"
        reportCategory="tada-bills"
        totalCount={total}
        countLabel="Claims"
      >
        <BulkImportDialog module="tadaBills" moduleLabel="TADA Bills" />
        <TadaClaimFormDialog staff={serialize(staff) as never} regions={serialize(regions) as never} cities={serialize(cities) as never} isAdmin={isAdmin} currentStaff={currentStaff} />
      </ModuleHeader>

      <TadaBillsFilters staff={serialize(filterStaff) as never} isAdmin={isAdmin} currentStaff={currentStaff} />


      <Suspense key={`tada-${page}`} fallback={<TadaBillsSkeleton />}>
        <TadaClaimTable
          claims={serialize(claims) as never}
          total={total}
          page={page}
          pageSize={pageSize}
          staff={serialize(staff) as never}
          regions={serialize(regions) as never}
          cities={serialize(cities) as never}
          userRole={session.user.role}
          isAdmin={isAdmin}
          currentStaff={currentStaff}
          teamStaffIds={teamStaffIds}
        />
      </Suspense>
    </div>
  );
}
