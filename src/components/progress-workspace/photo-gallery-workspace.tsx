"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  MapPin,
  X,
} from "lucide-react";
import {
  groupPhotosByDay,
  photoDayLabel,
  photoFilterOptions,
  photoLocation,
  photoLocationLabel,
  photoMatchesFilters,
  type GalleryPhotoShape,
  type PhotoFilters,
} from "@/lib/progress-workspace";
import { flatDisplayLabel } from "@/lib/progress-labels";

export interface WorkspacePhoto extends GalleryPhotoShape {
  id: string;
  caption: string | null;
  mimeType: string;
  fileSize: number;
  originalFilename: string;
  uploadedBy: { name: string | null; email: string };
  roomActivity?: {
    activityNameSnapshot: string;
    status: string;
  } | null;
}

type ScopeLevel = "site" | "flat" | "room";

const SELECT_CLS =
  "h-9 rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-zinc-800";

function targetLabel(p: WorkspacePhoto): string {
  switch (p.targetType) {
    case "ACTIVITY":
      return p.roomActivity?.activityNameSnapshot ?? "Activity";
    case "ROOM":
      return p.room?.roomName ?? "Room";
    case "FLAT":
      return p.flat?.flatNumber ? flatDisplayLabel(p.flat.flatNumber) : "Flat";
    default:
      return "Site";
  }
}

/** Full location breadcrumb for the lightbox. */
function breadcrumb(p: WorkspacePhoto, siteName: string): string {
  const loc = photoLocation(p);
  const parts = [siteName];
  if (loc.wing) parts.push(loc.wing);
  if (loc.floor) parts.push(`Floor ${loc.floor}`);
  if (loc.flat) parts.push(`Flat ${loc.flat}`);
  if (loc.room) parts.push(loc.room);
  return parts.join(" › ");
}

const fmtTime = (d: string | Date) =>
  new Date(d).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

/**
 * Unified searchable photo gallery — date-grouped 4-col grid, scoped
 * hierarchy filters, and a keyboard-navigable lightbox. Bytes still stream
 * through the session-authenticated /api/progress-photos content route.
 */
