"use client";

import { useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, AlertCircle, Pencil, MoreHorizontal } from "lucide-react";
import { TaskEditForm, TaskStatusActions } from "./task-form";
import { useColumnVisibility } from "@/hooks/use-column-visibility";
import { ColumnVisibilityMenu } from "@/components/ui/column-visibility-menu";
import type { GridColumnDef } from "@/lib/column-visibility";

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assignedToId: string;
  assignedById: string | null;
  reviewerId: string | null;
  projectId: string | null;
  startDate: Date | null;
  dueDate: Date | null;
  completedAt: Date | null;
  reworkCount: number;
  department: string | null;
  percentageCompletion: number;
  sourceModule: string | null;
  sourceEntityId: string | null;
  assignedTo: { id: string; name: string; designation: string | null };
  assignedBy: { id: string; name: string } | null;
  project: { id: string; name: string } | null;
  coAssignees: { staffId: string; staff: { id: string; name: string } | null }[];
  createdAt: Date;
}

const statusColors: Record<string, string> = {
  OPEN: "bg-zinc-100 text-zinc-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  ON_HOLD: "bg-amber-50 text-amber-700",
  PENDING_REVIEW: "bg-purple-50 text-purple-700",
  COMPLETED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-red-50 text-red-700",
};

const statusLabels: Record<string, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In Progress",
  ON_HOLD: "On Hold",
  PENDING_REVIEW: "Pending Review",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

const priorityColors: Record<string, string> = {
  LOW: "bg-zinc-50 text-zinc-600",
  MEDIUM: "bg-amber-50 text-amber-700",
  HIGH: "bg-orange-50 text-orange-700",
  CRITICAL: "bg-red-50 text-red-700",
};

const SOURCE_MODULE_LABELS: Record<string, string> = {
  FUND_FLOW: "Fund Flow",
  DUE_BILL: "Agency Bill",
  WIP: "Work in Progress",
  TENDER: "Tender",
  IN_OUT_REGISTER: "In-Out Register",
  PAYMENT_SCHEDULE: "Payment Schedule",
  CONTRACTOR: "Contractor",
  VEHICLE: "Vehicle Log Book",
  ASSET: "Property",
  TADA: "TADA Bill",
};


