import Link from "next/link";
import {
  floorSortKey,
  towerBandLabel,
} from "@/lib/progress-floor-gen";

/**
 * Dynamic Apartment Building — procedural tower rendered from the wing's
 * floor list (no uploaded elevation drawing required). Highest floor on
 * top, ground floor at the entrance, basements below the ground line.
 *
 * Bands always meet a ~46px minimum height — tall towers scroll inside a
 * bounded container instead of squashing into untappable slivers.
 */

export interface TowerFloor {
  /** Unique key — floor id for real floors, identifier for previews. */
  key: string;
  floorIdentifier: string;
  displayName?: string | null;
  flatsCount?: number | null;
  /** 0–100 rollup percent, null when no activities are configured. */
  percent?: number | null;
  /** When set the band links out (floor detail page). */
  href?: string;
  /** Preview bands can disable navigation entirely. */
  disabled?: boolean;
}

export interface ApartmentTowerProps {
  floors: TowerFloor[];
  /** Max tower viewport height before it starts scrolling. */
  maxHeight?: number;
  /** Minimum tappable band height (px). */
  minBandHeight?: number;
  /** Currently highlighted band key (Building View selection). */
  selectedKey?: string | null;
  /**
   * When set, bands act as buttons selecting this floor in the parent
   * panel instead of navigating via `href`.
   */
  onSelect?: (floor: TowerFloor) => void;
}

type BandTone = "slate" | "amber" | "green";

const TONE: Record<BandTone, { fill: string; border: string; text: string }> =
  {
    slate: { fill: "#64748B", border: "#64748B", text: "#475569" },
    amber: { fill: "#D97706", border: "#B45309", text: "#92400E" },
    green: { fill: "#16A34A", border: "#15803D", text: "#166534" },
  };

function bandTone(percent: number | null | undefined): BandTone {
  if (percent == null || percent <= 0) return "slate";
  if (percent >= 100) return "green";
  return "amber";
}

function Band({
  floor,
  isTop,
  isGroundLineNext,
  minBandHeight,
  selected,
  onSelect,
}: {
  floor: TowerFloor;
  isTop: boolean;
  isGroundLineNext: boolean;
  minBandHeight: number;
  selected?: boolean;
  onSelect?: (floor: TowerFloor) => void;
}) {
  const tone = TONE[bandTone(floor.percent)];
  const pct =
    floor.percent == null ? null : Math.max(0, Math.min(100, floor.percent));
  const label = towerBandLabel(floor.floorIdentifier, floor.displayName);
  const flats =
    floor.flatsCount == null
      ? null
      : `${floor.flatsCount} ${floor.flatsCount === 1 ? "Flat" : "Flats"}`;

  const body = (
    <div
      className={`relative mx-6 flex w-[calc(100%-3rem)] items-center justify-between gap-2 border-l-2 border-r-2 border-b border-sky-200/70 px-3 text-left transition-colors ${
        floor.href || onSelect ? "cursor-pointer hover:brightness-95" : ""
      } ${isTop ? "border-t-2 border-sky-300" : ""} ${
        selected ? "ring-2 ring-inset ring-[#2563EB] brightness-95" : ""
      }`}
      style={{
        minHeight: minBandHeight,
        backgroundColor: selected
          ? `${tone.fill}45`
          : `${tone.fill}26`, // ~15% wash…
        borderLeftColor: tone.border,
        borderRightColor: tone.border,
      }}
    >
      {/* side piers */}
      <span
        className="absolute inset-y-0 left-0 w-1"
        style={{ backgroundColor: tone.border, opacity: 0.35 }}
      />
      <span
        className="absolute inset-y-0 right-0 w-1"
        style={{ backgroundColor: tone.border, opacity: 0.35 }}
      />

      {/* windows — two per side, hidden on very short bands */}
      <span className="pointer-events-none absolute left-3 top-1/2 hidden -translate-y-1/2 gap-1 sm:flex">
        <i className="h-3 w-2 rounded-[1px] border border-sky-300 bg-sky-100/80" />
        <i className="h-3 w-2 rounded-[1px] border border-sky-300 bg-sky-100/80" />
      </span>
      <span className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 gap-1 sm:flex">
        <i className="h-3 w-2 rounded-[1px] border border-sky-300 bg-sky-100/80" />
        <i className="h-3 w-2 rounded-[1px] border border-sky-300 bg-sky-100/80" />
      </span>

      <span className="flex-1 text-center">
        <span
          className="text-[15px] font-bold tracking-wide"
          style={{ color: tone.text }}
        >
          {label}
        </span>
        {flats && (
          <span className="ml-2 text-[12px] font-medium text-zinc-500">
            {flats}
          </span>
        )}
      </span>
      <span
        className="shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-bold text-white"
        style={{
          backgroundColor: tone.border,
          opacity: pct === null ? 0.6 : 1,
        }}
      >
        {pct === null ? "Not set up" : `${Math.round(pct)}%`}
      </span>
    </div>
  );

  const wrapped = onSelect ? (
    <button
      type="button"
      className="block w-full text-left"
      onClick={() => onSelect(floor)}
      aria-pressed={selected}
    >
      {body}
    </button>
  ) : floor.href ? (
    <Link href={floor.href} className="block">
      {body}
    </Link>
  ) : (
    body
  );

  return (
    <>
      {wrapped}
      {isGroundLineNext && (
        <div className="relative mx-2 my-1 flex items-center gap-2">
          <span className="h-[3px] flex-1 rounded bg-amber-800/70" />
          <span className="text-[10px] font-extrabold tracking-[0.18em] text-amber-900/80">
            GROUND LEVEL
          </span>
          <span className="h-[3px] flex-1 rounded bg-amber-800/70" />
        </div>
      )}
    </>
  );
}

