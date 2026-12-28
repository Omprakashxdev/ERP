/**
 * Idempotent demo seed for the "Orchid Harmony" site (Wing 2).
 *
 * Re-run safe: every entity is found-or-created on its natural key and
 * existing rows (plans, drawn zones, live activity state) are never
 * overwritten — the second run is a no-op.
 *
 *   npx tsx scripts/seed-orchid-demo.ts
 */
import { PrismaClient, ProgressActivityStatus } from "@prisma/client";

const prisma = new PrismaClient();

const SITE_NAME = "Orchid Harmony";
const WING_CODE = "WING 2";
const DEMO_TEMPLATE = "Orchid Civil BOQ";
const DEMO_USER_EMAILS = ["user@saec.com", "admin@saec.com"];

const ROOM_DEFS: { name: string; type: string }[] = [
  { name: "Hall", type: "Living" },
  { name: "Room 1", type: "Bedroom" },
  { name: "Room 2", type: "Bedroom" },
  { name: "Room 3", type: "Bedroom" },
  { name: "Kitchen", type: "Kitchen" },
  { name: "Washroom", type: "Bathroom" },
  { name: "Washroom 2", type: "Bathroom" },
  { name: "Washroom 3", type: "Bathroom" },
];

const CHECKS: Record<string, string[]> = {
  Plaster: [
    "Surface hacking & cleaning",
    "Chicken mesh at RCC-masonry joints",
    "Button / Thiya plumb & level check",
    "12mm cement mortar plaster coat",
    "7-day water curing verified",
  ],
  Flooring: [
    "Base screed level & slope check",
    "Tile shade & batch verification",
    "Adhesive / mortar bed laying",
    "Joint spacing & level alignment",
    "Epoxy grouting & final cleaning",
  ],
  Paint: [
    "Wall sanding & dust removal",
    "2-coat wall putty & leveling",
    "Interior primer coat applied",
    "2 finish coats — shade & uniformity check",
  ],
  "Electrical Conduit": [
    "Wall chasing depth & route check",
    "PVC conduit & metal box fixing",
    "Wire pulling & continuity check",
    "MCB & earthing check",
  ],
  Waterproofing: [
    "Mother slab cleaning & crack sealing",
    "Brickbat coba / chemical coat applied",
    "72-hour ponding test passed",
    "Protective screed coat completed",
  ],
  "Door Frame & Shutter": [
    "Frame plumb & diagonal check",
    "Holdfast grouting & curing",
    "Shutter hinge & lock alignment",
    "Final polish / laminate finish check",
  ],
};

const BOQ_ITEMS: { name: string; unit: string }[] = [
  { name: "Plaster", unit: "SQM" },
  { name: "Flooring", unit: "SQM" },
  { name: "Paint", unit: "SQM" },
  { name: "Electrical Conduit", unit: "RMT" },
  { name: "Waterproofing", unit: "SQM" },
  { name: "Door Frame & Shutter", unit: "NOS" },
];

type Act = {
  name: string;
  qty: number;
  status: ProgressActivityStatus;
  ticks: number;
  startDaysAgo?: number;
  endDaysAgo?: number;
  note?: string;
};

const a = (
  name: string,
  qty: number,
  status: ProgressActivityStatus,
  ticks: number,
  startDaysAgo?: number,
  endDaysAgo?: number,
  note?: string
): Act => ({ name, qty, status, ticks, startDaysAgo, endDaysAgo, note });

const S = ProgressActivityStatus;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

/* ─── Per-room activity plans ─── */
const FLAT31_ROOMS: Record<string, Act[]> = {
  // Hall activities are handled explicitly (live demo unit).
  Kitchen: [
    a("Waterproofing", 38.0, S.COMPLETED, 4, 9, 5),
    a("Electrical Conduit", 22.0, S.COMPLETED, 4, 9, 6),
  ],
  "Room 1": [
    a("Plaster", 96.0, S.COMPLETED, 5, 8, 4),
    a("Flooring", 38.5, S.IN_PROGRESS, 3, 4),
    a("Paint", 96.0, S.NOT_STARTED, 0),
  ],
  "Room 2": [
    a("Plaster", 92.25, S.COMPLETED, 5, 9, 6),
    a("Flooring", 36.75, S.COMPLETED, 5, 6, 3),
    a("Paint", 92.25, S.COMPLETED, 4, 3, 1),
  ],
  "Room 3": [
    a("Plaster", 90.0, S.IN_PROGRESS, 1, 2),
    a("Flooring", 36.0, S.NOT_STARTED, 0),
  ],
  Washroom: [
    a("Waterproofing", 14.5, S.COMPLETED, 4, 8, 4),
    a("Door Frame & Shutter", 1.0, S.COMPLETED, 4, 4, 2),
  ],
  "Washroom 2": [
    a("Waterproofing", 14.0, S.IN_PROGRESS, 2, 3),
    a("Door Frame & Shutter", 1.0, S.ON_HOLD, 0, 3, undefined, "Awaiting door delivery"),
  ],
  "Washroom 3": [
    a("Waterproofing", 12.75, S.NOT_STARTED, 0),
    a("Door Frame & Shutter", 1.0, S.NOT_STARTED, 0),
  ],
};

