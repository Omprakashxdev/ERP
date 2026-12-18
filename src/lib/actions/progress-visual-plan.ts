"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  ProgressHotspotTargetType,
  ProgressVisualPlanLevel,
  Prisma,
} from "@prisma/client";
import {
  assignVisualPlanSchema,
  cloneVisualLayoutSchema,
  deleteHotspotSchema,
  upsertHotspotSchema,
  visualPlanUploadSchema,
  AssignVisualPlanInput,
  CloneVisualLayoutInput,
  DeleteHotspotInput,
  UpsertHotspotInput,
} from "@/lib/schemas/progress-visual-plan";
import { cuid } from "@/lib/schemas/shared";
import {
  deletePlanFile,
  parseHotspotGeometry,
  preparePlanUpload,
  writePlanFile,
} from "@/lib/progress-plans";
import {
  withPermission,
  checkRateLimit,
  audit,
  ActionResult,
} from "./wrapper";

const RESOURCE = "progressApp";
const BASE = "/dashboard/progress-app";

/* ─────────────────────────── helpers ──────────────────────────────── */

/** Resolve the owning siteId for any hierarchy node target. */
async function siteIdOfNode(
  targetType: "SITE" | "WING" | "FLOOR" | "FLAT" | "ROOM",
  targetId: string
): Promise<string | null> {
  switch (targetType) {
    case "SITE":
      return targetId;
    case "WING": {
      const w = await prisma.progressWing.findUnique({
        where: { id: targetId },
        select: { siteId: true },
      });
      return w?.siteId ?? null;
    }
    case "FLOOR": {
      const f = await prisma.progressFloor.findUnique({
        where: { id: targetId },
        select: { wing: { select: { siteId: true } } },
      });
      return f?.wing.siteId ?? null;
    }
    case "FLAT": {
      const f = await prisma.progressFlat.findUnique({
        where: { id: targetId },
        select: { floor: { select: { wing: { select: { siteId: true } } } } },
      });
      return f?.floor.wing.siteId ?? null;
    }
    case "ROOM": {
      const r = await prisma.progressRoom.findUnique({
        where: { id: targetId },
        select: {
          flat: { select: { floor: { select: { wing: { select: { siteId: true } } } } } },
        },
      });
      return r?.flat.floor.wing.siteId ?? null;
    }
  }
}

/** Which plan level a hotspot target's PARENT must be assigned. */
const PARENT_LEVEL: Record<ProgressHotspotTargetType, ProgressVisualPlanLevel> = {
  WING: "SITE",
  FLOOR: "WING",
  FLAT: "FLOOR",
  ROOM: "FLAT",
};

/**
 * The plan a hotspot target is drawn on = its parent's assigned plan.
 * Returns { parentId, parentPlanId } so callers can validate planId.
 */
async function parentPlanOf(
  targetType: ProgressHotspotTargetType,
  targetId: string
): Promise<{ parentId: string; parentPlanId: string | null } | null> {
  switch (targetType) {
    case "WING": {
      const w = await prisma.progressWing.findUnique({
        where: { id: targetId },
        select: { siteId: true, site: { select: { visualPlanId: true } } },
      });
      return w && { parentId: w.siteId, parentPlanId: w.site.visualPlanId };
    }
    case "FLOOR": {
      const f = await prisma.progressFloor.findUnique({
        where: { id: targetId },
        select: { wingId: true, wing: { select: { visualPlanId: true } } },
      });
      return f && { parentId: f.wingId, parentPlanId: f.wing.visualPlanId };
    }
    case "FLAT": {
      const f = await prisma.progressFlat.findUnique({
        where: { id: targetId },
        select: { floorId: true, floor: { select: { visualPlanId: true } } },
      });
      return f && { parentId: f.floorId, parentPlanId: f.floor.visualPlanId };
    }
    case "ROOM": {
      const r = await prisma.progressRoom.findUnique({
        where: { id: targetId },
        select: { flatId: true, flat: { select: { visualPlanId: true } } },
      });
      return r && { parentId: r.flatId, parentPlanId: r.flat.visualPlanId };
    }
  }
}

