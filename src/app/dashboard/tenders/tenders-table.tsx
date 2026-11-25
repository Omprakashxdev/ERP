"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Decimal } from "@prisma/client/runtime/library";
import { TenderStatus } from "@prisma/client";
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
import { TenderFilterInput } from "@/lib/schemas/tender";
import { TenderWithComputed } from "@/types/tender";
import { TenderForm } from "./tender-form";
import type { MasterData } from "@/lib/master-data";
import { withBasePath } from "@/lib/base-path";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
} from "lucide-react";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface TendersTableProps {
  rows: unknown[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  filter: TenderFilterInput;
  masters?: MasterData;
}

const statusVariantMap: Record<TenderStatus, string> = {
  [TenderStatus.UNDER_PREPARATION]:
    "bg-zinc-100 text-zinc-700 border-zinc-200",
  [TenderStatus.SUBMITTED]: "bg-blue-50 text-blue-700 border-blue-200",
  [TenderStatus.UNDER_EVALUATION]:
    "bg-amber-50 text-amber-700 border-amber-200",
  [TenderStatus.WON]: "bg-emerald-50 text-emerald-700 border-emerald-200",
  [TenderStatus.LOST]: "bg-red-50 text-red-700 border-red-200",
  [TenderStatus.WITHDRAWN]: "bg-zinc-100 text-zinc-700 border-zinc-200",
  [TenderStatus.CANCELLED]: "bg-red-50 text-red-700 border-red-200",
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


const TENDER_COLUMNS: GridColumnDef[] = [
  {
    key: "date",
    label: "Date"
  },
  {
    key: "status",
    label: "Status"
  },
  {
    key: "tender",
    label: "Tender",
    locked: true
  },
  {
    key: "tenderId",
    label: "Tender ID"
  },
  {
    key: "department",
    label: "Department"
  },
  {
    key: "client",
    label: "Client"
  },
  {
    key: "location",
    label: "Location"
  },
  {
    key: "platform",
    label: "Platform"
  },
  {
    key: "workName",
    label: "Work Name"
  },
  {
    key: "type",
    label: "Type"
  },
  {
    key: "service",
    label: "Service"
  },
  {
    key: "biddingLastDate",
    label: "Bidding Last Date"
  },
  {
    key: "opening",
    label: "Opening"
  },
  {
    key: "tenderFee",
    label: "Tender Fee"
  },
  {
    key: "emd",
    label: "EMD"
  },
  {
    key: "sdAmount",
    label: "SD Amount (₹)"
  },
  {
    key: "sdDate",
    label: "SD Date"
  },
  {
    key: "sdMode",
    label: "SD Mode"
  },
  {
    key: "sdInstrumentNo",
    label: "SD Inst. No."
  },
  {
    key: "tenderFeeInstrumentNo",
    label: "Tender Fee Inst. No."
  },
  {
    key: "emdInstrumentNo",
    label: "EMD Inst. No."
  },
  {
    key: "sdAmountDate",
    label: "Security Deposit EMD Return & Collection Date"
  },
  {
    key: "l1Doc",
    label: "L1"
  },
  {
    key: "l2Doc",
    label: "L2"
  },
  {
    key: "l3Doc",
    label: "L3"
  },
  {
    key: "actions",
    label: "Actions",
    locked: true
  }
];
export function TendersTable({
  rows,
  page,
  pageSize,
  total,
  totalPages,
  filter,
  masters,
}: TendersTableProps) {
  const router = useRouter();
  const visibility = useColumnVisibility("tenders", TENDER_COLUMNS);

  const [selectedTender, setSelectedTender] =
    useState<TenderWithComputed | null>(null);
  const [createTenderOpen, setCreateTenderOpen] = useState(false);

  const typedRows = rows as TenderWithComputed[];

  function buildQueryString(newPage: number): string {
    const params = new URLSearchParams();
    if (filter.search) params.set("search", filter.search);
    if (filter.status) params.set("status", filter.status);
    if (filter.workType) params.set("workType", filter.workType);
    if (filter.serviceType) params.set("serviceType", filter.serviceType);
    if (filter.state?.trim()) params.set("state", filter.state.trim());
    if (filter.city?.trim()) params.set("city", filter.city.trim());
    if (filter.platform?.trim())
      params.set("platform", filter.platform.trim());
    if (filter.fromDate)
      params.set("fromDate", filter.fromDate.toISOString().split("T")[0]);
    if (filter.toDate)
      params.set("toDate", filter.toDate.toISOString().split("T")[0]);
    if (newPage > 1) params.set("page", String(newPage));
    return params.toString() ? `?${params.toString()}` : "";
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-zinc-600">Tender records</h2>
        <ColumnVisibilityMenu columns={TENDER_COLUMNS} visibility={visibility} />
        <Button size="sm" onClick={() => setCreateTenderOpen(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          New tender
        </Button>
      </div>

      {typedRows.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <FileSpreadsheet className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">No tender records</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500 mb-4">
              Add a tender to start tracking bidding, EMD, and price comparison.
            </p>
            <Button size="sm" onClick={() => setCreateTenderOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New tender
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
                {visibility.isVisible("status") && (
<TableHead className="whitespace-nowrap">Status</TableHead>
)}
                {visibility.isVisible("tender") && (
<TableHead className="whitespace-nowrap">Tender</TableHead>
)}
                {visibility.isVisible("tenderId") && (
<TableHead className="whitespace-nowrap">Tender ID</TableHead>
)}
                {visibility.isVisible("department") && (
<TableHead className="whitespace-nowrap">Department</TableHead>
)}
                {visibility.isVisible("client") && (
<TableHead className="whitespace-nowrap">Client</TableHead>
)}
                {visibility.isVisible("location") && (
<TableHead className="whitespace-nowrap">Location</TableHead>
)}
                {visibility.isVisible("platform") && (
<TableHead className="whitespace-nowrap">Platform</TableHead>
)}
                {visibility.isVisible("workName") && (
<TableHead className="whitespace-nowrap">Work Name</TableHead>
)}
                {visibility.isVisible("type") && (
<TableHead className="whitespace-nowrap">Type</TableHead>
)}
                {visibility.isVisible("service") && (
<TableHead className="whitespace-nowrap">Service</TableHead>
)}
                {visibility.isVisible("biddingLastDate") && (
<TableHead className="whitespace-nowrap">
                  Bidding Last Date
                </TableHead>
)}
                {visibility.isVisible("opening") && (
<TableHead className="whitespace-nowrap">Opening</TableHead>
)}
                {visibility.isVisible("tenderFee") && (
<TableHead className="whitespace-nowrap text-right">
                  Tender Fee
                </TableHead>
)}
                {visibility.isVisible("emd") && (
<TableHead className="whitespace-nowrap text-right">
                  EMD
                </TableHead>
)}
                {visibility.isVisible("sdAmount") && (
<TableHead className="whitespace-nowrap text-right">
                  SD Amount (₹)
                </TableHead>
)}
                {visibility.isVisible("sdDate") && (
<TableHead className="whitespace-nowrap">
                  SD Date
                </TableHead>
)}
                {visibility.isVisible("sdMode") && (
<TableHead className="whitespace-nowrap">
                  SD Mode
                </TableHead>
)}
                {visibility.isVisible("sdInstrumentNo") && (
<TableHead className="whitespace-nowrap">
                  SD Inst. No.
                </TableHead>
)}
                {visibility.isVisible("tenderFeeInstrumentNo") && (
<TableHead className="whitespace-nowrap">
                  Tender Fee Inst. No.
                </TableHead>
)}
                {visibility.isVisible("emdInstrumentNo") && (
<TableHead className="whitespace-nowrap">
                  EMD Inst. No.
                </TableHead>
)}
                {visibility.isVisible("sdAmountDate") && (
<TableHead className="whitespace-nowrap">
                  Security Deposit EMD Return & Collection Date
                </TableHead>
)}
                {visibility.isVisible("l1Doc") && (
<TableHead className="whitespace-nowrap text-right">
                  L1
                </TableHead>
)}
                {visibility.isVisible("l2Doc") && (
<TableHead className="whitespace-nowrap text-right">
                  L2
                </TableHead>
)}
                {visibility.isVisible("l3Doc") && (
<TableHead className="whitespace-nowrap text-right">
                  L3
                </TableHead>
)}
                {visibility.isVisible("actions") && (
<TableHead className="whitespace-nowrap text-right">
                  Actions
                </TableHead>
)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {typedRows.map((row) => (
                <TableRow 
                  key={row.id}
                  onClick={() => setSelectedTender(row)}
                  className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                >
                  {visibility.isVisible("date") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.tenderDate)}
                  </TableCell>
)}
                  {visibility.isVisible("status") && (
<TableCell className="whitespace-nowrap">
                    <Badge
                      variant="outline"
                      className={statusVariantMap[row.status]}
                    >
                      {formatEnum(row.status)}
                    </Badge>
                  </TableCell>
)}
                  {visibility.isVisible("tender") && (
<TableCell className="max-w-[28rem] font-medium">
                    <span className="line-clamp-2" title={row.name}>
                      {row.name}
                    </span>
                  </TableCell>
)}
                  {visibility.isVisible("tenderId") && (
<TableCell className="whitespace-nowrap">
                    {row.tenderId ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("department") && (
<TableCell className="whitespace-nowrap">
                    {row.department ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("client") && (
<TableCell className="max-w-xs truncate">
                    {row.client?.name ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("location") && (
<TableCell className="whitespace-nowrap">
                    {[row.city, row.state].filter(Boolean).join(", ") || "—"}
                  </TableCell>
)}
                  {visibility.isVisible("platform") && (
<TableCell className="whitespace-nowrap">
                    {row.platform ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("workName") && (
<TableCell className="max-w-xs truncate">
                    {row.workName ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("type") && (
<TableCell className="whitespace-nowrap">
                    {formatEnum(row.workType)}
                  </TableCell>
)}
                  {visibility.isVisible("service") && (
<TableCell className="whitespace-nowrap">
                    {formatEnum(row.serviceType)}
                  </TableCell>
)}
                  {visibility.isVisible("biddingLastDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.biddingLastDate)}
                  </TableCell>
)}
                  {visibility.isVisible("opening") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.dateOfOpening)}
                  </TableCell>
)}
                  {visibility.isVisible("tenderFee") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.tenderFeeAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("emd") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.emdAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("sdAmount") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatMoney(row.securityDepositAmount)}
                  </TableCell>
)}
                  {visibility.isVisible("sdDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.securityDepositDate)}
                  </TableCell>
)}
                  {visibility.isVisible("sdMode") && (
<TableCell className="whitespace-nowrap">
                    {row.securityDepositMode ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("sdInstrumentNo") && (
<TableCell className="whitespace-nowrap">
                    {row.securityDepositInstrumentNumber ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("tenderFeeInstrumentNo") && (
<TableCell className="whitespace-nowrap">
                    {row.tenderFeeInstrumentNumber ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("emdInstrumentNo") && (
<TableCell className="whitespace-nowrap">
                    {row.emdInstrumentNumber ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("sdAmountDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.securityDepositAmountDate)}
                  </TableCell>
)}
                  {([
                    { level: "L1", docPath: row.l1DocumentPath },
                    { level: "L2", docPath: row.l2DocumentPath },
                    { level: "L3", docPath: row.l3DocumentPath },
                  ] as const).map(({ level, docPath }) => (
                    <>{visibility.isVisible(`${level.toLowerCase()}Doc`) && (
<TableCell
                      key={level}
                      className="whitespace-nowrap text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {docPath ? (
                        <a
                          href={withBasePath(
                            `/api/tender-documents?path=${encodeURIComponent(docPath)}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`View ${level} Document`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 text-blue-600 hover:text-blue-700"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </a>
                      ) : (
                        "—"
                      )}
                    </TableCell>
)}</>
                  ))}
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
                        setSelectedTender(row);
                      }}
                      title="View / Edit tender"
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
                router.push(`/dashboard/tenders${buildQueryString(page - 1)}`)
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
                router.push(`/dashboard/tenders${buildQueryString(page + 1)}`)
              }
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {selectedTender && (
        <TenderForm
          tender={selectedTender}
          mode="edit"
          masters={masters}
          onClose={() => setSelectedTender(null)}
        />
      )}

      {createTenderOpen && (
        <TenderForm mode="create" masters={masters} onClose={() => setCreateTenderOpen(false)} />
      )}
    </div>
  );
}

export function TendersTableSkeleton() {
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
