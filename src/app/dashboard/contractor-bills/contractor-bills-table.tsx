"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Decimal } from "@prisma/client/runtime/library";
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
import { ContractorBillFilterInput } from "@/lib/schemas/contractor-bill";
import { ContractorBillWithComputed, DueBillStatus } from "@/types/contractor-bills";
import { ContractorBillForm } from "./contractor-bill-form";
import { InvoiceDialog } from "./invoice-dialog";
import { ReminderLetterDialog } from "./reminder-letter-dialog";
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Pencil,
  Plus,
  FileText,
  MailWarning,
} from "lucide-react";
import { ProjectBillProgressEntry, resolveBillCertifiedAmount } from "@/lib/project-bill-progress";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface ContractorBillsTableProps {
  rows: unknown[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  filter: ContractorBillFilterInput;
  projects: {
    id: string;
    name: string;
    clientId?: string | null;
    estimatedCost?: string | number | null;
  }[];
  clients?: { id: string; name: string }[];
  staff?: { id: string; name: string }[];
  agencyRaBillNumbers?: string[];
  projectBills?: ProjectBillProgressEntry[];
}

const statusVariantMap: Record<DueBillStatus, string> = {
  [DueBillStatus.PENDING]: "bg-amber-50 text-amber-700 border-amber-200",
  [DueBillStatus.PARTIAL]: "bg-blue-50 text-blue-700 border-blue-200",
  [DueBillStatus.PAID]: "bg-emerald-50 text-emerald-700 border-emerald-200",
  [DueBillStatus.ON_HOLD]: "bg-zinc-100 text-zinc-700 border-zinc-200",
  [DueBillStatus.CANCELLED]: "bg-red-50 text-red-700 border-red-200",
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


const DUE_BILL_COLUMNS: GridColumnDef[] = [
  {
    key: "srNo",
    label: "Sr. No.",
    locked: true
  },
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
    label: "Project"
  },
  {
    key: "scheme",
    label: "Scheme"
  },
  {
    key: "raBillNo",
    label: "RA Bill No."
  },
  {
    key: "billDate",
    label: "Bill Date"
  },
  {
    key: "gross",
    label: "Gross"
  },
  {
    key: "sgst",
    label: "SGST"
  },
  {
    key: "cgst",
    label: "CGST"
  },
  {
    key: "billAmt",
    label: "Bill Amt"
  },
  {
    key: "totalBillAmt",
    label: "Total Bill Amt"
  },
  {
    key: "received",
    label: "Received"
  },
  {
    key: "cheque",
    label: "Cheque"
  },
  {
    key: "sd",
    label: "SD"
  },
  {
    key: "itTds",
    label: "IT/TDS"
  },
  {
    key: "pending",
    label: "Pending"
  },
  {
    key: "rcvDate",
    label: "Rcv Date"
  },
  {
    key: "status",
    label: "Status"
  },
  {
    key: "remarks",
    label: "Remarks"
  },
  {
    key: "actions",
    label: "Actions",
    locked: true
  }
];
export function ContractorBillsTable({
  rows,
  page,
  pageSize,
  total,
  totalPages,
  filter,
  projects,
  clients,
  staff,
  agencyRaBillNumbers = [],
  projectBills = [],
}: ContractorBillsTableProps) {
  const router = useRouter();
  const visibility = useColumnVisibility("contractor-bills", DUE_BILL_COLUMNS);

  const [selectedBill, setSelectedBill] = useState<ContractorBillWithComputed | null>(
    null
  );
  const [invoiceBill, setInvoiceBill] = useState<ContractorBillWithComputed | null>(
    null
  );
  const [reminderBill, setReminderBill] = useState<ContractorBillWithComputed | null>(
    null
  );
  const [createBillOpen, setCreateBillOpen] = useState(false);

  const typedRows = rows as ContractorBillWithComputed[];

  function buildQueryString(newPage: number): string {
    const params = new URLSearchParams();
    if (filter.search) params.set("search", filter.search);
    if (filter.regionId) params.set("regionId", filter.regionId);
    if (filter.clientId) params.set("clientId", filter.clientId);
    if (filter.projectId) params.set("projectId", filter.projectId);
    if (filter.status) params.set("status", filter.status);
    if (filter.scheme) params.set("scheme", filter.scheme);
    if (newPage > 1) params.set("page", String(newPage));
    return params.toString() ? `?${params.toString()}` : "";
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-zinc-600">Consultancy Bills records</h2>
        <ColumnVisibilityMenu columns={DUE_BILL_COLUMNS} visibility={visibility} />
        <Button size="sm" onClick={() => setCreateBillOpen(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          New bill
        </Button>
      </div>

      {typedRows.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileSpreadsheet className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">No Consultancy Bill records</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500 mb-4">
              Add a bill to start tracking consultancy billing status.
            </p>
            <Button size="sm" onClick={() => setCreateBillOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New bill
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden shadow-sm">
          <div className="max-h-[70vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("srNo") && (
<TableHead className="whitespace-nowrap">Sr. No.</TableHead>
)}
                {visibility.isVisible("region") && (
<TableHead className="whitespace-nowrap">Region</TableHead>
)}
                {visibility.isVisible("client") && (
<TableHead className="whitespace-nowrap">Client</TableHead>
)}
                {visibility.isVisible("project") && (
<TableHead className="whitespace-nowrap">Project</TableHead>
)}
                {visibility.isVisible("scheme") && (
<TableHead className="whitespace-nowrap">Scheme</TableHead>
)}
                {visibility.isVisible("raBillNo") && (
<TableHead className="whitespace-nowrap">RA Bill No.</TableHead>
)}
                {visibility.isVisible("billDate") && (
<TableHead className="whitespace-nowrap">Bill Date</TableHead>
)}
                {visibility.isVisible("gross") && (
<TableHead className="whitespace-nowrap text-right">Gross</TableHead>
)}
                {visibility.isVisible("sgst") && (
<TableHead className="whitespace-nowrap text-right">SGST</TableHead>
)}
                {visibility.isVisible("cgst") && (
<TableHead className="whitespace-nowrap text-right">CGST</TableHead>
)}
                {visibility.isVisible("billAmt") && (
<TableHead className="whitespace-nowrap text-right">Bill Amt</TableHead>
)}
                {visibility.isVisible("totalBillAmt") && (
<TableHead className="whitespace-nowrap text-right">Total Bill</TableHead>
)}
                {visibility.isVisible("received") && (
<TableHead className="whitespace-nowrap text-right">Received</TableHead>
)}
                {visibility.isVisible("cheque") && (
<TableHead className="whitespace-nowrap text-right">Cheque</TableHead>
)}
                {visibility.isVisible("sd") && (
<TableHead className="whitespace-nowrap text-right">SD</TableHead>
)}
                {visibility.isVisible("itTds") && (
<TableHead className="whitespace-nowrap text-right">IT/TDS</TableHead>
)}
                {visibility.isVisible("pending") && (
<TableHead className="whitespace-nowrap text-right">Pending</TableHead>
)}
                {visibility.isVisible("rcvDate") && (
<TableHead className="whitespace-nowrap">Rcv Date</TableHead>
)}
                {visibility.isVisible("status") && (
<TableHead className="whitespace-nowrap">Status</TableHead>
)}
                {visibility.isVisible("remarks") && (
<TableHead className="whitespace-nowrap">Remarks</TableHead>
)}
                {visibility.isVisible("actions") && (
<TableHead className="whitespace-nowrap text-right">Actions</TableHead>
)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {typedRows.map((row, index) => (
                <TableRow
                  key={row.id}
                  onClick={() => setSelectedBill(row)}
                  className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                >
                  {visibility.isVisible("srNo") && (
<TableCell className="whitespace-nowrap font-medium">
                    {(page - 1) * pageSize + index + 1}
                  </TableCell>
)}
                  {visibility.isVisible("region") && (
<TableCell className="whitespace-nowrap">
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
                  {visibility.isVisible("scheme") && (
<TableCell className="whitespace-nowrap">{row.scheme}</TableCell>
)}
                  {visibility.isVisible("raBillNo") && (
<TableCell className="whitespace-nowrap">{row.raBillNumber ?? "—"}</TableCell>
)}
                  {visibility.isVisible("billDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.billDate)}
                  </TableCell>
)}
                  {visibility.isVisible("gross") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.grossAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("sgst") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.sgst)}
                  </TableCell>
)}
                  {visibility.isVisible("cgst") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.cgst)}
                  </TableCell>
)}
                  {visibility.isVisible("billAmt") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.billAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("totalBillAmt") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {(() => {
                      const amt = resolveBillCertifiedAmount(row);
                      return amt > 0 ? formatMoney(amt) : "—";
                    })()}
                  </TableCell>
)}
                  {visibility.isVisible("received") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.receivedAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("cheque") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.chequeAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("sd") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.sd)}
                  </TableCell>
)}
                  {visibility.isVisible("itTds") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.itTds)}
                  </TableCell>
)}
                  {visibility.isVisible("pending") && (
<TableCell className="whitespace-nowrap text-right font-mono font-medium text-amber-700">
                    {formatMoney(row.pendingAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("rcvDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.receiveDate)}
                  </TableCell>
)}
                  {visibility.isVisible("status") && (
<TableCell className="whitespace-nowrap">
                    <Badge
                      variant="outline"
                      className={statusVariantMap[row.computedStatus]}
                    >
                      {row.computedStatus.toLowerCase().replace(/_/g, " ")}
                    </Badge>
                  </TableCell>
)}
                  {visibility.isVisible("remarks") && (
<TableCell className="max-w-xs truncate">
                    {row.remarks ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("actions") && (
<TableCell
                    className="whitespace-nowrap text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex gap-1 justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedBill(row);
                        }}
                        title="View / Edit bill"
                      >
                        View / Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInvoiceBill(row);
                        }}
                        title="Generate invoice"
                      >
                        <FileText className="h-3.5 w-3.5 text-blue-600" />
                      </Button>
                      {(row.computedStatus === "PENDING" || row.computedStatus === "PARTIAL") && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReminderBill(row);
                          }}
                          title="Generate reminder letter"
                        >
                          <MailWarning className="h-3.5 w-3.5 text-amber-600" />
                        </Button>
                      )}
                    </div>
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
                router.push(`/dashboard/contractor-bills${buildQueryString(page - 1)}`)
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
                router.push(`/dashboard/contractor-bills${buildQueryString(page + 1)}`)
              }
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {selectedBill && (
        <ContractorBillForm
          bill={selectedBill}
          mode="edit"
          projects={projects}
          clients={clients}
          projectBills={projectBills}
          agencyRaBillNumbers={agencyRaBillNumbers}
          onClose={() => setSelectedBill(null)}
        />
      )}

      {createBillOpen && (
        <ContractorBillForm
          mode="create"
          projects={projects}
          clients={clients}
          projectBills={projectBills}
          agencyRaBillNumbers={agencyRaBillNumbers}
          onClose={() => setCreateBillOpen(false)}
        />
      )}

      {invoiceBill && (
        <InvoiceDialog
          bill={invoiceBill as unknown as Parameters<typeof InvoiceDialog>[0]["bill"]}
          onClose={() => setInvoiceBill(null)}
        />
      )}

      {reminderBill && (
        <ReminderLetterDialog
          bill={reminderBill as unknown as Parameters<typeof ReminderLetterDialog>[0]["bill"]}
          onClose={() => setReminderBill(null)}
        />
      )}

    </div>
  );
}

export function ContractorBillsTableSkeleton() {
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
