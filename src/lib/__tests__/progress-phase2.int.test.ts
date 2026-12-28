/**
 * Phase 2 (FLOW.xlsx) integration tests on a disposable DB.
 * Requires: RUN_INTEGRATION_TESTS=1 + DATABASE_URL=...disposable
 *
 * Covers: CLIENT view-only enforcement (assignment action + mobile API +
 * web Client View-Only guard), Site Engineer next-day edit lock on the
 * mobile status and check-item PATCH routes (423 EDIT_WINDOW_EXPIRED),
 * Project Manager / Admin override, field-update stamps, lock fields in
 * the room read API, workType/serviceType payloads, and the Bill Check
 * quantity ledger + Excel/CSV export actions.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import * as XLSX from "xlsx";

process.env.MOBILE_TOKEN_SECRET ??=
  "integration-test-mobile-secret-0123456789abcdef";

// The ERP session the mocked wrapper hands to server actions — mutable so
// a test can act as a Client user.
const session = { id: "int-test-user", role: "ADMIN" };

vi.mock("../actions/wrapper", () => ({
  withPermission: async (
    _r: string,
    _action: string,
    fn: (u: { id: string; role: string }) => unknown
  ) => {
    try {
      return { success: true, data: await fn({ ...session }) };
    } catch (e) {
      return { success: false, error: (e as Error).message };
    }
  },
  checkRateLimit: async () => {},
  audit: async () => {},
  sanitizeForAudit: async (v: unknown) => v,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

import { prisma } from "@/lib/prisma";
import { assignRoomChecklist } from "../actions/progress-activity";
import { assignSiteStaff } from "../actions/progress-assignments";
import { updateProgressSite } from "../actions/progress-site";
import { exportQuantityRollup, getQuantityLedger } from "../actions/progress-quantity";
import { CLIENT_VIEW_ONLY_ERROR } from "../actions/progress-guard";
import { EDIT_WINDOW_EXPIRED_MESSAGE } from "@/lib/progress-edit-lock";

import { POST as loginPost } from "@/app/api/mobile/v1/auth/login/route";
import { GET as sitesGet } from "@/app/api/mobile/v1/sites/route";
import { GET as siteGet } from "@/app/api/mobile/v1/sites/[siteId]/route";
import { GET as activitiesGet } from "@/app/api/mobile/v1/rooms/[roomId]/activities/route";
import { PATCH as statusPatch } from "@/app/api/mobile/v1/activities/[activityId]/status/route";
import { PATCH as checkItemPatch } from "@/app/api/mobile/v1/activities/[activityId]/check-items/[checkItemId]/route";

const RUN = process.env.RUN_INTEGRATION_TESTS ? describe : describe.skip;

let reqIp = 0;
function req(
  path: string,
  init?: { method?: string; token?: string; body?: unknown }
): NextRequest {
  const headers: Record<string, string> = {
    "x-forwarded-for": `10.98.${reqIp >> 8}.${reqIp++ & 255}`,
  };
  if (init?.token) headers.authorization = `Bearer ${init.token}`;
  if (init?.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://localhost${path}`, {
    method: init?.method ?? "GET",
    headers,
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
}
const p = (v: Record<string, string>) => ({ params: Promise.resolve(v) }) as never;

const DAY = 24 * 60 * 60 * 1000;

let admin: { id: string };
let engineer: { id: string };
let pm: { id: string };
let client: { id: string };
let site: { id: string };
let room: { id: string };
let acts: { id: string }[];
let checkItemId: string;
let engineerToken: string;
let pmToken: string;
let clientToken: string;

async function makeUser(email: string, password: string) {
  return prisma.user.upsert({
    where: { email },
    create: {
      email,
      name: email.split("@")[0],
      role: "STAFF",
      hashedPassword: await bcrypt.hash(password, 10),
    },
    update: { role: "STAFF", isActive: true, hashedPassword: await bcrypt.hash(password, 10) },
  });
}

async function login(email: string, password: string): Promise<string> {
  const res = await loginPost(
    req("/api/mobile/v1/auth/login", { method: "POST", body: { email, password } })
  );
  return (await res.json()).accessToken;
}

async function revision(id: string) {
  return (await prisma.progressRoomActivity.findUniqueOrThrow({ where: { id } })).revision;
}

async function patchStatus(token: string, activityId: string, status: string) {
  return statusPatch(
    req(`/api/mobile/v1/activities/${activityId}/status`, {
      method: "PATCH",
      token,
      body: {
        status,
        expectedRevision: await revision(activityId),
        eventId: `p2-${activityId}-${status}-${Date.now()}-${Math.random()}`,
      },
    }),
    p({ activityId })
  );
}

RUN("Phase 2 — client view-only, next-day lock, bill check", () => {
  beforeAll(async () => {
    session.id = "int-test-user";
    session.role = "ADMIN";
    await prisma.user.createMany({
      data: [
        {
          id: "int-test-user",
          email: "int-test-user@saec.test",
          name: "Integration",
          role: "ADMIN",
          hashedPassword: "x",
        },
      ],
      skipDuplicates: true,
    });
    admin = await prisma.user.findUniqueOrThrow({ where: { id: "int-test-user" } });
    engineer = await makeUser("p2-engineer@mob.test", "Engineer1!");
    pm = await makeUser("p2-pm@mob.test", "ProjectMgr1!");
    client = await makeUser("p2-client@mob.test", "ClientView1!");
    await prisma.progressSiteAssignmentEvent.deleteMany({
      where: { assignment: { userId: { in: [engineer.id, pm.id, client.id] } } },
    });
    await prisma.progressSiteAssignment.deleteMany({
      where: { userId: { in: [engineer.id, pm.id, client.id] } },
    });

    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    site = await prisma.progressSite.create({
      data: {
        siteCode: `P2-${suffix}`,
        siteName: "Phase 2 Site",
        status: "ACTIVE",
        workType: "ROAD",
        serviceType: "PMC",
        createdById: admin.id,
      },
    });
    const wing = await prisma.progressWing.create({
      data: { siteId: site.id, code: "W2", name: "WING 2" },
    });
    const floor = await prisma.progressFloor.create({
      data: { wingId: wing.id, floorIdentifier: "0" },
    });
    const flat = await prisma.progressFlat.create({
      data: { floorId: floor.id, flatNumber: "31" },
    });
    room = await prisma.progressRoom.create({ data: { flatId: flat.id, roomName: "Hall" } });
    const template = await prisma.progressActivityTemplate.create({
      data: {
        name: `P2 Tpl ${Date.now() % 100000}`,
        createdById: admin.id,
        items: {
          create: ["Plaster", "PLASTER", "Flooring"].map((activityName, i) => ({
            activityName,
            displayOrder: i,
          })),
        },
      },
    });
    expect((await assignRoomChecklist({ roomId: room.id, templateId: template.id })).success).toBe(
      true
    );
    acts = await prisma.progressRoomActivity.findMany({
      where: { roomChecklist: { roomId: room.id, isActive: true } },
      orderBy: { displayOrder: "asc" },
      select: { id: true },
    });
    // BOQ: two Plaster rows (one shouting) in SQM, Flooring unmeasured.
    await prisma.progressRoomActivity.update({
      where: { id: acts[0].id },
      data: { quantity: 120.5, unit: "SQM" },
    });
    await prisma.progressRoomActivity.update({
      where: { id: acts[1].id },
      data: { quantity: 40.25, unit: "sqm" },
    });
    checkItemId = (
      await prisma.progressActivityCheckItem.create({
        data: { activityId: acts[0].id, title: "Surface level checked" },
      })
    ).id;

    // Roles are granted through the real assignment action.
    for (const [u, accessRole] of [
      [engineer, "SITE_ENGINEER"],
      [pm, "PROJECT_MANAGER"],
      [client, "CLIENT"],
    ] as const) {
      const res = await assignSiteStaff({
        siteId: site.id,
        userId: u.id,
        canView: true,
        canUpdate: true, // CLIENT must be forced back to view-only
        accessRole,
      });
      expect(res.success).toBe(true);
    }

    engineerToken = await login("p2-engineer@mob.test", "Engineer1!");
    pmToken = await login("p2-pm@mob.test", "ProjectMgr1!");
    clientToken = await login("p2-client@mob.test", "ClientView1!");
  }, 60000);

  afterAll(async () => {
    session.id = "int-test-user";
    session.role = "ADMIN";
  });

  /* ─── Client view-only ─── */

  it("assigning CLIENT forces canUpdate=false even when update was requested", async () => {
    const row = await prisma.progressSiteAssignment.findUniqueOrThrow({
      where: { siteId_userId: { siteId: site.id, userId: client.id } },
    });
    expect(row.accessRole).toBe("CLIENT");
    expect(row.canView).toBe(true);
    expect(row.canUpdate).toBe(false);
  });

  it("CLIENT is rejected with 403 VIEW_ONLY even if a row says canUpdate", async () => {
    // Simulate a hand-edited row: the API must still refuse writes.
    await prisma.progressSiteAssignment.update({
      where: { siteId_userId: { siteId: site.id, userId: client.id } },
      data: { canUpdate: true },
    });
    const res = await patchStatus(clientToken, acts[2].id, "IN_PROGRESS");
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("VIEW_ONLY");

    const ci = await checkItemPatch(
      req(`/api/mobile/v1/activities/${acts[0].id}/check-items/${checkItemId}`, {
        method: "PATCH",
        token: clientToken,
        body: { isChecked: true },
      }),
      p({ activityId: acts[0].id, checkItemId })
    );
    expect(ci.status).toBe(403);
    await prisma.progressSiteAssignment.update({
      where: { siteId_userId: { siteId: site.id, userId: client.id } },
      data: { canUpdate: false },
    });
  });

  it("CLIENT can still browse: sites + site + room reads report view-only", async () => {
    const list = await (await sitesGet(req("/api/mobile/v1/sites", { token: clientToken }))).json();
    const mine = list.items.find((s: { id: string }) => s.id === site.id);
    expect(mine.canUpdate).toBe(false);
    expect(mine.accessRole).toBe("CLIENT");
    expect(mine.workType).toBe("ROAD");
    expect(mine.workTypeLabel).toBe("Road");
    expect(mine.serviceTypeLabel).toBe("PMC (DPR + Supervision)");

    const detail = await (
      await siteGet(req(`/api/mobile/v1/sites/${site.id}`, { token: clientToken }), p({ siteId: site.id }))
    ).json();
    expect(detail.permissions).toEqual({ canView: true, canUpdate: false, accessRole: "CLIENT" });
    expect(detail.site.workTypeLabel).toBe("Road");

    const roomRes = await (
      await activitiesGet(
        req(`/api/mobile/v1/rooms/${room.id}/activities`, { token: clientToken }),
        p({ roomId: room.id })
      )
    ).json();
    expect(roomRes.permissions.canUpdate).toBe(false);
    expect(roomRes.activities.every((a: { isLockedForUser: boolean }) => a.isLockedForUser)).toBe(
      true
    );
  });

  it("web Client View-Only mode rejects every progress mutation", async () => {
    session.id = client.id;
    session.role = "STAFF";
    try {
      const res = await updateProgressSite({ id: site.id, siteName: "Hacked" });
      expect(res.success).toBe(false);
      expect(res.error).toBe(CLIENT_VIEW_ONLY_ERROR);
      // …but reads (bill check) still work.
      expect((await getQuantityLedger({ siteId: site.id })).success).toBe(true);
    } finally {
      session.id = "int-test-user";
      session.role = "ADMIN";
    }
    expect((await prisma.progressSite.findUniqueOrThrow({ where: { id: site.id } })).siteName).toBe(
      "Phase 2 Site"
    );
  });

  /* ─── Site Engineer next-day lock ─── */

  it("engineer completes work: stamps field fields + window anchor, returns a deadline", async () => {
    expect((await patchStatus(engineerToken, acts[0].id, "IN_PROGRESS")).status).toBe(200);
    // Sub-checked items can no longer skip the checklist — the direct
    // COMPLETED write is rejected for Site Engineers…
    expect((await patchStatus(engineerToken, acts[0].id, "COMPLETED")).status).toBe(400);
    // …completion comes by ticking the sub-checklist instead (auto-100%).
    const tick = await checkItemPatch(
      req(`/api/mobile/v1/activities/${acts[0].id}/check-items/${checkItemId}`, {
        method: "PATCH",
        token: engineerToken,
        body: { isChecked: true },
      }),
      p({ activityId: acts[0].id, checkItemId })
    );
    expect(tick.status).toBe(200);
    expect((await tick.json()).activity.status).toBe("COMPLETED");
    const row = await prisma.progressRoomActivity.findUniqueOrThrow({ where: { id: acts[0].id } });
    expect(row.lastFieldUpdatedById).toBe(engineer.id);
    expect(row.lastFieldUpdatedAt).not.toBeNull();
    expect(row.editWindowAnchorAt).not.toBeNull();

    const body = await (
      await activitiesGet(
        req(`/api/mobile/v1/rooms/${room.id}/activities`, { token: engineerToken }),
        p({ roomId: room.id })
      )
    ).json();
    const a = body.activities.find((x: { id: string }) => x.id === acts[0].id);
    expect(a.isLockedForUser).toBe(false);
    expect(a.editableUntil).toMatch(/T18:29:59\.999Z$/); // 23:59:59.999 IST
    expect(body.permissions.accessRole).toBe("SITE_ENGINEER");
  });

  it("engineer can still correct inside the window (QA tick allowed)", async () => {
    const res = await checkItemPatch(
      req(`/api/mobile/v1/activities/${acts[0].id}/check-items/${checkItemId}`, {
        method: "PATCH",
        token: engineerToken,
        body: { isChecked: true },
      }),
      p({ activityId: acts[0].id, checkItemId })
    );
    expect(res.status).toBe(200);
  });

  it("after the next-day deadline the engineer gets 423 EDIT_WINDOW_EXPIRED", async () => {
    // Completed three days ago → the next-day window has closed.
    await prisma.progressRoomActivity.update({
      where: { id: acts[0].id },
      data: { editWindowAnchorAt: new Date(Date.now() - 3 * DAY) },
    });
    const res = await patchStatus(engineerToken, acts[0].id, "IN_PROGRESS");
    expect(res.status).toBe(423);
    const err = (await res.json()).error;
    expect(err.code).toBe("EDIT_WINDOW_EXPIRED");
    expect(err.message).toBe(EDIT_WINDOW_EXPIRED_MESSAGE);

    const ci = await checkItemPatch(
      req(`/api/mobile/v1/activities/${acts[0].id}/check-items/${checkItemId}`, {
        method: "PATCH",
        token: engineerToken,
        body: { isChecked: false },
      }),
      p({ activityId: acts[0].id, checkItemId })
    );
    expect(ci.status).toBe(423);
    expect((await ci.json()).error.code).toBe("EDIT_WINDOW_EXPIRED");

    const body = await (
      await activitiesGet(
        req(`/api/mobile/v1/rooms/${room.id}/activities`, { token: engineerToken }),
        p({ roomId: room.id })
      )
    ).json();
    const a = body.activities.find((x: { id: string }) => x.id === acts[0].id);
    expect(a.isLockedForUser).toBe(true);
    expect(a.lockReason).toBe(EDIT_WINDOW_EXPIRED_MESSAGE);
  });

  it("ongoing work is never locked for the engineer", async () => {
    expect((await patchStatus(engineerToken, acts[2].id, "IN_PROGRESS")).status).toBe(200);
    await prisma.progressRoomActivity.update({
      where: { id: acts[2].id },
      data: { lastFieldUpdatedAt: new Date(Date.now() - 30 * DAY) },
    });
    expect((await patchStatus(engineerToken, acts[2].id, "ON_HOLD")).status).toBe(200);
  });

  it("a Project Manager overrides the lock without moving field stamps", async () => {
    const before = await prisma.progressRoomActivity.findUniqueOrThrow({
      where: { id: acts[0].id },
    });
    const res = await patchStatus(pmToken, acts[0].id, "IN_PROGRESS");
    expect(res.status).toBe(200);
    const after = await prisma.progressRoomActivity.findUniqueOrThrow({
      where: { id: acts[0].id },
    });
    expect(after.status).toBe("IN_PROGRESS");
    expect(after.lastFieldUpdatedById).toBe(engineer.id);
    expect(after.lastFieldUpdatedAt?.getTime()).toBe(before.lastFieldUpdatedAt?.getTime());
    expect(after.editWindowAnchorAt).toBeNull(); // reopened → window cleared
  });

  /* ─── Bill Check ─── */

  it("ledger groups Plaster/PLASTER per unit and flags unmeasured items", async () => {
    // acts[0] is now IN_PROGRESS (reopened by the PM); complete acts[1].
    expect((await patchStatus(pmToken, acts[1].id, "COMPLETED")).status).toBe(200);
    const res = await getQuantityLedger({ siteId: site.id });
    expect(res.success).toBe(true);
    const rows = res.data!;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      siteName: "Phase 2 Site",
      workType: "Road",
      serviceType: "PMC (DPR + Supervision)",
      wingName: "Wing 2",
      floorName: "Floor 0",
      flatName: "Flat 31",
      roomName: "Hall",
      quantity: 120.5,
      checksDone: 1,
      checksTotal: 1,
    });
    expect(rows.find((r) => r.itemName === "Flooring")?.quantity).toBeNull();
  });

  it("exports a 4-sheet workbook and a BOM CSV", async () => {
    const xlsx = await exportQuantityRollup({ scope: { siteId: site.id }, format: "xlsx" });
    expect(xlsx.success).toBe(true);
    const wb = XLSX.read(Buffer.from(xlsx.data!.content, "base64"), { type: "buffer" });
    expect(wb.SheetNames).toEqual(["Summary_By_Item", "Wing_Floor_Rollup", "Detailed_Room_Ledger", "Sheet3_Item_Matrix"]);
    const summary = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Summary_By_Item, { header: 1 });
    const plaster = summary.find((r) => r[0] === "Plaster" && r[1] === "SQM")!;
    expect(plaster[2]).toBe(160.75); // planned
    expect(plaster[3]).toBe(40.25); // completed

    const csv = await exportQuantityRollup({
      scope: { flatId: (await prisma.progressRoom.findUniqueOrThrow({ where: { id: room.id } })).flatId },
      format: "csv",
    });
    expect(csv.success).toBe(true);
    expect(csv.data!.filename).toMatch(/\.csv$/);
    expect(csv.data!.content).toContain("Client,Work,Type of Work");
  });
});
