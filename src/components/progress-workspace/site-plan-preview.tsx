"use client";

import Link from "next/link";
import { progressBarColor } from "@/lib/progress-workspace";
import type { MapperChild, MapperPlan } from "@/lib/actions/progress-visual-plan";

interface Props {
  plan: MapperPlan | null;
  items: MapperChild[];
  /** Per-child rollup (keyed by child id) for zone colouring. */
  progressMap: Record<string, { percent: number | null }>;
  /** href for each mapped child, e.g. wing detail page. */
  childHref: (id: string) => string;
}

/**
 * Read-only site plan preview for the Overview tab — the real uploaded
 * drawing plus its normalized wing polygons, each colour-coded by live
 * progress and deep-linking to that wing.
 */
export function SitePlanPreview({ plan, items, progressMap, childHref }: Props) {
  const mapped = items.filter((c) => c.hotspot);
  const unmapped = items.length - mapped.length;

  if (!plan) {
    return (
      <div className="pw-empty">
        No site plan uploaded yet — upload the master plan to map wings.
      </div>
    );
  }

  return (
    <div>
      <div
        className="pw-plan"
        style={{ aspectRatio: `${plan.width} / ${plan.height}` }}
      >
        <img
          src={`${plan.contentUrl}?v=${plan.contentHash}`}
          alt={plan.name}
        />
        <svg
          className="pw-plan-zones"
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          aria-hidden
        >
          {mapped.map((child) => {
            const pct = progressMap[child.id]?.percent ?? null;
            const color = progressBarColor(pct);
            return (
              <polygon
                key={child.id}
                points={child.hotspot!.points.map((p) => p.join(",")).join(" ")}
                fill={color}
                fillOpacity={0.16}
                stroke={color}
                strokeWidth={3}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        {mapped.map((child) => {
          const [x, y] = child.hotspot!.labelAnchor;
          const pct = progressMap[child.id]?.percent ?? null;
          return (
            <Link
              key={child.id}
              href={childHref(child.id)}
              className="pw-zone-label"
              style={{
                left: `${x * 100}%`,
                top: `${y * 100}%`,
                borderColor: progressBarColor(pct),
              }}
            >
              {child.label}
              {pct != null ? ` ${Math.round(pct)}%` : ""}
            </Link>
          );
        })}
      </div>
      {unmapped > 0 && (
        <p className="pw-sub" style={{ padding: "8px 20px 12px" }}>
          {unmapped} wing{unmapped > 1 ? "s" : ""} not mapped on this plan yet.
        </p>
      )}
    </div>
  );
}