export function PhotoGalleryWorkspace({
  photos,
  level,
  siteName,
}: {
  photos: WorkspacePhoto[];
  /** Which filter dimensions make sense at this level. */
  level: ScopeLevel;
  siteName: string;
}) {
  const [filters, setFilters] = useState<PhotoFilters>({});
  const [viewerIdx, setViewerIdx] = useState<number | null>(null);

  const filtered = useMemo(
    () => photos.filter((p) => photoMatchesFilters(p, filters)),
    [photos, filters]
  );
  const groups = useMemo(() => groupPhotosByDay(filtered), [filtered]);
  const filtersActive = Object.values(filters).some(Boolean);
  const set = (k: keyof PhotoFilters, v: string) =>
    setFilters((f) => ({ ...f, [k]: v || undefined }));

  const fields: ("wing" | "floor" | "flat" | "room" | "activity")[] =
    level === "site"
      ? ["wing", "floor", "flat", "room", "activity"]
      : level === "flat"
        ? ["room", "activity"]
        : ["activity"];

  // Flat list for the lightbox (index within `filtered`)
  const flat = filtered;
  const close = () => setViewerIdx(null);
  const step = (dir: 1 | -1) =>
    setViewerIdx((i) =>
      i === null ? null : (i + dir + flat.length) % flat.length
    );

  useEffect(() => {
    if (viewerIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerIdx, flat.length]);

  const viewer = viewerIdx !== null ? flat[viewerIdx] : null;

  return (
    <section className="rounded-xl border border-zinc-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
          <Camera className="h-4 w-4" aria-hidden /> Progress photos
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold text-zinc-600">
            {photos.length}
          </span>
        </h2>
        {photos.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {fields.map((f) => (
              <select
                key={f}
                className={SELECT_CLS}
                value={filters[f] ?? ""}
                onChange={(e) => set(f, e.target.value)}
                aria-label={`Filter by ${f}`}
              >
                <option value="">
                  {f === "activity" ? "All Activities" : `All ${f[0].toUpperCase()}${f.slice(1)}s`}
                </option>
                {photoFilterOptions(photos, f).map((v) => (
                  <option key={v} value={v}>
                    {f === "flat" ? `Flat ${v}` : f === "floor" ? `Floor ${v}` : v}
                  </option>
                ))}
              </select>
            ))}
            <input
              type="date"
              className={SELECT_CLS}
              value={filters.date ?? ""}
              onChange={(e) => set("date", e.target.value)}
              aria-label="Filter by date"
            />
            {filtersActive && (
              <button
                type="button"
                className="pw-link-btn"
                onClick={() => setFilters({})}
              >
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      <div className="p-4">
        {photos.length === 0 ? (
          <div className="pw-empty">
            <Camera className="h-10 w-10 text-zinc-300" />
            <p className="pw-empty-title">No progress photos yet</p>
            <p>
              Geo-tagged photos uploaded by field staff from the Android app
              appear here.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="pw-empty">
            <p className="pw-empty-title">No photos match the filters</p>
            <button
              type="button"
              className="pw-link-btn"
              onClick={() => setFilters({})}
            >
              Reset filters
            </button>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.day} className="mb-5 last:mb-0">
              <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-zinc-500">
                {photoDayLabel(g.day)}
                <span className="ml-2 font-normal normal-case text-zinc-400">
                  {g.photos.length}{" "}
                  {g.photos.length === 1 ? "photo" : "photos"}
                </span>
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {g.photos.map((p) => {
                  const idx = flat.indexOf(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="overflow-hidden rounded-lg border border-zinc-200 bg-white text-left transition-shadow hover:shadow-md"
                      onClick={() => setViewerIdx(idx)}
                    >
                      <img
                        src={`/api/progress-photos/${p.id}/content`}
                        alt={p.caption ?? p.originalFilename}
                        className="aspect-[4/3] w-full object-cover"
                        loading="lazy"
                      />
                      <span className="block space-y-0.5 p-2">
                        <span className="block truncate text-[11px] font-medium text-zinc-800">
                          {targetLabel(p)}
                        </span>
                        <span className="block truncate text-[10px] text-zinc-500">
                          {photoLocationLabel(p)}
                        </span>
                        <span className="block text-[10px] text-zinc-400">
                          {fmtTime(p.uploadedAt)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* Lightbox */}
      {viewer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          onClick={close}
        >
          <button
            type="button"
            aria-label="Close photo viewer"
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
            onClick={close}
          >
            <X className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Previous photo"
            className="absolute left-4 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"
            onClick={(e) => {
              e.stopPropagation();
              step(-1);
            }}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            aria-label="Next photo"
            className="absolute right-4 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"
            onClick={(e) => {
              e.stopPropagation();
              step(1);
            }}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
          <div
            className="flex max-h-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={`/api/progress-photos/${viewer.id}/content`}
              alt={viewer.caption ?? viewer.originalFilename}
              className="max-h-[70vh] w-full object-contain bg-zinc-950"
            />
            <div className="space-y-1.5 p-4 text-sm">
              <p className="font-semibold text-zinc-900">
                {viewer.roomActivity?.activityNameSnapshot ?? targetLabel(viewer)}
                {viewer.caption && (
                  <span className="font-normal text-zinc-600">
                    {" "}
                    · {viewer.caption}
                  </span>
                )}
              </p>
              <p className="flex items-center gap-1.5 text-[12px] text-zinc-500">
                <MapPin className="h-3.5 w-3.5" aria-hidden />
                {breadcrumb(viewer, siteName)}
              </p>
              <p className="text-[12px] text-zinc-500">
                {viewer.uploadedBy.name ?? viewer.uploadedBy.email} ·{" "}
                {fmtTime(viewer.uploadedAt)}
                {viewerIdx !== null && flat.length > 1
                  ? ` · ${viewerIdx + 1} of ${flat.length}`
                  : ""}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
