"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  ClipboardList,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  createProgressTemplateItem,
  moveProgressTemplateItem,
  setProgressTemplateActive,
  setProgressTemplateItemActive,
  updateProgressTemplateItem,
} from "@/lib/actions/progress-activity";
import {
  resolveTab,
  TEMPLATE_TABS,
  templateStepTotal,
} from "@/lib/progress-workspace";
import {
  ConfirmAction,
  MoreMenu,
  StatusBadge,
  WorkspaceHeader,
  WorkspaceTabs,
} from "./ui";
import { TemplateForm } from "@/app/dashboard/progress-app/templates/template-form";

export interface TemplateItemRow {
  id: string;
  activityName: string;
  description?: string | null;
  displayOrder: number;
  isActive: boolean;
  defaultCheckItems?: string[] | null;
}

export interface TemplateRoomUsage {
  id: string;
  templateVersion: number;
  assignedAt: string;
  room: {
    id: string;
    roomName: string;
    flat: {
      flatNumber: string;
      floor: {
        floorIdentifier: string;
        wing: { code: string; site: { siteName: string } };
      };
    };
  };
  _count: { activities: number };
}

interface Props {
  template: {
    id: string;
    name: string;
    description?: string | null;
    version: number;
    isActive: boolean;
  };
  items: TemplateItemRow[];
  checklists: TemplateRoomUsage[];
  canManage: boolean;
}

