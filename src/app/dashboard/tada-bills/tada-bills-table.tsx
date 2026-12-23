"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, Pencil, CheckCircle, Send, Loader2 } from "lucide-react";
import { submitTadaClaim } from "@/lib/actions/tada-bills";
import { toast } from "sonner";
import { TadaClaimEditForm, TadaApprovalActions } from "./tada-bills-form";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface TadaClaimRow {
  id: string;
  staffId: string;
  tourPurpose: string;
  fromDate: Date;
  toDate: Date;
  location: string;
  totalClaimAmount: unknown;
  approvedAmount: unknown;
  status: string;
  advanceAmount: unknown;
  travelExpense: unknown;
  accommodationExp: unknown;
  foodExpense: unknown;
  localConveyance: unknown;
  otherExpense: unknown;
  staff: { id: string; name: string; designation: string | null };
  createdAt: Date;
}

const statusColors: Record<string, string> = {
  DRAFT: "bg-zinc-100 text-zinc-700",
  SUBMITTED: "bg-blue-50 text-blue-700",
  MANAGER_APPROVED: "bg-emerald-50 text-emerald-700",
  MANAGER_REJECTED: "bg-red-50 text-red-700",
  ACCOUNTS_VERIFIED: "bg-emerald-50 text-emerald-700",
  ACCOUNTS_QUERY: "bg-amber-50 text-amber-700",
  FINANCE_APPROVED: "bg-emerald-50 text-emerald-700",
  PAID: "bg-green-100 text-green-800",
};

const statusLabels: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  MANAGER_APPROVED: "Manager Approved",
  MANAGER_REJECTED: "Rejected",
  ACCOUNTS_VERIFIED: "Accounts Verified",
  ACCOUNTS_QUERY: "Accounts Query",
  FINANCE_APPROVED: "Finance Approved",
  PAID: "Paid",
};


const TADA_COLUMNS: GridColumnDef[] = [
  {
    key: "employee",
    label: "Employee",
    locked: true
  },
  {
    key: "expSummary",
    label: "Exp Summary"
  },
  {
    key: "from",
    label: "From"
  },
  {
    key: "to",
    label: "To"
  },
  {
    key: "location",
    label: "Location"
  },
  {
    key: "total",
    label: "Claimed ₹"
  },
  {
    key: "approved",
    label: "Approved ₹"
  },
  {
    key: "advance",
    label: "Advance ₹"
  },
  {
    key: "status",
    label: "Status",
    locked: true
  },
  {
    key: "actions",
    label: "Actions",
    locked: true
  }
];
export function TadaClaimTable({
  claims,
  total,
  page,
  pageSize,
  staff,
  regions,
  cities,
  userRole,
  isAdmin = true,
  currentStaff = null,
  teamStaffIds = [],
}: {
  claims: TadaClaimRow[];
  total: number;
  page: number;
  pageSize: number;
  staff: { id: string; name: string }[];
  regions: { id: string; name: string }[];
  cities: { id: string; name: string }[];
  userRole: string;
  isAdmin?: boolean;
  currentStaff?: { id: string; name: string; regionId?: string | null } | null;
  teamStaffIds?: string[];
}) {
  const [editClaim, setEditClaim] = useState<TadaClaimRow | null>(null);
  const [approvalClaim, setApprovalClaim] = useState<TadaClaimRow | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const router = useRouter();
  const visibility = useColumnVisibility("tada-bills", TADA_COLUMNS);

  const totalPages = Math.ceil(total / pageSize);

  async function handleSubmitClaim(id: string) {
    setSubmittingId(id);
    const res = await submitTadaClaim(id);
    setSubmittingId(null);
    if (!res.success) {
      toast.error(res.error ?? "Failed to submit claim");
      return;
    }
    toast.success("Claim submitted for approval");
    if (res.data?.warning) toast.warning(res.data.warning);
    router.refresh();
  }

  if (claims.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 text-center">
        <p className="text-sm text-zinc-500">No TADA claims found.</p>
        <p className="mt-1 text-xs text-zinc-500">
          Create a new claim to get started.
        </p>
      </div>
    );
  }

  // Non-admins may only edit/submit their own claims.
  const isOwn = (claim: TadaClaimRow) => isAdmin || claim.staffId === currentStaff?.id;
  const canEdit = (claim: TadaClaimRow) =>
    isOwn(claim) &&
    (claim.status === "DRAFT" || claim.status === "MANAGER_REJECTED" || claim.status === "ACCOUNTS_QUERY");
  // Mirror the server stage rules: ADMIN may act at every stage; a reporting
  // manager only at the manager-review stage, on direct reports' claims.
  const canApprove = (claim: TadaClaimRow) =>
    (userRole === "ADMIN" &&
      (claim.status === "SUBMITTED" || claim.status === "MANAGER_APPROVED" ||
        claim.status === "ACCOUNTS_VERIFIED" || claim.status === "FINANCE_APPROVED")) ||
    (claim.status === "SUBMITTED" &&
      claim.staffId !== currentStaff?.id &&
      teamStaffIds.includes(claim.staffId));

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <ColumnVisibilityMenu columns={TADA_COLUMNS} visibility={visibility} />
      </div>
      <div className="overflow-hidden rounded-lg border">
        <div className="max-h-[60vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("employee") && (
