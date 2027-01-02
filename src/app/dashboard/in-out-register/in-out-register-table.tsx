"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
import { InOutRegisterFilterInput } from "@/lib/schemas/in-out-register";
import { InOutRegisterWithComputed } from "@/types/in-out-register";
import {
  getInOutRegisterById,
  deleteInOutRegister,
} from "@/lib/actions/in-out-register";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { InOutRegisterForm } from "./in-out-register-form";
import {
  ChevronLeft,
  ChevronRight,
  ArrowLeftRight,
  Pencil,
  Plus,
  Link2,
  ArrowUpRight,
  Send,
  CheckCircle2,
  Trash2,
} from "lucide-react";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface InOutRegisterTableProps {
  rows: unknown[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  filter: InOutRegisterFilterInput;
  clients: { id: string; name: string; abbreviation: string | null }[];
  projects?: { id: string; name: string; abbreviation: string | null; clientId: string }[];
  departments?: { id: string; name: string }[];
  staff: { id: string; name: string; employeeCode: string | null }[];
  allStaff?: { id: string; name: string; employeeCode: string | null; isActive: boolean }[];
  modes?: { id: string; name: string }[];
  branchCodes?: { id: string; code: string; name: string }[];
  canDelete?: boolean;
  isAdmin?: boolean;
  currentUserStaff?: { id: string; name: string; employeeCode?: string | null } | null;
  currentUserName?: string | null;
}

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function truncate(value: string | null | undefined, max = 40): string {
  if (!value) return "—";
  return value.length > max ? `${value.slice(0, max)}…` : value;
}


const INOUT_COLUMNS: GridColumnDef[] = [
  {
    key: "srNo",
    label: "Sr. No.",
    locked: true
  },
  {
    key: "docDate",
    label: "Doc Date"
  },
  {
    key: "recSentDate",
    label: "Rec. / Sent Date"
  },
  {
    key: "docRefNo",
    label: "Doc Ref. No",
    locked: true
  },
  {
    key: "direction",
    label: "Direction"
  },
  {
    key: "fromTo",
    label: "From / To"
  },
  {
    key: "project",
    label: "Project"
  },
  {
    key: "deptDivision",
    label: "Dept / Division"
  },
  {
    key: "details",
    label: "Details"
  },
  {
    key: "ccMarking",
    label: "CC marking"
  },
  {
    key: "action",
    label: "Action"
  },
  {
    key: "dueDate",
    label: "Due Date"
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
export function InOutRegisterTable({
  rows,
  page,
  pageSize,
  total,
  totalPages,
  filter,
  clients,
  projects,
  departments,
  staff,
  allStaff,
  modes,
  branchCodes,
  canDelete,
  isAdmin,
  currentUserStaff,
  currentUserName,
}: InOutRegisterTableProps) {
  const router = useRouter();
  const visibility = useColumnVisibility("in-out-register", INOUT_COLUMNS);

  const [selectedEntry, setSelectedEntry] =
    useState<InOutRegisterWithComputed | null>(null);
  const [createEntryOpen, setCreateEntryOpen] = useState(false);
  const [createDirection, setCreateDirection] = useState<"INWARD" | "OUTWARD">("INWARD");
  const [replyParentInward, setReplyParentInward] = useState<{
    id: string;
    serialNo?: string | null;
    documentRefNo?: string | null;
    clientId: string;
    department?: string | null;
    details?: string | null;
    project?: { id: string; name: string } | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<InOutRegisterWithComputed | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    const res = await deleteInOutRegister(deleteTarget.id);
    setDeleting(false);
    if (res.success) {
      setDeleteTarget(null);
      router.refresh();
    } else {
      setDeleteError(res.error ?? "Could not delete this entry.");
    }
  }

  const typedRows = rows as InOutRegisterWithComputed[];

  function buildQueryString(newPage: number): string {
    const params = new URLSearchParams();
    if (filter.search) params.set("search", filter.search);
    if (filter.direction) params.set("direction", filter.direction);
    if (filter.clientId) params.set("clientId", filter.clientId);
    if (filter.actionSuggestedStaffId)
      params.set("actionSuggestedStaffId", filter.actionSuggestedStaffId);
    if (filter.ccStaffId) params.set("ccStaffId", filter.ccStaffId);
    if (filter.hasDeadline) params.set("hasDeadline", filter.hasDeadline);
    if (filter.receivedDateFrom)
      params.set(
        "receivedDateFrom",
        filter.receivedDateFrom.toISOString().split("T")[0]
      );
    if (filter.receivedDateTo)
      params.set(
        "receivedDateTo",
        filter.receivedDateTo.toISOString().split("T")[0]
      );
    if (filter.ageDue) params.set("ageDue", filter.ageDue);
    if (newPage > 1) params.set("page", String(newPage));
    return params.toString() ? `?${params.toString()}` : "";
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-zinc-600">Register Records</h2>
        <div className="flex items-center gap-2">
          <ColumnVisibilityMenu columns={INOUT_COLUMNS} visibility={visibility} />
          {filter.direction !== "INWARD" && (
            <Button
              size="sm"
              variant={filter.direction === "OUTWARD" ? "default" : "outline"}
              className={
                filter.direction === "OUTWARD"
                  ? "bg-blue-700 text-white hover:bg-blue-800"
                  : "border-blue-200 text-blue-700 hover:bg-blue-50 hover:text-blue-800"
              }
              onClick={() => {
                setReplyParentInward(null);
                setCreateDirection("OUTWARD");
                setCreateEntryOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New Outward
            </Button>
          )}
          {filter.direction !== "OUTWARD" && (
            <Button
              size="sm"
              className="bg-zinc-900 text-white hover:bg-zinc-800"
              onClick={() => {
                setReplyParentInward(null);
                setCreateDirection("INWARD");
                setCreateEntryOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              New Inward
            </Button>
          )}
        </div>
      </div>

      {typedRows.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <ArrowLeftRight className="h-12 w-12 text-zinc-300" />
            <h3 className="mt-4 text-lg font-medium">No entries</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500 mb-4">
              Add an inward or outward document to start tracking entries.
            </p>
            <div className="flex items-center gap-2">
              {filter.direction === "OUTWARD" ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setReplyParentInward(null);
                    setCreateDirection("OUTWARD");
                    setCreateEntryOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New Outward Entry
                </Button>
              ) : filter.direction === "INWARD" ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setReplyParentInward(null);
                    setCreateDirection("INWARD");
                    setCreateEntryOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New Inward Entry
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    onClick={() => {
                      setReplyParentInward(null);
                      setCreateDirection("INWARD");
                      setCreateEntryOpen(true);
                    }}
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    New Inward
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setReplyParentInward(null);
                      setCreateDirection("OUTWARD");
                      setCreateEntryOpen(true);
                    }}
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    New Outward
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden shadow-sm">
          <div className="max-h-[70vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("srNo") && (
<TableHead className="w-14 text-center whitespace-nowrap">Sr. No.</TableHead>
)}
                {visibility.isVisible("docDate") && (
<TableHead className="whitespace-nowrap">Doc Date</TableHead>
)}
                {visibility.isVisible("recSentDate") && (
<TableHead className="whitespace-nowrap">Rec. / Sent Date</TableHead>
)}
                {visibility.isVisible("docRefNo") && (
<TableHead className="whitespace-nowrap">Doc Ref. No</TableHead>
)}
                {visibility.isVisible("direction") && (
<TableHead className="whitespace-nowrap">Direction</TableHead>
)}
                {visibility.isVisible("fromTo") && (
<TableHead className="whitespace-nowrap">From / To</TableHead>
)}
                {visibility.isVisible("project") && (
<TableHead className="whitespace-nowrap">Project</TableHead>
)}
                {visibility.isVisible("deptDivision") && (
<TableHead className="whitespace-nowrap">Dept / Division</TableHead>
)}
                {visibility.isVisible("details") && (
<TableHead className="whitespace-nowrap">Details</TableHead>
)}
                {visibility.isVisible("ccMarking") && (
<TableHead className="whitespace-nowrap">CC marking</TableHead>
)}
                {visibility.isVisible("action") && (
<TableHead className="whitespace-nowrap">Action</TableHead>
)}
                {visibility.isVisible("dueDate") && (
<TableHead className="whitespace-nowrap">Due Date</TableHead>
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
              {typedRows.map((row, index) => (
                <TableRow
                  key={row.id}
                  onClick={() => setSelectedEntry(row)}
                  className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                >
                  {visibility.isVisible("srNo") && (
<TableCell className="text-center font-mono font-medium text-zinc-700 whitespace-nowrap">
                    {row.serialNo ?? (page - 1) * pageSize + index + 1}
                  </TableCell>
)}
                  {visibility.isVisible("docDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.documentDate)}
                  </TableCell>
)}
                  {visibility.isVisible("recSentDate") && (
<TableCell className="whitespace-nowrap">
                    {formatDate(row.receivedDate)}
                  </TableCell>
)}
                  {visibility.isVisible("docRefNo") && (
<TableCell className="whitespace-nowrap font-medium text-zinc-900">
                    <div className="flex flex-col gap-0.5">
                      <span>{row.documentRefNo || "—"}</span>
                      {row.direction === "INWARD" && row.replies && row.replies.length > 0 && (
                        <div
                          className="flex items-center gap-1 text-xs text-emerald-700 hover:text-emerald-900 hover:underline cursor-pointer"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const rep = row.replies![0];
                            const repRow = typedRows.find((r) => r.id === rep.id);
                            if (repRow) {
                              setSelectedEntry(repRow);
                            } else {
                              const res = await getInOutRegisterById(rep.id);
                              if (res.success && res.data) {
                                setSelectedEntry(res.data as InOutRegisterWithComputed);
                              }
                            }
                          }}
                        >
                          <Link2 className="h-3 w-3 shrink-0" />
                          <span>Replied: {row.replies[0].serialNo || row.replies[0].documentRefNo}</span>
                        </div>
                      )}
                      {row.direction === "OUTWARD" && row.parentInward && (
                        <div
                          className="flex items-center gap-1 text-xs text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const parentRow = typedRows.find((r) => r.id === row.parentInward!.id);
                            if (parentRow) {
                              setSelectedEntry(parentRow);
                            } else {
                              const res = await getInOutRegisterById(row.parentInward!.id);
                              if (res.success && res.data) {
                                setSelectedEntry(res.data as InOutRegisterWithComputed);
                              }
                            }
                          }}
                        >
                          <ArrowUpRight className="h-3 w-3 shrink-0" />
                          <span>Re: {row.parentInward.serialNo || row.parentInward.documentRefNo}</span>
                        </div>
                      )}
                    </div>
                  </TableCell>
)}
                  {visibility.isVisible("direction") && (
<TableCell className="whitespace-nowrap">
                    <Badge
                      variant="outline"
                      className={
                        row.direction === "OUTWARD"
                          ? "text-blue-700 border-blue-200 bg-blue-50/50"
                          : row.direction === "INWARD"
                          ? "text-zinc-700 border-zinc-200"
                          : "text-orange-700 border-orange-200 bg-orange-50/50"
                      }
                    >
                      {row.direction === "OUTWARD"
                        ? "Outward"
                        : row.direction === "INWARD"
                        ? "Inward"
                        : "Unclassified"}
                    </Badge>
                  </TableCell>
)}
                  {visibility.isVisible("fromTo") && (
<TableCell className="whitespace-nowrap font-medium text-zinc-800">
                    {row.client.name}
                  </TableCell>
)}
                  {visibility.isVisible("project") && (
<TableCell className="whitespace-nowrap text-zinc-600 max-w-40 truncate" title={row.project?.name ?? row.parentInward?.project?.name ?? undefined}>
                    {row.project?.name ? (
                      row.project.name
                    ) : row.direction === "OUTWARD" && row.parentInward?.project?.name ? (
                      <span className="text-blue-700" title={`Inherited from Inward ${row.parentInward.serialNo || row.parentInward.documentRefNo || ""}`}>
                        {row.parentInward.project.name}
                      </span>
                    ) : (
                      "—"
                    )}
                  </TableCell>
)}
                  {visibility.isVisible("deptDivision") && (
<TableCell className="whitespace-nowrap text-zinc-600">
                    {row.department || "—"}
                  </TableCell>
)}
                  {visibility.isVisible("details") && (
<TableCell className="max-w-xs truncate">
                    {truncate(row.details)}
                  </TableCell>
)}
                  {visibility.isVisible("ccMarking") && (
<TableCell className="max-w-xs truncate">
                    {row.ccStaffNames || "—"}
                  </TableCell>
)}
                  {visibility.isVisible("action") && (
<TableCell className="whitespace-nowrap">
                    {row.actionSuggestedStaff?.name ?? "—"}
                  </TableCell>
)}
                  {visibility.isVisible("dueDate") && (
<TableCell className="whitespace-nowrap">
                    {row.replyDueDate ? (
                      <span className="text-xs text-amber-800 font-medium">
                        Due: {formatDate(row.replyDueDate)}
                      </span>
                    ) : (
                      "—"
                    )}
                  </TableCell>
)}
                  {visibility.isVisible("status") && (
<TableCell className="whitespace-nowrap">
                    {row.direction === "OUTWARD" ? (
                      <Badge variant="outline" className="border-blue-200 text-blue-700 bg-blue-50 font-medium">
                        Dispatched
                      </Badge>
                    ) : row.isReplied ? (
                      <Badge variant="outline" className="border-emerald-300 text-emerald-800 bg-emerald-50 font-medium flex items-center gap-1 w-fit">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        Replied
                      </Badge>
                    ) : !row.replyDueDate ? (
                      <Badge variant="outline" className="border-zinc-200 text-zinc-500 bg-zinc-50">
                        Informational
                      </Badge>
                    ) : row.isOverdue ? (
                      <Badge variant="outline" className="border-red-300 text-red-700 bg-red-50 font-semibold">
                        Overdue ({row.daysOverdue}d)
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="border-amber-300 text-amber-800 bg-amber-50 font-medium">
                        Pending (Due {formatDate(row.replyDueDate)})
                      </Badge>
                    )}
                  </TableCell>
)}
                  {visibility.isVisible("actions") && (
<TableCell
                    className="whitespace-nowrap text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-end gap-1">
                      {row.direction === "INWARD" && (!row.replies || row.replies.length === 0) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-1"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReplyParentInward({
                              id: row.id,
                              serialNo: row.serialNo,
                              documentRefNo: row.documentRefNo,
                              clientId: row.clientId,
                              department: row.department,
                              details: row.details,
                              project: row.project ?? null,
                            });
                            setCreateDirection("OUTWARD");
                            setCreateEntryOpen(true);
                          }}
                          title="Dispatch an outward reply linked to this inward letter"
                        >
                          <Send className="h-3 w-3" />
                          Reply
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEntry(row);
                        }}
                        title="Edit entry"
                      >
                        Edit
                      </Button>
                      {canDelete && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-red-700 border-red-200 hover:bg-red-50 hover:text-red-800"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteError(null);
                            setDeleteTarget(row);
                          }}
                          title="Delete entry"
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-1" />
                          Delete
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
              onClick={() => router.push(`/dashboard/in-out-register${buildQueryString(page - 1)}`)}
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </Button>
            <span className="text-sm">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => router.push(`/dashboard/in-out-register${buildQueryString(page + 1)}`)}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {selectedEntry && (
        <InOutRegisterForm
          entry={selectedEntry as never}
          clients={clients}
          projects={projects}
          departments={departments}
          staff={staff}
          allStaff={allStaff}
          modes={modes}
          branchCodes={branchCodes}
          isAdmin={isAdmin}
          currentUserStaff={currentUserStaff}
          currentUserName={currentUserName}
          mode="edit"
          onClose={() => setSelectedEntry(null)}
        />
      )}

      {createEntryOpen && (
        <InOutRegisterForm
          clients={clients}
          projects={projects}
          defaultDirection={createDirection}
          parentInward={replyParentInward ?? undefined}
          departments={departments}
          staff={staff}
          allStaff={allStaff}
          modes={modes}
          branchCodes={branchCodes}
          isAdmin={isAdmin}
          currentUserStaff={currentUserStaff}
          currentUserName={currentUserName}
          mode="create"
          onClose={() => {
            setCreateEntryOpen(false);
            setReplyParentInward(null);
          }}
        />
      )}

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete register entry?</DialogTitle>
            <DialogDescription>
              This will permanently remove entry{" "}
              <span className="font-medium text-zinc-900">
                {deleteTarget?.serialNo || deleteTarget?.documentRefNo || "—"}
              </span>{" "}
              ({deleteTarget?.direction === "OUTWARD" ? "Outward" : "Inward"} —
              {" "}{deleteTarget?.details ? truncate(deleteTarget.details, 60) : "no details"}).
              This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {deleteError}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete Entry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function InOutRegisterTableSkeleton() {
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