function moveArr<T>(arr: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return arr;
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function TemplateWorkspace({
  template,
  items,
  checklists,
  canManage,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = resolveTab(searchParams.get("tab"), TEMPLATE_TABS, "activities");

  const editable = canManage && template.isActive;
  const stepsTotal = templateStepTotal(items.filter((i) => i.isActive));

  const [selectedId, setSelectedId] = useState<string | null>(
    items.find((i) => i.isActive)?.id ?? items[0]?.id ?? null
  );
  const selected = items.find((i) => i.id === selectedId) ?? null;

  // Editor draft — hydrated whenever the selected activity changes.
  const [draft, setDraft] = useState<{
    name: string;
    description: string;
    steps: string[];
  } | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [editTplOpen, setEditTplOpen] = useState(false);
  const [tplToggleOpen, setTplToggleOpen] = useState(false);
  const [itemToggle, setItemToggle] = useState<TemplateItemRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (creating) return;
    setDraft(
      selected
        ? {
            name: selected.activityName,
            description: selected.description ?? "",
            steps: [...(selected.defaultCheckItems ?? [])],
          }
        : null
    );
  }, [selectedId, selected, creating]);

  function setTab(t: string) {
    router.push(`${pathname}?tab=${t}`);
  }

  function openCreate() {
    setCreating(true);
    setSelectedId(null);
    setDraft({ name: "", description: "", steps: [] });
    setErr(null);
  }

  async function moveItem(item: TemplateItemRow, dir: "up" | "down") {
    setMoving(item.id);
    const res = await moveProgressTemplateItem(item.id, dir);
    setMoving(null);
    if (!res.success) {
      toast.error(res.error ?? "Could not reorder.");
      return;
    }
    router.refresh();
  }

  async function saveDraft() {
    if (!draft) return;
    if (!draft.name.trim()) {
      setErr("Activity name is required.");
      return;
    }
    const steps = draft.steps.map((s) => s.trim()).filter(Boolean);
    setSaving(true);
    setErr(null);
    const res = creating
      ? await createProgressTemplateItem({
          templateId: template.id,
          activityName: draft.name.trim(),
          description: draft.description.trim() || null,
          displayOrder: items.length,
          defaultCheckItems: steps.length ? steps : null,
        })
      : await updateProgressTemplateItem({
          id: selected!.id,
          activityName: draft.name.trim(),
          description: draft.description.trim() || null,
          displayOrder: selected!.displayOrder,
          defaultCheckItems: steps.length ? steps : null,
        });
    setSaving(false);
    if (!res.success) {
      setErr(res.error ?? "Failed to save activity.");
      return;
    }
    toast.success(creating ? "Activity added." : "Activity saved.");
    setCreating(false);
    router.refresh();
  }

  async function toggleTemplate() {
    setBusy(true);
    const res = await setProgressTemplateActive(template.id, !template.isActive);
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Could not update template.");
      return;
    }
    toast.success(`Template ${template.isActive ? "deactivated" : "reactivated"}.`);
    setTplToggleOpen(false);
    router.refresh();
  }

  async function toggleItem() {
    if (!itemToggle) return;
    setBusy(true);
    const res = await setProgressTemplateItemActive(
      itemToggle.id,
      !itemToggle.isActive
    );
    setBusy(false);
    if (!res.success) {
      toast.error(res.error ?? "Could not update activity.");
      return;
    }
    toast.success(
      `Activity ${itemToggle.isActive ? "deactivated" : "reactivated"}.`
    );
    setItemToggle(null);
    router.refresh();
  }

  return (
    <div className="pw pb-20">
      <WorkspaceHeader
        path={[
          <Link key="tpl" href="/dashboard/progress-app/templates">
            Checklist Templates
          </Link>,
          template.name,
        ]}
        title={
          <span className="pw-row" style={{ gap: 10 }}>
            {template.name}
            <StatusBadge
              value={template.isActive ? "ACTIVE" : "INACTIVE"}
              label={`${template.isActive ? "Active" : "Inactive"} · Version ${template.version}`}
            />
          </span>
        }
        meta={
          <span>
            {items.filter((i) => i.isActive).length} activities · {stepsTotal}{" "}
            steps · {checklists.length} assigned room
            {checklists.length === 1 ? "" : "s"}
          </span>
        }
      >
        {canManage && (
          <button className="pw-btn" onClick={() => setEditTplOpen(true)}>
            <Pencil className="h-4 w-4" /> Edit
          </button>
        )}
        {canManage && (
          <MoreMenu
            label="Template actions"
            items={[
              template.isActive
                ? {
                    label: "Deactivate template",
                    icon: <Ban className="h-4 w-4" />,
                    danger: true,
                    onSelect: () => setTplToggleOpen(true),
                  }
                : {
                    label: "Reactivate template",
                    icon: <RotateCcw className="h-4 w-4" />,
                    onSelect: () => setTplToggleOpen(true),
                  },
            ]}
          />
        )}
      </WorkspaceHeader>

      <WorkspaceTabs
        current={tab}
        onChange={setTab}
        tabs={[
          { key: "activities", label: "Activities & Steps" },
          { key: "rooms", label: `Rooms (${checklists.length})` },
          { key: "settings", label: "Settings" },
        ]}
      />

      {tab === "activities" && (
        <div className="pw-tpl-editor">
          {/* left: activity list */}
          <div className="pw-tpl-list">
            {items.map((item, idx) => {
              const steps = item.defaultCheckItems?.length ?? 0;
              return (
                <div
                  key={item.id}
                  className={`pw-tpl-item${item.id === selectedId ? " on" : ""}${item.isActive ? "" : " off"}`}
                >
                  <button
                    type="button"
                    className="pw-tpl-item-main"
                    onClick={() => {
                      setCreating(false);
                      setSelectedId(item.id);
                    }}
                  >
                    <span className="pw-tpl-item-name">
                      {item.activityName}
                    </span>
                    <span className="pw-tpl-item-sub">
                      {item.isActive ? "" : "Inactive · "}
                      {steps} step{steps === 1 ? "" : "s"}
                    </span>
                  </button>
                  {editable && (
                    <span className="pw-tpl-item-moves">
                      <button
                        type="button"
                        disabled={idx === 0 || moving === item.id}
                        onClick={() => moveItem(item, "up")}
                        aria-label={`Move ${item.activityName} up`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1 || moving === item.id}
                        onClick={() => moveItem(item, "down")}
                        aria-label={`Move ${item.activityName} down`}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                </div>
              );
            })}
            {items.length === 0 && (
              <p className="pw-tpl-none">
                No activities yet — add the first one below.
              </p>
            )}
            {editable && (
              <button
                type="button"
                className="pw-inspector-add"
                onClick={openCreate}
              >
                <Plus className="h-4 w-4" /> Add activity
              </button>
            )}
          </div>

          {/* right: selected activity editor */}
          <div className="pw-tpl-detail">
            {!draft && (
              <div className="pw-empty">
                <ClipboardList className="h-10 w-10 text-zinc-300" />
                <p className="pw-empty-title">Select an activity</p>
                <p>
                  Pick an activity on the left to inspect its steps.
                </p>
              </div>
            )}
            {draft && (
              <>
                <div className="pw-tpl-detail-head">
                  <p className="pw-tpl-detail-title">
                    {creating
                      ? "New activity"
                      : `Activity ${selected!.displayOrder + 1}`}
                    {!creating && !selected!.isActive && " · Inactive"}
                  </p>
                  {editable && !creating && selected && (
                    <MoreMenu
                      label="Activity actions"
                      items={[
                        selected.isActive
                          ? {
                              label: "Deactivate activity",
                              icon: <Ban className="h-4 w-4" />,
                              danger: true,
                              onSelect: () => setItemToggle(selected),
                            }
                          : {
                              label: "Reactivate activity",
                              icon: <RotateCcw className="h-4 w-4" />,
                              onSelect: () => setItemToggle(selected),
                            },
                      ]}
                    />
                  )}
                </div>
                {err && <p className="pw-field-err">{err}</p>}
                <div className="pw-field">
                  <label htmlFor="tpl-act-name">Activity name</label>
                  <input
                    id="tpl-act-name"
                    className="w-full rounded-lg border border-[#d8dfe6] px-3 py-2 text-sm"
                    value={draft.name}
                    disabled={!editable}
                    onChange={(e) =>
                      setDraft((d) => d && { ...d, name: e.target.value })
                    }
                    placeholder="e.g. Internal Plaster"
                  />
                </div>
                <div className="pw-field">
                  <label htmlFor="tpl-act-desc">
                    Default unit / description
                  </label>
                  <input
                    id="tpl-act-desc"
                    className="w-full rounded-lg border border-[#d8dfe6] px-3 py-2 text-sm"
                    value={draft.description}
                    disabled={!editable}
                    onChange={(e) =>
                      setDraft((d) => d && { ...d, description: e.target.value })
                    }
                    placeholder="Optional details about this activity"
                  />
                </div>

                <div className="pw-field">
                  <label>Sub-checklist steps</label>
                  <ul className="pw-step-list">
                    {draft.steps.map((s, i) => (
                      <li key={i} className="pw-step-row">
                        <span className="pw-step-num">{i + 1}</span>
                        <input
                          value={s}
                          disabled={!editable}
                          onChange={(e) =>
                            setDraft(
                              (d) =>
                                d && {
                                  ...d,
                                  steps: d.steps.map((x, xi) =>
                                    xi === i ? e.target.value : x
                                  ),
                                }
                            )
                          }
                        />
                        {editable && (
                          <>
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() =>
                                setDraft(
                                  (d) =>
                                    d && {
                                      ...d,
                                      steps: moveArr(d.steps, i, -1),
                                    }
                                )
                              }
                              aria-label={`Move step ${i + 1} up`}
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={i === draft.steps.length - 1}
                              onClick={() =>
                                setDraft(
                                  (d) =>
                                    d && {
                                      ...d,
                                      steps: moveArr(d.steps, i, 1),
                                    }
                                )
                              }
                              aria-label={`Move step ${i + 1} down`}
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              className="danger"
                              onClick={() =>
                                setDraft(
                                  (d) =>
                                    d && {
                                      ...d,
                                      steps: d.steps.filter(
                                        (_, xi) => xi !== i
                                      ),
                                    }
                                )
                              }
                              aria-label={`Remove step ${i + 1}`}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                  {draft.steps.length === 0 && (
                    <p className="pw-step-empty">
                      No steps — rooms will use a manual status for this
                      activity.
                    </p>
                  )}
                  {editable && (
                    <button
                      type="button"
                      className="pw-btn pw-step-add"
                      onClick={() =>
                        setDraft(
                          (d) => d && { ...d, steps: [...d.steps, ""] }
                        )
                      }
                    >
                      <Plus className="h-4 w-4" /> Add step
                    </button>
                  )}
                </div>
                {editable && (
                  <div className="pw-tpl-detail-foot">
                    <button
                      type="button"
                      className="pw-btn"
                      disabled={saving}
                      onClick={() => {
                        setCreating(false);
                        setErr(null);
                        setDraft(
                          selected
                            ? {
                                name: selected.activityName,
                                description: selected.description ?? "",
                                steps: [
                                  ...(selected.defaultCheckItems ?? []),
                                ],
                              }
                            : null
                        );
                      }}
                    >
                      {creating ? "Cancel" : "Reset"}
                    </button>
                    <button
                      type="button"
                      className="pw-btn-primary"
                      onClick={saveDraft}
                      disabled={saving || !draft.name.trim()}
                    >
                      {saving && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      {creating ? "Add activity" : "Save activity"}
                    </button>
                  </div>
                )}
                <p className="pw-tpl-hint">
                  Steps become the sub-checklist on every room activity created
                  from this template — rooms already assigned keep their
                  snapshot.
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {tab === "rooms" &&
        (checklists.length === 0 ? (
          <div className="pw-empty">
            <p className="pw-empty-title">No rooms use this template</p>
            <p>Assign it from a room&apos;s checklist ⋯ menu.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/60 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-2.5">Room</th>
                  <th className="px-4 py-2.5">Location</th>
                  <th className="px-4 py-2.5 text-right">Activities</th>
                  <th className="px-4 py-2.5 text-right">Snapshot</th>
                  <th className="px-4 py-2.5">Assigned</th>
                </tr>
              </thead>
              <tbody>
                {checklists.map((c) => (
                  <tr key={c.id} className="border-b border-zinc-100 last:border-0">
                    <td className="px-4 py-2.5 font-semibold">
                      <Link
                        href={`/dashboard/progress-app/rooms/${c.room.id}`}
                        className="text-zinc-900 hover:text-teal-700"
                      >
                        {c.room.roomName}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-zinc-500">
                      {c.room.flat.floor.wing.site.siteName} · Wing{" "}
                      {c.room.flat.floor.wing.code} · Floor{" "}
                      {c.room.flat.floor.floorIdentifier} · Flat{" "}
                      {c.room.flat.flatNumber}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {c._count.activities}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      v{c.templateVersion}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-500">
                      {new Date(c.assignedAt).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {tab === "settings" && (
        <div className="pw-settings">
          <section className="pw-card pw-pad">
            <h2 className="pw-h2" style={{ marginBottom: 14 }}>
              Template details
            </h2>
            <div className="pw-detailgrid">
              <div className="pw-detail">
                <span>Name</span>
                <strong>{template.name}</strong>
              </div>
              <div className="pw-detail">
                <span>Version</span>
                <strong>v{template.version}</strong>
              </div>
              <div className="pw-detail">
                <span>Status</span>
                <strong>{template.isActive ? "Active" : "Inactive"}</strong>
              </div>
              {template.description && (
                <div className="pw-detail">
                  <span>Description</span>
                  <strong>{template.description}</strong>
                </div>
              )}
            </div>
          </section>
          {canManage && (
            <section className="pw-card pw-danger pw-pad">
              <h2 className="pw-h2" style={{ marginBottom: 6 }}>
                Danger Zone
              </h2>
              <div className="pw-between">
                <p className="pw-sub">
                  {template.isActive
                    ? "Deactivating hides this template from new assignments — rooms already using it keep their snapshot and history."
                    : "Reactivating lets rooms be assigned this template again."}
                </p>
                <button
                  className={
                    template.isActive ? "pw-btn-danger" : "pw-btn-primary"
                  }
                  onClick={() => setTplToggleOpen(true)}
                >
                  {template.isActive
                    ? "Deactivate Template"
                    : "Reactivate Template"}
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      <TemplateForm
        open={editTplOpen}
        onClose={() => setEditTplOpen(false)}
        onSaved={() => {
          setEditTplOpen(false);
          router.refresh();
        }}
        template={template}
      />

      <ConfirmAction
        open={tplToggleOpen}
        title={`${template.isActive ? "Deactivate" : "Reactivate"} "${template.name}"?`}
        description={
          template.isActive
            ? "It can no longer be assigned to rooms — every room already using it keeps its checklist and progress history."
            : "Rooms can be assigned this template again."
        }
        confirmLabel={template.isActive ? "Deactivate" : "Reactivate"}
        danger={template.isActive}
        busy={busy}
        onCancel={() => setTplToggleOpen(false)}
        onConfirm={toggleTemplate}
      />

      <ConfirmAction
        open={itemToggle !== null}
        title={`${itemToggle?.isActive ? "Deactivate" : "Reactivate"} "${itemToggle?.activityName}"?`}
        description={
          itemToggle?.isActive
            ? "Excluded from future assignments; rooms already assigned keep their snapshot."
            : "Included in future assignments again."
        }
        confirmLabel={itemToggle?.isActive ? "Deactivate" : "Reactivate"}
        danger={itemToggle?.isActive}
        busy={busy}
        onCancel={() => setItemToggle(null)}
        onConfirm={toggleItem}
      />
    </div>
  );
}
