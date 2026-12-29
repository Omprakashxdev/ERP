"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ProgressSiteStatus } from "@prisma/client";
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  Building2,
  ChartNoAxesCombined,
  ChevronRight,
  DoorOpen,
  MapPin,
  Pencil,
  Settings2,
  TriangleAlert,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { setProgressSiteStatus } from "@/lib/actions/progress-site";
import {
  PMC_HELPER_TEXT,
  serviceTypeLabel,
  workTypeLabel,
} from "@/lib/progress-site-meta";
import {
  attentionItem,
  LEGACY_ANCHOR_TABS,
  resolveWorkspaceTab,
  workStatusRows,
  type WorkspaceTab,
} from "@/lib/progress-workspace";
import type { StatusCounts } from "@/lib/progress-rollup";
import type { SiteSetupLifecycle } from "@/lib/progress-setup-lifecycle";
import type { SiteSetupCounts } from "@/lib/actions/progress-site";
import {
  ConfirmAction,
  MoreMenu,
  ProgressBar,
  StatusBadge,
  WorkspaceHeader,
  WorkspaceTabs,
} from "./ui";
import { SitePlanPreview } from "./site-plan-preview";
import { SiteForm } from "@/app/dashboard/progress-app/site-form";
import { HierarchyChildren } from "@/app/dashboard/progress-app/hierarchy-children";
import { QuantityRollupCard } from "@/components/progress-app/quantity-rollup-card";
import { SetupLifecycleCoach } from "@/components/progress-app/setup-lifecycle-coach";
import { SiteAssignments } from "@/app/dashboard/progress-app/sites/[id]/site-assignments";
import { PhotoGallery } from "@/app/dashboard/progress-app/photo-gallery";
import { SiteVisualPlans } from "@/app/dashboard/progress-app/sites/[id]/visual-plans";
import { VisualPlanMapper } from "@/app/dashboard/progress-app/visual-plan-mapper";
import type { MapperChild, MapperPlan } from "@/lib/actions/progress-visual-plan";

interface SiteData {
  id: string;
  siteCode: string;
  siteName: string;
  description?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationNotes?: string | null;
  status: ProgressSiteStatus;
  coverImagePath?: string | null;
  projectId?: string | null;
  workType?: string | null;
  serviceType?: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  project?: { id: string; name: string; abbreviation?: string | null } | null;
  createdBy?: { id: string; name: string | null; email: string | null } | null;
}

interface WingRow {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  _count?: { floors: number };
}

interface Rollup {
  totalActivities: number;
  completedActivities: number;
  configuredRooms: number;
  unconfiguredRooms: number;
  percent: number | null;
  statusCounts: StatusCounts;
}

interface Props {
  site: SiteData;
  canManage: boolean;
  projects: { id: string; name: string }[];
  wings: WingRow[];
  progressMap: Record<string, Rollup>;
  rollup: Rollup | null;
  counts: SiteSetupCounts | null;
  lifecycle: SiteSetupLifecycle | null;
  mapper: {
    siteId: string;
    plan: MapperPlan | null;
    availablePlans: MapperPlan[];
    children: MapperChild[];
  } | null;
  plans: unknown[];
  photos: never[];
  assignments: never[];
  history: never[];
  users: { id: string; name: string | null; email: string; role: string }[];
}

function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="pw-detail">
      <span>{label}</span>
      {value ?? "—"}
    </div>
  );
}

