"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, UserPlus, UserX } from "lucide-react";
import {
  assignSiteStaff,
  setSiteAssignmentActive,
  updateSiteAssignmentScope,
} from "@/lib/actions/progress-assignments";
import {
  ACCESS_ROLES,
  ACCESS_ROLE_LABELS,
  normalizeAccessRole,
  type AccessRole,
} from "@/lib/progress-edit-lock";
import { accessSummary } from "@/lib/progress-workspace";
import {
  ConfirmAction,
  EditorDrawer,
  MoreMenu,
  type MenuItem,
} from "./ui";

const ROLE_HELP: Record<AccessRole, string> = {
  PROJECT_MANAGER: "Full edit. Can correct any entry at any time.",
  SITE_ENGINEER:
    "Updates field progress. Entries can be corrected until 11:59 PM the next day.",
  CLIENT:
    "View only. Sees plans, progress and photos — cannot change anything.",
};

interface AssignmentRow {
  id: string;
  accessRole: string;
  canView: boolean;
  canUpdate: boolean;
  isActive: boolean;
  assignedAt: string;
  user: {
    id: string;
    name: string | null;
    email: string;
    role: string;
    isActive: boolean;
  };
  assignedBy: { name: string | null; email: string };
}

interface HistoryRow {
  id: string;
  type: string;
  canView: boolean;
  canUpdate: boolean;
  createdAt: string;
  changedBy: { name: string | null; email: string };
  assignment: { user: { name: string | null; email: string } };
}

const ROLE_SELECT_CLS =
  "h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-800";

/**
 * Team tab — read-only staff table; every mutation lives inside the
 * Edit Access / Assign Staff drawers so nothing changes inline by accident.
 */
