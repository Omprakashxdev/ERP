// Progress App — Visual Plans E2E QA: uploads → mapper hotspots →
// clone → mobile API (zones/ETag/rollups) → stale-zone guard →
// safe-delete → cleanup. Runs against the disposable
// saec_erp_progress_dev DB on localhost:3100.
const { chromium } = require("@playwright/test");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3100";
const API = `${BASE}/api/mobile/v1`;
const PHOTO_DIR =
  process.env.PROGRESS_PHOTO_DIR ||
  path.join(__dirname, "..", "private_uploads", "progress-photos");
const TMP = path.join(__dirname, "..", "qa-plan-uploads");
fs.mkdirSync(TMP, { recursive: true });

const prisma = new PrismaClient();
const RUN = `V${(Date.now() % 100000).toString(36).toUpperCase()}`;

const results = [];
const ok = (name, pass, note = "") =>
  results.push(`${pass ? "PASS" : "FAIL"} ${name}${note ? " — " + note : ""}`);

/* ── real image buffers with known dimensions ── */
function makePng(w, h) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(w, 8);
  ihdr.writeUInt32BE(h, 12);
  ihdr[16] = 8; ihdr[17] = 2;
  const idat = Buffer.alloc(12); idat.write("IDAT", 4);
  const iend = Buffer.alloc(12); iend.write("IEND", 4);
  return Buffer.concat([sig, ihdr, idat, iend]);
}
function makeJpeg(w, h) {
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0;
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  sof[9] = 3;
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof]);
}
function makeWebp(w, h) {
  const vp8x = Buffer.alloc(18);
  vp8x.write("VP8X", 0, "ascii");
  vp8x.writeUInt32LE(10, 4);
  vp8x.writeUIntLE(w - 1, 12, 3);
  vp8x.writeUIntLE(h - 1, 15, 3);
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(vp8x.length + 4, 4);
  riff.write("WEBP", 8, "ascii");
  return Buffer.concat([riff, vp8x]);
}

async function api(method, pathName, { token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${API}${pathName}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("json")) data = await res.json();
  else data = Buffer.from(await res.arrayBuffer());
  return { status: res.status, body: data, headers: res.headers };
}

async function loginPage(page, email, password) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#email", { timeout: 30000 });
      await page.waitForTimeout(3000);
      await page.fill("#email", email);
      await page.fill("#password", password);
      await page.click('button[type="submit"]');
      await page.waitForTimeout(5000);
      await page.goto(BASE + "/dashboard", { waitUntil: "domcontentloaded" });
      const landed = await page
        .waitForURL(/dashboard/, { timeout: 15000 })
        .then(() => !page.url().includes("/login"))
        .catch(() => false);
      if (landed) return;
      console.log(`loginPage attempt ${attempt + 1}: still on ${page.url()}`);
    } catch (e) {
      console.log(`loginPage attempt ${attempt + 1} failed: ${String(e).split("\n")[0]}`);
      await page.waitForTimeout(4000); // dev-server compile stall — retry
    }
  }
  throw new Error("loginPage: could not reach /dashboard after retries");
}

// Server-side checkRateLimit = 10 calls/min per user — shared across server
// actions AND rate-limited page data fetches (listSiteVisualPlans,
// getVisualMapperData run on every page render + router.refresh). When the
// bucket is exhausted pages silently render without the mapper card, so we
// mirror the sliding window here and pace every server-touching step.
const hitLog = [];
async function pace(page, cost = 1) {
  for (;;) {
    const cutoff = Date.now() - 61000;
    while (hitLog.length && hitLog[0] < cutoff) hitLog.shift();
    if (hitLog.length + cost <= 9) break;
    await page.waitForTimeout(3000);
  }
  const t = Date.now();
  for (let i = 0; i < cost; i++) hitLog.push(t);
}

async function gotoRetry(page, url) {
  for (let i = 0; i < 5; i++) {
    await pace(page, 2); // each page render invokes ~2 rate-limited data fns
    try {
      return await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    } catch (e) {
      if (i === 4) throw e;
      await page.waitForTimeout(4000); // dev-server compile stall — retry
    }
  }
}

