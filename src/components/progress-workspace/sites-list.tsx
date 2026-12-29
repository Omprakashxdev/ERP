"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ProgressSiteStatus } from "@prisma/client";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Pencil,
  Archive,
  ArchiveRestore,
  Plus,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { setProgressSiteStatus } from "@/lib/actions/progress-site";
import { ProgressSiteFilterInput } from "@/lib/schemas/progress-site";
import {
  serviceTypeLabel,
  workTypeLabel,
  SERVICE_TYPES,
  SERVICE_TYPE_LABELS,
  WORK_TYPES,
  WORK_TYPE_LABELS,
} from "@/lib/progress-site-meta";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  activeFilterChips,
  siteRowActions,
  sitesQueryString,
} from "@/lib/progress-workspace";
import {
  ConfirmAction,
  MoreMenu,
  ProgressBar,
  SearchBox,
  StatusBadge,
  WorkspaceHeader,
} from "@/components/progress-workspace/ui";
import { SiteForm } from "@/app/dashboard/progress-app/site-form";
import type { StatusCounts } from "@/lib/progress-rollup";

interface SiteRow {
  id: string;
  siteCode: string;
  siteName: string;
  status: ProgressSiteStatus;
  coverImagePath?: string | null;
  workType?: string | null;
  serviceType?: string | null;
  projectId?: string | null;
  description?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationNotes?: string | null;
  progress?: { percent: number | null; statusCounts: StatusCounts } | null;
  staffCount?: number;
}

interface SitesListProps {
  rows: SiteRow[];
  total: number;
  page: number;
  totalPages: number;
  filter: ProgressSiteFilterInput;
  canManage: boolean;
  projects: { id: string; name: string }[];
}

const STATUS_OPTIONS: Array<{ value: ProgressSiteStatus; label: string }> = [
  { value: "PLANNED", label: "Planned" },
  { value: "ACTIVE", label: "Active" },
  { value: "ON_HOLD", label: "On hold" },
  { value: "COMPLETED", label: "Completed" },
  { value: "ARCHIVED", label: "Archived" },
];

const FILTER_LABELS: Record<string, (v: string) => string> = {
  status: (v) => STATUS_OPTIONS.find((s) => s.value === v)?.label ?? v,
  workType: (v) => workTypeLabel(v) ?? v,
  serviceType: (v) => serviceTypeLabel(v) ?? v,
};

function SiteCover({ site }: { site: SiteRow }) {
  return (
    <div className="pw-cover">
      {site.coverImagePath ? (
        <img
          src={`/api/site-covers/${site.id}?v=${encodeURIComponent(site.coverImagePath)}`}
          alt=""
        />
      ) : (
        <Building2 className="h-5 w-5" />
      )}
    </div>
  );
}

