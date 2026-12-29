"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import {
  KIND_CONFIG,
  initialForm,
  type HierarchyKind,
  type HierarchyRow,
} from "@/app/dashboard/progress-app/hierarchy-children";
import { floorDisplayLabel } from "@/lib/progress-floor-gen";
import { ConfirmAction, EditorDrawer, MoreMenu } from "./ui";

function rowLabel(kind: HierarchyKind, row: HierarchyRow): string {
  const cfg = KIND_CONFIG[kind];
  if (kind === "floor" && row.floorIdentifier)
    return floorDisplayLabel(row.floorIdentifier, row.displayName);
  return String(row[cfg.idKey] ?? "item");
}

/**
 * Generic `⋯` menu for hierarchy entities — Edit (EditorDrawer with the
 * same field definitions as the children tables) and Deactivate /
 * Reactivate (ConfirmAction). Hidden entirely for view-only users.
 */
export function EntityActions({
  kind,
  row,
  canManage,
  label,
}: {
  kind: HierarchyKind;
  row: HierarchyRow;
  canManage: boolean;
  label?: string;
}) {
  const cfg = KIND_CONFIG[kind];
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canManage) return null;
  const name = rowLabel(kind, row);
  const willDeactivate = row.isActive;

  function openEdit() {
    setForm(initialForm(cfg.fields, row));
    setError(null);
    setEditOpen(true);
  }

  async function handleSave() {
    const payload: Record<string, unknown> = {};
    for (const f of cfg.fields) {
      const raw = form[f.key] ?? "";
      if (f.input === "number") payload[f.key] = raw === "" ? 0 : Number(raw);
      else if (!f.required && raw.trim() === "") payload[f.key] = null;
      else payload[f.key] = raw;
    }
    setSubmitting(true);
    setError(null);
    const res = await cfg.update({ id: row.id, ...payload } as never);
    setSubmitting(false);
    if (!res.success) {
      setError(res.error ?? `Failed to save ${cfg.singular}.`);
      return;
    }
    toast.success(`${cfg.singular[0].toUpperCase()}${cfg.singular.slice(1)} updated.`);
    setEditOpen(false);
    router.refresh();
  }

  async function handleToggle() {
    setSubmitting(true);
    setError(null);
    const res = await cfg.setActive(row.id, !row.isActive);
    setSubmitting(false);
    if (!res.success) {
      setError(res.error ?? "Could not update this item.");
      return;
    }
    toast.success(
      `${cfg.singular[0].toUpperCase()}${cfg.singular.slice(1)} ${row.isActive ? "deactivated" : "reactivated"}.`
    );
    setConfirmOpen(false);
    router.refresh();
  }

  return (
    <>
      <MoreMenu
        label={label ?? `${name} actions`}
        items={[
          { label: `Edit ${cfg.singular}`, icon: <Pencil />, onSelect: openEdit },
          {
            label: willDeactivate ? `Archive ${cfg.singular}` : `Restore ${cfg.singular}`,
            icon: willDeactivate ? <Archive /> : <ArchiveRestore />,
            danger: willDeactivate,
            onSelect: () => {
              setError(null);
              setConfirmOpen(true);
            },
          },
        ]}
      />

      <EditorDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit ${cfg.singular}`}
        description={name}
        footer={
          <>
            <button
              type="button"
              className="pw-btn"
              onClick={() => setEditOpen(false)}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="pw-btn-primary"
              onClick={handleSave}
              disabled={submitting}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </button>
          </>
        }
      >
        {error && (
          <p className="pw-attention" style={{ marginBottom: 4 }}>
            {error}
          </p>
        )}
        {cfg.fields.map((f) => (
          <div className="pw-field" key={f.key}>
            <label htmlFor={`ea-${f.key}`}>
              {f.label}
              {f.required && <span className="text-red-500"> *</span>}
            </label>
            {f.input === "textarea" ? (
              <textarea
                id={`ea-${f.key}`}
                rows={3}
                value={form[f.key] ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                placeholder={f.placeholder}
                className="w-full rounded-lg border border-[#d8dfe6] px-3 py-2 text-sm"
              />
            ) : (
              <input
                id={`ea-${f.key}`}
                type={f.input === "number" ? "number" : "text"}
                value={form[f.key] ?? ""}
                onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
                placeholder={f.placeholder}
                required={f.required}
                disabled={f.key === cfg.idKey}
                className="h-10 w-full rounded-lg border border-[#d8dfe6] px-3 text-sm disabled:bg-zinc-50 disabled:text-zinc-500"
              />
            )}
            {f.key === cfg.idKey && (
              <small className="pw-sub">
                The {cfg.singular} identifier cannot be changed after creation.
              </small>
            )}
          </div>
        ))}
      </EditorDrawer>

      <ConfirmAction
        open={confirmOpen}
        title={willDeactivate ? `Archive ${cfg.singular}` : `Restore ${cfg.singular}`}
        confirmLabel={willDeactivate ? "Archive" : "Restore"}
        danger={willDeactivate}
        busy={submitting}
        error={error}
        onConfirm={handleToggle}
        onCancel={() => setConfirmOpen(false)}
      >
        {willDeactivate
          ? <>Archive <strong>{name}</strong>? It will be hidden from progress views but its data is kept.</>
          : <>Reactivate <strong>{name}</strong>?</>}
      </ConfirmAction>
    </>
  );
}
