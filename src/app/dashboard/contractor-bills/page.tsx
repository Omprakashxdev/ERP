import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { getContractorBillProjectAmounts, getContractorBills, getContractorBillsSummary } from "@/lib/actions/contractor-bill";
import { getDistinctAgencyRaBillNumbers } from "@/lib/actions/due-bill";
import { getRegions } from "@/lib/actions/region";
import { getClients } from "@/lib/actions/client";
import { getActiveProjectsForSelect, getProjects } from "@/lib/actions/project";
import { getStaff } from "@/lib/actions/staff";
import { serialize } from "@/lib/utils";
import { ContractorBillsTable } from "./contractor-bills-table";
import { ContractorBillsFilters } from "./contractor-bills-filters";
import { ContractorBillsSkeleton } from "./contractor-bills-skeleton";
import { BillSummaryView } from "./bill-summary-view";
import { ContractorBillFilterInput } from "@/lib/schemas/contractor-bill";
import { Card, CardContent } from "@/components/ui/card";
import { FileText, FileSpreadsheet } from "lucide-react";
import { BulkImportDialog } from "@/components/bulk-import-dialog";
import { ModuleHeader } from "@/components/module-header";
import { ContractorBillsViewToggle } from "./view-toggle";

interface ContractorBillsPageProps {
  searchParams: Promise<{
    search?: string;
    regionId?: string;
    clientId?: string;
    projectId?: string;
    status?: string;
    scheme?: string;
    page?: string;
    view?: string;
  }>;
}

export default async function ContractorBillsPage({
  searchParams,
}: ContractorBillsPageProps) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "contractorBills",
      "read",
      session.user.id
    ))
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1"));
  const pageSize = 25;
  const view = params.view === "summary" ? "summary" : "list";

  const filter: ContractorBillFilterInput = {
    search: params.search,
    regionId: params.regionId,
    clientId: params.clientId,
    projectId: params.projectId,
    status: params.status as never,
    scheme: params.scheme,
  };

  const [contractorBillsResult, summaryResult, regionsResult, clientsResult, projectsResult, activeProjectsResult, staffResult, raResult, billAmountsResult] =
    await Promise.all([
      getContractorBills(filter, page, pageSize),
      getContractorBillsSummary(filter),
      getRegions(),
      getClients(),
      getProjects(undefined, 1, 500),
      getActiveProjectsForSelect(),
      getStaff(),
      getDistinctAgencyRaBillNumbers(),
      getContractorBillProjectAmounts(),
    ]);

  const rows = contractorBillsResult.success ? (contractorBillsResult.data?.rows ?? []) : [];
  const total = contractorBillsResult.success ? (contractorBillsResult.data?.total ?? 0) : 0;
  const summaryGroups = summaryResult.success ? (summaryResult.data ?? []) : [];
  const regions = regionsResult.success ? (regionsResult.data ?? []) : [];
  const clients = clientsResult.success ? (clientsResult.data ?? []) : [];
  const projects = projectsResult.success
    ? (projectsResult.data?.rows ?? [])
    : [];
  const activeProjects = activeProjectsResult.success
    ? (activeProjectsResult.data ?? [])
    : [];
  const staff = staffResult.success ? (staffResult.data ?? []) : [];
  const agencyRaBillNumbers = raResult.success ? (raResult.data ?? []) : [];
  const projectBills = billAmountsResult.success
    ? (billAmountsResult.data ?? [])
    : [];

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ModuleHeader
        icon={FileText}
        title="Consultancy Bills Status"
        description="Consultancy billing lifecycle and collection tracking"
        reportCategory="contractor-bills"
        totalCount={total}
        countLabel="Bills"
      >
        <ContractorBillsViewToggle currentView={view} />
        <BulkImportDialog module="contractorBills" moduleLabel="Consultancy Bills" />
      </ModuleHeader>


      <Card className="shadow-sm">
        <CardContent className="p-4">
          <ContractorBillsFilters
            regions={serialize(regions) as { id: string; name: string }[]}
            clients={serialize(clients) as { id: string; name: string }[]}
            projects={serialize(projects) as { id: string; name: string }[]}
            initialFilter={filter}
          />
        </CardContent>
      </Card>

      {view === "summary" ? (
        <BillSummaryView groups={serialize(summaryGroups) as never} />
      ) : contractorBillsResult.success ? (
        <ContractorBillsTable
          rows={serialize(rows) as never}
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          filter={filter}
          projects={serialize(activeProjects) as { id: string; name: string; clientId?: string | null; estimatedCost?: string | number | null }[]}
          clients={serialize(clients) as { id: string; name: string }[]}
          staff={serialize(staff) as { id: string; name: string }[]}
          projectBills={serialize(projectBills) as { id: string; projectId: string; totalBillAmount?: string | number | null; billAmount?: string | number | null }[]}
          agencyRaBillNumbers={agencyRaBillNumbers}
        />
      ) : (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileSpreadsheet className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">Failed to load Consultancy Bills</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500">
              {contractorBillsResult.error ?? "An unexpected error occurred."}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