export function SitesList({
  rows,
  total,
  page,
  totalPages,
  filter,
  canManage,
  projects,
}: SitesListProps) {
  const router = useRouter();
  const [search, setSearch] = useState(filter.search ?? "");
  const [grid, setGrid] = useState(false);
  const [draft, setDraft] = useState({
    status: filter.status ?? "",
    workType: filter.workType ?? "",
    serviceType: filter.serviceType ?? "",
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SiteRow | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<SiteRow | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  // Keep the toolbar in sync when the URL changes (back/forward, shared link).
  useEffect(() => {
    setSearch(filter.search ?? "");
    setDraft({
      status: filter.status ?? "",
      workType: filter.workType ?? "",
      serviceType: filter.serviceType ?? "",
    });
  }, [filter.search, filter.status, filter.workType, filter.serviceType]);

  function go(overrides: Partial<typeof draft & { search: string; page: number }>, replace = false) {
    const qs = sitesQueryString({
      search: overrides.search ?? search,
      status: overrides.status ?? filter.status ?? "",
      workType: overrides.workType ?? filter.workType ?? "",
      serviceType: overrides.serviceType ?? filter.serviceType ?? "",
      page: overrides.page ?? 1,
    });
    const url = `/dashboard/progress-app${qs}`;
    if (replace) router.replace(url);
    else router.push(url);
  }

  // Debounced live search.
  useEffect(() => {
    if (search === (filter.search ?? "")) return;
    const t = setTimeout(() => go({ search }, true), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function applyFilters() {
    go({ ...draft });
  }

  function clearChip(key: "status" | "workType" | "serviceType") {
    setDraft((d) => ({ ...d, [key]: "" }));
    go({ [key]: "" });
  }

  async function handleArchive(restore: boolean) {
    if (!archiveTarget) return;
    setArchiving(true);
    setArchiveError(null);
    const res = await setProgressSiteStatus(
      archiveTarget.id,
      restore ? ProgressSiteStatus.PLANNED : ProgressSiteStatus.ARCHIVED
    );
    setArchiving(false);
    if (!res.success) {
      setArchiveError(res.error ?? "Could not update this site.");
      return;
    }
    toast.success(
      restore
        ? `Site ${archiveTarget.siteCode} restored.`
        : `Site ${archiveTarget.siteCode} archived.`
    );
    setArchiveTarget(null);
    router.refresh();
  }

  function rowMenu(site: SiteRow) {
    return siteRowActions(canManage, site.status).map((a) => ({
      label: a === "edit" ? "Edit" : a === "archive" ? "Archive" : "Restore",
      icon: a === "edit" ? <Pencil /> : a === "archive" ? <Archive /> : <ArchiveRestore />,
      danger: a !== "edit",
      onSelect: () => (a === "edit" ? setEditTarget(site) : setArchiveTarget(site)),
    }));
  }

  function openSite(site: SiteRow) {
    router.push(`/dashboard/progress-app/sites/${site.id}`);
  }

  return (
    <div className="pw pb-20">
      <WorkspaceHeader
        title="Progress App"
        meta="Manage sites and monitor construction progress."
      >
        {canManage && (
          <button className="pw-btn-primary" onClick={() => setCreateOpen(true)}>
            <Plus />
            New Site
          </button>
        )}
      </WorkspaceHeader>

      <div className="pw-between" style={{ marginBottom: 16 }}>
        <div className="pw-row">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search sites..."
            width={300}
          />
          <Popover>
            <PopoverTrigger className="pw-btn">
              <SlidersHorizontal /> Filters
            </PopoverTrigger>
            <PopoverContent className="pw-menu pw" align="start">
              <div className="pw-field" style={{ marginBottom: 10 }}>
                <label htmlFor="pw-f-status">Status</label>
                <select
                  id="pw-f-status"
                  className="h-9 w-full rounded-lg border border-[#d8dfe6] px-2 text-sm"
                  value={draft.status}
                  onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}
                >
                  <option value="">All statuses</option>
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pw-field" style={{ marginBottom: 10 }}>
                <label htmlFor="pw-f-work">Work Type</label>
                <select
                  id="pw-f-work"
                  className="h-9 w-full rounded-lg border border-[#d8dfe6] px-2 text-sm"
                  value={draft.workType}
                  onChange={(e) => setDraft((d) => ({ ...d, workType: e.target.value }))}
                >
                  <option value="">All work types</option>
                  {WORK_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {WORK_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pw-field" style={{ marginBottom: 12 }}>
                <label htmlFor="pw-f-service">Service Type</label>
                <select
                  id="pw-f-service"
                  className="h-9 w-full rounded-lg border border-[#d8dfe6] px-2 text-sm"
                  value={draft.serviceType}
                  onChange={(e) => setDraft((d) => ({ ...d, serviceType: e.target.value }))}
                >
                  <option value="">All services</option>
                  {SERVICE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {SERVICE_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" className="pw-btn-primary" style={{ width: "100%" }} onClick={applyFilters}>
                Apply filters
              </button>
            </PopoverContent>
          </Popover>
          {activeFilterChips(filter).map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="pw-chip"
              onClick={() => clearChip(chip.key as keyof typeof draft)}
            >
              {FILTER_LABELS[chip.key]?.(chip.value) ?? chip.value}
              <X />
            </button>
          ))}
        </div>
        <div className="pw-segments">
          <button aria-pressed={!grid} onClick={() => setGrid(false)}>
            <List /> List
          </button>
          <button aria-pressed={grid} onClick={() => setGrid(true)}>
            <LayoutGrid /> Grid
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="pw-card pw-empty">
          <Building2 className="h-10 w-10 text-zinc-300" />
          <p>
            {search || filter.status || filter.workType || filter.serviceType
              ? "No sites match the current search or filters."
              : "Register a construction site to start tracking progress."}
          </p>
          {canManage && (
            <button className="pw-btn-primary mt-2" onClick={() => setCreateOpen(true)}>
              <Plus /> New Site
            </button>
          )}
        </div>
      ) : (
        <div className={grid ? "pw-sitegrid" : "pw-card"}>
          {!grid && (
            <div className="pw-sitehead">
              <span>Site</span>
              <span>Work / Service</span>
              <span>Progress</span>
              <span>Team</span>
              <span>Status</span>
            </div>
          )}
          {rows.map((site) => (
            <div className="pw-siteitem" key={site.id}>
              <div
                className="pw-sitebody"
                role="link"
                tabIndex={0}
                onClick={() => openSite(site)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") openSite(site);
                }}
              >
                <span className="pw-row" style={{ flexWrap: "nowrap" }}>
                  <SiteCover site={site} />
                  <span className="min-w-0">
                    <Link
                      href={`/dashboard/progress-app/sites/${site.id}`}
                      className="font-medium text-inherit hover:underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {site.siteName}
                    </Link>
                    <span className="pw-sub block">Site {site.siteCode}</span>
                  </span>
                </span>
                <span className="pw-hide-sm">
                  {workTypeLabel(site.workType)}
                  {serviceTypeLabel(site.serviceType)
                    ? ` · ${serviceTypeLabel(site.serviceType)}`
                    : ""}
                </span>
                <span className="pw-row pw-hide-sm" style={{ flexWrap: "nowrap", gap: 8 }}>
                  <ProgressBar value={site.progress?.percent ?? null} />
                  <span className="text-sm">
                    {site.progress?.percent != null
                      ? `${Math.round(site.progress.percent)}%`
                      : "—"}
                  </span>
                </span>
                <span>{site.staffCount ?? 0} staff</span>
                <span>
                  <StatusBadge value={site.status} />
                </span>
              </div>
              {siteRowActions(canManage, site.status).length > 0 && (
                <MoreMenu items={rowMenu(site)} label={`${site.siteName} actions`} />
              )}
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="pw-between" style={{ marginTop: 14 }}>
          <p className="pw-sub">
            Page {page} of {totalPages} ({total} records)
          </p>
          <div className="pw-row">
            <button
              className="pw-icon-btn"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => go({ page: page - 1 })}
            >
              <ChevronLeft />
            </button>
            <button
              className="pw-icon-btn"
              aria-label="Next page"
              disabled={page >= totalPages}
              onClick={() => go({ page: page + 1 })}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      )}

      {createOpen && (
        <SiteForm mode="create" projects={projects} onClose={() => setCreateOpen(false)} />
      )}
      {editTarget && (
        <SiteForm
          site={editTarget}
          mode="edit"
          projects={projects}
          onClose={() => setEditTarget(null)}
        />
      )}

      <ConfirmAction
        open={archiveTarget !== null}
        title={
          archiveTarget?.status === "ARCHIVED" ? "Restore site" : "Archive site"
        }
        confirmLabel={archiveTarget?.status === "ARCHIVED" ? "Restore" : "Archive site"}
        danger={archiveTarget?.status !== "ARCHIVED"}
        busy={archiving}
        error={archiveError}
        onConfirm={() => handleArchive(archiveTarget?.status === "ARCHIVED")}
        onCancel={() => {
          setArchiveTarget(null);
          setArchiveError(null);
        }}
      >
        {archiveTarget?.status === "ARCHIVED" ? (
          <>Restore <strong>{archiveTarget?.siteName}</strong> to Planned status?</>
        ) : (
          <>
            Archive <strong>{archiveTarget?.siteName}</strong> ({archiveTarget?.siteCode})?
            Archived sites are hidden from the default list but remain in the
            database and can be restored later.
          </>
        )}
      </ConfirmAction>
    </div>
  );
}