const TARGET_FK = {
  WING: "wingId",
  FLOOR: "floorId",
  FLAT: "flatId",
  ROOM: "roomId",
} as const;

/* ─────────────────────────── plan upload ──────────────────────────── */

/**
 * Upload a reusable visual plan image for a site. Real bytes are sniffed,
 * metadata-stripped, dimension-read and written into the private photo
 * store; the DB row only holds metadata + storageKey.
 */
export async function uploadVisualPlan(
  siteId: string,
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  return withPermission(RESOURCE, "update", async (user) => {
    const parsedSiteId = cuid.parse(siteId);
    const meta = visualPlanUploadSchema.parse({
      siteId: parsedSiteId,
      name: formData.get("name"),
      level: formData.get("level"),
    });
    await checkRateLimit(user.id, 120);

    const site = await prisma.progressSite.findUnique({
      where: { id: meta.siteId },
      select: { id: true },
    });
    if (!site) throw new Error("Site not found.");

    const file = formData.get("file");
    const prepared = await preparePlanUpload(file as File | null);

    await writePlanFile(prepared.storageKey, prepared.bytes);
    let plan: { id: string };
    try {
      plan = await prisma.progressVisualPlan.create({
        data: {
          siteId: meta.siteId,
          name: meta.name,
          level: meta.level,
          storageKey: prepared.storageKey,
          contentHash: prepared.contentHash,
          mimeType: prepared.mimeType,
          fileSize: prepared.fileSize,
          width: prepared.width,
          height: prepared.height,
          createdById: user.id,
        },
        select: { id: true },
      });
    } catch (e) {
      await deletePlanFile(prepared.storageKey);
      throw e;
    }

    await audit(user.id, "plan-upload", "ProgressVisualPlan", plan.id, {
      siteId: meta.siteId,
      level: meta.level,
      bytes: prepared.fileSize,
      width: prepared.width,
      height: prepared.height,
    });

    revalidatePath(`${BASE}/sites/${meta.siteId}`);
    return plan;
  });
}

/** Active plans for a site with per-plan assignment counts. */
export async function listSiteVisualPlans(
  siteId: string
): Promise<
  ActionResult<{
    items: {
      id: string;
      name: string;
      level: ProgressVisualPlanLevel;
      width: number;
      height: number;
      fileSize: number;
      contentHash: string;
      contentUrl: string;
      hotspotsCount: number;
      usedBy: { sites: number; wings: number; floors: number; flats: number };
      updatedAt: string;
    }[];
  }>
