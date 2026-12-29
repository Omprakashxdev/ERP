"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Ban,
  ChevronRight,
  ClipboardList,
  Pencil,
  Plus,
  RotateCcw,
} from "lucide-react";
import { setProgressTemplateActive } from "@/lib/actions/progress-activity";
import { templateStepTotal } from "@/lib/progress-workspace";
import {
  ConfirmAction,
  MoreMenu,
  SearchBox,
  StatusBadge,
  WorkspaceHeader,
} from "./ui";
import { TemplateForm } from "@/app/dashboard/progress-app/templates/template-form";

export interface TemplateListRow {
  id: string;
  name: string;
  description?: string | null;
  version: number;
  isActive: boolean;
  items?: { defaultCheckItems?: unknown }[];
  _count?: { items: number; checklists: number };
}

type StatusFilter = "all" | "active" | "inactive";

export function TemplatesWorkspace({
  rows,
  canManage,
}: {
  rows: TemplateListRow[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<TemplateListRow | null>(null);
  const [toggleTarget, setToggleTarget] = useState<TemplateListRow | null>(null);
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const q = search.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (status === "all" || (status === "active") === r.isActive) &&
      (!q ||
        r.name.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q))
  );

  async function handleToggle() {
    if (!toggleTarget) return;
    setToggling(true);
    setToggleError(null);
    const res = await setProgressTemplateActive(
      toggleTarget.id,
      !toggleTarget.isActive
    );
    setToggling(false);
    if (!res.success) {
      setToggleError(res.error ?? "Could not update this template.");
      return;
    }
    toast.success(
      `Template ${toggleTarget.isActive ? "deactivated" : "reactivated"}.`
    );
    setToggleTarget(null);
    router.refresh();
  }

  return (
    <div className="pw pb-20">
      <WorkspaceHeader
        path={[
          <Link key="app" href="/dashboard/progress-app">
            Progress App
          </Link>,
          "Checklist Templates",
        ]}
        title="Checklist Templates"
        meta={
          <span>
            {rows.length} template{rows.length === 1 ? "" : "s"} ·{" "}
            {rows.filter((r) => r.isActive).length} active
          </span>
        }
      >
        {canManage && (
          <button
            className="pw-btn-primary"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" /> New Template
          </button>
        )}
      </WorkspaceHeader>

      <div className="pw-toolbar">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Search templates…"
        />
        <div className="pw-seg">
          {(["all", "active", "inactive"] as const).map((s) => (
            <button
              key={s}
              type="button"
              className={status === s ? "on" : ""}
              onClick={() => setStatus(s)}
            >
              {s === "all" ? "All" : s === "active" ? "Active" : "Inactive"}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="pw-empty">
          <ClipboardList className="h-10 w-10 text-zinc-300" />
          <p className="pw-empty-title">
            {rows.length === 0
              ? "No checklist templates yet"
              : "No templates match the filters"}
          </p>
          {rows.length === 0 && (
            <p>Create a template to define the activity checklist for rooms.</p>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50/60 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-2.5">Template</th>
                <th className="px-4 py-2.5 text-right">Activities</th>
                <th className="px-4 py-2.5 text-right">Steps</th>
                <th className="px-4 py-2.5 text-right">Used in</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right" />
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const steps = templateStepTotal(row.items ?? []);
                return (
                  <tr
                    key={row.id}
                    className={`border-b border-zinc-100 last:border-0 ${
                      row.isActive ? "" : "opacity-60"
                    }`}
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/dashboard/progress-app/templates/${row.id}`}
                        className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 hover:text-teal-700"
                      >
                        {row.name}
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-zinc-600">
                          v{row.version}
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                      </Link>
                      {row.description && (
                        <p className="mt-0.5 max-w-md truncate text-xs text-zinc-500">
                          {row.description}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-zinc-700">
                      {row._count?.items ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {steps === 0 ? (
                        <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                          0 steps
                        </span>
                      ) : (
                        <span className="tabular-nums text-zinc-700">
                          {steps}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-zinc-700">
                      {row._count?.checklists ?? 0} room
                      {(row._count?.checklists ?? 0) === 1 ? "" : "s"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        value={row.isActive ? "ACTIVE" : "INACTIVE"}
                        label={row.isActive ? "Active" : "Inactive"}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManage && (
                        <MoreMenu
                          label={`Actions for ${row.name}`}
                          items={[
                            {
                              label: "Edit",
                              icon: <Pencil className="h-4 w-4" />,
                              onSelect: () => setEditTarget(row),
                            },
                            row.isActive
                              ? {
                                  label: "Deactivate",
                                  icon: <Ban className="h-4 w-4" />,
                                  danger: true,
                                  onSelect: () => {
                                    setToggleTarget(row);
                                    setToggleError(null);
                                  },
                                }
                              : {
                                  label: "Reactivate",
                                  icon: <RotateCcw className="h-4 w-4" />,
                                  onSelect: () => {
                                    setToggleTarget(row);
                                    setToggleError(null);
                                  },
                                },
                          ]}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <TemplateForm
        open={createOpen || editTarget !== null}
        onClose={() => {
          setCreateOpen(false);
          setEditTarget(null);
        }}
        onSaved={() => {
          setCreateOpen(false);
          setEditTarget(null);
          router.refresh();
        }}
        template={editTarget}
      />

      <ConfirmAction
        open={toggleTarget !== null}
        title={`${toggleTarget?.isActive ? "Deactivate" : "Reactivate"} "${toggleTarget?.name}"?`}
        description={
          toggleTarget?.isActive
            ? "It can no longer be assigned to rooms — every room already using it keeps its checklist and progress history."
            : "Rooms can be assigned this template again."
        }
        confirmLabel={toggleTarget?.isActive ? "Deactivate" : "Reactivate"}
        danger={toggleTarget?.isActive}
        busy={toggling}
        error={toggleError}
        onCancel={() => setToggleTarget(null)}
        onConfirm={handleToggle}
      />
    </div>
  );
}
