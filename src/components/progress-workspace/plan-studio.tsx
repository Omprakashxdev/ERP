"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  ImagePlus,
  Layers,
  Loader2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  listSiteVisualPlans,
  type MapperChild,
  type MapperPlan,
  type CloneSibling,
} from "@/lib/actions/progress-visual-plan";
import { planUsageLabel } from "@/lib/progress-workspace";
import { withBasePath } from "@/lib/base-path";
import {
  UploadPlanDialog,
  VisualPlanMapper,
  type ChildType,
  type ParentType,
} from "@/app/dashboard/progress-app/visual-plan-mapper";

export interface LibraryPlan {
  id: string;
  name: string;
  level: string;
  width: number;
  height: number;
  contentUrl: string;
  contentHash: string;
  hotspotsCount: number;
  usedBy: { sites: number; wings: number; floors: number; flats: number };
}

export interface PlanStudioProps {
  parentType: ParentType;
  parentId: string;
  childType: ChildType;
  siteId: string;
  plan: MapperPlan | null;
  availablePlans: MapperPlan[];
  items: MapperChild[];
  canManage: boolean;
  cloneLevel?: "FLOOR" | "FLAT";
  cloneSiblings?: CloneSibling[];
  cloneSourceWingCode?: string;
  cloneSourceSuffix?: string | null;
  cloneSourceFlatType?: string | null;
  /** Pre-fetched site plan list (e.g. from the site page) — skips a fetch. */
  libraryPlans?: LibraryPlan[];
}

/**
 * Drawing-first Plan Studio workspace. All drawing/polygon mechanics and
 * server-action persistence live inside `VisualPlanMapper` (rendered here
 * in `studio` layout) so the normalized coordinate engine is untouched.
 */
export function PlanStudio({ libraryPlans, ...props }: PlanStudioProps) {
  return (
    <VisualPlanMapper
      {...props}
      studio
      renderLibrary={(p) => (
        <DrawingLibraryModal {...p} plans={libraryPlans} />
      )}
    />
  );
}

/* ─────────────────────── Drawing Library modal ─────────────────────── */

const LEVEL_FILTERS = ["ALL", "SITE", "WING", "FLOOR", "FLAT"] as const;
type LevelFilter = (typeof LEVEL_FILTERS)[number];

const LEVEL_LABEL: Record<string, string> = {
  SITE: "Site",
  WING: "Wing",
  FLOOR: "Floor",
  FLAT: "Flat",
};

export function DrawingLibraryModal({
  open,
  onOpenChange,
  siteId,
  level,
  currentPlanId,
  canManage,
  plans,
  onApply,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  siteId: string;
  level: ParentType;
  currentPlanId: string | null;
  canManage: boolean;
  plans?: LibraryPlan[];
  onApply: (planId: string) => void;
}) {
  const [items, setItems] = useState<LibraryPlan[] | null>(plans ?? null);
  const [filter, setFilter] = useState<LevelFilter>("ALL");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);

  useEffect(() => {
    if (plans) {
      setItems(plans);
      return;
    }
    if (!open) return;
    let dead = false;
    listSiteVisualPlans(siteId).then((res) => {
      if (dead) return;
      if (res.success) setItems(res.data?.items ?? []);
      else toast.error(res.error ?? "Could not load drawings.");
    });
    return () => {
      dead = true;
    };
  }, [open, plans, siteId]);

  const visible = (items ?? []).filter(
    (p) => filter === "ALL" || p.level === filter
  );

  async function apply(id: string) {
    setApplyingId(id);
    await Promise.resolve(onApply(id));
    setApplyingId(null);
    onOpenChange(false);
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="pw-lib-dialog">
          <DialogHeader>
            <DialogTitle className="pw-lib-title">
              <Layers className="h-5 w-5" /> Drawing Library
            </DialogTitle>
          </DialogHeader>
          <div className="pw-lib-head">
            <div className="pw-seg">
              {LEVEL_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={filter === f ? "on" : ""}
                  onClick={() => setFilter(f)}
                >
                  {f === "ALL" ? "All" : LEVEL_LABEL[f]}
                </button>
              ))}
            </div>
            {canManage && (
              <button
                type="button"
                className="pw-btn-primary"
                onClick={() => setUploadOpen(true)}
              >
                <ImagePlus className="h-4 w-4" /> Upload Drawing
              </button>
            )}
          </div>
          <div className="pw-lib-grid">
            {items == null && (
              <p className="pw-lib-empty">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading drawings…
              </p>
            )}
            {items != null && visible.length === 0 && (
              <p className="pw-lib-empty">
                No drawings{filter !== "ALL" ? ` at ${LEVEL_LABEL[filter]} level` : ""}{" "}
                yet — upload one to start mapping.
              </p>
            )}
            {visible.map((p) => (
              <div key={p.id} className="pw-lib-card">
                <div className="pw-lib-thumb">
                  <img
                    src={withBasePath(`${p.contentUrl}?v=${p.contentHash}`)}
                    alt={p.name}
                  />
                  <span className="pw-lib-level">{LEVEL_LABEL[p.level] ?? p.level}</span>
                  {p.id === currentPlanId && (
                    <span className="pw-lib-applied">Applied</span>
                  )}
                </div>
                <div className="pw-lib-meta">
                  <p className="pw-lib-name">{p.name}</p>
                  <p className="pw-lib-sub">
                    {p.width}×{p.height} · {p.hotspotsCount} zone
                    {p.hotspotsCount === 1 ? "" : "s"}
                  </p>
                  <p className="pw-lib-sub">{planUsageLabel(p.usedBy)}</p>
                </div>
                {canManage && p.level === level && p.id !== currentPlanId && (
                  <button
                    type="button"
                    className="pw-btn pw-lib-use"
                    disabled={applyingId != null}
                    onClick={() => void apply(p.id)}
                  >
                    {applyingId === p.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    Use this drawing
                  </button>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <UploadPlanDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        siteId={siteId}
        level={level}
        onDone={() => onOpenChange(false)}
      />
    </>
  );
}
