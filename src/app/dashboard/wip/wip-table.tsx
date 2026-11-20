"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Decimal } from "@prisma/client/runtime/library";
import {
  WipCoordinatorLevel,
  WipStatus,
} from "@prisma/client";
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
import { WipFilterInput } from "@/lib/schemas/wip";
import { WipWithComputed } from "@/types/wip";
import { WipForm } from "./wip-form";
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

interface WipTableProps {
  rows: unknown[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  filter: WipFilterInput;
  projects: { id: string; name: string }[];
  staff: { id: string; name: string | null }[];
}

const statusVariantMap: Record<WipStatus, string> = {
  [WipStatus.NOT_STARTED]: "bg-zinc-100 text-zinc-700 border-zinc-200",
  [WipStatus.IN_PROGRESS]: "bg-blue-50 text-blue-700 border-blue-200",
  [WipStatus.ON_HOLD]: "bg-amber-50 text-amber-700 border-amber-200",
  [WipStatus.COMPLETED]: "bg-emerald-50 text-emerald-700 border-emerald-200",
  [WipStatus.CANCELLED]: "bg-red-50 text-red-700 border-red-200",
};

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatMoney(value: Decimal | string | number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const num = typeof value === "string" ? Number(value) : Number(value);
  return `₹${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatMonths(value: Decimal | string | number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const num = typeof value === "string" ? Number(value) : Number(value);
  return num.toFixed(2);
}

function getStaffName(staff: { id: string; name: string | null } | null | undefined): string {
  return staff?.name ?? "—";
}

function getStaffByLevel(
  row: WipWithComputed,
  level: WipCoordinatorLevel
): string {
  const assignment = row.assignments.find((a) => a.level === level);
  return assignment?.staff.name ?? "—";
}


const WIP_COLUMNS: GridColumnDef[] = [
  {
    key: "region",
    label: "Region"
  },
  {
    key: "client",
    label: "Client"
  },
  {
    key: "project",
    label: "Project",
    locked: true
  },
  {
    key: "workOrder",
    label: "Work Order"
  },
  {
    key: "status",
    label: "Status"
  },
  {
    key: "timeLimit",
    label: "Time Limit"
  },
  {
    key: "stipulated",
    label: "Stipulated"
  },
  {
    key: "target",
    label: "Target"
  },
  {
    key: "hoCoordinator",
    label: "HO Coordinator"
  },
  {
    key: "roCoordinator",
    label: "RO Coordinator"
  },
  {
    key: "l1",
    label: "L1"
  },
  {
    key: "l2",
    label: "L2"
  },
  {
    key: "l3",
    label: "L3"
  },
  {
    key: "l4",
    label: "L4"
  },
  {
    key: "sdAmount",
    label: "SD Amount"
  },
  {
    key: "workDone",
    label: "Work Done"
  },
  {
    key: "ra1",
    label: "RA 1"
  },
  {
    key: "ra2",
    label: "RA 2"
  },
  {
    key: "ra3",
    label: "RA 3"
  },
  {
    key: "ra4",
    label: "RA 4"
  },
  {
    key: "finalProgress",
    label: "Final Progress"
  },
  {
    key: "completion",
    label: "Completion"
  },
  {
    key: "actions",
    label: "Actions",
    locked: true
  }
];
export function WipTable({
  rows,
  page,
  pageSize,
  total,
  totalPages,
  filter,
  projects,
  staff,
}: WipTableProps) {
  const router = useRouter();
  const visibility = useColumnVisibility("wip", WIP_COLUMNS);

  const [selectedWip, setSelectedWip] = useState<WipWithComputed | null>(null);
  const [createWipOpen, setCreateWipOpen] = useState(false);

  const typedRows = rows as WipWithComputed[];

  function buildQueryString(newPage: number): string {
    const params = new URLSearchParams();
    if (filter.search) params.set("search", filter.search);
    if (filter.regionId) params.set("regionId", filter.regionId);
    if (filter.clientId) params.set("clientId", filter.clientId);
    if (filter.projectId) params.set("projectId", filter.projectId);
    if (filter.status) params.set("status", filter.status);
    if (newPage > 1) params.set("page", String(newPage));
    return params.toString() ? `?${params.toString()}` : "";
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-zinc-600">WIP records</h2>
        <ColumnVisibilityMenu columns={WIP_COLUMNS} visibility={visibility} />
        <Button size="sm" onClick={() => setCreateWipOpen(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          New WIP record
        </Button>
      </div>

      {typedRows.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileSpreadsheet className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">No WIP records</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500 mb-4">
              Add a work-in-progress record to start tracking project lifecycle.
            </p>
            <Button size="sm" onClick={() => setCreateWipOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New WIP record
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden shadow-sm">
          <div className="max-h-[70vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("region") && (
<TableHead className="whitespace-nowrap">Region</TableHead>
)}
                {visibility.isVisible("client") && (
<TableHead className="whitespace-nowrap">Client</TableHead>
)}
                {visibility.isVisible("project") && (
<TableHead className="whitespace-nowrap">Project</TableHead>
)}
                {visibility.isVisible("workOrder") && (
<TableHead className="whitespace-nowrap">Work Order</TableHead>
)}
                {visibility.isVisible("status") && (
<TableHead className="whitespace-nowrap">Status</TableHead>
)}
                {visibility.isVisible("timeLimit") && (
<TableHead className="whitespace-nowrap text-right">Time Limit</TableHead>
)}
                {visibility.isVisible("stipulated") && (
<TableHead className="whitespace-nowrap">Stipulated</TableHead>
)}
                {visibility.isVisible("target") && (
<TableHead className="whitespace-nowrap">Target</TableHead>
)}
                {visibility.isVisible("hoCoordinator") && (
<TableHead className="whitespace-nowrap">HO Coordinator</TableHead>
)}
                {visibility.isVisible("roCoordinator") && (
<TableHead className="whitespace-nowrap">RO Coordinator</TableHead>
)}
                {visibility.isVisible("l1") && (
<TableHead className="whitespace-nowrap">L1</TableHead>
)}
                {visibility.isVisible("l2") && (
<TableHead className="whitespace-nowrap">L2</TableHead>
)}
                {visibility.isVisible("l3") && (
<TableHead className="whitespace-nowrap">L3</TableHead>
)}
                {visibility.isVisible("l4") && (
<TableHead className="whitespace-nowrap">L4</TableHead>
)}
                {visibility.isVisible("sdAmount") && (
<TableHead className="whitespace-nowrap text-right">SD Amount</TableHead>
)}
                {visibility.isVisible("workDone") && (
<TableHead className="whitespace-nowrap text-right">Work Done</TableHead>
)}
                {visibility.isVisible("ra1") && (
<TableHead className="whitespace-nowrap text-right">RA 1</TableHead>
)}
                {visibility.isVisible("ra2") && (
<TableHead className="whitespace-nowrap text-right">RA 2</TableHead>
)}
                {visibility.isVisible("ra3") && (
<TableHead className="whitespace-nowrap text-right">RA 3</TableHead>
)}
                {visibility.isVisible("ra4") && (
<TableHead className="whitespace-nowrap text-right">RA 4</TableHead>
)}
                {visibility.isVisible("finalProgress") && (
<TableHead className="whitespace-nowrap text-right">Final Progress</TableHead>
)}
                {visibility.isVisible("completion") && (
<TableHead className="whitespace-nowrap">Completion</TableHead>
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
                  onClick={() => setSelectedWip(row)}
                  className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                >
                  {visibility.isVisible("region") && (
<TableCell className="whitespace-nowrap font-medium">
                    {row.project.region.name}
                  </TableCell>
)}
                  {visibility.isVisible("client") && (
<TableCell className="whitespace-nowrap">
                    {row.project.client.name}
                  </TableCell>
)}
                  {visibility.isVisible("project") && (
<TableCell className="max-w-xs truncate font-medium text-zinc-900">
                    {row.project.name}
                  </TableCell>
)}
                  {visibility.isVisible("workOrder") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.workOrderDate)}
                  </TableCell>
)}
                  {visibility.isVisible("status") && (
<TableCell className="whitespace-nowrap">
                    <Badge
                      variant="outline"
                      className={statusVariantMap[row.status]}
                    >
                      {row.status.toLowerCase().replace(/_/g, " ")}
                    </Badge>
                  </TableCell>
)}
                  {visibility.isVisible("timeLimit") && (
<TableCell className="whitespace-nowrap text-right">
                    {formatMonths(row.timeLimitMonths)}
                  </TableCell>
)}
                  {visibility.isVisible("stipulated") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.stipulatedCompletionDate)}
                  </TableCell>
)}
                  {visibility.isVisible("target") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.targetCompletionDate)}
                  </TableCell>
)}
                  {visibility.isVisible("hoCoordinator") && (
<TableCell className="whitespace-nowrap">
                    {row.hoCoordinator?.name || "—"}
                  </TableCell>
)}
                  {visibility.isVisible("roCoordinator") && (
<TableCell className="whitespace-nowrap">
                    {row.roCoordinator?.name || "—"}
                  </TableCell>
)}
                  {visibility.isVisible("l1") && (
<TableCell className="whitespace-nowrap">
                    {getStaffByLevel(row, WipCoordinatorLevel.L1)}
                  </TableCell>
)}
                  {visibility.isVisible("l2") && (
<TableCell className="whitespace-nowrap">
                    {getStaffByLevel(row, WipCoordinatorLevel.L2)}
                  </TableCell>
)}
                  {visibility.isVisible("l3") && (
<TableCell className="whitespace-nowrap">
                    {getStaffByLevel(row, WipCoordinatorLevel.L3)}
                  </TableCell>
)}
                  {visibility.isVisible("l4") && (
<TableCell className="whitespace-nowrap">
                    {getStaffByLevel(row, WipCoordinatorLevel.L4)}
                  </TableCell>
)}
                  {visibility.isVisible("sdAmount") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.securityDepositAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("workDone") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.amountOfWorkDone)}
                  </TableCell>
)}
                  {visibility.isVisible("ra1") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.raBill1Amount)}
                  </TableCell>
)}
                  {visibility.isVisible("ra2") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.raBill2Amount)}
                  </TableCell>
)}
                  {visibility.isVisible("ra3") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.raBill3Amount)}
                  </TableCell>
)}
                  {visibility.isVisible("ra4") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.raBill4Amount)}
                  </TableCell>
)}
                  {visibility.isVisible("finalProgress") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.finalProgressAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("completion") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.completionDate)}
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
                        setSelectedWip(row);
                      }}
                      title="View / Edit WIP record"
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
              onClick={() => router.push(`/dashboard/wip${buildQueryString(page - 1)}`)}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => router.push(`/dashboard/wip${buildQueryString(page + 1)}`)}
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {selectedWip && (
        <WipForm
          wip={selectedWip}
          mode="edit"
          projects={projects}
          staff={staff}
          onClose={() => setSelectedWip(null)}
        />
      )}

      {createWipOpen && (
        <WipForm
          mode="create"
          projects={projects}
          staff={staff}
          onClose={() => setCreateWipOpen(false)}
        />
      )}
    </div>
  );
}

export function WipTableSkeleton() {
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
