"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Decimal } from "@prisma/client/runtime/library";
import { PaymentScheduleStatus, PaymentScheduleCategory } from "@prisma/client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PaymentScheduleFilterInput } from "@/lib/schemas/payment-schedule";
import { PaymentScheduleWithComputed } from "@/types/payment-schedules";
import { PaymentScheduleForm } from "./payment-schedule-form";
import type { MasterData } from "@/lib/master-data";
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Pencil,
  Plus,
} from "lucide-react";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface PaymentSchedulesTableProps {
  rows: unknown[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  filter: PaymentScheduleFilterInput;
  masters?: MasterData;
  staff?: { id: string; name: string }[];
}

const statusVariantMap: Record<PaymentScheduleStatus, string> = {
  [PaymentScheduleStatus.PENDING]:
    "bg-amber-50 text-amber-700 border-amber-200",
  [PaymentScheduleStatus.PAID]: "bg-emerald-50 text-emerald-700 border-emerald-200",
  [PaymentScheduleStatus.OVERDUE]: "bg-red-50 text-red-700 border-red-200",
  [PaymentScheduleStatus.CANCELLED]:
    "bg-zinc-100 text-zinc-700 border-zinc-200",
};

const categoryVariantMap: Record<PaymentScheduleCategory, string> = {
  [PaymentScheduleCategory.EXCISE]:
    "bg-purple-50 text-purple-700 border-purple-200",
  [PaymentScheduleCategory.GST]: "bg-blue-50 text-blue-700 border-blue-200",
  [PaymentScheduleCategory.TDS]: "bg-orange-50 text-orange-700 border-orange-200",
  [PaymentScheduleCategory.VEHICLE_LOAN]:
    "bg-cyan-50 text-cyan-700 border-cyan-200",
};

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatMoney(
  value: Decimal | string | number | null | undefined
): string {
  if (value === null || value === undefined) return "—";
  const num = typeof value === "string" ? Number(value) : Number(value);
  return `₹${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatEnum(value: string | null | undefined): string {
  if (!value) return "—";
  return value.toLowerCase().replace(/_/g, " ");
}


const PAYMENT_SCHEDULE_COLUMNS: GridColumnDef[] = [
  {
    key: "date",
    label: "Date",
    locked: true
  },
  {
    key: "dueDate",
    label: "Due Date"
  },
  {
    key: "category",
    label: "Category"
  },
  {
    key: "paymentType",
    label: "Payment Type"
  },
  {
    key: "detail",
    label: "Detail"
  },
  {
    key: "amount",
    label: "Amount"
  },
  {
    key: "status",
    label: "Status"
  },
  {
    key: "actions",
    label: "Actions",
    locked: true
  }
];
export function PaymentSchedulesTable({
  rows,
  page,
  pageSize,
  total,
  totalPages,
  filter,
  masters,
  staff,
}: PaymentSchedulesTableProps) {
  const router = useRouter();
  const visibility = useColumnVisibility("payment-schedules", PAYMENT_SCHEDULE_COLUMNS);

  const [selectedSchedule, setSelectedSchedule] =
    useState<PaymentScheduleWithComputed | null>(null);
  const [createScheduleOpen, setCreateScheduleOpen] = useState(false);

  const typedRows = rows as PaymentScheduleWithComputed[];

  function buildQueryString(newPage: number): string {
    const params = new URLSearchParams();
    if (filter.search) params.set("search", filter.search);
    if (filter.category) params.set("category", filter.category);
    if (filter.status) params.set("status", filter.status);
    if (filter.fromDate)
      params.set("fromDate", filter.fromDate.toISOString().split("T")[0]);
    if (filter.toDate)
      params.set("toDate", filter.toDate.toISOString().split("T")[0]);
    if (filter.dueDateFrom)
      params.set("dueDateFrom", filter.dueDateFrom.toISOString().split("T")[0]);
    if (filter.dueDateTo)
      params.set("dueDateTo", filter.dueDateTo.toISOString().split("T")[0]);
    if (newPage > 1) params.set("page", String(newPage));
    return params.toString() ? `?${params.toString()}` : "";
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-zinc-600">Payment schedules</h2>
        <ColumnVisibilityMenu columns={PAYMENT_SCHEDULE_COLUMNS} visibility={visibility} />
        <Button size="sm" onClick={() => setCreateScheduleOpen(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          New schedule
        </Button>
      </div>

      {typedRows.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileSpreadsheet className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">No payment schedules</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500 mb-4">
              Add a scheduled payment to track GST, TDS, Excise, or Vehicle Loan
              dues.
            </p>
            <Button size="sm" onClick={() => setCreateScheduleOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New schedule
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden shadow-sm">
        <div className="max-h-[70vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("date") && (
<TableHead className="whitespace-nowrap">Date</TableHead>
)}
                {visibility.isVisible("dueDate") && (
<TableHead className="whitespace-nowrap">Due Date</TableHead>
)}
                {visibility.isVisible("category") && (
<TableHead className="whitespace-nowrap">Category</TableHead>
)}
                {visibility.isVisible("paymentType") && (
<TableHead className="whitespace-nowrap">Payment Type</TableHead>
)}
                {visibility.isVisible("detail") && (
<TableHead className="whitespace-nowrap">Detail</TableHead>
)}
                {visibility.isVisible("amount") && (
<TableHead className="whitespace-nowrap text-right">Amount</TableHead>
)}
                {visibility.isVisible("status") && (
<TableHead className="whitespace-nowrap">Status</TableHead>
)}
                {visibility.isVisible("actions") && (
<TableHead className="whitespace-nowrap text-right">Actions</TableHead>
)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {typedRows.map((row) => (
                <TableRow
                  key={row.id}
                  onClick={() => setSelectedSchedule(row)}
                  className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                >
                  {visibility.isVisible("date") && (
<TableCell className="whitespace-nowrap font-medium text-zinc-900">
                    {formatDate(row.date)}
                  </TableCell>
)}
                  {visibility.isVisible("dueDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.dueDate)}
                  </TableCell>
)}
                  {visibility.isVisible("category") && (
<TableCell className="whitespace-nowrap">
                    <Badge
                      variant="outline"
                      className={categoryVariantMap[row.category]}
                    >
                      {formatEnum(row.category)}
                    </Badge>
                  </TableCell>
)}
                  {visibility.isVisible("paymentType") && (
<TableCell className="whitespace-nowrap">
                    {row.paymentType ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("detail") && (
<TableCell className="max-w-xs truncate">
                    {row.detail ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("amount") && (
<TableCell className="whitespace-nowrap text-right font-mono font-medium">
                    {formatMoney(row.amount)}
                  </TableCell>
)}
                  {visibility.isVisible("status") && (
<TableCell className="whitespace-nowrap">
                    <Badge
                      variant="outline"
                      className={statusVariantMap[row.status]}
                    >
                      {row.status.toLowerCase().replace(/_/g, " ")}
                      {row.isOverdue && row.status !== "OVERDUE"
                        ? " (overdue)"
                        : ""}
                    </Badge>
                  </TableCell>
)}
                  {visibility.isVisible("actions") && (
<TableCell
                    className="whitespace-nowrap text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSchedule(row);
                      }}
                      title="View / Edit schedule"
                    >
                      View / Edit
                    </Button>
                  </TableCell>
)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-zinc-500">
            Showing {(page - 1) * pageSize + 1}–
            {Math.min(page * pageSize, total)} of {total}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() =>
                router.push(
                  `/dashboard/payment-schedules${buildQueryString(page - 1)}`
                )
              }
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() =>
                router.push(
                  `/dashboard/payment-schedules${buildQueryString(page + 1)}`
                )
              }
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {selectedSchedule && (
        <PaymentScheduleForm
          paymentSchedule={selectedSchedule}
          mode="edit"
          masters={masters}
          staff={staff}
          onClose={() => setSelectedSchedule(null)}
        />
      )}

      {createScheduleOpen && (
        <PaymentScheduleForm
          mode="create"
          masters={masters}
          staff={staff}
          onClose={() => setCreateScheduleOpen(false)}
        />
      )}
    </div>
  );
}

export function PaymentSchedulesTableSkeleton() {
  return (
    <Card className="shadow-sm">
      <CardContent className="p-0">
        <div className="space-y-2 p-4">
          {[...Array(8)].map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
