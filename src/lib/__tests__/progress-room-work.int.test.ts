/**
 * Progress App — BOQ + QA sub-checklists integration tests (FLOW.xlsx).
 * Requires: RUN_INTEGRATION_TESTS=1 + DATABASE_URL=...disposable
 * Covers: inline checklist builder (items + BOQ + checkpoints + optional
 * reusable template), template defaultCheckItems seeding, startDate /
 * endDate auto-stamping on transitions, plan edits, check-item admin
 * rules, and copy-to-sibling-rooms with progress protection.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { ProgressActivityStatus } from "@prisma/client";

const currentRole = "ADMIN";

vi.mock("../actions/wrapper", () => ({
  withPermission: async (
    _r: string,
    action: string,
    fn: (u: { id: string }) => unknown
  ) => {
    if (action !== "read" && currentRole !== "ADMIN") {
      return {
        success: false,
        error: "You do not have permission to perform this action.",
      };
    }
    try {
      return { success: true, data: await fn({ id: "int-test-user" }) };
    } catch (e) {
      return { success: false, error: (e as Error).message };
    }
  },
  checkRateLimit: async () => {},
  audit: async () => {},
  sanitizeForAudit: async (v: unknown) => v,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { prisma } from "@/lib/prisma";
import { createProgressSite } from "../actions/progress-site";
import {
  createProgressWing,
  createProgressFloor,
  createProgressFlat,
  createProgressRoom,
} from "../actions/progress-hierarchy";
import {
  createProgressTemplate,
  createProgressTemplateItem,
  assignRoomChecklist,
  transitionRoomActivityStatus,
} from "../actions/progress-activity";
import {
  createInlineRoomChecklist,
  addRoomWorkItem,
  updateRoomActivityPlan,
  addActivityCheckItem,
  removeActivityCheckItem,
  getChecklistCopyTargets,
  copyRoomChecklistToRooms,
} from "../actions/progress-room-work";

const SKIP = !process.env.RUN_INTEGRATION_TESTS;
const { NOT_STARTED, IN_PROGRESS, COMPLETED } = ProgressActivityStatus;

const siteIds: string[] = [];
const templateIds: string[] = [];
let seq = 0;
const eventId = () => `evt-boq-${Date.now()}-${seq++}`;

async function makeHierarchy(suffix: string) {
  const site = await createProgressSite({
    siteCode: `BOQ-${suffix}`,
    siteName: `BOQ Test ${suffix}`,
  });
  expect(site.success).toBe(true);
  siteIds.push(site.data!.id);
  const wing = await createProgressWing({
    siteId: site.data!.id,
    code: "A",
    name: "Wing A",
  });
  const floor = await createProgressFloor({
    wingId: wing.data!.id,
    floorIdentifier: "1",
  });
  const flat = await createProgressFlat({
    floorId: floor.data!.id,
    flatNumber: "101",
  });
  return { siteId: site.data!.id, flatId: flat.data!.id };
}

async function makeRoom(flatId: string, name: string) {
  const res = await createProgressRoom({ flatId, roomName: name });
  expect(res.success).toBe(true);
  return res.data!.id;
}

async function roomActivities(roomId: string) {
  return prisma.progressRoomActivity.findMany({
    where: { roomChecklist: { roomId, isActive: true }, isActive: true },
    orderBy: { displayOrder: "asc" },
    include: { checkItems: { orderBy: { sortOrder: "asc" } } },
  });
}

async function cleanup() {
  for (const siteId of siteIds) {
    const rooms = await prisma.progressRoom.findMany({
      where: { flat: { floor: { wing: { siteId } } } },
      select: { id: true },
    });
    for (const r of rooms) {
      const cls = await prisma.progressRoomChecklist.findMany({
        where: { roomId: r.id },
        select: { id: true },
      });
      for (const c of cls) {
        const acts = await prisma.progressRoomActivity.findMany({
          where: { roomChecklistId: c.id },
          select: { id: true },
        });
        for (const a of acts) {
          await prisma.progressActivityCheckItem.deleteMany({
            where: { activityId: a.id },
          });
          await prisma.progressActivityHistory.deleteMany({
            where: { roomActivityId: a.id },
          });
        }
        await prisma.progressRoomActivity.deleteMany({
          where: { roomChecklistId: c.id },
        });
      }
      await prisma.progressRoomChecklist.deleteMany({
        where: { roomId: r.id },
      });
    }
    await prisma.progressRoom.deleteMany({
      where: { flat: { floor: { wing: { siteId } } } },
    });
    await prisma.progressFlat.deleteMany({
      where: { floor: { wing: { siteId } } },
    });
    await prisma.progressFloor.deleteMany({
      where: { wing: { siteId } },
    });
    await prisma.progressWing.deleteMany({ where: { siteId } });
    await prisma.progressSite.delete({ where: { id: siteId } }).catch(() => {});
  }
  for (const tid of templateIds) {
    await prisma.progressActivityTemplateItem
      .deleteMany({ where: { templateId: tid } })
      .catch(() => {});
    await prisma.progressActivityTemplate
      .delete({ where: { id: tid } })
      .catch(() => {});
  }
}

(SKIP ? describe.skip : describe)(
  "room BOQ + QA sub-checklists — disposable DB",
  () => {
    beforeAll(async () => {
      await prisma.user.createMany({
        data: [
          {
            id: "int-test-user",
            email: "int-test-user@saec.test",
            hashedPassword: "x",
            role: "ADMIN",
          },
        ],
        skipDuplicates: true,
      });
    });

    afterAll(async () => {
      await cleanup();
      await prisma.$disconnect();
    });

    it("inline builder creates checklist + items + BOQ + checkpoints", async () => {
      const h = await makeHierarchy("B01");
      const roomId = await makeRoom(h.flatId, "Bedroom");

      const res = await createInlineRoomChecklist({
        roomId,
        items: [
          {
            name: "Plaster",
            quantity: "123.45",
            unit: "SQM",
            checkItems: ["Check line levels", "Surface finish"],
          },
          { name: "Paint", checkItems: [] },
        ],
        saveAsTemplate: true,
        templateName: "Bedroom Standard",
      });
      expect(res.success).toBe(true);

      const acts = await roomActivities(roomId);
      expect(acts).toHaveLength(2);
      expect(acts[0].activityNameSnapshot).toBe("Plaster");
      expect(acts[0].quantity?.toString()).toBe("123.45");
      expect(acts[0].unit).toBe("SQM");
      expect(acts[0].checkItems.map((c) => c.title)).toEqual([
        "Check line levels",
        "Surface finish",
      ]);
      expect(acts[0].checkItems.every((c) => !c.isChecked)).toBe(true);
      expect(acts[1].checkItems).toHaveLength(0);

      // saved as a named reusable template
      const tpl = await prisma.progressActivityTemplate.findFirst({
        where: { name: "Bedroom Standard" },
      });
      expect(tpl).not.toBeNull();
      templateIds.push(tpl!.id);
      const tplItems = await prisma.progressActivityTemplateItem.findMany({
        where: { templateId: tpl!.id },
        orderBy: { displayOrder: "asc" },
      });
      expect(tplItems[0].defaultCheckItems).toEqual([
        "Check line levels",
        "Surface finish",
      ]);
    });

    it("assigning a template seeds default QA checkpoints", async () => {
      const h = await makeHierarchy("B02");
      const roomId = await makeRoom(h.flatId, "Kitchen");
      const t = await createProgressTemplate({ name: "Kitchen CL" });
      expect(t.success).toBe(true);
      templateIds.push(t.data!.id);
      await createProgressTemplateItem({
        templateId: t.data!.id,
        activityName: "Tiles",
        defaultCheckItems: ["Grout lines", "Level check"],
      });
      await createProgressTemplateItem({
        templateId: t.data!.id,
        activityName: "Paint",
      });

      const assign = await assignRoomChecklist({
        roomId,
        templateId: t.data!.id,
      });
      expect(assign.success).toBe(true);

      const acts = await roomActivities(roomId);
      expect(acts[0].checkItems.map((c) => c.title)).toEqual([
        "Grout lines",
        "Level check",
      ]);
      expect(acts[1].checkItems).toHaveLength(0);
    });

    it("transitions auto-stamp startDate/endDate per the FLOW.xlsx rule", async () => {
      const h = await makeHierarchy("B03");
      const roomId = await makeRoom(h.flatId, "Hall");
      const t = await createProgressTemplate({ name: "Hall CL" });
      templateIds.push(t.data!.id);
      await createProgressTemplateItem({
        templateId: t.data!.id,
        activityName: "Flooring",
      });
      await assignRoomChecklist({ roomId, templateId: t.data!.id });
      const [act] = await roomActivities(roomId);

      // NOT_STARTED → IN_PROGRESS stamps startDate once
      const r1 = await transitionRoomActivityStatus({
        roomActivityId: act.id,
        status: IN_PROGRESS,
        expectedRevision: 0,
        eventId: eventId(),
      });
      expect(r1.success).toBe(true);
      expect(r1.data!.startDate).not.toBeNull();
      const stamped = r1.data!.startDate!;

      // IN_PROGRESS → ON_HOLD → IN_PROGRESS keeps the original startDate
      const cur = await prisma.progressRoomActivity.findUniqueOrThrow({
        where: { id: act.id },
      });
      const r2 = await transitionRoomActivityStatus({
        roomActivityId: act.id,
        status: ProgressActivityStatus.ON_HOLD,
        expectedRevision: cur.revision,
        eventId: eventId(),
      });
      expect(r2.success).toBe(true);
      const cur2 = await prisma.progressRoomActivity.findUniqueOrThrow({
        where: { id: act.id },
      });
      const r3 = await transitionRoomActivityStatus({
        roomActivityId: act.id,
        status: IN_PROGRESS,
        expectedRevision: cur2.revision,
        eventId: eventId(),
      });
      expect(r3.data!.startDate!.getTime()).toBe(stamped.getTime());

      // COMPLETED stamps endDate
      const cur3 = await prisma.progressRoomActivity.findUniqueOrThrow({
        where: { id: act.id },
      });
      const r4 = await transitionRoomActivityStatus({
        roomActivityId: act.id,
        status: COMPLETED,
        expectedRevision: cur3.revision,
        eventId: eventId(),
      });
      expect(r4.data!.endDate).not.toBeNull();

      // reopening clears endDate, keeps startDate
      const cur4 = await prisma.progressRoomActivity.findUniqueOrThrow({
        where: { id: act.id },
      });
      const r5 = await transitionRoomActivityStatus({
        roomActivityId: act.id,
        status: IN_PROGRESS,
        expectedRevision: cur4.revision,
        eventId: eventId(),
      });
      expect(r5.data!.endDate).toBeNull();
      expect(r5.data!.startDate!.getTime()).toBe(stamped.getTime());
    });

    it("updateRoomActivityPlan edits BOQ + schedule partially", async () => {
      const h = await makeHierarchy("B04");
      const roomId = await makeRoom(h.flatId, "Study");
      const res = await createInlineRoomChecklist({
        roomId,
        items: [{ name: "Wiring", checkItems: [] }],
      });
      expect(res.success).toBe(true);
      const [act] = await roomActivities(roomId);

      const upd = await updateRoomActivityPlan({
        activityId: act.id,
        quantity: "55.5",
        unit: "RMT",
      });
      expect(upd.success).toBe(true);
      let row = await prisma.progressRoomActivity.findUniqueOrThrow({
        where: { id: act.id },
      });
      expect(row.quantity?.toString()).toBe("55.5");
      expect(row.unit).toBe("RMT");

      // clear fields back to null
      const cleared = await updateRoomActivityPlan({
        activityId: act.id,
        unit: null,
        endDate: null,
      });
      expect(cleared.success).toBe(true);
      row = await prisma.progressRoomActivity.findUniqueOrThrow({
        where: { id: act.id },
      });
      expect(row.unit).toBeNull();
    });

    it("addRoomWorkItem appends; check-item admin add/remove rules hold", async () => {
      const h = await makeHierarchy("B05");
      const roomId = await makeRoom(h.flatId, "Den");
      await createInlineRoomChecklist({
        roomId,
        items: [{ name: "Plaster", checkItems: [] }],
      });

      const added = await addRoomWorkItem({
        roomId,
        name: "Door",
        quantity: "2",
        unit: "NOS",
        checkItems: ["Alignment", "Latch check"],
      });
      expect(added.success).toBe(true);
      const acts = await roomActivities(roomId);
      expect(acts).toHaveLength(2);
      expect(acts[1].checkItems).toHaveLength(2);

      // add a checkpoint to the new item
      const ci = await addActivityCheckItem({
        activityId: acts[1].id,
        title: "Hinge screws",
      });
      expect(ci.success).toBe(true);

      // tick it directly, then removal must refuse
      await prisma.progressActivityCheckItem.update({
        where: { id: ci.data!.id },
        data: { isChecked: true, checkedAt: new Date() },
      });
      const denied = await removeActivityCheckItem(ci.data!.id);
      expect(denied.success).toBe(false);
      expect(denied.error).toMatch(/ticked|checked/i);

      const ok = await removeActivityCheckItem(
        acts[1].checkItems[0].id
      );
      expect(ok.success).toBe(true);
    });

    it("copy-to-siblings clones items + BOQ + checkpoints, skips progress rooms", async () => {
      const h = await makeHierarchy("B06");
      // source bedroom with a built checklist; targets are same-name
      // rooms in sibling flats (same flat can't repeat a room name)
      const sourceId = await makeRoom(h.flatId, "Bedroom");
      const floorId = (
        await prisma.progressFlat.findUniqueOrThrow({
          where: { id: h.flatId },
        })
      ).floorId;
      const flatB = await createProgressFlat({
        floorId,
        flatNumber: "102",
      });
      const flatC = await createProgressFlat({
        floorId,
        flatNumber: "103",
      });
      const flatD = await createProgressFlat({
        floorId,
        flatNumber: "104",
      });
      const flat2RoomA = await makeRoom(flatB.data!.id, "Bedroom");
      const flat2RoomB = await makeRoom(flatC.data!.id, "Bedroom");
      const cleanRoom = await makeRoom(flatD.data!.id, "Bedroom");
      await makeRoom(flatB.data!.id, "Kitchen"); // different name — not a target

      await createInlineRoomChecklist({
        roomId: sourceId,
        items: [
          {
            name: "Plaster",
            quantity: "40",
            unit: "SQM",
            checkItems: ["Line levels"],
          },
          { name: "Paint", checkItems: [] },
        ],
      });

      // roomB gets a checklist AND progress → must be skipped
      const t = await createProgressTemplate({ name: "Other CL" });
      templateIds.push(t.data!.id);
      await createProgressTemplateItem({
        templateId: t.data!.id,
        activityName: "Legacy",
      });
      await assignRoomChecklist({
        roomId: flat2RoomB,
        templateId: t.data!.id,
      });
      const bActs = await roomActivities(flat2RoomB);
      await transitionRoomActivityStatus({
        roomActivityId: bActs[0].id,
        status: IN_PROGRESS,
        expectedRevision: 0,
        eventId: eventId(),
      });
      // roomA has a checklist but no progress → replaced cleanly
      await assignRoomChecklist({
        roomId: flat2RoomA,
        templateId: t.data!.id,
      });

      const targets = await getChecklistCopyTargets(sourceId);
      expect(targets.success).toBe(true);
      const list = (
        targets.data as {
          targets: {
            roomId: string;
            startedActivities: number;
            hasChecklist: boolean;
          }[];
        }
      ).targets;
      expect(list).toHaveLength(3); // only the Bedrooms, not the Kitchen
      const b = list.find((x) => x.roomId === flat2RoomB);
      expect(b?.startedActivities).toBe(1);

      const res = await copyRoomChecklistToRooms({
        sourceRoomId: sourceId,
        targetRoomIds: [flat2RoomA, flat2RoomB, cleanRoom],
        overwrite: false,
      });
      expect(res.success).toBe(true);
      const out = res.data as {
        copied: number;
        skipped: { roomId: string; reason: string }[];
      };
      expect(out.copied).toBe(2);
      expect(out.skipped).toHaveLength(1);
      expect(out.skipped[0].roomId).toBe(flat2RoomB);

      // cleanRoom now mirrors the source: names, qty, unit, checkpoints
      const copied = await roomActivities(cleanRoom);
      expect(copied.map((a) => a.activityNameSnapshot)).toEqual([
        "Plaster",
        "Paint",
      ]);
      expect(copied[0].quantity?.toString()).toBe("40");
      expect(copied[0].unit).toBe("SQM");
      expect(copied[0].checkItems.map((c) => c.title)).toEqual([
        "Line levels",
      ]);
      expect(copied.every((a) => a.status === NOT_STARTED)).toBe(true);

      // source untouched
      const src = await roomActivities(sourceId);
      expect(src).toHaveLength(2);
    });

    it("overwrite=true replaces rooms that have progress", async () => {
      const h = await makeHierarchy("B07");
      const sourceId = await makeRoom(h.flatId, "Toilet");
      const floorId = (
        await prisma.progressFlat.findUniqueOrThrow({
          where: { id: h.flatId },
        })
      ).floorId;
      const flatB = await createProgressFlat({
        floorId,
        flatNumber: "102",
      });
      const targetId = await makeRoom(flatB.data!.id, "Toilet");
      await createInlineRoomChecklist({
        roomId: sourceId,
        items: [{ name: "Waterproofing", quantity: "9", unit: "SQM", checkItems: ["Ponding test"] }],
      });
      await createInlineRoomChecklist({
        roomId: targetId,
        items: [{ name: "Old item", checkItems: [] }],
      });
      const tActs = await roomActivities(targetId);
      await transitionRoomActivityStatus({
        roomActivityId: tActs[0].id,
        status: IN_PROGRESS,
        expectedRevision: 0,
        eventId: eventId(),
      });

      const res = await copyRoomChecklistToRooms({
        sourceRoomId: sourceId,
        targetRoomIds: [targetId],
        overwrite: true,
      });
      expect(res.success).toBe(true);
      const out = res.data as { copied: number; skipped: unknown[] };
      expect(out.copied).toBe(1);
      expect(out.skipped).toHaveLength(0);

      const acts = await roomActivities(targetId);
      expect(acts.map((a) => a.activityNameSnapshot)).toEqual([
        "Waterproofing",
      ]);
      expect(acts[0].status).toBe(NOT_STARTED);
      expect(acts[0].checkItems.map((c) => c.title)).toEqual([
        "Ponding test",
      ]);
      // old checklist preserved (deactivated, not deleted)
      const all = await prisma.progressRoomChecklist.findMany({
        where: { roomId: targetId },
      });
      expect(all.filter((c) => !c.isActive).length).toBeGreaterThan(0);
    });
  }
);