const FLAT31_HALL: Act[] = [
  a("Plaster", 145.5, S.NOT_STARTED, 0),
  a("Flooring", 82.0, S.IN_PROGRESS, 2, 2),
  a("Paint", 145.5, S.ON_HOLD, 0, 3, undefined, "Waiting for plaster curing"),
  a("Electrical Conduit", 65.0, S.COMPLETED, 4, 6, 1),
];

// Flats 32 / 33 / 44 — mixed progress so Floor 0 lands ~50–55% amber.
const FLAT32_ROOMS: Record<string, Act[]> = {
  Hall: [
    a("Plaster", 144.0, S.COMPLETED, 5, 10, 7),
    a("Flooring", 81.0, S.COMPLETED, 5, 7, 4),
    a("Paint", 144.0, S.COMPLETED, 4, 4, 2),
    a("Electrical Conduit", 64.0, S.COMPLETED, 4, 9, 5),
  ],
  Kitchen: [
    a("Waterproofing", 37.0, S.COMPLETED, 4, 8, 5),
    a("Electrical Conduit", 21.0, S.COMPLETED, 4, 8, 6),
  ],
  "Room 1": [
    a("Plaster", 95.0, S.COMPLETED, 5, 7, 3),
    a("Flooring", 38.0, S.COMPLETED, 5, 3, 1),
  ],
  "Room 2": [
    a("Plaster", 91.0, S.COMPLETED, 5, 8, 5),
    a("Flooring", 36.5, S.IN_PROGRESS, 2, 2),
  ],
  "Room 3": [
    a("Plaster", 89.0, S.IN_PROGRESS, 1, 1),
    a("Flooring", 35.5, S.NOT_STARTED, 0),
  ],
  Washroom: [a("Waterproofing", 14.0, S.COMPLETED, 4, 7, 3)],
  "Washroom 2": [a("Plaster", 30.0, S.COMPLETED, 5, 6, 2)],
  "Washroom 3": [a("Door Frame & Shutter", 1.0, S.NOT_STARTED, 0)],
};

const FLAT33_ROOMS: Record<string, Act[]> = {
  Hall: [
    a("Plaster", 146.0, S.COMPLETED, 5, 9, 6),
    a("Flooring", 83.0, S.COMPLETED, 5, 6, 3),
    a("Paint", 146.0, S.IN_PROGRESS, 1, 2),
    a("Electrical Conduit", 66.0, S.COMPLETED, 4, 8, 4),
  ],
  Kitchen: [a("Waterproofing", 36.5, S.COMPLETED, 4, 7, 4)],
  "Room 1": [
    a("Plaster", 94.0, S.COMPLETED, 5, 6, 3),
    a("Paint", 94.0, S.NOT_STARTED, 0),
  ],
  "Room 2": [
    a("Plaster", 90.5, S.COMPLETED, 5, 7, 4),
    a("Flooring", 36.25, S.IN_PROGRESS, 1, 1),
  ],
  "Room 3": [a("Plaster", 88.5, S.COMPLETED, 5, 5, 2)],
  Washroom: [
    a("Waterproofing", 13.75, S.COMPLETED, 4, 6, 3),
    a("Door Frame & Shutter", 1.0, S.NOT_STARTED, 0),
  ],
  "Washroom 2": [a("Waterproofing", 13.5, S.IN_PROGRESS, 1, 1)],
  "Washroom 3": [a("Door Frame & Shutter", 1.0, S.NOT_STARTED, 0)],
};