export function SiteWorkspace({
  site,
  canManage,
  projects,
  wings,
  progressMap,
  rollup,
  counts,
  lifecycle,
  mapper,
  plans,
  photos,
  assignments,
  history,
  users,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab = resolveWorkspaceTab(
    tabParam,
    typeof window !== "undefined" ? window.location.hash : null
  );

  const [editOpen, setEditOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [attentionDismissed, setAttentionDismissed] = useState(false);

  // Canonicalize legacy #anchor links into ?tab=… URLs once on mount.
  useEffect(() => {
    const mapped = LEGACY_ANCHOR_TABS[window.location.hash];
    if (mapped && !tabParam) {
      router.replace(`${pathname}?tab=${mapped}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isArchived = site.status === "ARCHIVED";
  const activeWings = wings.filter((w) => w.isActive);
  const attention = attentionItem(lifecycle);
  const serviceLabel = serviceTypeLabel(site.serviceType);

  function setTab(key: string) {
    router.push(`${pathname}?tab=${key}`);
  }

  async function handleStatusChange() {
    setBusy(true);
    setActionError(null);
    const res = await setProgressSiteStatus(
      site.id,
      isArchived ? ProgressSiteStatus.PLANNED : ProgressSiteStatus.ARCHIVED
    );
    setBusy(false);
    if (!res.success) {
      setActionError(res.error ?? "Could not update the site status.");
      return;
    }
    toast.success(
      isArchived
        ? `Site ${site.siteCode} restored to Planned.`
        : `Site ${site.siteCode} archived.`
    );
    setConfirmOpen(false);
    router.refresh();
  }

  const statusRows = rollup ? workStatusRows(rollup.statusCounts) : [];
  const photoCount = photos.length;

  return (
    <div className="pw pb-20">
      <WorkspaceHeader
        path={[<Link key="sites" href="/dashboard/progress-app">Sites</Link>, site.siteName]}
        title={
          <>
            {site.siteName} <small>Site {site.siteCode}</small>
          </>
        }
        meta={
          <>
            <StatusBadge value={site.status} />
            <span>{workTypeLabel(site.workType)}</span>
            {serviceLabel && (
              <span title={site.serviceType === "PMC" ? PMC_HELPER_TEXT : undefined}>
                · {serviceLabel}
              </span>
            )}
          </>
        }
      >
        <button className="pw-btn" onClick={() => setTab("settings")}>
          <Settings2 /> Settings
        </button>
        {canManage && (
          <MoreMenu
            label="Site actions"
            items={[
              { label: "Edit Site", icon: <Pencil />, onSelect: () => setEditOpen(true) },
              {
                label: isArchived ? "Restore Site" : "Archive Site",
                icon: isArchived ? <ArchiveRestore /> : <Archive />,
                danger: !isArchived,
                onSelect: () => setConfirmOpen(true),
              },
            ]}
          />
        )}
      </WorkspaceHeader>

      <WorkspaceTabs
        current={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "structure", label: "Structure" },
          { key: "plans", label: "Plans & Zones" },
          { key: "boq", label: "BOQ & Reports" },
          { key: "photos", label: `Photos (${photoCount})` },
          { key: "team", label: "Team" },
          { key: "settings", label: "Settings" },
        ]}
      />

      {tab === "overview" && (
        <>
          <div className="pw-stats">
            <div className="pw-card pw-stat">
              <span><ChartNoAxesCombined /></span>
              <div>
                <strong>{rollup?.percent != null ? `${Math.round(rollup.percent)}%` : "—"}</strong>
                <small>Complete</small>
                <ProgressBar value={rollup?.percent ?? null} />
              </div>
            </div>
            <button className="pw-card pw-stat" onClick={() => setTab("structure")}>
              <span><Building2 /></span>
              <div><strong>{counts?.wings ?? activeWings.length}</strong><small>Wings</small></div>
            </button>
            <button className="pw-card pw-stat" onClick={() => setTab("structure")}>
              <span><DoorOpen /></span>
              <div><strong>{counts?.rooms ?? 0}</strong><small>Rooms</small></div>
            </button>
            <button className="pw-card pw-stat" onClick={() => setTab("team")}>
              <span><Users /></span>
              <div><strong>{counts?.assignments ?? assignments.length}</strong><small>Staff</small></div>
            </button>
          </div>

          <div className="pw-overview">
            <section className="pw-card" style={{ overflow: "hidden" }}>
              <div className="pw-between pw-pad" style={{ paddingBottom: 10 }}>
                <h2 className="pw-h2"><MapPin /> Site Plan</h2>
                <button className="pw-link-btn" onClick={() => setTab("plans")}>
                  Open full plan <ArrowRight />
                </button>
              </div>
              <SitePlanPreview
                plan={mapper?.plan ?? null}
                items={mapper?.children ?? []}
                progressMap={progressMap}
                childHref={(id) => `/dashboard/progress-app/wings/${id}`}
              />
            </section>
            <div className="pw-stack">
              <section className="pw-card pw-pad">
                <h2 className="pw-h2">Work Status</h2>
                {rollup ? (
                  <>
                    <div className="pw-distribution">
                      {statusRows.map((r) => (
                        <span key={r.label} style={{ background: r.color, flex: Math.max(r.count, 0.4) }} />
                      ))}
                    </div>
                    {statusRows.map((r) => (
                      <div className="pw-dotrow" key={r.label}>
                        <span><i style={{ background: r.color }} />{r.label}</span>
                        <b>{r.count}</b>
                      </div>
                    ))}
                    {rollup.unconfiguredRooms > 0 && (
                      <p className="pw-sub" style={{ marginTop: 8 }}>
                        {rollup.unconfiguredRooms} room{rollup.unconfiguredRooms > 1 ? "s" : ""} without a checklist yet.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="pw-empty">Progress not configured yet.</p>
                )}
              </section>
              {attention && !attentionDismissed && (
                <section className="pw-card pw-attention">
                  <div className="pw-between">
                    <h2 className="pw-h2"><TriangleAlert /> Needs Attention</h2>
                    <button className="pw-icon-btn" aria-label="Dismiss" onClick={() => setAttentionDismissed(true)}>
                      <X />
                    </button>
                  </div>
                  <p className="pw-sub" style={{ marginTop: 4 }}>
                    {attention.title}{attention.detail ? ` · ${attention.detail}` : ""}
                  </p>
                  <button className="pw-link-btn" style={{ marginTop: 6 }} onClick={() => setTab("settings")}>
                    View setup <ArrowRight />
                  </button>
                </section>
              )}
            </div>
          </div>

          <section className="pw-card pw-pad">
            <div className="pw-between">
              <h2 className="pw-h2">Wing Progress</h2>
              <button className="pw-link-btn" onClick={() => setTab("structure")}>
                View all wings <ArrowRight />
              </button>
            </div>
            {activeWings.length === 0 ? (
              <p className="pw-empty">No wings configured yet.</p>
            ) : (
              <div className="pw-wingstrip">
                {activeWings.map((w) => {
                  const pct = progressMap[w.id]?.percent ?? null;
                  return (
                    <Link key={w.id} href={`/dashboard/progress-app/wings/${w.id}`}>
                      <b className="text-sm">{w.name || w.code}</b>
                      <small>
                        {pct != null ? `${Math.round(pct)}%` : "Not configured"}
                      </small>
                      <ProgressBar value={pct} />
                      <ChevronRight />
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {tab === "structure" && (
        <HierarchyChildren
          kind="wing"
          parentId={site.id}
          rows={wings as never}
          canManage={canManage}
          progressMap={progressMap as never}
        />
      )}

      {tab === "plans" && (
        <div className="space-y-6">
          <SiteVisualPlans siteId={site.id} plans={plans as never} canManage={canManage} />
          {mapper && (
            <VisualPlanMapper
              parentType="SITE"
              parentId={site.id}
              childType="WING"
              siteId={site.id}
              plan={mapper.plan as never}
              availablePlans={mapper.availablePlans as never}
              items={mapper.children as never}
              canManage={canManage}
            />
          )}
        </div>
      )}

      {tab === "boq" && (
        <QuantityRollupCard
          scope={{ siteId: site.id }}
          views={["wing", "floor", "flat", "room"]}
          title={site.siteName}
        />
      )}

      {tab === "photos" && <PhotoGallery photos={photos as never} />}

      {tab === "team" && (
        <SiteAssignments
          siteId={site.id}
          assignments={assignments as never}
          history={history as never}
          users={users as never}
          canManage={canManage}
        />
      )}

      {tab === "settings" && (
        <div className="space-y-6">
          <section className="pw-card pw-pad">
            <div className="pw-between" style={{ marginBottom: 14 }}>
              <h2 className="pw-h2">Site Details</h2>
              {canManage && (
                <button className="pw-btn" onClick={() => setEditOpen(true)}>
                  <Pencil /> Edit Site
                </button>
              )}
            </div>
            <div className="pw-detailgrid">
              <Detail label="Site code" value={site.siteCode} />
              <Detail label="Status" value={<StatusBadge value={site.status} />} />
              <Detail label="Linked project" value={site.project?.name} />
              <Detail label="Type of work" value={workTypeLabel(site.workType)} />
              <Detail label="Type of services" value={serviceLabel} />
              <Detail label="Created by" value={site.createdBy?.name ?? site.createdBy?.email} />
              <Detail label="Created" value={formatDate(site.createdAt)} />
              <Detail label="Last updated" value={formatDate(site.updatedAt)} />
            </div>
            {site.description && (
              <p className="pw-sub" style={{ marginTop: 14 }}>{site.description}</p>
            )}
          </section>

          <section className="pw-card pw-pad">
            <h2 className="pw-h2" style={{ marginBottom: 14 }}><MapPin /> Location</h2>
            <div className="pw-detailgrid">
              <Detail label="Address" value={site.address} />
              <Detail label="City" value={site.city} />
              <Detail label="State" value={site.state} />
              <Detail
                label="Coordinates"
                value={
                  site.latitude != null && site.longitude != null
                    ? `${site.latitude.toFixed(6)}, ${site.longitude.toFixed(6)}`
                    : null
                }
              />
              <Detail label="Location notes" value={site.locationNotes} />
            </div>
          </section>

          {lifecycle && <SetupLifecycleCoach lifecycle={lifecycle} canManage={canManage} />}

          {canManage && (
            <section className="pw-card pw-danger pw-pad">
              <h2 className="pw-h2" style={{ marginBottom: 6 }}>Danger Zone</h2>
              <div className="pw-between">
                <p className="pw-sub">
                  {isArchived
                    ? "Restore this site to make it visible in the default list again."
                    : "Archiving hides this site from the default list. Data is kept and can be restored."}
                </p>
                <button
                  className={isArchived ? "pw-btn" : "pw-btn-danger"}
                  onClick={() => setConfirmOpen(true)}
                >
                  {isArchived ? <ArchiveRestore /> : <Archive />}
                  {isArchived ? "Restore site" : "Archive site"}
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {editOpen && (
        <SiteForm
          site={site}
          mode="edit"
          projects={projects}
          onClose={() => setEditOpen(false)}
        />
      )}

      <ConfirmAction
        open={confirmOpen}
        title={isArchived ? "Restore site" : "Archive site"}
        confirmLabel={isArchived ? "Restore" : "Archive site"}
        danger={!isArchived}
        busy={busy}
        error={actionError}
        onConfirm={handleStatusChange}
        onCancel={() => {
          setConfirmOpen(false);
          setActionError(null);
        }}
      >
        {isArchived
          ? <>Restore <strong>{site.siteName}</strong> to Planned status?</>
          : <>Archive <strong>{site.siteName}</strong> ({site.siteCode})? Archived sites are hidden from the default list but remain in the database and can be restored later.</>}
      </ConfirmAction>
    </div>
  );
}