const TASK_COLUMNS: GridColumnDef[] = [
  {
    key: "title",
    label: "Title",
    locked: true
  },
  {
    key: "assignedTo",
    label: "Assigned To"
  },
  {
    key: "status",
    label: "Status"
  },
  {
    key: "priority",
    label: "Priority"
  },
  {
    key: "progress",
    label: "Progress"
  },
  {
    key: "dueDate",
    label: "Due Date"
  },
  {
    key: "project",
    label: "Project"
  },
  {
    key: "source",
    label: "Source"
  },
  {
    key: "actions",
    label: "Actions",
    locked: true
  }
];
export function TaskTable({
  tasks,
  total,
  page,
  pageSize,
  staff,
  projects,
  currentStaffId,
  currentUserId,
  role,
}: {
  tasks: TaskRow[];
  total: number;
  page: number;
  pageSize: number;
  staff?: { id: string; name: string }[];
  projects?: { id: string; name: string }[];
  /** Signed-in user's staff record id — gates assignee/reviewer actions. */
  currentStaffId?: string | null;
  currentUserId?: string;
  role?: string;
}) {
  const visibility = useColumnVisibility("tasks", TASK_COLUMNS);

  const [editTask, setEditTask] = useState<TaskRow | null>(null);
  const [statusTask, setStatusTask] = useState<TaskRow | null>(null);
  const totalPages = Math.ceil(total / pageSize);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTomorrow = new Date(startOfToday);
  startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);

  const canEdit = (status: string) => status !== "COMPLETED" && status !== "CANCELLED";
  const canChangeStatus = (status: string) =>
    status === "OPEN" || status === "IN_PROGRESS" ||
    status === "ON_HOLD" || status === "PENDING_REVIEW";

  if (tasks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 text-center">
        <p className="text-sm text-zinc-500">No tasks found.</p>
        <p className="mt-1 text-xs text-zinc-500">
          Create a new task to get started.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <ColumnVisibilityMenu columns={TASK_COLUMNS} visibility={visibility} />
      </div>
      <div className="overflow-hidden rounded-lg border">
        <div className="max-h-[60vh] overflow-auto">
          <Table className="text-xs">
            <TableHeader className="sticky top-0 z-10 bg-white">
              <TableRow className="hover:bg-transparent">
                {visibility.isVisible("title") && (
<TableHead className="whitespace-nowrap">Title</TableHead>
)}
                {visibility.isVisible("assignedTo") && (
<TableHead className="whitespace-nowrap">Assigned To</TableHead>
)}
                {visibility.isVisible("status") && (
<TableHead className="whitespace-nowrap">Status</TableHead>
)}
                {visibility.isVisible("priority") && (
<TableHead className="whitespace-nowrap">Priority</TableHead>
)}
                {visibility.isVisible("progress") && (
<TableHead className="whitespace-nowrap">Progress</TableHead>
)}
                {visibility.isVisible("dueDate") && (
<TableHead className="whitespace-nowrap">Due Date</TableHead>
)}
                {visibility.isVisible("project") && (
<TableHead className="whitespace-nowrap">Project</TableHead>
)}
                {visibility.isVisible("source") && (
<TableHead className="whitespace-nowrap">Source</TableHead>
)}
                {visibility.isVisible("actions") && (
<TableHead className="whitespace-nowrap">Actions</TableHead>
)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((task) => {
                const isDone =
                  task.status === "COMPLETED" || task.status === "CANCELLED";
                const due = task.dueDate ? new Date(task.dueDate) : null;
                const isOverdue = !!due && due < startOfToday && !isDone;
                const isDueToday =
                  !!due && due >= startOfToday && due < startOfTomorrow && !isDone;

                return (
                  <TableRow
                    key={task.id}
                    onClick={() => setEditTask(task)}
                    className="cursor-pointer hover:bg-zinc-50/70 transition-colors"
                  >
                    {visibility.isVisible("title") && (
<TableCell className="font-medium">
                      <div className="flex items-center gap-1.5">
                        {isOverdue && (
                          <AlertCircle className="h-3.5 w-3.5 text-red-500" />
                        )}
                        <span className="font-semibold text-zinc-900">{task.title}</span>
                      </div>
                    </TableCell>
)}
                    {visibility.isVisible("assignedTo") && (
<TableCell className="whitespace-nowrap">
                      {task.assignedTo.name}
                      {task.coAssignees.length > 0 && (
                        <span
                          className="ml-1 text-xs text-zinc-500"
                          title={task.coAssignees
                            .map((c) => c.staff?.name ?? c.staffId)
                            .join(", ")}
                        >
                          +{task.coAssignees.length}
                        </span>
                      )}
                    </TableCell>
)}
                    {visibility.isVisible("status") && (
<TableCell className="whitespace-nowrap">
                      <span
                        className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${statusColors[task.status] ?? "bg-zinc-100 text-zinc-600"}`}
                      >
                        {statusLabels[task.status] ?? task.status}
                      </span>
                    </TableCell>
)}
                    {visibility.isVisible("priority") && (
<TableCell className="whitespace-nowrap">
                      <span
                        className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${priorityColors[task.priority] ?? "bg-zinc-50 text-zinc-600"}`}
                      >
                        {task.priority}
                      </span>
                    </TableCell>
)}
                    {visibility.isVisible("progress") && (
<TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <div className="h-1.5 w-12 rounded-full bg-zinc-200 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-blue-500"
                            style={{ width: `${task.percentageCompletion}%` }}
                          />
                        </div>
                        <span className="text-xs text-zinc-500">{task.percentageCompletion}%</span>
                      </div>
                    </TableCell>
)}
                    {visibility.isVisible("dueDate") && (
<TableCell className="whitespace-nowrap">
                      {task.dueDate ? (
                        <span className="inline-flex flex-col gap-0.5">
                          <span className={isOverdue ? "text-red-600 font-medium" : "text-zinc-500"}>
                            {new Date(task.dueDate).toLocaleDateString("en-IN")}
                          </span>
                          {isOverdue && (
                            <span className="text-xs font-semibold text-red-600">
                              Overdue
                            </span>
                          )}
                          {isDueToday && (
                            <span className="text-xs font-semibold text-amber-600">
                              Due today
                            </span>
                          )}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
)}
                    {visibility.isVisible("project") && (
<TableCell className="whitespace-nowrap text-zinc-500">
                      {task.project?.name ?? "—"}
                    </TableCell>
)}
                    {visibility.isVisible("source") && (
<TableCell className="whitespace-nowrap">
                      {task.sourceModule ? (
                        <span
                          className="inline-flex rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-indigo-600"
                          title={SOURCE_MODULE_LABELS[task.sourceModule]}
                        >
                          {SOURCE_MODULE_LABELS[task.sourceModule] ??
                            task.sourceModule.toLowerCase().replace(/_/g, " ")}
                        </span>
                      ) : (
                        <span className="text-zinc-500">Manual</span>
                      )}
                    </TableCell>
)}
                    {visibility.isVisible("actions") && (
<TableCell
                      className="whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex gap-1">
                        {canEdit(task.status) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditTask(task);
                            }}
                            title="Edit task"
                          >
                            Edit
                          </Button>
                        )}
                        {canChangeStatus(task.status) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              setStatusTask(task);
                            }}
                            title="Change status"
                            aria-label={`Change status for ${task.title}`}
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
)}
                  </TableRow>
                );
              })}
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

      {editTask && staff && (
        <TaskEditForm
          task={editTask}
          staff={staff}
          projects={projects}
          onClose={() => setEditTask(null)}
        />
      )}

      {statusTask && (
        <TaskStatusActions
          task={statusTask}
          currentStaffId={currentStaffId ?? null}
          currentUserId={currentUserId ?? ""}
          role={role ?? "STAFF"}
          onClose={() => setStatusTask(null)}
        />
      )}

    </div>
  );
}
