"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Decimal } from "@prisma/client/runtime/library";
import { AssetStatus } from "@prisma/client";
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
import { AssetFilterInput } from "@/lib/schemas/asset";
import { AssetWithComputed } from "@/types/assets";
import { AssetForm } from "./asset-form";
import { documentDisplayName } from "@/components/ui/file-upload-field";
import { AssetTransferDialog } from "./asset-transfer-dialog";
import { AssetMovementHistory } from "./asset-movement-history";
import { AssetImagesDialog } from "@/components/asset-images";
import type { MasterData } from "@/lib/master-data";
import {
  ChevronLeft,
  ChevronRight,
  Box,
  Pencil,
  Plus,
  ArrowRightLeft,
  History,
  FileText,
  Images,
} from "lucide-react";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface AssetsTableProps {
  rows: unknown[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  filter: AssetFilterInput;
  masters?: MasterData;
  staff?: { id: string; name: string }[];
  regions?: { id: string; name: string }[];
}

const statusVariantMap: Record<AssetStatus, string> = {
  [AssetStatus.AVAILABLE]: "bg-emerald-50 text-emerald-700 border-emerald-200",
  [AssetStatus.ASSIGNED]: "bg-blue-50 text-blue-700 border-blue-200",
  [AssetStatus.UNDER_MAINTENANCE]:
    "bg-amber-50 text-amber-700 border-amber-200",
  [AssetStatus.DISPOSED]: "bg-zinc-100 text-zinc-700 border-zinc-200",
  [AssetStatus.NOT_WORKING]: "bg-red-50 text-red-700 border-red-200",
};

function formatEnum(value: string | null | undefined): string {
  if (!value) return "—";
  return value.toLowerCase().replace(/_/g, " ");
}

function formatQuantity(
  value: Decimal | string | number | null | undefined
): string {
  if (value === null || value === undefined) return "—";
  const num = typeof value === "string" ? Number(value) : Number(value);
  return num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}


const ASSET_COLUMNS: GridColumnDef[] = [
  {
    key: "itemCode",
    label: "Item Code",
    locked: true
  },
  {
    key: "securityCode",
    label: "Security Code"
  },
  {
    key: "name",
    label: "Name",
    locked: true
  },
  {
    key: "category",
    label: "Category"
  },
  {
    key: "makeModel",
    label: "Make / Model"
  },
  {
    key: "year",
    label: "Year"
  },
  {
    key: "qty",
    label: "Qty"
  },
  {
    key: "remaining",
    label: "Remaining"
  },
  {
    key: "regionOffice",
    label: "Region / Office"
  },
  {
    key: "assignee",
    label: "Assignee"
  },
  {
    key: "responsible",
    label: "Responsible"
  },
  {
    key: "currentHolder",
    label: "Current Holder"
  },
  {
    key: "billsWarranty",
    label: "Bills & Warranty"
  },
  {
    key: "photos",
    label: "Photos"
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
export function AssetsTable({
  rows,
  page,
  pageSize,
  total,
  totalPages,
  filter,
  masters,
  staff,
  regions,
}: AssetsTableProps) {
  const router = useRouter();
  const visibility = useColumnVisibility("assets", ASSET_COLUMNS);

  const [selectedAsset, setSelectedAsset] = useState<AssetWithComputed | null>(
    null
  );
  const [createAssetOpen, setCreateAssetOpen] = useState(false);
  const [transferAsset, setTransferAsset] = useState<AssetWithComputed | null>(null);
  const [historyAsset, setHistoryAsset] = useState<AssetWithComputed | null>(null);
  const [photoAsset, setPhotoAsset] = useState<AssetWithComputed | null>(null);

  const typedRows = rows as AssetWithComputed[];

  function buildQueryString(newPage: number): string {
    const params = new URLSearchParams();
    if (filter.search) params.set("search", filter.search);
    if (filter.category) params.set("category", filter.category);
    if (filter.status) params.set("status", filter.status);
    if (filter.yearOfPurchase)
      params.set("yearOfPurchase", String(filter.yearOfPurchase));
    if (filter.regionId) params.set("regionId", filter.regionId);
    if (newPage > 1) params.set("page", String(newPage));
    return params.toString() ? `?${params.toString()}` : "";
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-zinc-600">Assets</h2>
        <ColumnVisibilityMenu columns={ASSET_COLUMNS} visibility={visibility} />
        <Button size="sm" onClick={() => setCreateAssetOpen(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          New asset
        </Button>
      </div>

      {typedRows.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Box className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">No assets</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500 mb-4">
              Add an asset to start tracking item codes, assignments, and
              warranty documents.
            </p>
            <Button size="sm" onClick={() => setCreateAssetOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New asset
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden shadow-sm">
          <div className="max-h-[70vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("itemCode") && (
<TableHead className="whitespace-nowrap">Item Code</TableHead>
)}
                {visibility.isVisible("securityCode") && (
<TableHead className="whitespace-nowrap">Security Code</TableHead>
)}
                {visibility.isVisible("name") && (
<TableHead className="whitespace-nowrap">Name</TableHead>
)}
                {visibility.isVisible("category") && (
<TableHead className="whitespace-nowrap">Category</TableHead>
)}
                {visibility.isVisible("makeModel") && (
<TableHead className="whitespace-nowrap">Make / Model</TableHead>
)}
                {visibility.isVisible("year") && (
<TableHead className="whitespace-nowrap">Year</TableHead>
)}
                {visibility.isVisible("qty") && (
<TableHead className="whitespace-nowrap text-right">Qty</TableHead>
)}
                {visibility.isVisible("remaining") && (
<TableHead className="whitespace-nowrap text-right">Remaining</TableHead>
)}
                {visibility.isVisible("regionOffice") && (
<TableHead className="whitespace-nowrap">Region / Office</TableHead>
)}
                {visibility.isVisible("assignee") && (
<TableHead className="whitespace-nowrap">Assignee</TableHead>
)}
                {visibility.isVisible("responsible") && (
<TableHead className="whitespace-nowrap">Responsible</TableHead>
)}
                {visibility.isVisible("currentHolder") && (
<TableHead className="whitespace-nowrap">Current Holder</TableHead>
)}
                {visibility.isVisible("billsWarranty") && (
<TableHead className="whitespace-nowrap">Bills & Warranty</TableHead>
)}
                {visibility.isVisible("photos") && (
<TableHead className="whitespace-nowrap">Photos</TableHead>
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
                  onClick={() => setSelectedAsset(row)}
                  className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                >
                  {visibility.isVisible("itemCode") && (
<TableCell className="whitespace-nowrap font-medium">
                    {row.itemCode}
                  </TableCell>
)}
                  {visibility.isVisible("securityCode") && (
<TableCell className="whitespace-nowrap font-mono text-zinc-600">
                    {row.securityCode || "—"}
                  </TableCell>
)}
                  {visibility.isVisible("name") && (
<TableCell className="whitespace-nowrap font-medium text-zinc-900">{row.name}</TableCell>
)}
                  {visibility.isVisible("category") && (
<TableCell className="whitespace-nowrap">
                    {row.category ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("makeModel") && (
<TableCell className="whitespace-nowrap">
                    {[row.make, row.model].filter(Boolean).join(" / ") || "—"}
                  </TableCell>
)}
                  {visibility.isVisible("year") && (
<TableCell className="whitespace-nowrap font-mono">
                    {row.yearOfPurchase ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("qty") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    {formatQuantity(row.quantity)}
                  </TableCell>
)}
                  {visibility.isVisible("remaining") && (
<TableCell className="whitespace-nowrap text-right font-mono">
                    <span
                      className={
                        Number(row.remainingQuantity) === 0
                          ? "text-red-600 font-semibold"
                          : "text-zinc-700"
                      }
                    >
                      {formatQuantity(row.remainingQuantity)}
                    </span>
                  </TableCell>
)}
                  {visibility.isVisible("regionOffice") && (
<TableCell className="whitespace-nowrap">
                    <div className="flex flex-col">
                      <span className="font-medium text-zinc-800">
                        {row.region?.name || "—"}
                      </span>
                      {row.office && (
                        <span className="text-xs text-zinc-500">{row.office}</span>
                      )}
                    </div>
                  </TableCell>
)}
                  {visibility.isVisible("assignee") && (
<TableCell className="whitespace-nowrap">
                    <div className="flex flex-col">
                      <span className="font-medium text-zinc-800">
                        {row.assignee || "—"}
                      </span>
                      {row.assigneeType && (
                        <span className="text-xs text-zinc-500">
                          {formatEnum(row.assigneeType)}
                        </span>
                      )}
                    </div>
                  </TableCell>
)}
                  {visibility.isVisible("responsible") && (
<TableCell className="whitespace-nowrap">
                    {row.responsiblePerson ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("currentHolder") && (
<TableCell className="whitespace-nowrap">
                    {row.currentHolder?.name ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("billsWarranty") && (
<TableCell
                    className="whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {row.billWarrantyPath ? (
                      <span className="inline-flex max-w-[10rem] items-center gap-1">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                        <span
                          className="truncate text-xs text-zinc-700"
                          title={documentDisplayName(row.billWarrantyPath)}
                        >
                          {documentDisplayName(row.billWarrantyPath)}
                        </span>
                        <a
                          href={row.billWarrantyPath}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 text-xs font-medium text-primary hover:underline"
                          title="View scanned bill or warranty"
                        >
                          View
                        </a>
                      </span>
                    ) : (
                      <span className="text-xs text-zinc-500">No doc</span>
                    )}
                  </TableCell>
)}
                  {visibility.isVisible("photos") && (
<TableCell
                    className="whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(row.images?.length ?? 0) > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPhotoAsset(row);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        title="View asset photos"
                      >
                        <Images className="h-3.5 w-3.5" />
                        {row.images.length}
                      </button>
                    ) : (
                      <span className="text-xs text-zinc-400">—</span>
                    )}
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
                  {visibility.isVisible("actions") && (
<TableCell
                    className="whitespace-nowrap text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedAsset(row);
                        }}
                        title="Edit asset"
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTransferAsset(row);
                        }}
                        title="Transfer / Movement"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHistoryAsset(row);
                        }}
                        title="Movement history"
                      >
                        <History className="h-3.5 w-3.5" />
                      </Button>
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
                router.push(`/dashboard/property${buildQueryString(page - 1)}`)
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
                router.push(`/dashboard/property${buildQueryString(page + 1)}`)
              }
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {selectedAsset && (
        <AssetForm
          asset={selectedAsset}
          mode="edit"
          masters={masters}
          staff={staff}
          regions={regions}
          onClose={() => setSelectedAsset(null)}
        />
      )}

      {transferAsset && staff && (
        <AssetTransferDialog
          asset={transferAsset}
          staff={staff}
          onClose={() => setTransferAsset(null)}
        />
      )}

      {photoAsset && (
        <AssetImagesDialog
          images={photoAsset.images ?? []}
          title={photoAsset.name}
          onClose={() => setPhotoAsset(null)}
        />
      )}

      {historyAsset && (
        <AssetMovementHistory
          assetId={historyAsset.id}
          assetName={historyAsset.name}
          onClose={() => setHistoryAsset(null)}
        />
      )}

      {createAssetOpen && (
        <AssetForm mode="create" masters={masters} staff={staff} regions={regions} onClose={() => setCreateAssetOpen(false)} />
      )}
    </div>
  );
}

export function AssetsTableSkeleton() {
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