export function TeamWorkspace({
  siteId,
  assignments,
  history,
  users,
  canManage,
}: {
  siteId: string;
  assignments: AssignmentRow[];
  history: HistoryRow[];
  users: { id: string; name: string | null; email: string; role: string }[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [view, setView] = useState<"active" | "history">("active");
  const [editTarget, setEditTarget] = useState<AssignmentRow | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AssignmentRow | null>(null);

  // Edit-drawer draft state
  const [draftRole, setDraftRole] = useState<AccessRole>("SITE_ENGINEER");
  const [draftView, setDraftView] = useState(true);
  const [draftUpdate, setDraftUpdate] = useState(true);
  // Assign-drawer draft state
  const [assignUserId, setAssignUserId] = useState<string | null>(null);
  const [assignRole, setAssignRole] = useState<AccessRole>("SITE_ENGINEER");

  const assignedIds = new Set(
    assignments.filter((a) => a.isActive).map((a) => a.user.id)
  );
  const available = users.filter((u) => !assignedIds.has(u.id));
  const active = assignments.filter((a) => a.isActive);

  const openEdit = (a: AssignmentRow) => {
    setEditTarget(a);
    setDraftRole(normalizeAccessRole(a.accessRole));
    setDraftView(a.canView);
    setDraftUpdate(a.canUpdate);
  };

  const saveEdit = () => {
    if (!editTarget) return;
    startTransition(async () => {
      const res = await updateSiteAssignmentScope({
        assignmentId: editTarget.id,
        canView: draftView,
        canUpdate: draftUpdate && draftView,
        accessRole: draftRole,
      });
      if (res.success) {
        toast.success("Access updated.");
        setEditTarget(null);
        router.refresh();
      } else {
        toast.error(res.error ?? "Update failed.");
      }
    });
  };

  const grant = () => {
    if (!assignUserId) return;
    startTransition(async () => {
      const res = await assignSiteStaff({
        siteId,
        userId: assignUserId,
        canView: true,
        canUpdate: assignRole !== "CLIENT",
        accessRole: assignRole,
      });
      if (res.success) {
        toast.success("Staff assigned to site.");
        setAssignOpen(false);
        setAssignUserId(null);
        setAssignRole("SITE_ENGINEER");
        router.refresh();
      } else {
        toast.error(res.error ?? "Assignment failed.");
      }
    });
  };

  const revoke = () => {
    if (!revokeTarget) return;
    startTransition(async () => {
      const res = await setSiteAssignmentActive(revokeTarget.id, false);
      if (res.success) {
        toast.success("Access revoked.");
        setRevokeTarget(null);
        setEditTarget(null);
        router.refresh();
      } else {
        toast.error(res.error ?? "Operation failed.");
      }
    });
  };

  return (
    <section className="rounded-xl border border-zinc-200 bg-white">
      <div className="pw-toolbar border-b border-zinc-100 px-4 py-3">
        <div className="pw-seg">
          <button
            type="button"
            className={view === "active" ? "on" : ""}
            onClick={() => setView("active")}
          >
            Active ({active.length})
          </button>
          <button
            type="button"
            className={view === "history" ? "on" : ""}
            onClick={() => setView("history")}
          >
            Assignment History
          </button>
        </div>
        {canManage && (
          <button
            type="button"
            className="pw-btn-primary ml-auto"
            onClick={() => setAssignOpen(true)}
            disabled={available.length === 0}
          >
            <UserPlus /> Assign Staff
          </button>
        )}
      </div>

      <div className="p-4 pt-3">
        {view === "active" ? (
          active.length === 0 ? (
            <div className="pw-empty">
              <UserPlus className="h-10 w-10 text-zinc-300" />
              <p className="pw-empty-title">No staff assigned</p>
              <p>
                Assigned users see this site in the Android app. Use
                &quot;Assign Staff&quot; to grant access.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-zinc-200">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/60 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    <th className="px-4 py-2.5">Staff</th>
                    <th className="px-4 py-2.5">Site role</th>
                    <th className="px-4 py-2.5">Access</th>
                    <th className="px-4 py-2.5">Assigned by</th>
                    <th className="px-4 py-2.5">Status</th>
                    {canManage && <th className="px-4 py-2.5 text-right" />}
                  </tr>
                </thead>
                <tbody>
                  {active.map((a) => {
                    const menu: MenuItem[] = [
                      {
                        label: "Edit access",
                        icon: <Pencil className="h-4 w-4" />,
                        onSelect: () => openEdit(a),
                      },
                      {
                        label: "Revoke assignment",
                        icon: <UserX className="h-4 w-4" />,
                        danger: true,
                        onSelect: () => setRevokeTarget(a),
                      },
                    ];
                    return (
                      <tr
                        key={a.id}
                        className={`border-t border-zinc-100 ${
                          canManage ? "cursor-pointer hover:bg-zinc-50/60" : ""
                        }`}
                        onClick={() => canManage && openEdit(a)}
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-zinc-900">
                            {a.user.name ?? a.user.email}
                          </div>
                          <div className="text-[12px] text-zinc-500">
                            {a.user.email} · ERP {a.user.role}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-zinc-800">
                          {
                            ACCESS_ROLE_LABELS[
                              normalizeAccessRole(a.accessRole)
                            ]
                          }
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700">
                            {accessSummary(a.canView, a.canUpdate)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-zinc-600">
                          {a.assignedBy.name ?? a.assignedBy.email}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-600">
                            Active
                          </span>
                        </td>
                        {canManage && (
                          <td
                            className="px-4 py-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreMenu items={menu} label="Staff actions" />
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : history.length === 0 ? (
          <div className="pw-empty">
            <p className="pw-empty-title">No assignment history yet</p>
            <p>Role and permission changes are recorded here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/60 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-2.5">When</th>
                  <th className="px-4 py-2.5">Staff</th>
                  <th className="px-4 py-2.5">Event</th>
                  <th className="px-4 py-2.5">Scope</th>
                  <th className="px-4 py-2.5">Changed by</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-t border-zinc-100">
                    <td className="px-4 py-3 whitespace-nowrap text-zinc-500">
                      {new Date(h.createdAt).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="px-4 py-3 text-zinc-800">
                      {h.assignment.user.name ?? h.assignment.user.email}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[11px] font-semibold text-zinc-600">
                        {h.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-600">
                      {accessSummary(h.canView, h.canUpdate)}
                    </td>
                    <td className="px-4 py-3 text-zinc-600">
                      {h.changedBy.name ?? h.changedBy.email}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit access drawer */}
      <EditorDrawer
        open={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title="Edit Site Access"
        description={
          editTarget
            ? `${editTarget.user.name ?? editTarget.user.email} · ${editTarget.user.email}`
            : undefined
        }
        footer={(requestClose) => (
          <div className="flex w-full items-center gap-2">
            <button
              type="button"
              className="pw-link-btn text-red-600"
              onClick={() => setRevokeTarget(editTarget)}
            >
              <UserX /> Revoke assignment
            </button>
            <span className="ml-auto flex gap-2">
              <button type="button" className="pw-btn" onClick={requestClose}>
                Cancel
              </button>
              <button
                type="button"
                className="pw-btn-primary"
                onClick={saveEdit}
                disabled={pending}
              >
                Save Changes
              </button>
            </span>
          </div>
        )}
      >
        {editTarget && (
          <div className="space-y-5">
            <div className="pw-field">
              <label htmlFor="edit-role">Site role</label>
              <select
                id="edit-role"
                className={ROLE_SELECT_CLS}
                value={draftRole}
                onChange={(e) => setDraftRole(e.target.value as AccessRole)}
              >
                {ACCESS_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ACCESS_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[12px] text-zinc-500">
                {ROLE_HELP[draftRole]}
              </p>
            </div>
            <fieldset className="pw-field">
              <label>Permissions</label>
              <label className="flex items-center gap-2.5 text-sm text-zinc-800">
                <input
                  type="checkbox"
                  checked={draftView}
                  onChange={(e) => {
                    setDraftView(e.target.checked);
                    if (!e.target.checked) setDraftUpdate(false);
                  }}
                />
                View progress
              </label>
              <label className="flex items-center gap-2.5 text-sm text-zinc-800">
                <input
                  type="checkbox"
                  checked={draftUpdate}
                  disabled={!draftView || draftRole === "CLIENT"}
                  onChange={(e) => setDraftUpdate(e.target.checked)}
                />
                Update progress
              </label>
            </fieldset>
            <p className="text-[12px] text-zinc-500">
              Assigned by{" "}
              {editTarget.assignedBy.name ?? editTarget.assignedBy.email} ·{" "}
              {new Date(editTarget.assignedAt).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
          </div>
        )}
      </EditorDrawer>

      {/* Assign staff drawer */}
      <EditorDrawer
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Assign Staff"
        description="The user will see this site in the Android app according to the permissions you grant."
        footer={(requestClose) => (
          <>
            <button type="button" className="pw-btn" onClick={requestClose}>
              Cancel
            </button>
            <button
              type="button"
              className="pw-btn-primary"
              onClick={grant}
              disabled={!assignUserId || pending}
            >
              Assign Staff
            </button>
          </>
        )}
      >
        <div className="space-y-5">
          <div className="pw-field">
            <label htmlFor="assign-user">Staff member</label>
            <select
              id="assign-user"
              className={ROLE_SELECT_CLS}
              value={assignUserId ?? ""}
              onChange={(e) => setAssignUserId(e.target.value || null)}
            >
              <option value="">Select a user…</option>
              {available.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name ?? u.email} — {u.role}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="space-y-2">
            <span className="text-sm font-medium text-zinc-900">Site role</span>
            {ACCESS_ROLES.map((r) => (
              <label
                key={r}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 ${
                  assignRole === r
                    ? "border-zinc-900 bg-zinc-50"
                    : "border-zinc-200"
                }`}
              >
                <input
                  type="radio"
                  name="assign-role"
                  value={r}
                  checked={assignRole === r}
                  onChange={() => setAssignRole(r)}
                  className="mt-1 h-4 w-4"
                />
                <span>
                  <span className="block text-sm font-semibold text-zinc-900">
                    {ACCESS_ROLE_LABELS[r]}
                  </span>
                  <span className="block text-[12px] text-zinc-600">
                    {ROLE_HELP[r]}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
      </EditorDrawer>

      {/* Revoke confirmation */}
      <ConfirmAction
        open={revokeTarget !== null}
        title="Revoke site access"
        confirmLabel="Revoke"
        danger
        busy={pending}
        onConfirm={revoke}
        onCancel={() => setRevokeTarget(null)}
      >
        {revokeTarget?.user.name ?? revokeTarget?.user.email} will immediately
        lose access to this site on the Android app. The assignment history is
        preserved.
      </ConfirmAction>
    </section>
  );
}