<TableHead className="whitespace-nowrap">Employee</TableHead>
)}
                {visibility.isVisible("expSummary") && (
<TableHead className="whitespace-nowrap">Exp Summary</TableHead>
)}
                {visibility.isVisible("from") && (
<TableHead className="whitespace-nowrap">From</TableHead>
)}
                {visibility.isVisible("to") && (
<TableHead className="whitespace-nowrap">To</TableHead>
)}
                {visibility.isVisible("location") && (
<TableHead className="whitespace-nowrap">Location</TableHead>
)}
                {visibility.isVisible("total") && (
<TableHead className="whitespace-nowrap">Claimed ₹</TableHead>
)}
                {visibility.isVisible("approved") && (
<TableHead className="whitespace-nowrap">Approved ₹</TableHead>
)}
                {visibility.isVisible("advance") && (
<TableHead className="whitespace-nowrap">Advance ₹</TableHead>
)}
                {visibility.isVisible("status") && (
<TableHead className="whitespace-nowrap">Status</TableHead>
)}
                {visibility.isVisible("actions") && (
<TableHead className="whitespace-nowrap">Actions</TableHead>
)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {claims.map((claim) => (
                <TableRow
                  key={claim.id}
                  onClick={() => setEditClaim(claim)}
                  className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                >
                  {visibility.isVisible("employee") && (
<TableCell className="whitespace-nowrap font-medium text-zinc-900">
                    {claim.staff.name}
                  </TableCell>
)}
                  {visibility.isVisible("expSummary") && (
<TableCell className="max-w-48 truncate">
                    {claim.tourPurpose}
                  </TableCell>
)}
                  {visibility.isVisible("from") && (
<TableCell className="whitespace-nowrap text-zinc-500">
                    {new Date(claim.fromDate).toLocaleDateString("en-IN")}
                  </TableCell>
)}
                  {visibility.isVisible("to") && (
<TableCell className="whitespace-nowrap text-zinc-500">
                    {new Date(claim.toDate).toLocaleDateString("en-IN")}
                  </TableCell>
)}
                  {visibility.isVisible("location") && (
<TableCell className="whitespace-nowrap">{claim.location}</TableCell>
)}
                  {visibility.isVisible("total") && (
<TableCell className="whitespace-nowrap font-medium">
                    {Number(claim.totalClaimAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </TableCell>
)}
                  {visibility.isVisible("approved") && (
<TableCell
                    className={`whitespace-nowrap font-medium ${
                      claim.approvedAmount != null &&
                      Number(claim.approvedAmount) < Number(claim.totalClaimAmount)
                        ? "text-amber-700"
                        : claim.approvedAmount != null
                        ? "text-emerald-700"
                        : "text-zinc-400"
                    }`}
                    title={
                      claim.approvedAmount != null &&
                      Number(claim.approvedAmount) < Number(claim.totalClaimAmount)
                        ? `Partial approval — ₹${(
                            Number(claim.totalClaimAmount) -
                            Number(claim.approvedAmount)
                          ).toFixed(2)} disallowed`
                        : undefined
                    }
                  >
                    {claim.approvedAmount != null
                      ? Number(claim.approvedAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })
                      : "—"}
                  </TableCell>
)}
                  {visibility.isVisible("advance") && (
<TableCell className="whitespace-nowrap text-zinc-500">
                    {claim.advanceAmount ? Number(claim.advanceAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 }) : "—"}
                  </TableCell>
)}
                  {visibility.isVisible("status") && (
<TableCell className="whitespace-nowrap">
                    <span
                      className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${statusColors[claim.status] ?? "bg-zinc-100 text-zinc-600"}`}
                    >
                      {statusLabels[claim.status] ?? claim.status}
                    </span>
                  </TableCell>
)}
                  {visibility.isVisible("actions") && (
<TableCell
                    className="whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex gap-1">
                      {claim.status === "DRAFT" && isOwn(claim) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                          disabled={submittingId === claim.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSubmitClaim(claim.id);
                          }}
                          title="Submit claim for approval"
                        >
                          {submittingId === claim.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5 mr-1" />
                          )}
                          Submit
                        </Button>
                      )}
                      {canEdit(claim) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditClaim(claim);
                          }}
                          title="Edit claim"
                        >
                          Edit
                        </Button>
                      )}
                      {canApprove(claim) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0"
                          onClick={(e) => {
                            e.stopPropagation();
                            setApprovalClaim(claim);
                          }}
                          title="Approve claim"
                        >
                          <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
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
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-zinc-500">
            Showing {(page - 1) * pageSize + 1}–
            {Math.min(page * pageSize, total)} of {total}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => {
                const params = new URLSearchParams(window.location.search);
                params.set("page", String(page - 1));
                window.location.search = params.toString();
              }}
            >
              <ChevronLeft className="mr-1 h-3.5 w-3.5" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => {
                const params = new URLSearchParams(window.location.search);
                params.set("page", String(page + 1));
                window.location.search = params.toString();
              }}
            >
              Next
              <ChevronRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      {editClaim && (
        <TadaClaimEditForm
          claim={editClaim}
          staff={staff}
          regions={regions}
          cities={cities}
          isAdmin={isAdmin}
          currentStaff={currentStaff}
          onClose={() => setEditClaim(null)}
        />
      )}

      {approvalClaim && (
        <TadaApprovalActions
          claim={approvalClaim}
          onClose={() => setApprovalClaim(null)}
        />
      )}

    </div>
  );
}
