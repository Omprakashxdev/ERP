import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { getAssets } from "@/lib/actions/asset";
import { getStaff } from "@/lib/actions/staff";
import { serialize } from "@/lib/utils";
import { AssetsTable } from "./assets-table";
import { AssetsFilters } from "./assets-filters";
import { AssetsSkeleton } from "./assets-skeleton";
import { AssetFilterInput } from "@/lib/schemas/asset";
import { Card, CardContent } from "@/components/ui/card";
import { Box } from "lucide-react";
import { BulkImportDialog } from "@/components/bulk-import-dialog";
import { ModuleHeader } from "@/components/module-header";
import { fetchAllMasters, type MasterData } from "@/lib/master-data";

interface AssetsPageProps {
  searchParams: Promise<{
    search?: string;
    category?: string;
    status?: string;
    yearOfPurchase?: string;
    regionId?: string;
    page?: string;
  }>;
}

export default async function AssetsPage({
  searchParams,
}: AssetsPageProps) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "assets",
      "read",
      session.user.id
    ))
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1"));
  const pageSize = 25;

  const filter: AssetFilterInput = {
    search: params.search,
    category: params.category,
    status: params.status as never,
    yearOfPurchase: params.yearOfPurchase
      ? Number(params.yearOfPurchase)
      : undefined,
    regionId: params.regionId,
  };

  const [assetsResult, masters, staffResult, regions] = await Promise.all([
    getAssets(filter, page, pageSize),
    fetchAllMasters(),
    getStaff(),
    prisma.region.findMany({ orderBy: { name: "asc" } }),
  ]);
  const masterData = masters as unknown as MasterData;
  const staff = staffResult.success ? (staffResult.data ?? []) : [];

  const rows = assetsResult.success
    ? (assetsResult.data?.rows ?? [])
    : [];
  const total = assetsResult.success
    ? (assetsResult.data?.total ?? 0)
    : 0;
  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ModuleHeader
        icon={Box}
        title="Property"
        description="Track organizational assets, assignments, and warranty documents"
        reportCategory="assets"
        totalCount={total}
        countLabel="Items"
      >
        <BulkImportDialog module="assets" moduleLabel="Property" />
      </ModuleHeader>


      <Card className="shadow-sm">
        <CardContent className="p-4">
          <AssetsFilters initialFilter={filter} regions={serialize(regions) as never} />
        </CardContent>
      </Card>

      {assetsResult.success ? (
        <AssetsTable
          rows={serialize(rows) as never}
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          filter={filter}
          masters={masterData}
          staff={serialize(staff) as { id: string; name: string }[]}
          regions={serialize(regions) as never}
        />
      ) : (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Box className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">Failed to load assets</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500">
              {assetsResult.error ?? "An unexpected error occurred."}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