export function ApartmentTower({
  floors,
  maxHeight = 560,
  minBandHeight = 46,
  selectedKey,
  onSelect,
}: ApartmentTowerProps) {
  // Highest floor first — terrace on top, basements at the bottom.
  const ordered = [...floors].sort(
    (a, b) =>
      floorSortKey(b.floorIdentifier, b.displayName) -
      floorSortKey(a.floorIdentifier, a.displayName)
  );
  if (ordered.length === 0) return null;

  const firstBasementIdx = ordered.findIndex(
    (f) => floorSortKey(f.floorIdentifier, f.displayName) < 0
  );
  const tall = ordered.length * minBandHeight > maxHeight;

  return (
    <div
      className="relative rounded-xl border border-sky-200 bg-gradient-to-b from-sky-50/80 to-white py-3"
      style={
        tall ? { maxHeight, overflowY: "auto" } : undefined
      }
    >
      {/* rooftop parapet */}
      <div className="mx-10 mb-1 h-2 rounded-t-md bg-sky-300/80" />
      <div className="mx-6 border-x-2 border-t-2 border-sky-300/80" />

      {ordered.map((f, i) => (
        <Band
          key={f.key}
          floor={f}
          isTop={i === 0}
          minBandHeight={minBandHeight}
          selected={selectedKey === f.key}
          onSelect={onSelect}
          isGroundLineNext={
            firstBasementIdx > 0 && i === firstBasementIdx - 1
          }
        />
      ))}

      {/* footing when there are no basements */}
      {firstBasementIdx === -1 && (
        <div className="relative mx-2 mt-1 flex items-center gap-2">
          <span className="h-[3px] flex-1 rounded bg-amber-800/70" />
          <span className="text-[10px] font-extrabold tracking-[0.18em] text-amber-900/80">
            GROUND LEVEL
          </span>
          <span className="h-[3px] flex-1 rounded bg-amber-800/70" />
        </div>
      )}
    </div>
  );
}