> {
  return withPermission(RESOURCE, "read", async (user) => {
    const parsedSiteId = cuid.parse(siteId);
    await checkRateLimit(user.id, 120);

    const plans = await prisma.progressVisualPlan.findMany({
      where: { siteId: parsedSiteId, isActive: true },
      orderBy: [{ level: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        level: true,
        width: true,
        height: true,
        fileSize: true,
        contentHash: true,
        updatedAt: true,
        _count: {
          select: {
            sites: true,
            wings: true,
            floors: true,
            flats: true,
            hotspots: true,
          },
        },
      },
    });

    return {
      items: plans.map((p) => ({
        id: p.id,
        name: p.name,
        level: p.level,
        width: p.width,
        height: p.height,
        fileSize: p.fileSize,
        contentHash: p.contentHash,
        contentUrl: `/api/progress-plans/${p.id}`,
        hotspotsCount: p._count.hotspots,
        usedBy: {
          sites: p._count.sites,
          wings: p._count.wings,
          floors: p._count.floors,
          flats: p._count.flats,
        },
        updatedAt: p.updatedAt.toISOString(),
      })),
    };
  });
}

/* ──────────────────────── web mapper loaders ──────────────────────── */

export interface MapperChild {
  id: string;
  label: string;
  sublabel: string | null;
  hotspot: ReturnType<typeof hotspotJsonSafe>;
  hasPlan?: boolean;
}

function hotspotJsonSafe(row: {
  shape: string;
  pointsText: string;
  labelX: number;
  labelY: number;
  planId: string;
} | null,
  activePlanId: string | null
) {
  if (!row || !activePlanId || row.planId !== activePlanId) return null;
  return parseHotspotGeometry(row);
}

const HOTSPOT_SELECT = {
  shape: true,
  pointsText: true,
  labelX: true,
  labelY: true,
  planId: true,
} as const;

const PLAN_CARD_SELECT = {
  id: true,
  name: true,
  level: true,
  width: true,
  height: true,
  fileSize: true,
  contentHash: true,
  isActive: true,
  updatedAt: true,
} as const;

export interface MapperPlan {
  id: string;
  name: string;
  level: ProgressVisualPlanLevel;
  width: number;
  height: number;
  contentHash: string;
  contentUrl: string;
}

/**
 * Everything the web VisualPlanMapper needs for one hierarchy node:
 * the node's assigned plan, its active children with their zones, and
 * every active plan of the matching level in the owning site.
 */
export async function getVisualMapperData(input: {
  parentType: "SITE" | "WING" | "FLOOR" | "FLAT";
  parentId: string;
}): Promise<
  ActionResult<{
    siteId: string;
    plan: MapperPlan | null;
    availablePlans: MapperPlan[];
    children: MapperChild[];
  }>
> {
  return withPermission(RESOURCE, "read", async (user) => {
    const parentId = cuid.parse(input.parentId);
    await checkRateLimit(user.id, 120);

    let siteId: string | null = null;
    let plan: MapperPlan | null = null;
    let children: MapperChild[] = [];

    const planOf = (
      p: {
        id: string;
        name: string;
        level: ProgressVisualPlanLevel;
        width: number;
        height: number;
        contentHash: string;
      } | null
    ): MapperPlan | null =>
      p
        ? {
            id: p.id,
            name: p.name,
            level: p.level,
            width: p.width,
            height: p.height,
            contentHash: p.contentHash,
            contentUrl: `/api/progress-plans/${p.id}`,
          }
        : null;

    if (input.parentType === "SITE") {
      const site = await prisma.progressSite.findUnique({
        where: { id: parentId },
        select: {
          id: true,
          visualPlan: { select: PLAN_CARD_SELECT },
          wings: {
            where: { isActive: true },
            orderBy: [{ displayOrder: "asc" }, { code: "asc" }],
            select: {
              id: true,
              code: true,
              name: true,
              hotspot: { select: HOTSPOT_SELECT },
            },
          },
        },
      });
      if (!site) throw new Error("Site not found.");
      siteId = site.id;
      plan = planOf(site.visualPlan?.isActive ? site.visualPlan : null);
      children = site.wings.map((w) => ({
        id: w.id,
        label: `Wing ${w.code}`,
        sublabel: w.name !== w.code ? w.name : null,
        hotspot: hotspotJsonSafe(w.hotspot, plan?.id ?? null),
      }));
    } else if (input.parentType === "WING") {
      const wing = await prisma.progressWing.findUnique({
        where: { id: parentId },
        select: {
          siteId: true,
          visualPlan: { select: PLAN_CARD_SELECT },
          floors: {
            where: { isActive: true },
            orderBy: { displayOrder: "asc" },
            select: {
              id: true,
              floorIdentifier: true,
              displayName: true,
              hotspot: { select: HOTSPOT_SELECT },
            },
          },
        },
      });
      if (!wing) throw new Error("Wing not found.");
      siteId = wing.siteId;
      plan = planOf(wing.visualPlan?.isActive ? wing.visualPlan : null);
      children = wing.floors.map((f) => ({
        id: f.id,
        label: f.displayName ?? `Floor ${f.floorIdentifier}`,
        sublabel: `Floor ${f.floorIdentifier}`,
        hotspot: hotspotJsonSafe(f.hotspot, plan?.id ?? null),
      }));
    } else if (input.parentType === "FLOOR") {
      const floor = await prisma.progressFloor.findUnique({
        where: { id: parentId },
        select: {
          wing: { select: { siteId: true } },
          visualPlan: { select: PLAN_CARD_SELECT },
          flats: {
            where: { isActive: true },
            orderBy: [{ displayOrder: "asc" }, { flatNumber: "asc" }],
            select: {
              id: true,
              flatNumber: true,
              flatType: true,
              hotspot: { select: HOTSPOT_SELECT },
            },
          },
        },
      });
      if (!floor) throw new Error("Floor not found.");
      siteId = floor.wing.siteId;
      plan = planOf(floor.visualPlan?.isActive ? floor.visualPlan : null);
      children = floor.flats.map((f) => ({
        id: f.id,
        label: `Flat ${f.flatNumber}`,
        sublabel: f.flatType,
        hotspot: hotspotJsonSafe(f.hotspot, plan?.id ?? null),
      }));
    } else {
      const flat = await prisma.progressFlat.findUnique({
        where: { id: parentId },
        select: {
          floor: { select: { wing: { select: { siteId: true } } } },
          visualPlan: { select: PLAN_CARD_SELECT },
          rooms: {
            where: { isActive: true },
            orderBy: [{ displayOrder: "asc" }, { roomName: "asc" }],
            select: {
              id: true,
              roomName: true,
              roomType: true,
              hotspot: { select: HOTSPOT_SELECT },
            },
          },
        },
      });
      if (!flat) throw new Error("Flat not found.");
      siteId = flat.floor.wing.siteId;
      plan = planOf(flat.visualPlan?.isActive ? flat.visualPlan : null);
      children = flat.rooms.map((r) => ({
        id: r.id,
        label: r.roomName,
        sublabel: r.roomType,
        hotspot: hotspotJsonSafe(r.hotspot, plan?.id ?? null),
      }));
    }

    const level = input.parentType;
    const availablePlans = (
      await prisma.progressVisualPlan.findMany({
        where: { siteId: siteId!, level, isActive: true },
        orderBy: { name: "asc" },
        select: PLAN_CARD_SELECT,
      })
    ).map((p) => planOf(p)!);

    return { siteId: siteId!, plan, availablePlans, children };
  });
}

export interface CloneSibling {
  id: string;
  label: string;
  group: string;
  hasPlan: boolean;
  detail: string | null;
}

/**
 * Sibling nodes eligible for a layout copy — floors grouped by wing,
 * or flats grouped by "Wing › Floor". Excludes the source node.
 */
export async function getCloneSiblings(input: {
  level: "FLOOR" | "FLAT";
  sourceId: string;
}): Promise<ActionResult<{ siblings: CloneSibling[]; sourceSuffix: string | null; sourceFlatType: string | null }>> {
  return withPermission(RESOURCE, "read", async (user) => {
    const sourceId = cuid.parse(input.sourceId);
    await checkRateLimit(user.id, 120);

    if (input.level === "FLOOR") {
      const source = await prisma.progressFloor.findUnique({
        where: { id: sourceId },
        select: { wing: { select: { siteId: true } } },
      });
      if (!source) throw new Error("Floor not found.");
      const floors = await prisma.progressFloor.findMany({
        where: { isActive: true, id: { not: sourceId }, wing: { siteId: source.wing.siteId } },
        orderBy: [{ wing: { code: "asc" } }, { displayOrder: "asc" }],
        select: {
          id: true,
          floorIdentifier: true,
          displayName: true,
          visualPlanId: true,
          wing: { select: { code: true, name: true } },
        },
      });
      return {
        sourceSuffix: null,
        sourceFlatType: null,
        siblings: floors.map((f) => ({
          id: f.id,
          label: f.displayName ?? `Floor ${f.floorIdentifier}`,
          group: `Wing ${f.wing.code}${f.wing.name !== f.wing.code ? ` — ${f.wing.name}` : ""}`,
          hasPlan: !!f.visualPlanId,
          detail: null,
        })),
      };
    }

    const source = await prisma.progressFlat.findUnique({
      where: { id: sourceId },
      select: {
        flatNumber: true,
        flatType: true,
        floor: { select: { wing: { select: { siteId: true } } } },
      },
    });
    if (!source) throw new Error("Flat not found.");
    const digits = source.flatNumber.match(/(\d+)\s*$/)?.[1];
    const sourceSuffix = digits && digits.length >= 3 ? digits.slice(-2) : null;

    const flats = await prisma.progressFlat.findMany({
      where: {
        isActive: true,
        id: { not: sourceId },
        floor: { wing: { siteId: source.floor.wing.siteId } },
      },
      orderBy: [
        { floor: { wing: { code: "asc" } } },
        { floor: { displayOrder: "asc" } },
        { displayOrder: "asc" },
        { flatNumber: "asc" },
      ],
      select: {
        id: true,
        flatNumber: true,
        flatType: true,
        visualPlanId: true,
        floor: {
          select: {
            floorIdentifier: true,
            displayName: true,
            wing: { select: { code: true } },
          },
        },
      },
    });
    return {
      sourceSuffix,
      sourceFlatType: source.flatType,
      siblings: flats.map((f) => ({
        id: f.id,
        label: `Flat ${f.flatNumber}`,
        group: `Wing ${f.floor.wing.code} › ${f.floor.displayName ?? `Floor ${f.floor.floorIdentifier}`}`,
        hasPlan: !!f.visualPlanId,
        detail: f.flatType,
      })),
    };
  });
}

/**
 * Soft-deactivate a plan. Refuses while any node still references it so
 * assignments never silently point at a dead image; the stored file is
 * deleted only after the row flips to isActive=false.
 */
export async function deleteVisualPlan(
  planId: string
): Promise<ActionResult<{ id: string }>> {
  return withPermission(RESOURCE, "update", async (user) => {
    const parsedId = cuid.parse(planId);
    await checkRateLimit(user.id, 120);

    const plan = await prisma.progressVisualPlan.findUnique({
      where: { id: parsedId },
      select: {
        id: true,
        siteId: true,
        storageKey: true,
        isActive: true,
        _count: {
          select: { sites: true, wings: true, floors: true, flats: true },
        },
      },
    });
    if (!plan || !plan.isActive) throw new Error("Plan not found.");

    const used =
      plan._count.sites + plan._count.wings + plan._count.floors + plan._count.flats;
    if (used > 0) {
      throw new Error(
        `Plan is still assigned to ${used} node${used === 1 ? "" : "s"} — unassign it first.`
      );
    }

    await prisma.progressVisualPlan.update({
      where: { id: parsedId },
      data: { isActive: false },
      select: { id: true },
    });
    // Hotspots belonging to the deactivated plan are dead zones — drop
    // them so children become drawable again on a future plan.
    await prisma.progressPlanHotspot.deleteMany({
      where: { planId: parsedId },
    });
    await deletePlanFile(plan.storageKey);

    await audit(user.id, "plan-delete", "ProgressVisualPlan", parsedId, {
      siteId: plan.siteId,
    });
    revalidatePath(`${BASE}/sites/${plan.siteId}`);
    return { id: parsedId };
  });
}

/* ─────────────────────────── assignment ───────────────────────────── */

/**
 * Assign/unassign a visual plan on a hierarchy node. The plan must be
 * owned by the same site and its level must match the node type —
 * a SITE plan cannot be mounted on a flat.
 */
export async function assignVisualPlan(
  input: AssignVisualPlanInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission(RESOURCE, "update", async (user) => {
    const parsed = assignVisualPlanSchema.parse(input);
    await checkRateLimit(user.id, 120);

    const siteId = await siteIdOfNode(parsed.targetType, parsed.targetId);
    if (!siteId) throw new Error("Target not found.");

    if (parsed.visualPlanId) {
      const plan = await prisma.progressVisualPlan.findUnique({
        where: { id: parsed.visualPlanId },
        select: { siteId: true, level: true, isActive: true },
      });
      if (!plan || !plan.isActive) throw new Error("Plan not found.");
      if (plan.siteId !== siteId) {
        throw new Error("Plan belongs to a different site.");
      }
      if (plan.level !== parsed.targetType) {
        throw new Error(
          `A ${plan.level} plan cannot be assigned to a ${parsed.targetType.toLowerCase()}.`
        );
      }
    }

    const data = { visualPlanId: parsed.visualPlanId };
    switch (parsed.targetType) {
      case "SITE":
        await prisma.progressSite.update({ where: { id: parsed.targetId }, data });
        break;
      case "WING":
        await prisma.progressWing.update({ where: { id: parsed.targetId }, data });
        break;
      case "FLOOR":
        await prisma.progressFloor.update({ where: { id: parsed.targetId }, data });
        break;
      case "FLAT":
        await prisma.progressFlat.update({ where: { id: parsed.targetId }, data });
        break;
    }

    await audit(user.id, "plan-assign", "ProgressVisualPlan", parsed.visualPlanId ?? "none", {
      targetType: parsed.targetType,
      targetId: parsed.targetId,
      assigned: parsed.visualPlanId !== null,
    });
    revalidatePath(`${BASE}/sites/${siteId}`);
    return { id: parsed.targetId };
  });
}

/* ─────────────────────────── hotspots ─────────────────────────────── */

/**
 * Draw/re-draw the zone for a child node on its parent's plan. The
 * target must live in the plan's site and the parent must currently use
 * planId — a stale plan cannot take new zones.
 */
export async function upsertHotspot(
  input: UpsertHotspotInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission(RESOURCE, "update", async (user) => {
    const parsed = upsertHotspotSchema.parse(input);
    await checkRateLimit(user.id, 120);

    const plan = await prisma.progressVisualPlan.findUnique({
      where: { id: parsed.planId },
      select: { siteId: true, isActive: true },
    });
    if (!plan || !plan.isActive) throw new Error("Plan not found.");

    const parent = await parentPlanOf(parsed.targetType, parsed.targetId);
    if (!parent) throw new Error("Target not found.");
    if (parent.parentPlanId !== parsed.planId) {
      throw new Error(
        "The parent node is not using this plan — hotspots can only be drawn on the assigned plan."
      );
    }

    const siteId = await siteIdOfNode(
      parsed.targetType === "ROOM" ? "ROOM" : parsed.targetType,
      parsed.targetId
    );
    if (siteId !== plan.siteId) {
      throw new Error("Target belongs to a different site.");
    }

    const fk = TARGET_FK[parsed.targetType];
    const existing = await prisma.progressPlanHotspot.findFirst({
      where: { [fk]: parsed.targetId } as Prisma.ProgressPlanHotspotWhereInput,
      select: { id: true, planId: true },
    });

    const geometry = parsed.geometry;
    const data = {
      planId: parsed.planId,
      targetType: parsed.targetType,
      wingId: parsed.targetType === "WING" ? parsed.targetId : null,
      floorId: parsed.targetType === "FLOOR" ? parsed.targetId : null,
      flatId: parsed.targetType === "FLAT" ? parsed.targetId : null,
      roomId: parsed.targetType === "ROOM" ? parsed.targetId : null,
      shape: geometry.shape,
      pointsText: JSON.stringify(geometry.points),
      labelX: geometry.labelAnchor[0],
      labelY: geometry.labelAnchor[1],
    };

    let hotspot: { id: string };
    if (existing) {
      hotspot = await prisma.progressPlanHotspot.update({
        where: { id: existing.id },
        data,
        select: { id: true },
      });
    } else {
      hotspot = await prisma.progressPlanHotspot.create({
        data,
        select: { id: true },
      });
    }

    await audit(user.id, "hotspot-upsert", "ProgressPlanHotspot", hotspot.id, {
      planId: parsed.planId,
      targetType: parsed.targetType,
      targetId: parsed.targetId,
      shape: geometry.shape,
      points: geometry.points.length,
    });
    revalidatePath(`${BASE}/sites/${plan.siteId}`);
    return hotspot;
  });
}

/** Remove a child's zone from whichever plan currently holds it. */
export async function deleteHotspot(
  input: DeleteHotspotInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission(RESOURCE, "update", async (user) => {
    const parsed = deleteHotspotSchema.parse(input);
    await checkRateLimit(user.id, 120);

    const fk = TARGET_FK[parsed.targetType];
    const existing = await prisma.progressPlanHotspot.findFirst({
      where: { [fk]: parsed.targetId } as Prisma.ProgressPlanHotspotWhereInput,
      select: { id: true, plan: { select: { siteId: true } } },
    });
    if (!existing) throw new Error("No hotspot drawn for this target.");

    await prisma.progressPlanHotspot.delete({ where: { id: existing.id } });
    await audit(user.id, "hotspot-delete", "ProgressPlanHotspot", existing.id, {
      targetType: parsed.targetType,
      targetId: parsed.targetId,
    });
    revalidatePath(`${BASE}/sites/${existing.plan.siteId}`);
    return { id: existing.id };
  });
}

/* ─────────────────────────── clone layout ─────────────────────────── */

const normalizeName = (s: string | null | undefined) =>
  (s ?? "").trim().toLowerCase();

/**
 * Sibling key for flats across floors. Floor-prefixed numbers use the
 * last two digits (101 ↔ 201 ↔ 301 all key to "01"); shorter numbers
 * keep the full trailing run; unnumbered flats fall back to order.
 */
function flatSuffix(flatNumber: string, displayOrder: number): string {
  const digits = flatNumber.match(/(\d+)\s*$/)?.[1];
  if (!digits) return `ord:${displayOrder}`;
  return digits.length >= 3 ? digits.slice(-2) : digits;
}

/**
 * Reuse one flat/floor layout across siblings in the same site.
 * Copies the assigned plan to each target and upserts zone geometry on
 * matched children — FLAT matches rooms by roomName (fallback unique
 * roomType), FLOOR matches flats by trailing flatNumber digits
 * (101 → 201) or displayOrder. Skipped targets are reported, never
 * silently ignored.
 */
export async function cloneVisualLayoutToSiblings(
  input: CloneVisualLayoutInput
): Promise<
  ActionResult<{
    updatedCount: number;
    matchedHotspots: number;
    skippedTargets: string[];
  }>
> {
  return withPermission(RESOURCE, "update", async (user) => {
    const parsed = cloneVisualLayoutSchema.parse(input);
    await checkRateLimit(user.id, 120);

    let updatedCount = 0;
    let matchedHotspots = 0;
    const skippedTargets: string[] = [];

    if (parsed.level === "FLAT") {
      const source = await prisma.progressFlat.findUnique({
        where: { id: parsed.sourceId },
        select: {
          id: true,
          visualPlanId: true,
          floor: { select: { wing: { select: { siteId: true } } } },
          rooms: {
            where: { isActive: true },
            select: {
              id: true,
              roomName: true,
              roomType: true,
              hotspot: { select: { shape: true, pointsText: true, labelX: true, labelY: true } },
            },
          },
        },
      });
      if (!source) throw new Error("Source flat not found.");
      if (!source.visualPlanId) throw new Error("Source flat has no visual plan assigned.");
      const siteId = source.floor.wing.siteId;

      const targets = await prisma.progressFlat.findMany({
        where: {
          id: { in: parsed.targetIds.filter((t) => t !== source.id) },
          floor: { wing: { siteId } },
        },
        select: {
          id: true,
          rooms: {
            where: { isActive: true },
            select: { id: true, roomName: true, roomType: true, hotspot: { select: { id: true } } },
          },
        },
      });

      for (const target of targets) {
        // Map source rooms by normalized name, then unique type.
        const byName = new Map<string, (typeof source.rooms)[number]>();
        const typeCounts = new Map<string, number>();
        const byType = new Map<string, (typeof source.rooms)[number]>();
        for (const r of source.rooms) {
          byName.set(normalizeName(r.roomName), r);
          const t = normalizeName(r.roomType);
          if (t) {
            typeCounts.set(t, (typeCounts.get(t) ?? 0) + 1);
            byType.set(t, r);
          }
        }
        let flatMatched = 0;
        for (const tr of target.rooms) {
          const src =
            byName.get(normalizeName(tr.roomName)) ??
            (typeCounts.get(normalizeName(tr.roomType)) === 1
              ? byType.get(normalizeName(tr.roomType))
              : undefined);
          if (!src?.hotspot) continue;
          await upsertRoomHotspotRow(tr.id, source.visualPlanId!, src.hotspot, tr.hotspot?.id);
          flatMatched += 1;
        }
        matchedHotspots += flatMatched;
        await prisma.progressFlat.update({
          where: { id: target.id },
          data: { visualPlanId: source.visualPlanId },
        });
        updatedCount += 1;
      }
      skippedTargets.push(
        ...parsed.targetIds.filter(
          (t) => t !== source.id && !targets.some((x) => x.id === t)
        )
      );
    } else {
      // FLOOR clone — source floor plan + flat zones by flatNumber suffix.
      const source = await prisma.progressFloor.findUnique({
        where: { id: parsed.sourceId },
        select: {
          id: true,
          visualPlanId: true,
          wing: { select: { siteId: true } },
          flats: {
            where: { isActive: true },
            select: {
              id: true,
              flatNumber: true,
              displayOrder: true,
              hotspot: { select: { shape: true, pointsText: true, labelX: true, labelY: true } },
            },
          },
        },
      });
      if (!source) throw new Error("Source floor not found.");
      if (!source.visualPlanId) throw new Error("Source floor has no visual plan assigned.");
      const siteId = source.wing.siteId;

      const targets = await prisma.progressFloor.findMany({
        where: {
          id: { in: parsed.targetIds.filter((t) => t !== source.id) },
          wing: { siteId },
        },
        select: {
          id: true,
          flats: {
            where: { isActive: true },
            select: { id: true, flatNumber: true, displayOrder: true, hotspot: { select: { id: true } } },
          },
        },
      });

      const bySuffix = new Map<string, (typeof source.flats)[number]>();
      for (const f of source.flats) {
        bySuffix.set(flatSuffix(f.flatNumber, f.displayOrder), f);
      }

      for (const target of targets) {
        for (const tf of target.flats) {
          const src = bySuffix.get(flatSuffix(tf.flatNumber, tf.displayOrder));
          if (!src?.hotspot) continue;
          await upsertFlatHotspotRow(tf.id, source.visualPlanId!, src.hotspot, tf.hotspot?.id);
          matchedHotspots += 1;
        }
        await prisma.progressFloor.update({
          where: { id: target.id },
          data: { visualPlanId: source.visualPlanId },
        });
        updatedCount += 1;
      }
      skippedTargets.push(
        ...parsed.targetIds.filter(
          (t) => t !== source.id && !targets.some((x) => x.id === t)
        )
      );
    }

    await audit(user.id, "plan-clone", "ProgressVisualPlan", parsed.sourceId, {
      level: parsed.level,
      updatedCount,
      matchedHotspots,
      skippedTargets,
    });
    return { updatedCount, matchedHotspots, skippedTargets };
  });
}

interface HotspotGeomRow {
  shape: string;
  pointsText: string;
  labelX: number;
  labelY: number;
}

async function upsertRoomHotspotRow(
  roomId: string,
  planId: string,
  geom: HotspotGeomRow,
  existingId?: string
) {
  const data = {
    planId,
    targetType: "ROOM" as const,
    wingId: null,
    floorId: null,
    flatId: null,
    roomId,
    shape: geom.shape as "RECT" | "POLYGON",
    pointsText: geom.pointsText,
    labelX: geom.labelX,
    labelY: geom.labelY,
  };
  if (existingId) {
    return prisma.progressPlanHotspot.update({
      where: { id: existingId },
      data,
      select: { id: true },
    });
  }
  const existing = await prisma.progressPlanHotspot.findUnique({
    where: { roomId },
    select: { id: true },
  });
  return existing
    ? prisma.progressPlanHotspot.update({ where: { id: existing.id }, data, select: { id: true } })
    : prisma.progressPlanHotspot.create({ data, select: { id: true } });
}

async function upsertFlatHotspotRow(
  flatId: string,
  planId: string,
  geom: HotspotGeomRow,
  existingId?: string
) {
  const data = {
    planId,
    targetType: "FLAT" as const,
    wingId: null,
    floorId: null,
    flatId,
    roomId: null,
    shape: geom.shape as "RECT" | "POLYGON",
    pointsText: geom.pointsText,
    labelX: geom.labelX,
    labelY: geom.labelY,
  };
  if (existingId) {
    return prisma.progressPlanHotspot.update({
      where: { id: existingId },
      data,
      select: { id: true },
    });
  }
  const existing = await prisma.progressPlanHotspot.findUnique({
    where: { flatId },
    select: { id: true },
  });
  return existing
    ? prisma.progressPlanHotspot.update({ where: { id: existing.id }, data, select: { id: true } })
    : prisma.progressPlanHotspot.create({ data, select: { id: true } });
}
