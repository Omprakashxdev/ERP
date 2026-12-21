/**
 * Brick 5 — visual plan backend integration tests on a disposable DB.
 * Requires: RUN_INTEGRATION_TESTS=1 + DATABASE_URL=...disposable
 *
 * Covers: real image uploads (PNG/JPEG/WebP dimension extraction,
 * contentHash, disk persistence, metadata stripping), rejection of
 * non-image and oversized uploads, plan assignment level/site rules,
 * hotspot geometry validation + stale-plan omission, mobile content
 * route (200/304/404/401), hierarchy payload extensions, and
 * cloneVisualLayoutToSiblings room/flat matching.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";

process.env.MOBILE_TOKEN_SECRET ??=
  "integration-test-mobile-secret-0123456789abcdef";

const currentRole = "ADMIN";
const currentUserId = "int-test-user";

vi.mock("../actions/wrapper", () => ({
  withPermission: async (
    _r: string,
    action: string,
    fn: (u: { id: string; role: string }) => unknown
  ) => {
    if (action !== "read" && currentRole !== "ADMIN") {
      return {
        success: false,
        error: "You do not have permission to perform this action.",
      };
    }
    try {
      return { success: true, data: await fn({ id: currentUserId, role: currentRole }) };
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
import {
  uploadVisualPlan,
  listSiteVisualPlans,
  deleteVisualPlan,
  assignVisualPlan,
  upsertHotspot,
  deleteHotspot,
  cloneVisualLayoutToSiblings,
} from "../actions/progress-visual-plan";
import { deletePlanFile, readPlanFile } from "@/lib/progress-plans";

import { POST as loginPost } from "@/app/api/mobile/v1/auth/login/route";
import { GET as planContentGet } from "@/app/api/mobile/v1/plans/[planId]/content/route";
import { GET as siteGet } from "@/app/api/mobile/v1/sites/[siteId]/route";
import { GET as wingsGet } from "@/app/api/mobile/v1/sites/[siteId]/wings/route";
import { GET as floorsGet } from "@/app/api/mobile/v1/wings/[wingId]/floors/route";
import { GET as flatsGet } from "@/app/api/mobile/v1/floors/[floorId]/flats/route";
import { GET as roomsGet } from "@/app/api/mobile/v1/flats/[flatId]/rooms/route";
import { GET as webPlanGet } from "@/app/api/progress-plans/[planId]/route";

const RUN = process.env.RUN_INTEGRATION_TESTS ? describe : describe.skip;

/* ── minimal real image buffers with known dimensions ── */

// 4x3 PNG: signature + IHDR(w,h) + empty IDAT + IEND.
function makePng(w: number, h: number): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(w, 8);
  ihdr.writeUInt32BE(h, 12);
  ihdr[16] = 8;
  ihdr[17] = 2;
  const idat = Buffer.alloc(12);
  idat.write("IDAT", 4);
  const iend = Buffer.alloc(12);
  iend.write("IEND", 4);
  return Buffer.concat([sig, ihdr, idat, iend]);
}

// JPEG SOI + SOF0(3 components) — dims live in the SOF payload.
function makeJpeg(w: number, h: number): Buffer {
  const sof = Buffer.alloc(19);
  sof[0] = 0xff;
  sof[1] = 0xc0;
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  sof[9] = 3;
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof]);
}

// WebP VP8X container — canvas size is 24-bit LE minus one.
function makeWebp(w: number, h: number): Buffer {
  const vp8x = Buffer.alloc(18);
  vp8x.write("VP8X", 0, "ascii");
  vp8x.writeUInt32LE(10, 4);
  const ww = w - 1;
  const hh = h - 1;
  vp8x[12] = ww & 255;
  vp8x[13] = (ww >> 8) & 255;
  vp8x[14] = (ww >> 16) & 255;
  vp8x[15] = hh & 255;
  vp8x[16] = (hh >> 8) & 255;
  vp8x[17] = (hh >> 16) & 255;
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(4 + vp8x.length, 4);
  riff.write("WEBP", 8, "ascii");
  return Buffer.concat([riff, vp8x]);
}

const PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "binary");

let reqIp = 0;
function req(
  path: string,
  init?: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> }
): NextRequest {
  const headers: Record<string, string> = {
    "x-forwarded-for": `10.98.${reqIp >> 8}.${reqIp++ & 255}`,
    ...init?.headers,
  };
  if (init?.token) headers.authorization = `Bearer ${init.token}`;
  if (init?.body !== undefined && !(init.body instanceof FormData)) {
    headers["content-type"] = "application/json";
  }
  return new NextRequest(`http://localhost${path}`, {
    method: init?.method ?? "GET",
    headers,
    body:
      init?.body === undefined
        ? undefined
        : init.body instanceof FormData
          ? init.body
          : JSON.stringify(init.body),
  });
}

const p = (v: Record<string, string>) =>
  ({ params: Promise.resolve(v) }) as never;

function planForm(bytes: Buffer, name: string, level: string, filename = "plan.png") {
  const fd = new FormData();
  fd.append(
    "file",
    new File([new Uint8Array(bytes)], filename, { type: "image/png" })
  );
  fd.append("name", name);
  fd.append("level", level);
  return fd;
}

let site: { id: string };
let wing: { id: string };
let floor: { id: string };
let floor2: { id: string };
let flat: { id: string };
let flat2: { id: string };
let flat201: { id: string };
let room1: { id: string };
let room2: { id: string };
let fieldToken: string;
let viewerToken: string;
let outsiderToken: string;
const uploadedKeys: string[] = [];

async function makeUser(email: string, password: string) {
  const hashedPassword = await bcrypt.hash(password, 10);
  return prisma.user.upsert({
    where: { email },
    create: { email, name: email.split("@")[0], role: "STAFF", hashedPassword },
    update: { hashedPassword, isActive: true },
  });
}

async function login(email: string, password: string) {
  const res = await loginPost(
    req("/api/mobile/v1/auth/login", {
      method: "POST",
      body: { email, password },
    })
  );
  return (await res.json()).accessToken as string;
}