(async () => {
  // ── 1. Seed: QA site + hierarchy + checklists + users ──
  const admin = await prisma.user.findUnique({
    where: { email: "admin@saec.com" },
    select: { id: true },
  });
  if (!admin) throw new Error("admin@saec.com missing — seed the DB first");

  const userA = await prisma.user.upsert({
    where: { email: "qa-vp-a@saec.com" },
    create: {
      email: "qa-vp-a@saec.com", name: "QA VP User A", role: "STAFF",
      hashedPassword: await bcrypt.hash("VpPass1!", 10),
    },
    update: { hashedPassword: await bcrypt.hash("VpPass1!", 10), isActive: true },
  });
  const userB = await prisma.user.upsert({
    where: { email: "qa-vp-b@saec.com" },
    create: {
      email: "qa-vp-b@saec.com", name: "QA VP User B", role: "STAFF",
      hashedPassword: await bcrypt.hash("VpPass1!", 10),
    },
    update: { hashedPassword: await bcrypt.hash("VpPass1!", 10), isActive: true },
  });

  const site = await prisma.progressSite.create({
    data: {
      siteCode: `VP-${RUN}`, siteName: `Visual QA ${RUN}`,
      status: "ACTIVE", createdById: admin.id,
    },
  });
  const wingA = await prisma.progressWing.create({
    data: { siteId: site.id, code: "WA", name: "Wing A" },
  });
  const wingB = await prisma.progressWing.create({
    data: { siteId: site.id, code: "WB", name: "Wing B" },
  });
  const floor1 = await prisma.progressFloor.create({
    data: { wingId: wingB.id, floorIdentifier: "1" },
  });
  const floor2 = await prisma.progressFloor.create({
    data: { wingId: wingB.id, floorIdentifier: "2" },
  });
  const flatNums = { [floor1.id]: ["101", "102"], [floor2.id]: ["201", "202"] };
  const flats = {};
  const rooms = {};
  const tpl = await prisma.progressActivityTemplate.create({
    data: {
      name: `${RUN} VP Template`, createdById: admin.id,
      items: {
        create: ["Wiring", "Plaster", "Paint"].map((n, i) => ({
          activityName: n, displayOrder: i,
        })),
      },
    },
  });
  for (const [floorId, nums] of Object.entries(flatNums)) {
    for (const num of nums) {
      const flat = await prisma.progressFlat.create({
        data: { floorId, flatNumber: num },
      });
      flats[num] = flat;
      rooms[num] = [];
      for (const name of ["Living Room", "Kitchen", "Master Bedroom"]) {
        const room = await prisma.progressRoom.create({
          data: { flatId: flat.id, roomName: name },
        });
        await prisma.progressRoomChecklist.create({
          data: {
            roomId: room.id, templateId: tpl.id,
            templateVersion: tpl.version, assignedById: admin.id,
            activities: {
              create: ["Wiring", "Plaster", "Paint"].map((n, i) => ({
                activityNameSnapshot: n, displayOrder: i,
              })),
            },
          },
        });
        rooms[num].push(room);
      }
    }
  }
  await prisma.progressSiteAssignment.create({
    data: {
      siteId: site.id, userId: userA.id,
      canView: true, canUpdate: true, assignedById: admin.id,
    },
  });
  ok("visual-plan QA fixtures seeded (2 wings / 2 floors / 4 flats / 12 rooms)", true);

  // ── 2. Upload 4 real drawings via the ERP admin UI ──
  const uploads = [
    { name: `VP Site Plan ${RUN}`, level: "SITE", label: "Site Master Plan (for mapping Wings)", buf: makePng(800, 600), file: "site.png", w: 800, h: 600 },
    { name: `VP Wing Elev ${RUN}`, level: "WING", label: "Wing / Block Elevation (for mapping Floors)", buf: makeJpeg(640, 480), file: "wing.jpg", w: 640, h: 480 },
    { name: `VP Floor Plan ${RUN}`, level: "FLOOR", label: "Floor Plan (for mapping Flats)", buf: makeWebp(500, 400), file: "floor.webp", w: 500, h: 400 },
    { name: `VP Flat Layout ${RUN}`, level: "FLAT", label: "Flat Layout (for mapping Rooms)", buf: makePng(400, 300), file: "flat.png", w: 400, h: 300 },
    { name: `VP Flat Layout B ${RUN}`, level: "FLAT", label: "Flat Layout (for mapping Rooms)", buf: makePng(420, 320), file: "flatB.png", w: 420, h: 320 },
  ];
  for (const u of uploads) fs.writeFileSync(path.join(TMP, u.file), u.buf);

  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 160));
  });

  await loginPage(page, "admin@saec.com", "ProgressDev123!");
  await gotoRetry(page, `${BASE}/dashboard/progress-app/sites/${site.id}`);
  await page.waitForSelector("#visual-plans", { timeout: 20000 });

  // checkRateLimit = 10 server-actions/min per user — pace uploads and
  // retry once after the window slides when limited.
  for (const u of uploads) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const form = page.locator("#visual-plans form");
      await form.locator("#vp-name").fill(u.name);
      await form.locator('[data-slot="select-trigger"]').click();
      await page.locator('[data-slot="select-item"]', { hasText: u.label }).first().click();
      await form.locator('input[type="file"]').setInputFiles(path.join(TMP, u.file));
      await page.waitForTimeout(800); // let React commit file state
      await pace(page, 3);
      await form.getByRole("button", { name: /upload drawing/i }).click();
      try {
        await page.waitForSelector(`text=${u.name}`, { timeout: 25000 });
        break;
      } catch {
        const errText = await form.locator("p.text-red-700").first().textContent().catch(() => null);
        if (/rate limit/i.test(errText ?? "") && attempt < 3) {
          console.log(`  rate-limited on "${u.name}" — waiting 62s (attempt ${attempt + 1})`);
          await page.waitForTimeout(62000);
          continue;
        }
        throw new Error(`upload "${u.name}" failed — form error: ${errText ?? "(none captured)"}`);
      }
    }
    await page.waitForTimeout(5500); // stay under 10 actions/min
  }
  const dbPlans = await prisma.progressVisualPlan.findMany({
    where: { siteId: site.id },
  });
  ok("4+1 drawings uploaded via UI → rows created", dbPlans.length === 5, `${dbPlans.length}`);
  const dimsOk = uploads.every((u) =>
    dbPlans.some((p) => p.name === u.name && p.width === u.w && p.height === u.h && /^[0-9a-f]{64}$/.test(p.contentHash))
  );
  ok("plan rows carry correct width/height/contentHash", dimsOk);
  const onDisk = dbPlans.every((p) => fs.existsSync(path.join(PHOTO_DIR, p.storageKey)));
  ok("plan files on disk under PROGRESS_PHOTO_DIR", onDisk);
  ok("photo dir is outside .next/standalone", !PHOTO_DIR.includes(".next"));

  const sitePlan = dbPlans.find((p) => p.name === `VP Site Plan ${RUN}`);
  const wingPlan = dbPlans.find((p) => p.name === `VP Wing Elev ${RUN}`);
  const floorPlan = dbPlans.find((p) => p.name === `VP Floor Plan ${RUN}`);
  const flatPlan = dbPlans.find((p) => p.name === `VP Flat Layout ${RUN}`);
  const flatPlanB = dbPlans.find((p) => p.name === `VP Flat Layout B ${RUN}`);

  /* Mapper helpers — all mapper saves hit checkRateLimit (10/min per
     user). On a missed "Saved" banner, check for the rate-limit toast,
     wait out the 60s window, and retry the gesture once. */
  async function rateLimited() {
    return (
      (await page
        .locator("[data-sonner-toast], [data-sonner-toaster] li", { hasText: /rate limit/i })
        .count()) > 0
    );
  }
  async function withLimitRetry(fn, { alwaysRetry = false } = {}) {
    try {
      return await fn();
    } catch (e) {
      if ((await rateLimited()) || /rate-limited/.test(String(e))) {
        console.log("  rate-limited — waiting 62s then retrying");
        await page.waitForTimeout(62000);
        return await fn();
      }
      if (alwaysRetry) {
        // transient remount after router.refresh — draw gestures can land mid-render
        const toasts = await page.locator("[data-sonner-toast]").allTextContents().catch(() => []);
        console.log(`  retrying after transient failure: ${String(e).split("\n")[0].slice(0, 90)} | toasts: ${JSON.stringify(toasts).slice(0, 200)}`);
        await page.screenshot({ path: path.join(__dirname, "..", "qa-shots", `draw-fail-${Date.now() % 100000}.png`) }).catch(() => {});
        await page.waitForTimeout(4000);
        return await fn();
      }
      throw e;
    }
  }
  async function applyPlan(planName, planId, applyCheck) {
    await withLimitRetry(async () => {
      const trigger = page.locator("#visual-plan [data-slot='select-trigger']");
      for (let t = 0; t < 4; t++) {
        await trigger.click();
        const open = await page
          .waitForFunction(
            () => document.querySelector("#visual-plan [data-slot='select-trigger']")?.getAttribute("aria-expanded") === "true",
            undefined,
            { timeout: 3000 }
          )
          .then(() => true)
          .catch(() => false);
        if (open) break;
      }
      const item = page.locator("[data-slot='select-item']", { hasText: planName });
      console.log(`  applyPlan: matching items=${await item.count()}`);
      await item.first().click();
      // trigger displays the selected plan id — confirm our plan was picked
      await page.waitForFunction(
        (id) => document.querySelector("#visual-plan [data-slot='select-trigger']")?.textContent?.includes(id),
        planId,
        { timeout: 10000 }
      );
      // If this exact plan is already applied, planChoice === plan.id → Apply
      // stays disabled forever → treat as applied (idempotent retry).
      const applyBtn = page.getByRole("button", { name: /apply drawing/i });
      await page.waitForTimeout(800);
      const enabled = await applyBtn.isEnabled();
      console.log(`  applyPlan: apply enabled=${enabled} trigger=${JSON.stringify(await trigger.textContent())}`);
      if (!enabled) {
        if ((await page.getByRole("button", { name: /remove drawing/i }).count()) > 0) return;
        throw new Error("Apply Drawing stayed disabled with no plan assigned");
      }
      await pace(page, 3);
      await applyBtn.click();
      await page.waitForTimeout(2500);
      if (await rateLimited()) throw new Error("apply rate-limited"); // toast lives ~4s — check early
      // verify via DB — DOM refresh is flaky under dev recompile
      for (let i = 0; i < 30; i++) {
        const applied = await applyCheck();
        if (applied) return;
        await page.waitForTimeout(2000);
      }
      throw new Error("apply never persisted");
    });
  }
  async function waitForMapper() {
    for (let i = 0; i < 3; i++) {
      try { await page.waitForSelector("#visual-plan", { timeout: 25000 }); return; }
      catch { await gotoRetry(page, page.url()); }
    }
    await page.waitForSelector("#visual-plan", { timeout: 30000 });
  }
  async function selectChild(label) {
    const row = page.locator("#visual-plan button", { hasText: label }).first();
    // dev-mode router.refresh() can briefly serve a stale RSC render —
    // if the row isn't in the DOM within a few seconds, do a hard reload once
    for (let i = 0; i < 10; i++) {
      if (await row.count().catch(() => 0)) { await row.click(); await page.waitForTimeout(300); return; }
      await page.waitForTimeout(1500);
      if (i === 3 || i === 7) await gotoRetry(page, page.url());
    }
    try {
      await row.click();
    } catch (e) {
      const dump = await page.evaluate(() => {
        const c = document.querySelector("#visual-plan");
        return { url: location.href, card: c ? c.innerText.slice(0, 800) : "NO CARD" };
      }).catch((err) => ({ err: String(err) }));
      console.log("  selectChild dump:", JSON.stringify(dump));
      await page.screenshot({ path: path.join(__dirname, "..", "qa-shots", `sel-${Date.now() % 100000}.png`) }).catch(() => {});
      throw e;
    }
    await page.waitForTimeout(300);
  }
  async function canvasBox() {
    const img = page.locator("#visual-plan img").first();
    try {
      await img.waitFor({ state: "attached", timeout: 20000 });
    } catch {
      await gotoRetry(page, page.url()); // stale render — hard reload
      await img.waitFor({ state: "attached", timeout: 30000 });
    }
    await img.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const b = await img.boundingBox();
    console.log("  canvasBox:", JSON.stringify(b));
    return b;
  }
  async function drawRect(label, x1, y1, x2, y2, hotspotCheck) {
    await withLimitRetry(async () => {
      const b = await canvasBox().catch(async (e) => {
        await page.screenshot({ path: path.join(__dirname, "..", "qa-shots", `noimg-${Date.now() % 100000}.png`) }).catch(() => {});
        throw e;
      });
      await page.evaluate(() => {
        window.__evts = [];
        const wrap = document.querySelector("#visual-plan div.select-none");
        if (wrap) for (const t of ["pointerdown", "pointerup"])
          wrap.addEventListener(t, (e) => window.__evts.push([t, Math.round(e.clientX), Math.round(e.clientY), e.target.tagName]));
      });
      await pace(page, 3);
      await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * x2, b.y + b.height * y2, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(2500);
      if (await rateLimited()) throw new Error("save rate-limited");
      // DOM badge/refresh is flaky in dev — poll the DB for the hotspot row
      for (let i = 0; i < 15; i++) {
        if (await hotspotCheck()) return;
        await page.waitForTimeout(1500);
      }
      throw new Error(`hotspot for ${label} never persisted`);
    }, { alwaysRetry: true });
  }
  async function drawPoly(label, pts, hotspotCheck) {
    await withLimitRetry(async () => {
      await page.getByRole("button", { name: /custom shape/i }).click();
      const b = await canvasBox();
      await pace(page, 3);
      for (const [x, y] of pts) {
        await page.mouse.click(b.x + b.width * x, b.y + b.height * y);
        await page.waitForTimeout(200);
      }
      await page.getByRole("button", { name: /finish shape/i }).click();
      await page.waitForTimeout(2500);
      if (await rateLimited()) throw new Error("save rate-limited");
      for (let i = 0; i < 15; i++) {
        if (await hotspotCheck()) return;
        await page.waitForTimeout(1500);
      }
      throw new Error(`hotspot for ${label} never persisted`);
    }, { alwaysRetry: true });
  }

  // ── 3a. Site plan → wing hotspots (RECT + POLYGON) ──
  await applyPlan(sitePlan.name, sitePlan.id, async () => (await prisma.progressSite.findUnique({ where: { id: site.id } })).visualPlanId === sitePlan.id);
  ok("site plan assigned via mapper",
    (await prisma.progressSite.findUnique({ where: { id: site.id } })).visualPlanId === sitePlan.id);
  await selectChild("Wing A");
  await drawRect("Wing A", 0.1, 0.1, 0.4, 0.6, () => prisma.progressPlanHotspot.findFirst({ where: { planId: sitePlan.id, wingId: wingA.id } }));
  await selectChild("Wing B");
  await drawPoly("Wing B", [[0.55, 0.15], [0.9, 0.15], [0.9, 0.7], [0.55, 0.7]], () => prisma.progressPlanHotspot.findFirst({ where: { planId: sitePlan.id, wingId: wingB.id } }));
  let hotspots = await prisma.progressPlanHotspot.findMany({
    where: { planId: sitePlan.id },
  });
  ok("RECT + POLYGON wing hotspots saved via drag/clicks",
    hotspots.length === 2 &&
      hotspots.some((h) => h.shape === "RECT" && h.wingId === wingA.id) &&
      hotspots.some((h) => h.shape === "POLYGON" && h.wingId === wingB.id));

  // ── 3b. Wing B elevation → floor hotspots ──
  await gotoRetry(page, `${BASE}/dashboard/progress-app/wings/${wingB.id}`);
  await waitForMapper();
  await applyPlan(wingPlan.name, wingPlan.id, async () => (await prisma.progressWing.findUnique({ where: { id: wingB.id } })).visualPlanId === wingPlan.id);
  await selectChild("Floor 1");
  await drawRect("Floor 1", 0.1, 0.1, 0.45, 0.8, () => prisma.progressPlanHotspot.findFirst({ where: { planId: wingPlan.id, floorId: floor1.id } }));
  await selectChild("Floor 2");
  await drawRect("Floor 2", 0.55, 0.1, 0.9, 0.8, () => prisma.progressPlanHotspot.findFirst({ where: { planId: wingPlan.id, floorId: floor2.id } }));
  ok("wing plan + floor hotspots saved",
    (await prisma.progressWing.findUnique({ where: { id: wingB.id } })).visualPlanId === wingPlan.id &&
    (await prisma.progressPlanHotspot.count({ where: { planId: wingPlan.id } })) === 2);

  // ── 3c. Floor 1 plan → flat hotspots → clone to Floor 2 ──
  await gotoRetry(page, `${BASE}/dashboard/progress-app/floors/${floor1.id}`);
  await waitForMapper();
  await applyPlan(floorPlan.name, floorPlan.id, async () => (await prisma.progressFloor.findUnique({ where: { id: floor1.id } })).visualPlanId === floorPlan.id);
  await selectChild("Flat 101");
  await drawRect("Flat 101", 0.05, 0.05, 0.45, 0.9, () => prisma.progressPlanHotspot.findFirst({ where: { planId: floorPlan.id, flatId: flats["101"].id } }));
  await selectChild("Flat 102");
  await drawRect("Flat 102", 0.55, 0.05, 0.95, 0.9, () => prisma.progressPlanHotspot.findFirst({ where: { planId: floorPlan.id, flatId: flats["102"].id } }));
  const cloneBtn = page.getByRole("button", { name: /copy layout & flat boxes/i });
  for (let i = 0; i < 8 && !(await cloneBtn.count()); i++) {
    await page.waitForTimeout(2500);
    if (i === 3) await gotoRetry(page, page.url());
  }
  await cloneBtn.waitFor({ state: "visible", timeout: 15000 });
  await cloneBtn.click();
  const dlg = page.locator('[role="dialog"]');
  await dlg.waitFor({ state: "visible", timeout: 10000 });
  await withLimitRetry(async () => {
    await dlg.locator("label", { hasText: /select all floors in this wing/i }).locator("input").check();
    await pace(page, 3);
    await dlg.getByRole("button", { name: /copy to/i }).click();
    await page.waitForTimeout(1500);
    if (await rateLimited()) throw new Error("rate-limited");
    await page.waitForSelector("text=/Copied layout/i", { timeout: 15000 });
  });
  const f2 = await prisma.progressFloor.findUnique({ where: { id: floor2.id } });
  const f2Hotspots = await prisma.progressPlanHotspot.count({
    where: { plan: { id: floorPlan.id }, flatId: { in: [flats["201"].id, flats["202"].id] } },
  });
  ok("floor clone → Floor 2 got plan + flat hotspots",
    f2.visualPlanId === floorPlan.id && f2Hotspots === 2, `hotspots=${f2Hotspots}`);

  // ── 3d. Flat 101 layout → room hotspots → clone to Flat 201 ──
  await gotoRetry(page, `${BASE}/dashboard/progress-app/flats/${flats["101"].id}`);
  await waitForMapper();
  await applyPlan(flatPlan.name, flatPlan.id, async () => (await prisma.progressFlat.findUnique({ where: { id: flats["101"].id } })).visualPlanId === flatPlan.id);
  await selectChild("Living Room");
  await drawRect("Living Room", 0.05, 0.05, 0.55, 0.6, () => prisma.progressPlanHotspot.findFirst({ where: { planId: flatPlan.id, roomId: rooms["101"][0].id } }));
  await selectChild("Kitchen");
  await drawRect("Kitchen", 0.6, 0.05, 0.95, 0.45, () => prisma.progressPlanHotspot.findFirst({ where: { planId: flatPlan.id, roomId: rooms["101"][1].id } }));
  const cloneFlatBtn = page.getByRole("button", { name: /copy layout & room boxes/i });
  for (let i = 0; i < 8 && !(await cloneFlatBtn.count()); i++) {
    await page.waitForTimeout(2500);
    if (i === 3) await gotoRetry(page, page.url());
  }
  await cloneFlatBtn.waitFor({ state: "visible", timeout: 15000 });
  await cloneFlatBtn.click();
  const dlg2 = page.locator('[role="dialog"]');
  await dlg2.waitFor({ state: "visible", timeout: 10000 });
  await withLimitRetry(async () => {
    await dlg2.locator("label", { hasText: /all \*01 flats/i }).locator("input").check();
    await pace(page, 3);
    await dlg2.getByRole("button", { name: /copy to/i }).click();
    await page.waitForTimeout(1500);
    if (await rateLimited()) throw new Error("rate-limited");
    await page.waitForSelector("text=/Copied layout/i", { timeout: 15000 });
  });
  const flat201 = await prisma.progressFlat.findUnique({ where: { id: flats["201"].id } });
  const r201 = await prisma.progressPlanHotspot.findMany({
    where: { planId: flatPlan.id, roomId: { in: rooms["201"].map((r) => r.id) } },
  });
  ok("flat clone → Flat 201 rooms received matching hotspots",
    flat201.visualPlanId === flatPlan.id && r201.length === 2, `hotspots=${r201.length}`);

  // ── 4. Mobile API as assigned User A ──
  const loginA = await api("POST", "/auth/login", {
    body: { email: "qa-vp-a@saec.com", password: "VpPass1!" },
  });
  ok("User A login", loginA.status === 200 && !!loginA.body.accessToken);
  const tokenA = loginA.body.accessToken;

  const mSite = await api("GET", `/sites/${site.id}`, { token: tokenA });
  ok("mobile /sites/:id ships visualPlan",
    mSite.status === 200 && mSite.body.site?.visualPlan?.id === sitePlan.id);

  const mWings = await api("GET", `/sites/${site.id}/wings`, { token: tokenA });
  const wingItems = mWings.body.items ?? [];
  ok("/sites/:id/wings → top-level visualPlan + per-wing hotspots",
    mWings.status === 200 &&
      mWings.body.visualPlan?.id === sitePlan.id &&
      wingItems.find((w) => w.id === wingA.id)?.hotspot?.shape === "RECT" &&
      wingItems.find((w) => w.id === wingB.id)?.hotspot?.shape === "POLYGON");

  const mFloors = await api("GET", `/wings/${wingB.id}/floors`, { token: tokenA });
  ok("/wings/:id/floors → visualPlan + floor hotspots",
    mFloors.status === 200 &&
      mFloors.body.visualPlan?.id === wingPlan.id &&
      (mFloors.body.items ?? []).every((f) => f.hotspot?.shape === "RECT"));

  const mFlats = await api("GET", `/floors/${floor2.id}/flats`, { token: tokenA });
  ok("/floors/:id/flats → cloned plan + flat hotspots",
    mFlats.status === 200 &&
      mFlats.body.visualPlan?.id === floorPlan.id &&
      (mFlats.body.items ?? []).filter((f) => f.hotspot).length === 2);

  const mRooms = await api("GET", `/flats/${flats["201"].id}/rooms`, { token: tokenA });
  const roomItems = mRooms.body.items ?? [];
  ok("/flats/:id/rooms → cloned plan + room hotspots + statusCounts",
    mRooms.status === 200 &&
      mRooms.body.visualPlan?.id === flatPlan.id &&
      roomItems.filter((r) => r.hotspot).length === 2 &&
      roomItems.every((r) => r.progress?.statusCounts?.notStarted === 3),
    `status=${mRooms.status} vp=${mRooms.body.visualPlan?.id} hs=${roomItems.filter((r) => r.hotspot).length} notStarted=${roomItems.map((r) => r.progress?.statusCounts?.notStarted).join(",")}`);

  const planGet = await api("GET", `/plans/${flatPlan.id}/content`, { token: tokenA });
  const etag = planGet.headers.get("etag");
  ok("plan content → 200 + image bytes + ETag=contentHash",
    planGet.status === 200 &&
      planGet.body.length > 0 &&
      (etag ?? "").includes(flatPlan.contentHash));
  const res304 = await fetch(`${API}/plans/${flatPlan.id}/content`, {
    headers: { authorization: `Bearer ${tokenA}`, "if-none-match": etag },
  });
  ok("If-None-Match → 304 Not Modified", res304.status === 304, `status=${res304.status}`);

  // PATCH an activity → parent rollups updated
  const actDetail = await api("GET", `/rooms/${rooms["201"][0].id}/activities`, { token: tokenA });
  const act0 = actDetail.body.activities[0];
  const upd = await api("PATCH", `/activities/${act0.id}/status`, {
    token: tokenA,
    body: { status: "COMPLETED", expectedRevision: act0.revision, eventId: `vp-evt-${RUN}` },
  });
  ok("PATCH activity → 200 + roomProgress",
    upd.status === 200 && upd.body.roomProgress?.statusCounts?.completed === 1);
  const roomsAfter = await api("GET", `/flats/${flats["201"].id}/rooms`, { token: tokenA });
  const roomAfter = (roomsAfter.body.items ?? []).find((r) => r.id === rooms["201"][0].id);
  const flatAfter = (await api("GET", `/floors/${floor2.id}/flats`, { token: tokenA })).body.items.find((f) => f.id === flats["201"].id);
  ok("statusCounts/percent propagate to rooms + flats rollups",
    roomAfter?.progress?.statusCounts?.completed === 1 &&
      flatAfter?.progress?.statusCounts?.completed === 1 &&
      flatAfter?.progress?.percent > 0);

  // ── 5. User B (unassigned) + unauthenticated ──
  const loginB = await api("POST", "/auth/login", {
    body: { email: "qa-vp-b@saec.com", password: "VpPass1!" },
  });
  const deniedB = await api("GET", `/plans/${flatPlan.id}/content`, {
    token: loginB.body.accessToken,
  });
  ok("unassigned user → 404 (not 403)", deniedB.status === 404, `status=${deniedB.status}`);
  const unauth = await api("GET", `/plans/${flatPlan.id}/content`);
  ok("unauthenticated → 401", unauth.status === 401, `status=${unauth.status}`);

  // ── 6. Stale-zone guard: swap Flat 201 to second FLAT plan ──
  await gotoRetry(page, `${BASE}/dashboard/progress-app/flats/${flats["201"].id}`);
  await waitForMapper();
  await applyPlan(flatPlanB.name, flatPlanB.id, async () => (await prisma.progressFlat.findUnique({ where: { id: flats["201"].id } })).visualPlanId === flatPlanB.id);
  const roomsStale = await api("GET", `/flats/${flats["201"].id}/rooms`, { token: tokenA });
  ok("stale-zone guard: old-plan hotspots omitted after plan swap",
    roomsStale.status === 200 &&
      roomsStale.body.visualPlan?.id === flatPlanB.id &&
      (roomsStale.body.items ?? []).every((r) => r.hotspot == null));

  // ── 7. Safe delete: assigned plan blocked, unassigned deletes ──
  await gotoRetry(page, `${BASE}/dashboard/progress-app/sites/${site.id}`);
  await page.waitForSelector("#visual-plans", { timeout: 20000 });
  // SITE plan is still assigned → no delete button on its card; "In use" note instead
  const sitePlanCardEl = page.locator("p[title]", { hasText: sitePlan.name })
    .locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]");
  const inUseNote = sitePlanCardEl.getByText(/in use/i);
  const delWhileUsed = sitePlanCardEl.getByRole("button", { name: /delete drawing/i });
  ok("delete blocked while plan is assigned",
    (await inUseNote.count()) > 0 && (await delWhileUsed.count()) === 0);
  // unassign via mapper "Remove Drawing" then delete the library card
  const removeBtn = page.getByRole("button", { name: /remove drawing/i });
  await withLimitRetry(async () => {
    await pace(page, 3);
    await removeBtn.click();
    await page.waitForTimeout(1500);
    if (await rateLimited()) throw new Error("remove rate-limited");
  });
  const siteAfter = await prisma.progressSite.findUnique({ where: { id: site.id } });
  ok("Remove Drawing clears site assignment", siteAfter.visualPlanId === null);
  // reload the page then delete the site plan card
  await pace(page, 2);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("#visual-plans", { timeout: 30000 });
  const card2 = page.locator("p[title]", { hasText: sitePlan.name })
    .locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]");
  const delBtn2 = card2.getByRole("button", { name: /delete drawing/i });
  await withLimitRetry(async () => {
    await pace(page, 3);
    await delBtn2.click();
    await page.getByRole("button", { name: /yes, delete/i }).click();
    await page.waitForTimeout(1500);
    if (await rateLimited()) throw new Error("delete rate-limited");
  });
  const delRow = await prisma.progressVisualPlan.findUnique({ where: { id: sitePlan.id } });
  const fileGone = !fs.existsSync(path.join(PHOTO_DIR, sitePlan.storageKey));
  ok("unassigned plan soft-deletes (isActive=false + hotspots dropped + file removed)",
    delRow?.isActive === false && fileGone &&
      (await prisma.progressPlanHotspot.count({ where: { planId: sitePlan.id } })) === 0,
    `isActive=${delRow?.isActive} fileGone=${fileGone}`);

  const fatal = errors.filter(
    (e) => !/favicon|chunk|hydration|DevTools|third-?party|preload|source.?map|failed to fetch|autherror|clientfetch/i.test(e)
  );
  ok("no console/page errors", fatal.length === 0, fatal[0] ?? "");

  await browser.close();

  // ── 8. Cleanup: QA rows + uploaded files + tmp dir (Restrict FK order).
  // Sweeps ALL "Visual QA " sites so orphans from crashed runs are removed too. ──
  const qaSites = await prisma.progressSite.findMany({
    where: { siteName: { startsWith: "Visual QA " } }, select: { id: true },
  });
  const qaSiteIds = qaSites.map((s) => s.id);
  const planRows = await prisma.progressVisualPlan.findMany({
    where: { siteId: { in: qaSiteIds } }, select: { storageKey: true },
  });
  const qaRoomIds = (await prisma.progressRoom.findMany({
    where: { flat: { floor: { wing: { siteId: { in: qaSiteIds } } } } }, select: { id: true },
  })).map((r) => r.id);
  await prisma.progressPlanHotspot.deleteMany({ where: { plan: { siteId: { in: qaSiteIds } } } });
  await prisma.progressSiteAssignmentEvent.deleteMany({
    where: { assignment: { OR: [{ siteId: { in: qaSiteIds } }, { userId: { in: [userA.id, userB.id] } }] } },
  });
  await prisma.progressSiteAssignment.deleteMany({
    where: { OR: [{ siteId: { in: qaSiteIds } }, { userId: { in: [userA.id, userB.id] } }] },
  });
  await prisma.progressActivityHistory.deleteMany({
    where: { roomActivity: { roomChecklist: { roomId: { in: qaRoomIds } } } },
  });
  await prisma.progressRoomActivity.deleteMany({
    where: { roomChecklist: { roomId: { in: qaRoomIds } } },
  });
  await prisma.progressRoomChecklist.deleteMany({ where: { roomId: { in: qaRoomIds } } });
  await prisma.progressRoom.deleteMany({ where: { id: { in: qaRoomIds } } });
  await prisma.progressFlat.deleteMany({ where: { floor: { wing: { siteId: { in: qaSiteIds } } } } });
  await prisma.progressFloor.deleteMany({ where: { wing: { siteId: { in: qaSiteIds } } } });
  await prisma.progressWing.deleteMany({ where: { siteId: { in: qaSiteIds } } });
  // clear any remaining plan assignments at every level before deleting plans
  await prisma.progressSite.updateMany({ where: { id: { in: qaSiteIds } }, data: { visualPlanId: null } });
  await prisma.progressVisualPlan.deleteMany({ where: { siteId: { in: qaSiteIds } } });
  for (const p of planRows) {
    try { fs.unlinkSync(path.join(PHOTO_DIR, p.storageKey)); } catch {}
  }
  await prisma.progressSite.deleteMany({ where: { id: { in: qaSiteIds } } });
  await prisma.progressActivityTemplateItem.deleteMany({
    where: { template: { name: { contains: "VP Template" } } },
  });
  await prisma.progressActivityTemplate.deleteMany({ where: { name: { contains: "VP Template" } } });
  await prisma.mobileRefreshToken.deleteMany({
    where: { user: { email: { in: ["qa-vp-a@saec.com", "qa-vp-b@saec.com"] } } },
  });
  await prisma.user.deleteMany({ where: { email: { in: ["qa-vp-a@saec.com", "qa-vp-b@saec.com"] } } });
  fs.rmSync(TMP, { recursive: true, force: true });
  ok("QA fixtures + uploaded files cleaned up", true);

  await prisma.$disconnect();
  console.log("\n=== Visual Plans QA results ===");
  results.forEach((r) => console.log(r));
  const failed = results.filter((r) => r.startsWith("FAIL"));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error("QA crashed:", e);
  results.forEach((r) => console.log(r));
  process.exit(1);
});
