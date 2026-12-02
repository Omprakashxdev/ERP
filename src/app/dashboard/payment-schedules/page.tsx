import { Suspense } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { getPaymentSchedules } from "@/lib/actions/payment-schedule";
import { getStaff } from "@/lib/actions/staff";
import { serialize } from "@/lib/utils";
import { PaymentSchedulesTable } from "./payment-schedules-table";
import { PaymentSchedulesFilters } from "./payment-schedules-filters";
import { PaymentSchedulesSkeleton } from "./payment-schedules-skeleton";
import { PaymentScheduleFilterInput } from "@/lib/schemas/payment-schedule";
import { Card, CardContent } from "@/components/ui/card";
import { CalendarDays, FileSpreadsheet } from "lucide-react";
import { BulkImportDialog } from "@/components/bulk-import-dialog";
import { ModuleHeader } from "@/components/module-header";
import { fetchAllMasters, type MasterData } from "@/lib/master-data";

interface PaymentSchedulesPageProps {
  searchParams: Promise<{
    search?: string;
    category?: string;
    status?: string;
    fromDate?: string;
    toDate?: string;
    dueDateFrom?: string;
    dueDateTo?: string;
    page?: string;
  }>;
}

export default async function PaymentSchedulesPage({
  searchParams,
}: PaymentSchedulesPageProps) {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "paymentSchedules",
      "read",
      session.user.id
    ))
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1"));
  const pageSize = 25;

  function parseDate(value: string | undefined): Date | undefined {
    if (!value) return undefined;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }

  const filter: PaymentScheduleFilterInput = {
    search: params.search,
    category: params.category as never,
    status: params.status as never,
    fromDate: parseDate(params.fromDate),
    toDate: parseDate(params.toDate),
    dueDateFrom: parseDate(params.dueDateFrom),
    dueDateTo: parseDate(params.dueDateTo),
  };

  const [paymentSchedulesResult, masters, staffResult] = await Promise.all([
    getPaymentSchedules(filter, page, pageSize),
    fetchAllMasters(),
    getStaff(),
  ]);
  const masterData = masters as unknown as MasterData;
  const staffList =
    staffResult.success && Array.isArray(staffResult.data)
      ? (staffResult.data as { id: string; name: string }[]).map((s) => ({
          id: s.id,
          name: s.name,
        }))
      : [];

  const rows = paymentSchedulesResult.success
    ? (paymentSchedulesResult.data?.rows ?? [])
    : [];
  const total = paymentSchedulesResult.success
    ? (paymentSchedulesResult.data?.total ?? 0)
    : 0;
  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ModuleHeader
        icon={CalendarDays}
        title="Payment Schedules"
        description="Track scheduled payments, due dates, and bill copies by category"
        reportCategory="payment-schedules"
        totalCount={total}
        countLabel="Schedules"
      >
        <BulkImportDialog module="paymentSchedules" moduleLabel="Payment Schedules" />
      </ModuleHeader>


      <Card className="shadow-sm">
        <CardContent className="p-4">
          <PaymentSchedulesFilters initialFilter={filter} />
        </CardContent>
      </Card>

      {paymentSchedulesResult.success ? (
        <PaymentSchedulesTable
          rows={serialize(rows) as never}
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          filter={filter}
          masters={masterData}
          staff={staffList}
        />
      ) : (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileSpreadsheet className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">
              Failed to load Payment Schedules
            </h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500">
              {paymentSchedulesResult.error ?? "An unexpected error occurred."}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