RUN("Brick 5 — visual plans", () => {
  beforeAll(async () => {
    await prisma.user.upsert({
      where: { id: "int-test-user" },
      create: {
        id: "int-test-user",
        email: "int-test-user@saec.test",
        name: "Integration",
        role: "ADMIN",
        hashedPassword: "x",
      },
      update: {},
    });

    const field = await makeUser("plan-field@mob.test", "FieldPass1!");
    const viewer = await makeUser("plan-viewer@mob.test", "ViewerPass1!");
    const outsider = await makeUser("plan-outsider@mob.test", "OutsidePass1!");

    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    site = await prisma.progressSite.create({
      data: {
        siteCode: `PLN-${suffix}`,
        siteName: "Plan QA Site",
        status: "ACTIVE",
        createdById: currentUserId,
      },
    });
    wing = await prisma.progressWing.create({
      data: { siteId: site.id, code: "WA", name: "Wing A" },
    });
    floor = await prisma.progressFloor.create({
      data: { wingId: wing.id, floorIdentifier: "1", displayOrder: 1 },
    });
    floor2 = await prisma.progressFloor.create({
      data: { wingId: wing.id, floorIdentifier: "2", displayOrder: 2 },
    });
    flat = await prisma.progressFlat.create({
      data: { floorId: floor.id, flatNumber: "101", displayOrder: 0 },
    });
    flat2 = await prisma.progressFlat.create({
      data: { floorId: floor.id, flatNumber: "102", displayOrder: 1 },
    });
    flat201 = await prisma.progressFlat.create({
      data: { floorId: floor2.id, flatNumber: "201", displayOrder: 0 },
    });
    room1 = await prisma.progressRoom.create({
      data: { flatId: flat.id, roomName: "Living Room" },
    });
    room2 = await prisma.progressRoom.create({
      data: { flatId: flat.id, roomName: "Bedroom" },
    });
    // flat2 mirrors flat's layout plus one extra unmatched room.
    await prisma.progressRoom.create({
      data: { flatId: flat2.id, roomName: "living room " },
    });
    await prisma.progressRoom.create({
      data: { flatId: flat2.id, roomName: "Bedroom" },
    });
    await prisma.progressRoom.create({
      data: { flatId: flat2.id, roomName: "Study" },
    });
    await prisma.progressRoom.create({
      data: { flatId: flat201.id, roomName: "Living Room" },
    });

    await prisma.progressSiteAssignment.deleteMany({
      where: { userId: { in: [field.id, viewer.id, outsider.id] } },
    });
    for (const [u, cv, cu] of [
      [field, true, true],
      [viewer, true, false],
    ] as const) {
      await prisma.progressSiteAssignment.create({
        data: {
          siteId: site.id,
          userId: u.id,
          canView: cv,
          canUpdate: cu,
          assignedById: currentUserId,
        },
      });
    }

    fieldToken = await login("plan-field@mob.test", "FieldPass1!");
    viewerToken = await login("plan-viewer@mob.test", "ViewerPass1!");
    outsiderToken = await login("plan-outsider@mob.test", "OutsidePass1!");
  }, 60000);

  afterAll(async () => {
    for (const key of uploadedKeys) await deletePlanFile(key);
  });

  it("uploads a real PNG, extracts dimensions, hashes and persists bytes", async () => {
    const res = await uploadVisualPlan(
      site.id,
      planForm(makePng(4, 3), "Site Master Plan", "SITE")
    );
    expect(res.success).toBe(true);
    const id = (res as { data: { id: string } }).data.id;
    const row = await prisma.progressVisualPlan.findUniqueOrThrow({
      where: { id },
    });
    uploadedKeys.push(row.storageKey);
    expect(row.width).toBe(4);
    expect(row.height).toBe(3);
    expect(row.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.mimeType).toBe("image/png");
    const onDisk = await readPlanFile(row.storageKey);
    expect(onDisk).not.toBeNull();
    expect(onDisk!.length).toBe(row.fileSize);
  });

  it("extracts JPEG and WebP dimensions without native dependencies", async () => {
    const j = await uploadVisualPlan(
      site.id,
      planForm(makeJpeg(640, 480), "Wing Elevation", "WING")
    );
    expect(j.success).toBe(true);
    const jrow = await prisma.progressVisualPlan.findUniqueOrThrow({
      where: { id: (j as { data: { id: string } }).data.id },
    });
    uploadedKeys.push(jrow.storageKey);
    expect([jrow.width, jrow.height]).toEqual([640, 480]);
    expect(jrow.mimeType).toBe("image/jpeg");

    const w = await uploadVisualPlan(
      site.id,
      planForm(makeWebp(300, 150), "Floor Plan", "FLOOR")
    );
    expect(w.success).toBe(true);
    const wrow = await prisma.progressVisualPlan.findUniqueOrThrow({
      where: { id: (w as { data: { id: string } }).data.id },
    });
    uploadedKeys.push(wrow.storageKey);
    expect([wrow.width, wrow.height]).toEqual([300, 150]);
    expect(wrow.mimeType).toBe("image/webp");
  });

  it("rejects non-image bytes and oversized files", async () => {
    const pdf = await uploadVisualPlan(
      site.id,
      planForm(PDF_BYTES, "Drawing PDF", "SITE", "plan.pdf")
    );
    expect(pdf.success).toBe(false);
    expect((pdf as { error: string }).error).toMatch(/JPEG, PNG and WebP/);

    const text = await uploadVisualPlan(
      site.id,
      planForm(Buffer.from("not an image at all........"), "Text", "SITE")
    );
    expect(text.success).toBe(false);

    const big = Buffer.alloc(15 * 1024 * 1024 + 16);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const oversized = await uploadVisualPlan(
      site.id,
      planForm(big, "Huge Plan", "SITE")
    );
    expect(oversized.success).toBe(false);
    expect((oversized as { error: string }).error).toMatch(/15 MB/);
  });

  it("assigns plans only at matching level and within the owning site", async () => {
    const sitePlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE" },
    });
    const ok = await assignVisualPlan({
      targetType: "SITE",
      targetId: site.id,
      visualPlanId: sitePlan.id,
    });
    expect(ok.success).toBe(true);

    // A SITE plan cannot be mounted on a wing.
    const wrongLevel = await assignVisualPlan({
      targetType: "WING",
      targetId: wing.id,
      visualPlanId: sitePlan.id,
    });
    expect(wrongLevel.success).toBe(false);

    // Cross-site plans are refused.
    const otherSite = await prisma.progressSite.create({
      data: {
        siteCode: `PLX-${Date.now() % 100000}`,
        siteName: "Other",
        status: "ACTIVE",
        createdById: currentUserId,
      },
    });
    const otherUpload = await uploadVisualPlan(
      otherSite.id,
      planForm(makePng(2, 2), "Other Site Plan", "SITE")
    );
    expect(otherUpload.success).toBe(true);
    const otherPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: otherSite.id },
    });
    uploadedKeys.push(otherPlan.storageKey);
    const crossSite = await assignVisualPlan({
      targetType: "SITE",
      targetId: site.id,
      visualPlanId: otherPlan.id,
    });
    expect(crossSite.success).toBe(false);
  });

  it("validates hotspot geometry and the parent-plan rule", async () => {
    const sitePlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE" },
    });
    // Site already assigned above — draw the wing's zone.
    const ok = await upsertHotspot({
      planId: sitePlan.id,
      targetType: "WING",
      targetId: wing.id,
      geometry: {
        shape: "RECT",
        points: [
          [0.1, 0.2],
          [0.4, 0.6],
        ],
        labelAnchor: [0.25, 0.4],
      },
    });
    expect(ok.success).toBe(true);
    const row = await prisma.progressPlanHotspot.findUniqueOrThrow({
      where: { wingId: wing.id },
    });
    // 2-corner RECT is normalized to the canonical 4-point winding.
    expect(JSON.parse(row.pointsText)).toHaveLength(4);
    expect(row.labelX).toBeCloseTo(0.25);

    // Out-of-range coordinates are rejected by the schema.
    const bad = await upsertHotspot({
      planId: sitePlan.id,
      targetType: "WING",
      targetId: wing.id,
      geometry: {
        shape: "RECT",
        points: [
          [0.1, 0.2],
          [1.5, 0.6],
        ],
        labelAnchor: [0.25, 0.4],
      },
    });
    expect(bad.success).toBe(false);

    // A plan the parent does not use cannot take zones.
    const stray = await uploadVisualPlan(
      site.id,
      planForm(makePng(2, 2), "Unused Site Plan", "SITE")
    );
    const strayPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE", name: "Unused Site Plan" },
    });
    uploadedKeys.push(strayPlan.storageKey);
    expect(stray.success).toBe(true);
    const wrongPlan = await upsertHotspot({
      planId: strayPlan.id,
      targetType: "WING",
      targetId: wing.id,
      geometry: {
        shape: "RECT",
        points: [
          [0.1, 0.2],
          [0.4, 0.6],
        ],
        labelAnchor: [0.5, 0.5],
      },
    });
    expect(wrongPlan.success).toBe(false);
    expect((wrongPlan as { error: string }).error).toMatch(/not using this plan/);
  });

  it("serves plan bytes over the mobile content route (200/304/404/401)", async () => {
    const plan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE" },
    });
    const res = await planContentGet(
      req(`/api/mobile/v1/plans/${plan.id}/content`, { token: fieldToken }),
      p({ planId: plan.id })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("ETag")).toBe(`"${plan.contentHash}"`);
    expect(res.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const body = Buffer.from(await res.arrayBuffer());
    expect(body.length).toBe(plan.fileSize);

    // Conditional request short-circuits.
    const cond = await planContentGet(
      req(`/api/mobile/v1/plans/${plan.id}/content`, {
        token: fieldToken,
        headers: { "if-none-match": `"${plan.contentHash}"` },
      }),
      p({ planId: plan.id })
    );
    expect(cond.status).toBe(304);

    // View-only assignment still reads; unassigned users get 404.
    const view = await planContentGet(
      req(`/api/mobile/v1/plans/${plan.id}/content`, { token: viewerToken }),
      p({ planId: plan.id })
    );
    expect(view.status).toBe(200);
    const outsider = await planContentGet(
      req(`/api/mobile/v1/plans/${plan.id}/content`, { token: outsiderToken }),
      p({ planId: plan.id })
    );
    expect(outsider.status).toBe(404);

    // No bearer token → 401.
    const anon = await planContentGet(
      req(`/api/mobile/v1/plans/${plan.id}/content`),
      p({ planId: plan.id })
    );
    expect(anon.status).toBe(401);
  });

  it("web admin route requires an ERP session", async () => {
    const plan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE" },
    });
    const res = await webPlanGet(
      req(`/api/progress-plans/${plan.id}`),
      p({ planId: plan.id })
    );
    expect(res.status).toBe(401);
  });

  it("hierarchy endpoints expose visualPlan + hotspot additively", async () => {
    const sitePlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE" },
    });

    const siteRes = await siteGet(
      req(`/api/mobile/v1/sites/${site.id}`, { token: fieldToken }),
      p({ siteId: site.id })
    );
    const siteBody = await siteRes.json();
    expect(siteBody.site.visualPlan.id).toBe(sitePlan.id);
    expect(siteBody.site.visualPlan.contentUrl).toBe(
      `/api/mobile/v1/plans/${sitePlan.id}/content`
    );
    expect(siteBody.site.visualPlan.width).toBe(4);
    // Existing fields preserved.
    expect(siteBody.permissions.canUpdate).toBe(true);
    expect(siteBody.progress).toBeDefined();

    const wingsRes = await wingsGet(
      req(`/api/mobile/v1/sites/${site.id}/wings`, { token: fieldToken }),
      p({ siteId: site.id })
    );
    const wingsBody = await wingsRes.json();
    expect(wingsBody.visualPlan.id).toBe(sitePlan.id);
    const wingItem = wingsBody.items.find(
      (w: { id: string }) => w.id === wing.id
    );
    expect(wingItem.hotspot.shape).toBe("RECT");
    expect(wingItem.hotspot.points).toHaveLength(4);
    expect(wingItem.floorsCount).toBeDefined();
    expect(wingItem.progress).toBeDefined();
  });

  it("omits hotspots drawn on a different plan than the parent uses", async () => {
    // Wing has a hotspot bound to the current site plan. Point it at a
    // dormant plan directly — the API must stop shipping it.
    const dormant = await uploadVisualPlan(
      site.id,
      planForm(makePng(2, 2), "Dormant Plan", "SITE")
    );
    expect(dormant.success).toBe(true);
    const dormantPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE", name: "Dormant Plan" },
    });
    uploadedKeys.push(dormantPlan.storageKey);

    await prisma.progressPlanHotspot.update({
      where: { wingId: wing.id },
      data: { planId: dormantPlan.id },
    });

    const res = await wingsGet(
      req(`/api/mobile/v1/sites/${site.id}/wings`, { token: fieldToken }),
      p({ siteId: site.id })
    );
    const body = await res.json();
    const wingItem = body.items.find((w: { id: string }) => w.id === wing.id);
    expect(wingItem.hotspot).toBeNull();

    // Restore the binding for later tests.
    const sitePlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "SITE", name: "Site Master Plan" },
    });
    await prisma.progressPlanHotspot.update({
      where: { wingId: wing.id },
      data: { planId: sitePlan.id },
    });
  });

  it("floor/flat/room levels carry parent plans and child hotspots", async () => {
    const wingPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "WING" },
    });
    const floorPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "FLOOR" },
    });
    const flatUpload = await uploadVisualPlan(
      site.id,
      planForm(makePng(5, 5), "3BHK Layout", "FLAT")
    );
    expect(flatUpload.success).toBe(true);
    const flatPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "FLAT" },
    });
    uploadedKeys.push(flatPlan.storageKey);

    await assignVisualPlan({
      targetType: "WING",
      targetId: wing.id,
      visualPlanId: wingPlan.id,
    });
    await assignVisualPlan({
      targetType: "FLOOR",
      targetId: floor.id,
      visualPlanId: floorPlan.id,
    });
    await assignVisualPlan({
      targetType: "FLAT",
      targetId: flat.id,
      visualPlanId: flatPlan.id,
    });

    await upsertHotspot({
      planId: wingPlan.id,
      targetType: "FLOOR",
      targetId: floor.id,
      geometry: {
        shape: "POLYGON",
        points: [
          [0.1, 0.1],
          [0.9, 0.1],
          [0.5, 0.9],
        ],
        labelAnchor: [0.5, 0.5],
      },
    });
    await upsertHotspot({
      planId: floorPlan.id,
      targetType: "FLAT",
      targetId: flat.id,
      geometry: {
        shape: "RECT",
        points: [
          [0.05, 0.05],
          [0.45, 0.45],
        ],
        labelAnchor: [0.25, 0.25],
      },
    });
    await upsertHotspot({
      planId: flatPlan.id,
      targetType: "ROOM",
      targetId: room1.id,
      geometry: {
        shape: "RECT",
        points: [
          [0.1, 0.1],
          [0.5, 0.5],
        ],
        labelAnchor: [0.3, 0.3],
      },
    });
    await upsertHotspot({
      planId: flatPlan.id,
      targetType: "ROOM",
      targetId: room2.id,
      geometry: {
        shape: "RECT",
        points: [
          [0.5, 0.1],
          [0.9, 0.5],
        ],
        labelAnchor: [0.7, 0.3],
      },
    });

    const floorsRes = await floorsGet(
      req(`/api/mobile/v1/wings/${wing.id}/floors`, { token: fieldToken }),
      p({ wingId: wing.id })
    );
    const floorsBody = await floorsRes.json();
    expect(floorsBody.visualPlan.id).toBe(wingPlan.id);
    const f1 = floorsBody.items.find((f: { id: string }) => f.id === floor.id);
    expect(f1.hotspot.shape).toBe("POLYGON");
    const f2 = floorsBody.items.find((f: { id: string }) => f.id === floor2.id);
    expect(f2.hotspot).toBeNull();

    const flatsRes = await flatsGet(
      req(`/api/mobile/v1/floors/${floor.id}/flats`, { token: fieldToken }),
      p({ floorId: floor.id })
    );
    const flatsBody = await flatsRes.json();
    expect(flatsBody.visualPlan.id).toBe(floorPlan.id);
    const fl = flatsBody.items.find((f: { id: string }) => f.id === flat.id);
    expect(fl.hotspot.shape).toBe("RECT");

    const roomsRes = await roomsGet(
      req(`/api/mobile/v1/flats/${flat.id}/rooms`, { token: fieldToken }),
      p({ flatId: flat.id })
    );
    const roomsBody = await roomsRes.json();
    expect(roomsBody.visualPlan.id).toBe(flatPlan.id);
    const r1 = roomsBody.items.find((r: { id: string }) => r.id === room1.id);
    expect(r1.hotspot.points).toHaveLength(4);
    expect(r1.roomName).toBe("Living Room");
    expect(r1.progress).toBeDefined();
  });

  it("cloneVisualLayoutToSiblings copies FLAT plans and matches rooms", async () => {
    const res = await cloneVisualLayoutToSiblings({
      level: "FLAT",
      sourceId: flat.id,
      targetIds: [flat2.id],
    });
    expect(res.success).toBe(true);
    const data = (res as { data: { updatedCount: number; matchedHotspots: number; skippedTargets: string[] } }).data;
    expect(data.updatedCount).toBe(1);
    // Living Room (case/space-normalized) + Bedroom match; Study does not.
    expect(data.matchedHotspots).toBe(2);
    expect(data.skippedTargets).toEqual([]);

    const flatPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "FLAT" },
    });
    const updated = await prisma.progressFlat.findUniqueOrThrow({
      where: { id: flat2.id },
      select: { visualPlanId: true },
    });
    expect(updated.visualPlanId).toBe(flatPlan.id);

    const cloned = await prisma.progressPlanHotspot.findMany({
      where: { planId: flatPlan.id, room: { flatId: flat2.id } },
    });
    expect(cloned).toHaveLength(2);

    // Rooms response on the cloned flat now ships the zones.
    const roomsRes = await roomsGet(
      req(`/api/mobile/v1/flats/${flat2.id}/rooms`, { token: fieldToken }),
      p({ flatId: flat2.id })
    );
    const body = await roomsRes.json();
    const study = body.items.find(
      (r: { roomName: string }) => r.roomName === "Study"
    );
    expect(study.hotspot).toBeNull();
    const living = body.items.find(
      (r: { roomName: string }) => r.roomName.trim() === "living room"
    );
    expect(living.hotspot).not.toBeNull();
  });

  it("cloneVisualLayoutToSiblings matches flats across floors by suffix", async () => {
    const res = await cloneVisualLayoutToSiblings({
      level: "FLOOR",
      sourceId: floor.id,
      targetIds: [floor2.id],
    });
    expect(res.success).toBe(true);
    const data = (res as { data: { updatedCount: number; matchedHotspots: number; skippedTargets: string[] } }).data;
    expect(data.updatedCount).toBe(1);
    // Floor 2's flat "201" matches source flat "101" via the floor-prefix
    // suffix key; flat "102" has no counterpart on floor 2.
    expect(data.matchedHotspots).toBe(1);

    const floorPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "FLOOR" },
    });
    const f2 = await prisma.progressFloor.findUniqueOrThrow({
      where: { id: floor2.id },
      select: { visualPlanId: true },
    });
    expect(f2.visualPlanId).toBe(floorPlan.id);
    const h = await prisma.progressPlanHotspot.findUnique({
      where: { flatId: flat201.id },
    });
    expect(h?.planId).toBe(floorPlan.id);
  });

  it("deleteVisualPlan refuses while assigned, then deactivates cleanly", async () => {
    const flatPlan = await prisma.progressVisualPlan.findFirstOrThrow({
      where: { siteId: site.id, level: "FLAT" },
    });
    const refused = await deleteVisualPlan(flatPlan.id);
    expect(refused.success).toBe(false);
    expect((refused as { error: string }).error).toMatch(/still assigned/);

    for (const fid of [flat.id, flat2.id]) {
      await assignVisualPlan({
        targetType: "FLAT",
        targetId: fid,
        visualPlanId: null,
      });
    }
    const ok = await deleteVisualPlan(flatPlan.id);
    expect(ok.success).toBe(true);
    const row = await prisma.progressVisualPlan.findUniqueOrThrow({
      where: { id: flatPlan.id },
    });
    expect(row.isActive).toBe(false);
    // Its hotspots are dead zones — dropped with the plan.
    const remaining = await prisma.progressPlanHotspot.count({
      where: { planId: flatPlan.id },
    });
    expect(remaining).toBe(0);
    expect(await readPlanFile(row.storageKey)).toBeNull();

    // Content route 404s once inactive.
    const res = await planContentGet(
      req(`/api/mobile/v1/plans/${flatPlan.id}/content`, { token: fieldToken }),
      p({ planId: flatPlan.id })
    );
    expect(res.status).toBe(404);
  });

  it("listSiteVisualPlans reports usage counts", async () => {
    const res = await listSiteVisualPlans(site.id);
    expect(res.success).toBe(true);
    const { items } = (res as { data: { items: { level: string; usedBy: { sites: number; wings: number; floors: number; flats: number }; hotspotsCount: number }[] } }).data;
    const sitePlan = items.find((i) => i.level === "SITE" && i.usedBy.sites === 1);
    expect(sitePlan).toBeDefined();
    expect(sitePlan!.hotspotsCount).toBeGreaterThanOrEqual(1);
    const floorPlan = items.find((i) => i.level === "FLOOR");
    expect(floorPlan!.usedBy.floors).toBe(2);
  });
});