const FLAT44_ROOMS: Record<string, Act[]> = {
  Hall: [
    a("Plaster", 143.0, S.COMPLETED, 5, 8, 5),
    a("Flooring", 80.5, S.IN_PROGRESS, 2, 3),
    a("Paint", 143.0, S.NOT_STARTED, 0),
  ],
  Kitchen: [a("Waterproofing", 36.0, S.COMPLETED, 4, 7, 4)],
  "Room 1": [a("Plaster", 93.5, S.IN_PROGRESS, 2, 2)],
  "Room 2": [a("Plaster", 89.5, S.COMPLETED, 5, 6, 2)],
  "Room 3": [a("Plaster", 88.0, S.NOT_STARTED, 0)],
  Washroom: [a("Waterproofing", 13.5, S.COMPLETED, 4, 5, 2)],
  "Washroom 2": [a("Waterproofing", 13.25, S.NOT_STARTED, 0)],
  "Washroom 3": [a("Door Frame & Shutter", 1.0, S.NOT_STARTED, 0)],
};

// Floor 01 — everything completed over the last 10 days (rich RA bill range).
const FLOOR1_ROOMS: Record<string, Act[]> = {
  Hall: [
    a("Plaster", 145.0, S.COMPLETED, 5, 10, 7),
    a("Flooring", 82.0, S.COMPLETED, 5, 7, 5),
    a("Paint", 145.0, S.COMPLETED, 4, 5, 3),
    a("Electrical Conduit", 65.0, S.COMPLETED, 4, 10, 8),
  ],
  Kitchen: [
    a("Waterproofing", 37.5, S.COMPLETED, 4, 9, 6),
    a("Electrical Conduit", 21.5, S.COMPLETED, 4, 9, 7),
  ],
  "Room 1": [
    a("Plaster", 95.5, S.COMPLETED, 5, 9, 6),
    a("Flooring", 38.25, S.COMPLETED, 5, 6, 4),
    a("Paint", 95.5, S.COMPLETED, 4, 4, 2),
  ],
  "Room 2": [
    a("Plaster", 91.5, S.COMPLETED, 5, 9, 5),
    a("Flooring", 36.75, S.COMPLETED, 5, 5, 3),
  ],
  "Room 3": [
    a("Plaster", 89.5, S.COMPLETED, 5, 8, 5),
    a("Flooring", 35.75, S.COMPLETED, 5, 5, 3),
  ],
  Washroom: [
    a("Waterproofing", 14.0, S.COMPLETED, 4, 8, 5),
    a("Door Frame & Shutter", 1.0, S.COMPLETED, 4, 5, 3),
  ],
  "Washroom 2": [
    a("Waterproofing", 13.75, S.COMPLETED, 4, 8, 6),
    a("Door Frame & Shutter", 1.0, S.COMPLETED, 4, 6, 4),
  ],
  "Washroom 3": [
    a("Waterproofing", 13.0, S.COMPLETED, 4, 7, 5),
    a("Door Frame & Shutter", 1.0, S.COMPLETED, 4, 5, 2),
  ],
};

// Floor 02 — early-stage work (~30%): a few completions, some ongoing, rest no work.
const FLOOR2_ROOMS: Record<string, Act[]> = {
  Hall: [
    a("Plaster", 145.0, S.IN_PROGRESS, 3, 3),
    a("Flooring", 82.0, S.NOT_STARTED, 0),
    a("Electrical Conduit", 65.0, S.COMPLETED, 4, 6, 4),
    a("Paint", 145.0, S.NOT_STARTED, 0),
  ],
  Kitchen: [
    a("Waterproofing", 37.0, S.COMPLETED, 4, 8, 5),
    a("Electrical Conduit", 21.0, S.IN_PROGRESS, 2, 2),
  ],
  "Room 1": [
    a("Plaster", 95.0, S.COMPLETED, 5, 7, 3),
    a("Flooring", 38.0, S.NOT_STARTED, 0),
  ],
  "Room 2": [
    a("Plaster", 91.0, S.COMPLETED, 5, 6, 3),
    a("Flooring", 36.5, S.NOT_STARTED, 0),
  ],
  "Room 3": [a("Plaster", 89.0, S.COMPLETED, 5, 5, 2), a("Flooring", 35.5, S.NOT_STARTED, 0)],
  Washroom: [a("Waterproofing", 14.0, S.IN_PROGRESS, 1, 2)],
  "Washroom 2": [a("Waterproofing", 13.75, S.NOT_STARTED, 0)],
  "Washroom 3": [a("Door Frame & Shutter", 1.0, S.NOT_STARTED, 0)],
};

const LEGACY_QA_NAMES = ["QA brickwork", "QA plastering", "QA electrical conduit"];

const counts = {
  floorsCreated: 0,
  flatsCreated: 0,
  roomsCreated: 0,
  checklistsCreated: 0,
  activitiesCreated: 0,
  checkItemsCreated: 0,
  hotspotsCreated: 0,
  historyCreated: 0,
  plansLinked: 0,
  qaArchived: 0,
};

async function main() {
  const user = await prisma.user.findFirst({
    where: { email: { in: DEMO_USER_EMAILS }, isActive: true },
    orderBy: { email: "asc" },
  });
  if (!user) throw new Error("No usable demo user found (user@saec.com / admin@saec.com).");
  const uid = user.id;

  const site = await prisma.progressSite.findFirst({
    where: { siteName: { equals: SITE_NAME, mode: "insensitive" }, status: { not: "ARCHIVED" } },
  });
  if (!site) throw new Error(`Active site "${SITE_NAME}" not found — aborting.`);

  if (!site.workType || !site.serviceType) {
    await prisma.progressSite.update({
      where: { id: site.id },
      data: {
        workType: site.workType ?? "BLD",
        serviceType: site.serviceType ?? "PMC",
      },
    });
  }

  const wing = await prisma.progressWing.findFirst({
    where: { siteId: site.id, OR: [{ code: WING_CODE }, { name: "Wing 2" }], isActive: true },
    include: { floors: { orderBy: { displayOrder: "asc" }, include: { flats: true } } },
  });
  if (!wing) throw new Error("Wing 2 not found on Orchid Harmony — aborting.");

  const floor0 = wing.floors.find((f) => f.floorIdentifier === "0");
  if (!floor0?.visualPlanId) throw new Error("Wing 2 Floor 0 has no visual plan — aborting.");
  const floorPlanId = floor0.visualPlanId;

  const flat31 = floor0.flats.find((f) => f.flatNumber === "31");
  if (!flat31?.visualPlanId) throw new Error("Flat 31 has no flat visual plan — aborting.");
  const flatPlanId = flat31.visualPlanId;

  const floor1 = wing.floors.find((f) => f.floorIdentifier === "1");
  const floor3 = wing.floors.find((f) => f.floorIdentifier === "3");
  if (!floor1) throw new Error("Wing 2 Floor 01 not found — aborting.");

  /* ─── Floor 02: create between Floor 01 and Floor 03 if missing ─── */
  let floor2: { id: string; visualPlanId: string | null; displayOrder: number } | undefined =
    wing.floors.find((f) => f.floorIdentifier === "2");
  if (!floor2) {
    floor2 = await prisma.progressFloor.create({
      data: {
        wingId: wing.id,
        floorIdentifier: "2",
        displayName: "Floor 02",
        displayOrder: (floor1.displayOrder ?? 1) + 1,
      },
    });
    counts.floorsCreated += 1;
  }
  if (!floor1.displayName) {
    await prisma.progressFloor.update({
      where: { id: floor1.id },
      data: { displayName: "Floor 01" },
    });
  }

  /* ─── Zone helpers (clone, never modify existing) ─── */
  async function hotspotFor(
    targetType: "WING" | "FLOOR" | "FLAT" | "ROOM",
    targetId: string
  ) {
    return prisma.progressPlanHotspot.findFirst({
      where: {
        targetType,
        ...(targetType === "WING" ? { wingId: targetId } : {}),
        ...(targetType === "FLOOR" ? { floorId: targetId } : {}),
        ...(targetType === "FLAT" ? { flatId: targetId } : {}),
        ...(targetType === "ROOM" ? { roomId: targetId } : {}),
      },
    });
  }

  async function cloneHotspot(
    planId: string,
    targetType: "FLOOR" | "FLAT" | "ROOM",
    targetId: string,
    from: { shape: "RECT" | "POLYGON"; pointsText: string; labelX: number; labelY: number }
  ) {
    const field =
      targetType === "FLOOR" ? { floorId: targetId } : targetType === "FLAT" ? { flatId: targetId } : { roomId: targetId };
    if (await hotspotFor(targetType, targetId)) return; // never overwrite a drawn zone
    await prisma.progressPlanHotspot.create({
      data: { planId, targetType, ...field, shape: from.shape, pointsText: from.pointsText, labelX: from.labelX, labelY: from.labelY },
    });
    counts.hotspotsCreated += 1;
  }

  // Floor 02 zone on the Wing plan — interpolate the gap between Floor 01/03 zones.
  if (wing.visualPlanId && !(await hotspotFor("FLOOR", floor2.id))) {
    const h1 = await hotspotFor("FLOOR", floor1.id);
    const h3 = floor3 ? await hotspotFor("FLOOR", floor3.id) : null;
    if (h1 && h3) {
      const p1 = JSON.parse(h1.pointsText) as number[][];
      const p3 = JSON.parse(h3.pointsText) as number[][];
      const mid = p1.map((pt, i) => (pt.map((v, j) => (v + p3[i][j]) / 2) as number[]));
      await cloneHotspot(wing.visualPlanId, "FLOOR", floor2.id, {
        shape: h1.shape,
        pointsText: JSON.stringify(mid),
        labelX: (h1.labelX + h3.labelX) / 2,
        labelY: (h1.labelY + h3.labelY) / 2,
      });
    }
  }

  /* ─── BOQ template + items (shared provenance for all activities) ─── */
  let template = await prisma.progressActivityTemplate.findFirst({
    where: { name: DEMO_TEMPLATE },
    include: { items: true },
  });
  if (!template) {
    template = await prisma.progressActivityTemplate.create({
      data: {
        name: DEMO_TEMPLATE,
        description: "Civil BOQ work items with QA sub-checklists (demo seed)",
        createdById: uid,
        items: {
          create: BOQ_ITEMS.map((b, i) => ({
            activityName: b.name,
            displayOrder: i,
            defaultCheckItems: CHECKS[b.name],
          })),
        },
      },
      include: { items: true },
    });
  }
  const templateItemId = new Map(template.items.map((i) => [i.activityName, i.id]));

  /* ─── Floors 01/02: plan + 4 flats + 8 rooms each, all zones cloned ─── */
  const sourceFlatZones = new Map<string, { shape: "RECT" | "POLYGON"; pointsText: string; labelX: number; labelY: number }>();
  for (const fn of ["31", "32", "33", "44"]) {
    const flat = floor0.flats.find((f) => f.flatNumber === fn);
    if (!flat) continue;
    const h = await hotspotFor("FLAT", flat.id);
    if (h) sourceFlatZones.set(fn, { shape: h.shape, pointsText: h.pointsText, labelX: h.labelX, labelY: h.labelY });
  }

  const flat31Rooms = await prisma.progressRoom.findMany({ where: { flatId: flat31.id }, orderBy: { displayOrder: "asc" } });
  const roomZoneByName = new Map<string, { shape: "RECT" | "POLYGON"; pointsText: string; labelX: number; labelY: number }>();
  for (const r of flat31Rooms) {
    const h = await hotspotFor("ROOM", r.id);
    if (h) roomZoneByName.set(r.roomName, { shape: h.shape, pointsText: h.pointsText, labelX: h.labelX, labelY: h.labelY });
  }

  async function ensureRoom(flatId: string, name: string, type: string, order: number) {
    let room = await prisma.progressRoom.findFirst({ where: { flatId, roomName: name } });
    if (!room) {
      room = await prisma.progressRoom.create({
        data: { flatId, roomName: name, roomType: type, displayOrder: order },
      });
      counts.roomsCreated += 1;
    }
    return room;
  }

  async function wireFlatZones(flatId: string, rooms: { id: string; roomName: string }[]) {
    const flat = await prisma.progressFlat.findUniqueOrThrow({ where: { id: flatId } });
    if (flat.visualPlanId !== flatPlanId) {
      await prisma.progressFlat.update({
        where: { id: flatId },
        data: { visualPlanId: flatPlanId },
      });
      counts.plansLinked += 1;
    }
    for (const r of rooms) {
      const zone = roomZoneByName.get(r.roomName);
      if (zone) await cloneHotspot(flatPlanId, "ROOM", r.id, zone);
    }
  }

  async function ensureChecklist(roomId: string) {
    let cl = await prisma.progressRoomChecklist.findFirst({ where: { roomId, isActive: true } });
    if (!cl) {
      cl = await prisma.progressRoomChecklist.create({
        data: { roomId, templateId: template!.id, templateVersion: template!.version, assignedById: uid },
      });
      counts.checklistsCreated += 1;
    }
    return cl;
  }

  async function seedActivity(roomChecklistId: string, def: Act, order: number) {
    const existing = await prisma.progressRoomActivity.findFirst({
      where: { roomChecklistId, activityNameSnapshot: def.name },
      include: { checkItems: true },
    });
    if (existing) {
      // Fill only check rows the script owns — never touch live status.
      for (const [i, title] of CHECKS[def.name].entries()) {
        if (!existing.checkItems.some((c) => c.title === title)) {
          await prisma.progressActivityCheckItem.create({
            data: { activityId: existing.id, title, sortOrder: i },
          });
          counts.checkItemsCreated += 1;
        }
      }
      return existing;
    }
    const start = def.startDaysAgo != null ? daysAgo(def.startDaysAgo) : def.status === S.NOT_STARTED ? null : new Date();
    const end = def.endDaysAgo != null ? daysAgo(def.endDaysAgo) : def.status === S.COMPLETED ? new Date() : null;
    const act = await prisma.progressRoomActivity.create({
      data: {
        roomChecklistId,
        sourceTemplateItemId: templateItemId.get(def.name) ?? null,
        activityNameSnapshot: def.name,
        descriptionSnapshot: def.note ?? null,
        displayOrder: order,
        quantity: def.qty,
        unit: BOQ_ITEMS.find((b) => b.name === def.name)?.unit ?? null,
        status: def.status,
        startDate: start,
        endDate: end,
        updatedById: uid,
        lastFieldUpdatedAt: def.status === S.NOT_STARTED ? null : start ?? new Date(),
        lastFieldUpdatedById: def.status === S.NOT_STARTED ? null : uid,
        editWindowAnchorAt: def.status === S.COMPLETED || def.status === S.ON_HOLD ? end ?? new Date() : null,
      },
    });
    counts.activitiesCreated += 1;

    const titles = CHECKS[def.name];
    for (const [i, title] of titles.entries()) {
      const ticked = i < def.ticks;
      await prisma.progressActivityCheckItem.create({
        data: {
          activityId: act.id,
          title,
          sortOrder: i,
          isChecked: ticked,
          checkedAt: ticked ? end ?? start ?? new Date() : null,
          checkedById: ticked ? uid : null,
        },
      });
      counts.checkItemsCreated += 1;
    }

    // Realistic transition history (eventId is the idempotency key).
    const hist = async (prev: ProgressActivityStatus, next: ProgressActivityStatus, at: Date, notes?: string) => {
      const eventId = `seed-orchid-${act.id}-${prev}->${next}`;
      const dup = await prisma.progressActivityHistory.findUnique({ where: { eventId } });
      if (dup) return;
      await prisma.progressActivityHistory.create({
        data: { roomActivityId: act.id, eventId, previousStatus: prev, newStatus: next, changedById: uid, notes, createdAt: at },
      });
      counts.historyCreated += 1;
    };
    if (def.status !== S.NOT_STARTED) await hist(S.NOT_STARTED, S.IN_PROGRESS, start ?? new Date());
    if (def.status === S.COMPLETED) await hist(S.IN_PROGRESS, S.COMPLETED, end ?? new Date(), "Demo seed — all sub-checks verified");
    if (def.status === S.ON_HOLD) await hist(S.IN_PROGRESS, S.ON_HOLD, start ?? new Date(), def.note ?? "On hold");
    return act;
  }

  async function seedFlatRooms(flatId: string, roomPlans: Record<string, Act[]>) {
    for (const [i, rd] of ROOM_DEFS.entries()) {
      const room = await ensureRoom(flatId, rd.name, rd.type, i);
      const acts = roomPlans[rd.name];
      if (!acts || acts.length === 0) continue;
      const cl = await ensureChecklist(room.id);
      for (const [j, def] of acts.entries()) await seedActivity(cl.id, def, j);
    }
  }

  /* ─── B. Floors 01 + 02: plan link, 4 flats, zones, rooms ─── */
  const floorFlatZones: Record<string, string[]> = {
    [floor1.id]: ["101", "102", "103", "104"],
    [floor2.id]: ["201", "202", "203", "204"],
  };
  const zoneSources = ["31", "32", "33", "44"];

  for (const [floorId, flatNums] of Object.entries(floorFlatZones)) {
    const floorRow = await prisma.progressFloor.findUniqueOrThrow({ where: { id: floorId } });
    if (floorRow.visualPlanId !== floorPlanId) {
      await prisma.progressFloor.update({
        where: { id: floorId },
        data: { visualPlanId: floorPlanId },
      });
      counts.plansLinked += 1;
    }
    for (const [i, fn] of flatNums.entries()) {
      let flat = await prisma.progressFlat.findFirst({ where: { floorId, flatNumber: fn } });
      if (!flat) {
        flat = await prisma.progressFlat.create({
          data: { floorId, flatNumber: fn, flatType: "3BHK", displayOrder: i },
        });
        counts.flatsCreated += 1;
      }
      const srcZone = sourceFlatZones.get(zoneSources[i]);
      if (srcZone) await cloneHotspot(floorPlanId, "FLAT", flat.id, srcZone);
      const rooms = [] as { id: string; roomName: string }[];
      for (const [ri, rd] of ROOM_DEFS.entries()) rooms.push(await ensureRoom(flat.id, rd.name, rd.type, ri));
      await wireFlatZones(flat.id, rooms);
      const plan = floorId === floor1.id ? FLOOR1_ROOMS : FLOOR2_ROOMS;
      await seedFlatRooms(flat.id, plan);
    }
  }

  /* ─── Floor 0 flats 32/33/44: plan + rooms + mixed progress ─── */
  const floor0Seeds: Record<string, Record<string, Act[]>> = {
    "32": FLAT32_ROOMS,
    "33": FLAT33_ROOMS,
    "44": FLAT44_ROOMS,
  };
  for (const [fn, plan] of Object.entries(floor0Seeds)) {
    const flat = floor0.flats.find((f) => f.flatNumber === fn);
    if (!flat) continue;
    if (!flat.visualPlanId) {
      await prisma.progressFlat.update({ where: { id: flat.id }, data: { visualPlanId: flatPlanId } });
      counts.plansLinked += 1;
    }
    const rooms = [] as { id: string; roomName: string }[];
    for (const [ri, rd] of ROOM_DEFS.entries()) rooms.push(await ensureRoom(flat.id, rd.name, rd.type, ri));
    await wireFlatZones(flat.id, rooms);
    await seedFlatRooms(flat.id, plan);
  }

  /* ─── Flat 31: other 7 rooms first, then the Hall demo unit ─── */
  await seedFlatRooms(flat31.id, FLAT31_ROOMS);

  const hall = flat31Rooms.find((r) => r.roomName === "Hall");
  if (!hall) throw new Error("Flat 31 Hall not found — aborting.");

  // Archive ONLY empty legacy QA placeholders (0 sub-checks + null quantity).
  const hallChecklist = await ensureChecklist(hall.id);
  for (const qaName of LEGACY_QA_NAMES) {
    const qa = await prisma.progressRoomActivity.findFirst({
      where: { roomChecklistId: hallChecklist.id, activityNameSnapshot: qaName, isActive: true },
      include: { checkItems: true },
    });
    if (qa && qa.checkItems.length === 0 && qa.quantity == null) {
      await prisma.progressRoomActivity.update({ where: { id: qa.id }, data: { isActive: false } });
      counts.qaArchived += 1;
    }
  }
  for (const [j, def] of FLAT31_HALL.entries()) await seedActivity(hallChecklist.id, def, 10 + j);

  /* ─── Summary ─── */
  const totals = await prisma.progressRoomActivity.groupBy({
    by: ["status"],
    where: { roomChecklist: { room: { flat: { floor: { wingId: wing.id } } } }, isActive: true },
    _count: true,
  });
  const qtyDone = await prisma.progressRoomActivity.aggregate({
    _sum: { quantity: true },
    where: {
      roomChecklist: { room: { flat: { floor: { wingId: wing.id } } } },
      isActive: true,
      status: "COMPLETED",
    },
  });
  console.log("SEED COMPLETE —", JSON.stringify(counts));
  console.log("Wing 2 status totals:", totals.map((t) => `${t.status}=${t._count}`).join(" "));
  console.log("Completed BOQ qty total:", qtyDone._sum.quantity?.toString());
}

main()
  .catch((e) => {
    console.error("SEED FAILED:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
