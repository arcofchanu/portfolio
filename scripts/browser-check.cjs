/*
 * Browser check: drives the real app in headless Chrome and verifies the PRD
 * acceptance behaviours in first person (walking, collision, drag and arrow
 * look, tap-to-move, crosshair targeting, per-item selection, panels, gates,
 * lantern dimming, slot counts, reduced motion, touch layout, the crisp
 * scoreboard label, no external requests).
 *
 * Usage:
 *   npm run build:test             # vite build --mode test → dist-test/
 *   npm run preview:test           # serves dist-test on 127.0.0.1:4174 (keep running)
 *   npm run check:browser          # this script
 *
 * Set CHROME_PATH if Chrome is somewhere unusual. Screenshots land in .check-shots/.
 */
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

const BASE = process.env.BASE_URL || "http://127.0.0.1:4174/";
const CHROME =
  process.env.CHROME_PATH ||
  [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].find((p) => fs.existsSync(p));
const SHOTS = path.join(process.cwd(), ".check-shots");
fs.mkdirSync(SHOTS, { recursive: true });

if (!CHROME) {
  console.error("Chrome not found. Set CHROME_PATH.");
  process.exit(2);
}

const NORTH = 3.14159;
const EAST = 1.5708;
const WEST = -1.5708;

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(browser, query, opts = {}) {
  const page = await browser.newPage();
  const external = [];
  page.on("request", (req) => {
    const u = req.url();
    if (!u.startsWith(BASE) && !u.startsWith("data:")) external.push(u);
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.setViewport({ width: 1280, height: 720, ...(opts.viewport || {}) });
  if (opts.media) await page.emulateMediaFeatures(opts.media);
  // Pinned to night unless a check asks otherwise, so results do not depend on the time of day in India.
  const sky = /(^|&)sky=/.test(query) ? "" : "sky=night&";
  await page.goto(BASE + "?q=low&" + sky + query, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.__ronin && !document.getElementById("boot"), { timeout: 30000 });
  await sleep(400);
  return { page, external, errors };
}

async function state(page) {
  return page.evaluate(() => {
    const w = window.__ronin.world;
    const panel = document.getElementById("panel");
    const notice = document.getElementById("hud-notice");
    const action = document.getElementById("btn-action");
    const sel = document.querySelector("#panel-rail .pick[aria-current='true']") || document.querySelector("#panel-body .row.selected .t");
    const board = document.getElementById("board-label");
    return {
      x: w.position.x,
      z: w.position.z,
      yaw: w.yaw,
      pitch: w.pitch,
      panelOpen: !panel.hidden,
      panelTitle: document.getElementById("panel-title").textContent,
      selected: sel ? sel.getAttribute("aria-label") || sel.textContent : null,
      prompt: document.getElementById("prompt").textContent,
      crosshairHot: document.getElementById("crosshair").classList.contains("hot"),
      noticeHidden: notice.hidden,
      notice: notice.textContent,
      actionHidden: action.hidden,
      action: action.textContent,
      rowCount: document.querySelectorAll("#panel-body .row, #panel-body .tile, #panel-rail .pick").length,
      lastTap: w.lastTap ? `${w.lastTap.x.toFixed(1)},${w.lastTap.z.toFixed(1)}` : "none",
      boardShown: board.classList.contains("show"),
      boardText: board.textContent,
      fov: w.camera.fov,
    };
  });
}

async function waitFor(page, pred, timeout = 12000, step = 200) {
  const t0 = Date.now();
  let s = await state(page);
  while (!pred(s)) {
    if (Date.now() - t0 > timeout) return { ok: false, s };
    await sleep(step);
    s = await state(page);
  }
  return { ok: true, s };
}

async function pollUntil(get, pred, timeout = 3000, step = 100) {
  const t0 = Date.now();
  let v = await get();
  while (!pred(v)) {
    if (Date.now() - t0 > timeout) return { ok: false, v };
    await sleep(step);
    v = await get();
  }
  return { ok: true, v };
}

async function project(page, x, y, z) {
  return page.evaluate((x, y, z) => window.__ronin.project(x, y, z), x, y, z);
}

async function hold(page, code, ms) {
  await page.keyboard.down(code);
  await sleep(ms);
  await page.keyboard.up(code);
}

function daysAgoIso(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const PHONE = { width: 390, height: 844, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars"],
  });

  try {
    {
      const { page, external, errors } = await openPage(browser, `at=0,20,${NORTH}`);
      const s = await state(page);
      const handle = await page.$eval("#hud-handle", (e) => e.textContent);
      const eye = await page.evaluate(() => window.__ronin.world.camera.position.y);
      record("boots in first person at the dojo spawn", Math.abs(s.x) < 0.1 && Math.abs(s.z - 20) < 0.1 && handle.length > 0 && eye > 1.4 && eye < 1.9, `pos=(${s.x.toFixed(1)},${s.z.toFixed(1)}) eye=${eye.toFixed(2)}`);
      await sleep(1500);
      record("no external network requests", external.length === 0, external.slice(0, 3).join(", "));
      record("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
      await page.screenshot({ path: path.join(SHOTS, "spawn.png") });
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,20,${NORTH}`);
      await hold(page, "KeyW", 3500);
      const s = await state(page);
      record("W walks north through the dojo door", s.z < 15 && Math.abs(s.x) < 1.5, `pos=(${s.x.toFixed(1)},${s.z.toFixed(1)})`);
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=4,17,${NORTH}`);
      await hold(page, "KeyW", 2500);
      const s = await state(page);
      record("dojo wall blocks movement", s.z >= 15.2 && s.z < 17.1, `z=${s.z.toFixed(2)}`);
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,6,${NORTH}`);
      const before = await state(page);
      await page.mouse.move(640, 360);
      await page.mouse.down();
      await page.mouse.move(780, 400, { steps: 8 });
      await page.mouse.up();
      await sleep(200);
      const after = await state(page);
      const dyaw = after.yaw - before.yaw;
      record("drag turns the view without moving", dyaw < -0.3 && after.pitch < before.pitch && Math.hypot(after.x - before.x, after.z - before.z) < 0.05, `dyaw=${dyaw.toFixed(2)} dpitch=${(after.pitch - before.pitch).toFixed(2)}`);
      await hold(page, "ArrowLeft", 600);
      const turned = await state(page);
      record("arrow keys turn", turned.yaw - after.yaw > 0.5, `dyaw=${(turned.yaw - after.yaw).toFixed(2)}`);
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,6,${NORTH}`);
      const target = { x: 5, z: -6 };
      const p = await project(page, target.x, 0, target.z);
      await page.mouse.click(p.x, p.y);
      const r = await waitFor(page, (s) => Math.hypot(s.x - target.x, s.z - target.z) < 0.7, 15000);
      record("click on ground walks there", r.ok, `pos=(${r.s.x.toFixed(1)},${r.s.z.toFixed(1)}) resolved=${r.s.lastTap}`);
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=5,-2,${NORTH}`);
      const p = await project(page, 7.6, 1.0, -8.6);
      await page.mouse.click(p.x, p.y);
      const r = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Informant", 20000);
      record("click on informant walks over and opens dialogue", r.ok, `panel=${r.s.panelTitle || "none"} pos=(${r.s.x.toFixed(1)},${r.s.z.toFixed(1)}) resolved=${r.s.lastTap}`);
      await page.screenshot({ path: path.join(SHOTS, "informant.png") });
      await page.keyboard.press("Escape");
      const r2 = await waitFor(page, (s) => !s.panelOpen, 3000);
      record("Esc closes the panel", r2.ok);
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,-27.5,${NORTH}`);
      const r0 = await waitFor(page, (s) => s.prompt.includes("Open scoreboard") && s.crosshairHot, 4000);
      record("crosshair targets the scoreboard", r0.ok, `prompt="${r0.s.prompt}" hot=${r0.s.crosshairHot}`);
      // Look up at the board the way a player would when standing under it.
      await page.evaluate(() => {
        window.__ronin.world.pitch = 0.45;
      });
      await sleep(300);
      const label = await state(page);
      const rank = await page.evaluate(() => String(window.__ronin.data.gsa.rank ?? "—"));
      const best = await page.evaluate(() => String(window.__ronin.data.gsa.bestRank ?? "—"));
      record("scoreboard numbers are crisp HTML over the board", label.boardShown && label.boardText.includes(rank) && label.boardText.includes(`Best ${best}`), `text="${label.boardText}"`);
      await page.keyboard.press("KeyE");
      const r = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Arena scoreboard", 4000);
      const r1 = await waitFor(page, (s) => s.fov < 60, 3000);
      record("E opens the scoreboard and the lens focuses", r.ok && r1.ok, `fov=${r1.s.fov.toFixed(1)}`);
      await page.screenshot({ path: path.join(SHOTS, "scoreboard.png") });
      await hold(page, "KeyS", 300);
      const r2 = await waitFor(page, (s) => !s.panelOpen && s.fov > 61, 3000);
      record("moving closes the panel and restores the lens", r2.ok, `fov=${r2.s.fov.toFixed(1)}`);
      await page.close();
    }

    {
      const wins = Array.from({ length: 9 }, (_, i) => ({ title: `Win ${i + 1}`, detail: "", date: "2026-01-0" + ((i % 9) + 1) }));
      const patch = encodeURIComponent(JSON.stringify({ wins, writeups: [{ title: "Scroll A", date: "2026-02-02", tags: ["x"], body: "## Heading A\n\nText A." }, { title: "Scroll B", date: "2026-03-03", tags: [], body: "" }] }));
      // Rack 3 sits at z = -3; stand 3 m east of it facing west.
      const { page } = await openPage(browser, `at=-39.5,-3,${WEST}&patch=${patch}`);
      const r0 = await waitFor(page, (s) => s.prompt.includes("Win 4"), 4000);
      record("looking at a rack names its blade", r0.ok, `prompt="${r0.s.prompt}"`);
      await page.keyboard.press("KeyE");
      const r = await waitFor(page, (s) => s.panelOpen && s.selected === "Win 4", 4000);
      record("selecting a blade highlights that win", r.ok, `selected=${r.s.selected} rows=${r.s.rowCount}`);
      const rig = (id) => page.evaluate((id) => window.__ronin.world.fx.rigOpen(id), id);
      const drawn = await pollUntil(() => rig("rack-3"), (v) => v > 0.95, 3000);
      record("selecting a blade draws it from the saya", drawn.ok, `open=${(drawn.v ?? -1).toFixed(2)}`);
      await page.screenshot({ path: path.join(SHOTS, "blade-select.png") });
      // Next → moves to the neighbouring stand: previous blade sheathes, next one draws.
      await page.click("#panel-body .nav .next");
      const n = await waitFor(page, (s) => s.selected === "Win 5", 4000);
      const nextDrawn = await pollUntil(() => rig("rack-4"), (v) => v > 0.95, 3000);
      const prevSheathed = await pollUntil(() => rig("rack-3"), (v) => v < 0.05, 3000);
      record("Next control moves to the next blade and swaps the animation", n.ok && nextDrawn.ok && prevSheathed.ok, `selected=${n.s.selected} rack4=${(nextDrawn.v ?? -1).toFixed(2)} rack3=${(prevSheathed.v ?? -1).toFixed(2)}`);
      const box = await page.$eval("#panel", (e) => {
        const b = e.getBoundingClientRect();
        return { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: window.innerWidth, h: window.innerHeight, radius: getComputedStyle(e).borderRadius, btn: getComputedStyle(document.querySelector("#panel .btn-ghost")).borderRadius };
      });
      record("item dialog is centred with sharp corners", Math.abs(box.cx - box.w / 2) < 4 && Math.abs(box.cy - box.h / 2) < 4 && box.radius === "0px" && box.btn === "0px", JSON.stringify(box));
      // A strip of icons, one per win, sits outside the dialog (no list inside); clicking one selects it.
      const railInfo = await page.evaluate(() => {
        const rail = document.getElementById("panel-rail").getBoundingClientRect();
        const panel = document.getElementById("panel").getBoundingClientRect();
        return {
          picks: document.querySelectorAll("#panel-rail .pick").length,
          lists: document.querySelectorAll("#panel-body .rows, #panel-body .tile").length,
          outsideRight: rail.left >= panel.right && rail.right <= window.innerWidth,
        };
      });
      await page.click("#panel-rail .pick:nth-child(2)");
      const picked = await waitFor(page, (s) => s.selected === "Win 2", 4000);
      const pickedDrawn = await pollUntil(() => rig("rack-1"), (v) => v > 0.95, 3000);
      record("icon strip outside the dialog lists every blade and selects one", railInfo.picks === 9 && railInfo.lists === 0 && railInfo.outsideRight && picked.ok && pickedDrawn.ok, JSON.stringify({ ...railInfo, selected: picked.s.selected }));
      await page.click("#panel-rail .pick:nth-child(5)");
      await waitFor(page, (s) => s.selected === "Win 5", 4000);
      await pollUntil(() => rig("rack-4"), (v) => v > 0.95, 3000);
      await page.keyboard.press("Escape");
      const sheathed = await pollUntil(() => rig("rack-4"), (v) => v < 0.05, 3000);
      record("closing sheathes the blade", sheathed.ok, `open=${(sheathed.v ?? -1).toFixed(2)}`);
      await page.close();

      // Shelf 1 sits at z = -7; stand 3 m west of it facing east.
      const o = await openPage(browser, `at=39.5,-7,${EAST}&patch=${patch}`);
      const s0 = await waitFor(o.page, (s) => s.prompt.includes("Scroll B"), 4000);
      await o.page.keyboard.press("KeyE");
      const s1 = await waitFor(o.page, (s) => s.panelOpen && s.selected === "Scroll B", 4000);
      record("selecting a scroll highlights that write-up", s0.ok && s1.ok, `prompt="${s0.s.prompt}" selected=${s1.s.selected}`);
      // Scroll B has no text yet; Scroll A is read in the dialog itself.
      const emptyScroll = await o.page.evaluate(() => document.querySelector("#panel .detail .empty")?.textContent || "");
      await o.page.click("#panel-body .nav .prev");
      const sa = await waitFor(o.page, (s) => s.selected === "Scroll A", 4000);
      const read = await o.page.evaluate(() => ({
        heading: document.querySelector("#panel .detail .md h5")?.textContent,
        text: document.querySelector("#panel .detail .md p")?.textContent,
        links: document.querySelectorAll("#panel .detail .nav a").length,
        reading: document.getElementById("panel").classList.contains("reading"),
      }));
      record(
        "a write-up is read inside the scroll dialog, with no external link",
        sa.ok && read.heading === "Heading A" && read.text === "Text A." && read.links === 0 && read.reading && /Nothing written yet/.test(emptyScroll),
        JSON.stringify(read),
      );
      await o.page.click("#panel-body .nav .next");
      await waitFor(o.page, (s) => s.selected === "Scroll B", 4000);
      const srig = (id) => o.page.evaluate((id) => window.__ronin.world.fx.rigOpen(id), id);
      const unrolled = await pollUntil(() => srig("shelf-1"), (v) => v > 0.95, 3000);
      record("selecting a scroll unrolls it", unrolled.ok, `open=${(unrolled.v ?? -1).toFixed(2)}`);
      await o.page.screenshot({ path: path.join(SHOTS, "scroll-select.png") });
      await o.page.keyboard.press("Escape");
      const rolled = await pollUntil(() => srig("shelf-1"), (v) => v < 0.05, 3000);
      record("closing rolls the scroll back", rolled.ok, `open=${(rolled.v ?? -1).toFixed(2)}`);
      await o.page.close();

      // Shelf 5 (z = 1) has no scroll with two write-ups.
      const e = await openPage(browser, `at=39.5,1,${EAST}&patch=${patch}`);
      const e0 = await waitFor(e.page, (s) => s.prompt.includes("Empty shelf"), 4000);
      record("an unlit shelf reads as empty", e0.ok, `prompt="${e0.s.prompt}"`);
      await e.page.close();
    }

    {
      const { page } = await openPage(browser, `at=34,17,${EAST}`);
      const walk = await page.evaluate(() => {
        const g = window.__ronin.world.grid;
        return { gate: g.isWalkable(38.5, 17.5), yard: g.isWalkable(41.5, 16.5), open: window.__ronin.world.build.gateOpen[0] };
      });
      record("gate 1 matches goals[0].done in the walk grid", walk.gate === walk.open && walk.yard === walk.open, JSON.stringify(walk));
      await page.close();

      const patch = encodeURIComponent(JSON.stringify({ goals: [{ title: "Test goal", note: "", done: true, doneDate: "2026-11-01" }] }));
      const o = await openPage(browser, `at=34,17,${EAST}&patch=${patch}`);
      const walk2 = await o.page.evaluate(() => {
        const g = window.__ronin.world.grid;
        return { gate: g.isWalkable(38.5, 17.5), yard: g.isWalkable(41.5, 16.5), open: window.__ronin.world.build.gateOpen[0] };
      });
      record("done goal opens the gate", walk2.gate && walk2.yard && walk2.open === true, JSON.stringify(walk2));
      const p = await project(o.page, 41.5, 0, 16.3);
      await o.page.mouse.click(p.x, p.y);
      const r = await waitFor(o.page, (s) => s.x > 39.5, 20000);
      record("player can walk through the open gate", r.ok, `pos=(${r.s.x.toFixed(1)},${r.s.z.toFixed(1)}) resolved=${r.s.lastTap}`);
      await o.page.screenshot({ path: path.join(SHOTS, "open-gate.png") });
      await o.page.close();

      const sealed = encodeURIComponent(JSON.stringify({ goals: [{ title: "Test goal", note: "", done: false, doneDate: "" }] }));
      const c = await openPage(browser, `at=34,17,${EAST}&patch=${sealed}`);
      const walk3 = await c.page.evaluate(() => window.__ronin.world.grid.isWalkable(38.5, 17.5));
      record("undone goal keeps the gate solid", walk3 === false);
      await c.page.close();
    }

    {
      const patch = encodeURIComponent(JSON.stringify({ lastActive: daysAgoIso(30) }));
      const { page } = await openPage(browser, `at=0,6,${NORTH}&patch=${patch}`);
      const s = await state(page);
      const lantern = await page.evaluate(() => window.__ronin.world.build.lanternMaterials[0].color.r);
      record("30-day-old lastActive shows notice and dims lanterns", !s.noticeHidden && /30 days/.test(s.notice) && lantern < 0.5, `notice="${s.notice}"`);
      await page.close();
      const fresh = encodeURIComponent(JSON.stringify({ lastActive: daysAgoIso(1) }));
      const f = await openPage(browser, `at=0,6,${NORTH}&patch=${fresh}`);
      const s2 = await state(f.page);
      const l2 = await f.page.evaluate(() => window.__ronin.world.build.lanternMaterials[0].color.r);
      record("fresh lastActive: no notice, lanterns lit", s2.noticeHidden && l2 > 0.8);
      await f.page.close();
    }

    {
      const wins = Array.from({ length: 9 }, (_, i) => ({ title: `Win ${i + 1}`, detail: "", date: "2026-01-0" + ((i % 9) + 1) }));
      const patch = encodeURIComponent(JSON.stringify({ wins }));
      const { page } = await openPage(browser, `at=-30,-4,${WEST}&open=blades&patch=${patch}`);
      const counts = await page.evaluate(() => window.__ronin.world.build.slotCounts);
      const s = await state(page);
      record("9 wins → 7 racks lit, panel lists all 9", counts.blades === 7 && s.rowCount === 9, `slots=${JSON.stringify(counts)} rows=${s.rowCount}`);
      await page.close();
      const three = encodeURIComponent(JSON.stringify({ wins: wins.slice(0, 3), writeups: [{ title: "W", date: "2026-02-02", tags: ["x"], body: "" }], tools: [] }));
      const o = await openPage(browser, `at=-30,-4,${WEST}&patch=${three}`);
      const c2 = await o.page.evaluate(() => window.__ronin.world.build.slotCounts);
      record("3 wins + 1 write-up + 0 tools → 3 blades, 1 shelf, 0 benches", c2.blades === 3 && c2.shelves === 1 && c2.benches === 0, JSON.stringify(c2));
      await o.page.close();
    }

    {
      const patch = encodeURIComponent(JSON.stringify({ gsa: { rank: null, bestRank: null, bestRankNote: "", totalBreaks: null, payouts: null, categories: [{ name: "X", breaks: null }] } }));
      const { page } = await openPage(browser, `at=0,-27.5,${NORTH}&open=scoreboard&patch=${patch}`);
      const bigs = await page.$$eval("#panel-body .big", (els) => els.map((e) => e.textContent));
      const cat = await page.$eval("#panel-body .row .n", (e) => e.textContent);
      const s = await state(page);
      record("every null stat renders as a dash (panel and board)", bigs.every((t) => t === "—") && cat === "—" && s.boardText.includes("—"), JSON.stringify(bigs));
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,6,${NORTH}&open=index`);
      const info = await page.evaluate(() => ({
        sections: document.querySelectorAll("#panel-body .section").length,
        anchors: Array.from(document.querySelectorAll("#panel-body a")).every((a) => a.target === "_blank" && /noopener/.test(a.rel)),
      }));
      record("index lists all sections; links are safe anchors", info.sections >= 6 && info.anchors, JSON.stringify(info));
      await sleep(300);
      const side = await page.$eval("#panel", (e) => {
        const b = e.getBoundingClientRect();
        return { left: b.left, right: b.right, w: window.innerWidth, isIndex: e.classList.contains("index") };
      });
      record("index stays a side panel", side.isIndex && side.right > side.w - 24 && side.left > side.w / 2, JSON.stringify(side));
      await page.screenshot({ path: path.join(SHOTS, "index.png") });
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,6,${NORTH}`, { media: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      const sky = await page.evaluate(() => ({ animated: window.__ronin.world.fx.skyAnimated, count: window.__ronin.world.fx.shootingCount }));
      await sleep(4500);
      const later = await page.evaluate(() => window.__ronin.world.fx.shootingCount);
      record("prefers-reduced-motion stills the sky", sky.animated === false && later === 0, JSON.stringify({ ...sky, later }));
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,8,${NORTH}`);
      const info = await page.evaluate(() => {
        const fx = window.__ronin.world.fx;
        return { hasSky: !!window.__ronin.world.scene.getObjectByName("sky"), rain: "rainVisible" in fx };
      });
      const t0 = Date.now();
      let count = 0;
      while (Date.now() - t0 < 14000 && count === 0) {
        await sleep(500);
        count = await page.evaluate(() => window.__ronin.world.fx.shootingCount);
      }
      // look up toward the moon (north-north-west, ~24° up)
      await page.evaluate(() => {
        const w = window.__ronin.world;
        w.yaw = Math.PI + 0.38;
        w.pitch = 0.5;
      });
      await sleep(500);
      await page.screenshot({ path: path.join(SHOTS, "sky.png") });
      record("night sky replaces rain; shooting stars launch", info.hasSky && !info.rain && count > 0, JSON.stringify({ ...info, shootingCount: count }));
      await page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,-27.5,${NORTH}`, { viewport: PHONE });
      const r0 = await waitFor(page, (s) => !s.actionHidden && s.action.includes("Open scoreboard"), 5000);
      const stick = await page.$eval("#stick", (e) => getComputedStyle(e).display !== "none");
      record("touch: action button and joystick show", r0.ok && stick, `action="${r0.s.action}" joystick=${stick}`);
      await page.tap("#btn-action");
      const r = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Arena scoreboard", 4000);
      const settled = await page
        .waitForFunction(() => Math.abs(document.getElementById("panel").getBoundingClientRect().bottom - (window.innerHeight - 12)) < 3, { timeout: 5000, polling: 100 })
        .then(() => true)
        .catch(() => false);
      const box = await page.$eval("#panel", (e) => {
        const b = e.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, h: window.innerHeight, w: window.innerWidth };
      });
      record("touch: dialog is a low card leaving the view above it", r.ok && settled && box.left < 20 && box.right > box.w - 20 && box.top > box.h * 0.35, JSON.stringify(box));
      await page.screenshot({ path: path.join(SHOTS, "mobile-sheet.png") });
      await page.close();

      const m = await openPage(browser, `at=0,6,${NORTH}`, { viewport: PHONE });
      const target = { x: 1.5, z: -6 };
      const p = await project(m.page, target.x, 0, target.z);
      await m.page.touchscreen.tap(p.x, p.y);
      const r2 = await waitFor(m.page, (s) => Math.hypot(s.x - target.x, s.z - target.z) < 0.7, 15000);
      record("touch: tapping the ground walks there", r2.ok, `pos=(${r2.s.x.toFixed(1)},${r2.s.z.toFixed(1)}) resolved=${r2.s.lastTap}`);
      // joystick: drag the knob forward and check we moved north
      const before = await state(m.page);
      const sb = await m.page.$eval("#stick", (e) => {
        const b = e.getBoundingClientRect();
        return { cx: b.left + b.width / 2, cy: b.top + b.height / 2 };
      });
      await m.page.touchscreen.touchStart(sb.cx, sb.cy);
      await m.page.touchscreen.touchMove(sb.cx, sb.cy - 40);
      await sleep(1200);
      await m.page.touchscreen.touchEnd();
      const after = await state(m.page);
      record("touch: joystick moves the player forward", before.z - after.z > 1.0, `dz=${(before.z - after.z).toFixed(2)}`);
      await m.page.screenshot({ path: path.join(SHOTS, "mobile-walk.png") });
      await m.page.close();
    }

    {
      const { page } = await openPage(browser, `at=0,20,${NORTH}`);
      const reach = await page.evaluate(() => {
        const g = window.__ronin.world.grid;
        const from = { x: 0, z: 20 };
        const targets = { crossroads: [0, 0], arena: [0, -28], shrine: [-32, -2], archive: [32, -2], forge: [-33, 21], sealed: [30, 21] };
        const out = {};
        for (const [k, [x, z]] of Object.entries(targets)) out[k] = g.findPath(from, { x, z }) !== null;
        return out;
      });
      record("every zone reachable from spawn", Object.values(reach).every(Boolean), JSON.stringify(reach));
      await page.close();
    }

    {
      // Koi pond at the crossroads centre: solid water, walkable all round, a path past the sakura.
      const { page } = await openPage(browser, `at=0,6,${NORTH}`);
      const pond = await page.evaluate(() => {
        const g = window.__ronin.world.grid;
        const len = (from, path) => (path ? path.reduce((acc, p, i) => acc + Math.hypot(p.x - (i ? path[i - 1].x : from.x), p.z - (i ? path[i - 1].z : from.z)), 0) : null);
        const gapFrom = { x: -5.5, z: -1.5 };
        return {
          centre: g.isWalkable(0, 0),
          rim: [g.isWalkable(0, 4), g.isWalkable(4.6, 0), g.isWalkable(-4.9, -1), g.isWalkable(0, -4.6)],
          around: len({ x: 0, z: 6 }, g.findPath({ x: 0, z: 6 }, { x: 0, z: -6 })),
          gap: len(gapFrom, g.findPath(gapFrom, { x: -3.5, z: -5.5 })),
        };
      });
      record(
        "koi pond blocks the centre, walkable round it and between it and the sakura",
        pond.centre === false && pond.rim.every(Boolean) && pond.around !== null && pond.gap !== null && pond.gap < 6.5,
        JSON.stringify(pond),
      );
      const koi = () => page.evaluate(() => window.__ronin.world.fx.koi.positions());
      const k0 = await koi();
      await sleep(1500);
      const k1 = await koi();
      const moved = k0.filter((p, i) => Math.hypot(p.x - k1[i].x, p.z - k1[i].z) > 0.05).length;
      const inside = await page.evaluate(() => {
        const k = window.__ronin.world.fx.koi;
        return k.positions().every((p) => k.inSwim(p.x, p.z));
      });
      record("koi swim inside the pond", k0.length >= 6 && moved >= k0.length / 2 && inside, `koi=${k0.length} moved=${moved} inside=${inside}`);
      await page.close();

      // Stand at the south rim: the koi crowd the near edge.
      const r = await openPage(browser, `at=0,3.4,${NORTH}`);
      await r.page.evaluate(() => {
        window.__ronin.world.pitch = -0.6;
      });
      const meanDist = () =>
        r.page.evaluate(() => {
          const w = window.__ronin.world;
          const ps = w.fx.koi.positions();
          return { gathering: w.fx.koi.gathering, mean: ps.reduce((a, p) => a + Math.hypot(p.x - w.position.x, p.z - w.position.z), 0) / ps.length };
        });
      const g = await pollUntil(meanDist, (v) => v.gathering && v.mean < 3.0, 25000, 500);
      record("koi crowd the rim where you stand", g.ok, JSON.stringify(g.v));
      await r.page.screenshot({ path: path.join(SHOTS, "koi-pond.png") });
      await r.page.close();
    }

    {
      // Every file in content/<area>/ (except _templates) is on the site, in filename order.
      const { page } = await openPage(browser, `at=0,6,${NORTH}`);
      const onSite = await page.evaluate(() => {
        const d = window.__ronin.data;
        return { wins: d.wins.map((w) => w.title), writeups: d.writeups.map((w) => w.title), tools: d.tools.map((t) => t.name), goals: d.goals.map((g) => g.title) };
      });
      // .ts entries carry  key: "value",  write-ups (.md) carry  title: value  in their --- block.
      const fromFolder = (dir, key, ext = ".ts") =>
        fs
          .readdirSync(path.join(process.cwd(), "content", dir))
          .filter((n) => n.endsWith(ext) && !n.startsWith("_"))
          .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
          .map((n) => {
            const src = fs.readFileSync(path.join(process.cwd(), "content", dir, n), "utf8");
            const m = ext === ".md" ? new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*\\r?$`, "m").exec(src) : new RegExp(`${key}:\\s*"([^"]*)"`).exec(src);
            return m ? m[1] : null;
          });
      const inFolders = { wins: fromFolder("shrine", "title"), writeups: fromFolder("archive", "title", ".md"), tools: fromFolder("forge", "name"), goals: fromFolder("sealed", "title") };
      const same = JSON.stringify(onSite) === JSON.stringify(inFolders);
      record("every content/ file shows on the site, in filename order", same, same ? Object.entries(onSite).map(([k, v]) => `${k}=${v.length}`).join(" ") : `site=${JSON.stringify(onSite)} folders=${JSON.stringify(inFolders)}`);
      await page.close();
    }

    {
      // Clicking a write-up in the Index opens it to read, without swinging the view round.
      const { page } = await openPage(browser, `at=0,6,${NORTH}&open=index`);
      const yaw0 = await page.evaluate(() => window.__ronin.world.yaw);
      const clicked = await page.evaluate(() => {
        const sec = [...document.querySelectorAll("#panel-body .section")].find((s) => s.querySelector(".section-title")?.textContent.includes("Scrolls"));
        const b = sec ? sec.querySelector(".row-link") : null;
        if (b) b.click();
        return b ? b.textContent : null;
      });
      const r = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Scroll Archive" && s.selected === clicked, 4000);
      const after = await page.evaluate(() => ({ yaw: window.__ronin.world.yaw, md: !!document.querySelector("#panel .detail .md"), index: document.getElementById("panel").classList.contains("index") }));
      record("clicking a write-up in the Index opens it to read", r.ok && after.md && !after.index && Math.abs(after.yaw - yaw0) < 0.01, JSON.stringify({ clicked, ...after }));
      await page.close();
    }

    {
      // Forge: a picture per tool in the dialog and the list, a screen on every filled bench.
      const { page } = await openPage(browser, `at=-38.6,18.2,${NORTH}`);
      const info = await page.evaluate(() => ({ screens: window.__ronin.world.build.toolScreens.length, tools: window.__ronin.data.tools.length }));
      await page.keyboard.press("KeyE");
      const r = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Forge", 4000);
      await sleep(400);
      const pics = await page.evaluate(() => ({
        detail: document.querySelector("#panel .detail .tool-image")?.className || "",
        thumbs: document.querySelectorAll("#panel-rail .thumb").length,
        top: document.getElementById("panel-body").scrollTop,
      }));
      record(
        "tools show a picture (default when none) in the dialog and list; one screen per filled bench",
        r.ok && info.screens === Math.min(6, info.tools) && pics.detail.includes("is-default") && pics.thumbs === info.tools && pics.top === 0,
        JSON.stringify({ ...info, ...pics }),
      );
      await page.close();

      // A tool with a picture: its bench screen and its dialog show that picture.
      const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
      const patch = encodeURIComponent(JSON.stringify({ tools: [{ name: "Pictured", detail: "", url: "", image: png }, { name: "Plain", detail: "", url: "", image: "" }] }));
      const o = await openPage(browser, `at=-42,18.2,${NORTH}&patch=${patch}`);
      const scr = await pollUntil(() => o.page.evaluate(() => window.__ronin.world.build.toolScreens.map((s) => s.state)), (v) => v[0] === "image", 5000);
      await o.page.keyboard.press("KeyE");
      await waitFor(o.page, (s) => s.panelOpen, 4000);
      const src = await o.page.evaluate(() => document.querySelector("#panel .detail .tool-image")?.getAttribute("src") || "");
      record("a tool's picture shows on its bench screen and in its dialog", scr.ok && scr.v[1] === "default" && src === png, JSON.stringify({ screens: scr.v, src: src.slice(0, 22) }));
      await o.page.screenshot({ path: path.join(SHOTS, "forge-tool.png") });
      await o.page.close();
    }

    {
      // Central stand: the shrine altar lists every blade as a tile (logo + title only);
      // a tile opens that blade, whose Rank block shows its rank.
      const wins = [
        { title: "Ranked", detail: "", date: "", rank: 12 },
        { title: "Unranked", detail: "", date: "" },
        { title: "Text rank", detail: "", date: "", rank: "Top 100" },
      ];
      const patch = encodeURIComponent(JSON.stringify({ wins }));
      const { page } = await openPage(browser, `at=-32,-1.4,${NORTH}&patch=${patch}`);
      const p0 = await waitFor(page, (s) => s.prompt.includes("Inspect blades"), 4000);
      await page.keyboard.press("KeyE");
      const c = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Shrine of Blades", 4000);
      const cat = await page.evaluate(() => ({
        tiles: [...document.querySelectorAll("#panel-body .tile")].map((t) => {
          const title = t.querySelector(".tile-title")?.textContent;
          return { title, logo: !!t.querySelector("svg.pick-icon"), onlyTitle: t.textContent.trim() === title };
        }),
        detail: !!document.querySelector("#panel-body .detail"),
        strip: !document.getElementById("panel-rail").hidden,
      }));
      record(
        "a central stand lists every entry as a logo and title only",
        p0.ok && c.ok && cat.tiles.length === 3 && cat.tiles.every((t) => t.logo && t.onlyTitle) && !cat.detail && !cat.strip,
        JSON.stringify(cat),
      );
      await page.screenshot({ path: path.join(SHOTS, "catalogue.png") });
      const rankOf = () => page.evaluate(() => document.querySelector("#panel-body .rank-block .rank-value")?.textContent || null);
      await page.click("#panel-body .tile:nth-child(3)");
      const opened = await waitFor(page, (s) => s.selected === "Text rank", 4000);
      const rank3 = await rankOf();
      await page.click("#panel-rail .pick:nth-child(1)");
      await waitFor(page, (s) => s.selected === "Ranked", 4000);
      const rank1 = await rankOf();
      await page.click("#panel-rail .pick:nth-child(2)");
      await waitFor(page, (s) => s.selected === "Unranked", 4000);
      const rank2 = await rankOf();
      record("clicking a tile opens that blade; its Rank block shows the rank", opened.ok && rank3 === "Top 100" && rank1 === "#12" && rank2 === "—", JSON.stringify({ rank1, rank2, rank3 }));
      await page.close();
    }

    {
      // Dojo: path wall, cutting stand, holo ID card.
      const steps = { path: ["Alpha", "Beta", "Gamma"] };
      const { page } = await openPage(browser, `at=0,21.7,0&patch=${encodeURIComponent(JSON.stringify({ operator: { handle: "T", title: "", focus: "", since: "", platforms: [], path: steps.path, links: [{ label: "Arena", url: "https://example.com/arena" }] } }))}`);
      const scrolls = await page.evaluate(() => window.__ronin.world.build.rigs.filter((r) => r.id.startsWith("path-")).length);
      const p0 = await waitFor(page, (s) => s.prompt.includes("Read path · Beta"), 4000);
      await page.keyboard.press("KeyE");
      const d = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "The path", 4000);
      const unrolled = await pollUntil(() => page.evaluate(() => window.__ronin.world.fx.rigOpen("path-1")), (v) => v > 0.95, 3000);
      const tl = await page.evaluate(() => ({ steps: document.querySelectorAll("#panel .tl").length, current: document.querySelector("#panel .tl-step[aria-current='true'] .tl-name")?.textContent }));
      await page.click("#panel .tl:nth-child(3) .tl-step");
      const jumped = await pollUntil(() => page.evaluate(() => document.querySelector("#panel .detail-title")?.textContent), (v) => v === "Gamma", 3000);
      record(
        "dojo path wall: a scroll per step; reading one unrolls it; its timeline jumps between steps",
        scrolls === 3 && p0.ok && d.ok && unrolled.ok && tl.steps === 3 && tl.current === "Beta" && jumped.ok,
        JSON.stringify({ scrolls, ...tl, unrolled: unrolled.v }),
      );
      await page.close();

      const c = await openPage(browser, `at=-3.0,18.6,${WEST}`);
      const c0 = await waitFor(c.page, (s) => s.prompt.includes("Cut the tatami"), 4000);
      await c.page.keyboard.press("KeyE");
      const fell = await pollUntil(() => c.page.evaluate(() => window.__ronin.world.build.cutStand.top.position.y), (y) => y < 0.4, 3000);
      const cut1 = await c.page.evaluate(() => ({ title: document.getElementById("panel-title").textContent, bars: document.querySelectorAll("#panel .bar").length, cats: window.__ronin.data.gsa.categories.length, count: document.querySelector("#panel .cut-count")?.textContent }));
      const reset = await pollUntil(() => c.page.evaluate(() => window.__ronin.world.fx.cutT), (t) => t < 0, 5000);
      await c.page.keyboard.press("KeyE");
      const cut2 = await pollUntil(() => c.page.evaluate(() => document.querySelector("#panel .cut-count")?.textContent), (v) => v === "2", 3000);
      record(
        "dojo cutting stand: E cuts the tatami (top falls, fresh roll returns); dialog shows breaks by technique and counts cuts",
        c0.ok && fell.ok && reset.ok && cut1.title === "Cutting stand" && cut1.bars === cut1.cats && cut1.count === "1" && cut2.ok,
        JSON.stringify({ ...cut1, fellTo: fell.v, cut2: cut2.v }),
      );
      await c.page.close();

      const h = await openPage(browser, `at=4.2,19,${EAST}`);
      await h.page.keyboard.press("KeyE");
      const faced = await pollUntil(() => h.page.evaluate(() => window.__ronin.world.fx.rigOpen("holo-card")), (v) => v > 0.95, 6000);
      const card = await h.page.evaluate(() => ({
        mini: document.querySelectorAll("#panel .arena-mini .mini").length,
        gsaLink: [...document.querySelectorAll("#panel a")].some((a) => a.href.includes("app.grayswan.ai")),
        image: window.__ronin.data.operator.image,
        portrait: document.querySelector("#panel .card-mark.holo-mini img")?.className ?? "missing",
        holo: window.__ronin.world.build.holoPortrait.state,
      }));
      // With no picture set, the default ronin shows on the card and in the dialog.
      const portraitOk = card.image ? card.portrait !== "missing" : card.portrait.includes("is-default") && card.holo === "default";
      record("dojo holo card turns to face you; operator card shows arena standing, the Gray Swan link and the portrait", faced.ok && card.mini === 4 && card.gsaLink && portraitOk, JSON.stringify(card));
      await h.page.close();

      // A profile picture set in content shows as the hologram: the 3D ID card, the operator card and the welcome screen.
      const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
      const op = { handle: "Pictured", title: "Test", focus: "", since: "", platforms: [], path: ["One"], links: [], image: png };
      const opPatch = encodeURIComponent(JSON.stringify({ operator: op }));
      const pp = await openPage(browser, `at=4.2,19,${EAST}&patch=${opPatch}`);
      const holo = await pollUntil(() => pp.page.evaluate(() => window.__ronin.world.build.holoPortrait.state), (v) => v === "image", 5000);
      await pp.page.keyboard.press("KeyE");
      const dialogSrc = await pollUntil(() => pp.page.evaluate(() => document.querySelector("#panel .card-mark.holo-mini img")?.src ?? ""), (v) => v === png, 3000);
      await pp.page.close();
      const wp = await openPage(browser, `at=0,20,${NORTH}&welcome=1&gate=0&patch=${opPatch}`);
      await sleep(1700);
      const welcomeHolo = await wp.page.evaluate(() => {
        const img = document.querySelector(".welcome-holo .holo-img");
        const frame = document.querySelector(".welcome-holo .holo-frame");
        return { src: img?.src ?? "", blend: frame ? getComputedStyle(frame).mixBlendMode : "", visible: !!img && getComputedStyle(document.querySelector(".welcome-holo")).opacity > 0.5 };
      });
      await wp.page.screenshot({ path: path.join(SHOTS, "welcome-portrait.png") });
      await wp.page.close();
      record(
        "profile picture (operator image) shows as a hologram on the 3D ID card, the operator card and the welcome screen",
        holo.ok && dialogSrc.ok && welcomeHolo.src === png && welcomeHolo.blend === "screen" && welcomeHolo.visible,
        JSON.stringify({ holo: holo.v, dialog: dialogSrc.ok, welcome: { ...welcomeHolo, src: welcomeHolo.src.slice(0, 22) } }),
      );
    }

    {
      // Arena Gate: gong, braziers, category banners, torii.
      const { page } = await openPage(browser, `at=-7.4,-28.5,${WEST}`);
      const g0 = await waitFor(page, (s) => s.prompt.includes("Strike the gong"), 4000);
      await page.keyboard.press("KeyE");
      await pollUntil(() => page.evaluate(() => Math.abs(window.__ronin.world.fx.gongSwing)), (v) => v > 0.02, 3000);
      const gong = await page.evaluate(() => ({
        swing: Math.abs(window.__ronin.world.fx.gongSwing),
        boost: window.__ronin.world.build.arena.braziers.map((b) => b.pulse.boost),
        toast: document.getElementById("toast").textContent.replace(/\s+/g, " ").trim(),
        panel: !document.getElementById("panel").hidden,
      }));
      record("arena gong: struck in the world (swing, braziers flare, rank toast), no dialog", g0.ok && gong.swing > 0.02 && gong.boost.every((b) => b > 0.5) && /Rank/.test(gong.toast) && !gong.panel, JSON.stringify(gong));
      await page.close();

      const br = await openPage(browser, `at=4.5,-25,${EAST}`);
      const b0 = await waitFor(br.page, (s) => s.prompt.includes("Stoke the brazier"), 4000);
      await br.page.keyboard.press("KeyE");
      await sleep(150);
      const stoked = await br.page.evaluate(() => window.__ronin.world.build.arena.braziers[1].pulse.boost);
      record("arena brazier: stoking flares it", b0.ok && stoked > 0.5, `boost=${stoked.toFixed(2)}`);
      await br.page.close();

      const cats = [
        { name: "Broken cat", breaks: 4 },
        { name: "Standing cat", breaks: 0 },
      ];
      const patch = encodeURIComponent(JSON.stringify({ gsa: { rank: 5, bestRank: 3, bestRankNote: "", totalBreaks: 8, payouts: 0, categories: cats } }));
      const bn = await openPage(browser, `at=-10.5,-27.5,${WEST}&patch=${patch}`);
      const banners = await bn.page.evaluate(() => window.__ronin.world.build.rigs.filter((r) => r.id.startsWith("banner-")).length);
      const n0 = await waitFor(bn.page, (s) => s.prompt.includes("Standing cat"), 4000);
      await bn.page.keyboard.press("KeyE");
      const nd = await waitFor(bn.page, (s) => s.panelOpen && s.panelTitle === "Arena banners", 4000);
      const info = await bn.page.evaluate(() => ({ state: document.querySelector("#panel .pill")?.textContent, share: document.querySelectorAll("#panel .big")[1]?.textContent }));
      await bn.page.click("#panel-body .nav .prev");
      const prev = await pollUntil(() => bn.page.evaluate(() => ({ name: document.querySelector("#panel .detail-title")?.textContent, state: document.querySelector("#panel .pill")?.textContent, share: document.querySelectorAll("#panel .big")[1]?.textContent })), (v) => v.name === "Broken cat", 3000);
      record(
        "arena banners: one per category; broken vs still standing, share of total",
        banners === 2 && n0.ok && nd.ok && info.state === "Still standing" && info.share === "0%" && prev.ok && prev.v.state === "Broken" && prev.v.share === "50%",
        JSON.stringify({ banners, info, prev: prev.v }),
      );
      await bn.page.screenshot({ path: path.join(SHOTS, "arena-banner.png") });
      await bn.page.close();

      const t = await openPage(browser, `at=0,-10.5,${NORTH}`);
      const base = await t.page.evaluate(() => window.__ronin.world.build.arena.toriiLight.intensity);
      await hold(t.page, "KeyW", 1100);
      const flare = await t.page.evaluate(() => ({ i: window.__ronin.world.build.arena.toriiLight.intensity, z: window.__ronin.world.position.z }));
      record("walking under the torii flares its lamp", flare.z < -12.5 && flare.i > base * 1.5, JSON.stringify({ base, ...flare }));
      await t.page.close();
    }

    {
      // Direction board at the crossroads: an arrow per section, English labels when near, E opens the
      // Directions dialog (map, a row per section with bearing and walking distance), Walk there takes you in.
      const { page, errors } = await openPage(browser, "at=1.4,11.6,2.4");
      const r0 = await waitFor(page, (s) => s.prompt.includes("direction board"), 5000);
      await sleep(400);
      const board = await page.evaluate(() => ({
        zones: window.__ronin.world.build.signBoards.map((b) => b.zone).join(","),
        labels: document.querySelectorAll("#sign-labels .sign-label.show").length,
        names: [...document.querySelectorAll("#sign-labels .sign-label")].map((e) => e.textContent).join(","),
      }));
      await page.screenshot({ path: path.join(SHOTS, "signpost.png") });
      await page.keyboard.press("KeyE");
      const opened = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Direction board", 4000);
      const dlg = await page.evaluate(() => ({
        rows: document.querySelectorAll("#panel .dir-row").length,
        ways: [...document.querySelectorAll("#panel .dir-way")].map((e) => e.textContent),
        map: !!document.querySelector("#panel svg.district-map"),
        zonesOnMap: document.querySelectorAll("#panel svg.district-map .zone").length,
        names: [...document.querySelectorAll("#panel svg.district-map .zone-name")].map((e) => e.textContent).join(" "),
        go: document.querySelectorAll("#panel .dir-go").length,
      }));
      await page.screenshot({ path: path.join(SHOTS, "directions.png") });
      await page.evaluate(() => {
        const row = [...document.querySelectorAll("#panel .dir-row")].find((r) => r.querySelector(".t").textContent === "Dojo");
        row.querySelector(".dir-go").click();
      });
      const arrived = await pollUntil(
        () => page.evaluate(() => ({ x: window.__ronin.world.position.x, z: window.__ronin.world.position.z, panel: !document.getElementById("panel").hidden })),
        (v) => v.z > 15 && Math.abs(v.x) < 4 && !v.panel,
        25000,
        250,
      );
      // The minimap follows you into the dojo, and clicking it opens the full map from there.
      const mini = await pollUntil(
        () =>
          page.evaluate(() => {
            const you = document.querySelector(".minimap .you")?.getAttribute("transform") ?? "";
            const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(you);
            const cur = document.querySelector(".minimap .zone-rect.current");
            return { x: m ? Number(m[1]) : NaN, z: m ? Number(m[2]) : NaN, current: cur?.parentElement?.querySelector("title")?.textContent ?? "" };
          }),
        (v) => v.z > 15 && v.current === "Dojo",
        4000,
      );
      await page.click(".minimap");
      const fromMini = await waitFor(page, (s) => s.panelOpen && s.panelTitle === "Direction board", 4000);
      record(
        "direction board: an arrow per section with English labels; E opens a map (English names) and the way to each; Walk there takes you in; the minimap follows and opens the map",
        r0.ok &&
          board.zones === "arena,shrine,archive,forge,sealed,dojo" &&
          board.names === "Arena Gate,Shrine of Blades,Scroll Archive,Forge,Sealed Districts,Dojo" &&
          board.labels >= 3 &&
          opened.ok &&
          dlg.rows === 6 &&
          dlg.ways.every((w) => /^(N|NE|E|SE|S|SW|W|NW) · \d+ m$/.test(w)) &&
          dlg.map &&
          dlg.zonesOnMap === 7 &&
          ["Arena Gate", "Shrine of", "Blades", "Scroll", "Archive", "Forge", "Sealed", "Districts", "Dojo", "Crossroads"].every((n) => dlg.names.includes(n)) &&
          dlg.go === 6 &&
          arrived.ok &&
          mini.ok &&
          fromMini.ok &&
          errors.length === 0,
        JSON.stringify({ board, dlg, arrived: arrived.v, mini: mini.v, fromMini: fromMini.ok, errors: errors.slice(0, 2) }),
      );
      await page.close();
    }

    {
      // Welcome screen: opens dormant (?gate=1 forces it), the first key starts the sound and lights the card
      // (intro sounds and theme music), the next enters with the entrance sound; the world never moves.
      const { page, errors } = await openPage(browser, `at=0,20,${NORTH}&welcome=1&gate=1`);
      const card = () =>
        page.evaluate(() => {
          const stats = Object.fromEntries([...document.querySelectorAll(".welcome-stat")].map((s) => [s.querySelector("dt").textContent, s.querySelector("dd").textContent]));
          const d = window.__ronin.data;
          const w = window.__ronin.welcome;
          const card = document.querySelector(".welcome-card");
          return {
            open: w.isOpen(),
            awake: w.isAwake(),
            gate: !!document.querySelector(".welcome-gate"),
            cardVisible: !!card && getComputedStyle(card).visibility === "visible",
            hudHidden: document.body.classList.contains("welcome-open"),
            handle: document.querySelector(".welcome-who .handle")?.textContent === (d.operator.handle.trim() || "—"),
            blades: stats.Blades,
            wins: String(d.wins.length),
            camY: window.__ronin.world.camera.position.y,
            running: window.__ronin.sfx.running,
            theme: window.__ronin.sfx.themePlaying,
            played: { ...window.__ronin.sfx.played },
          };
        });
      const dormant = await card();
      const before = await state(page);
      await page.keyboard.press("KeyW");
      await pollUntil(() => page.evaluate(() => window.__ronin.sfx.running), (v) => v, 3000);
      await sleep(1900); // the intro and count-up play
      const awake = await card();
      await page.screenshot({ path: path.join(SHOTS, "welcome.png") });
      await page.keyboard.press("KeyW");
      await sleep(1300);
      const after = await state(page);
      const entered = await page.evaluate(() => ({
        open: window.__ronin.welcome.isOpen(),
        removed: !document.querySelector(".welcome"),
        hudHidden: document.body.classList.contains("welcome-open"),
        theme: window.__ronin.sfx.themePlaying,
        enter: window.__ronin.sfx.played.enter || 0,
        toast: document.getElementById("toast").textContent.replace(/s+/g, " ").trim(),
        camY: window.__ronin.world.camera.position.y,
      }));
      const moved = Math.hypot(after.x - before.x, after.z - before.z);
      record(
        "welcome screen: dormant until a key starts the sound; intro sounds and theme play; the next key enters, the world never moves",
        dormant.open && !dormant.awake && dormant.gate && !dormant.cardVisible && dormant.hudHidden && dormant.camY > 2.3 &&
          awake.open && awake.awake && awake.cardVisible && awake.running && awake.theme && awake.played.welcome === 1 && awake.handle && awake.blades === awake.wins &&
          !entered.open && entered.removed && !entered.hudHidden && !entered.theme && entered.enter === 1 && /Dojo/.test(entered.toast) && entered.camY < 1.8 &&
          moved < 0.01 && errors.length === 0,
        JSON.stringify({ dormant: { ...dormant, played: undefined }, awake: { ...awake, played: awake.played }, entered, moved: moved.toFixed(3), errors: errors.slice(0, 2) }),
      );
      await page.close();
    }

    {
      // Day mode: ?sky=day shows full day at once; N cycles Auto → Day → Night; the choice is remembered.
      const { page, errors } = await openPage(browser, `at=0,11,${NORTH}&sky=day`);
      const look = () =>
        page.evaluate(() => {
          const fx = window.__ronin.world.fx;
          const sky = window.__ronin.world.scene.getObjectByName("sky");
          const sprites = sky.children.filter((o) => o.isSprite && o.visible).length;
          const btn = document.getElementById("btn-sky");
          return {
            mode: fx.skyMode,
            daylight: Number(fx.daylight.toFixed(2)),
            fog: Number(fx.fog.color.getHSL({}).l.toFixed(2)),
            stars: fx.stars.visible,
            sprites,
            label: btn.textContent,
            bodyDay: document.body.classList.contains("day"),
            stored: localStorage.getItem("ronin-sky"),
          };
        });
      const day = await look();
      await page.evaluate(() => {
        const w = window.__ronin.world;
        w.yaw = Math.PI - 0.2;
        w.pitch = 0.12;
      });
      await sleep(600);
      await page.screenshot({ path: path.join(SHOTS, "day.png") });
      await page.keyboard.press("KeyN");
      const toNight = await pollUntil(look, (v) => v.daylight === 0, 4000);
      await page.keyboard.press("KeyN");
      await sleep(200);
      const auto = await look();
      const expected = await page.evaluate(() => window.__ronin.daylightAt(window.__ronin.kolkataHour()));
      const autoTarget = await page.evaluate(() => window.__ronin.world.fx.daylightTarget);
      await page.keyboard.press("KeyN");
      await page.goto(BASE + `?q=low&at=0,11,${NORTH}`, { waitUntil: "load" });
      await page.waitForFunction(() => window.__ronin && !document.getElementById("boot"), { timeout: 30000 });
      const reloaded = await look();
      await page.evaluate(() => localStorage.removeItem("ronin-sky"));
      record(
        "day mode: hazy sky and red sun by day; N cycles Auto → Day → Night; the choice is remembered",
        day.mode === "day" && day.daylight === 1 && day.fog > 0.3 && !day.stars && day.sprites === 2 && day.label === "Day" && day.bodyDay &&
          toNight.ok && toNight.v.label === "Night" && toNight.v.fog < 0.1 && toNight.v.stars && !toNight.v.bodyDay && toNight.v.stored === "night" &&
          auto.label === "Auto" && auto.stored === "auto" && autoTarget === expected &&
          reloaded.mode === "day" && reloaded.daylight === 1 && reloaded.label === "Day" && errors.length === 0,
        JSON.stringify({ day, night: toNight.v, auto: { ...auto, autoTarget, expected }, reloaded, errors: errors.slice(0, 2) }),
      );
      await page.close();
    }

    {
      // Sound: synthesised, starts on the first gesture, footsteps follow the ground, M mutes and is remembered.
      const { page, errors } = await openPage(browser, `at=0,20,${NORTH}`);
      const before = await page.evaluate(() => ({ running: window.__ronin.sfx.running, pressed: document.getElementById("btn-sound").getAttribute("aria-pressed") }));
      await hold(page, "KeyW", 1200);
      const walked = await page.evaluate(() => ({ running: window.__ronin.sfx.running, played: { ...window.__ronin.sfx.played } }));
      record(
        "sound starts on the first gesture; walking the dojo plays tatami footsteps",
        !before.running && before.pressed === "true" && walked.running && walked.played["step:tatami"] >= 1 && errors.length === 0,
        JSON.stringify({ before, walked, errors: errors.slice(0, 2) }),
      );

      await page.keyboard.press("KeyM");
      await sleep(400);
      const muted = await page.evaluate(() => ({ on: window.__ronin.sfx.on, state: window.__ronin.sfx.running, pressed: document.getElementById("btn-sound").getAttribute("aria-pressed"), stored: localStorage.getItem("ronin-sound") }));
      await page.reload({ waitUntil: "load" });
      await page.waitForFunction(() => window.__ronin && !document.getElementById("boot"), { timeout: 30000 });
      const reloaded = await page.evaluate(() => ({ on: window.__ronin.sfx.on, pressed: document.getElementById("btn-sound").getAttribute("aria-pressed") }));
      await page.click("#btn-sound");
      await pollUntil(() => page.evaluate(() => window.__ronin.sfx.running), (v) => v, 3000);
      const back = await page.evaluate(() => ({ on: window.__ronin.sfx.on, running: window.__ronin.sfx.running, pressed: document.getElementById("btn-sound").getAttribute("aria-pressed"), stored: localStorage.getItem("ronin-sound") }));
      record(
        "M mutes (suspends audio), survives a reload; the Sound button turns it back on",
        !muted.on && !muted.state && muted.pressed === "false" && muted.stored === "off" && !reloaded.on && reloaded.pressed === "false" && back.on && back.running && back.pressed === "true" && back.stored === "on",
        JSON.stringify({ muted, reloaded, back }),
      );
      await page.close();

      const g = await openPage(browser, `at=-7.4,-28.5,${WEST}`);
      await waitFor(g.page, (s) => s.prompt.includes("Strike the gong"), 4000);
      await g.page.keyboard.press("KeyE");
      await sleep(300);
      const gong = await g.page.evaluate(() => ({ running: window.__ronin.sfx.running, played: { ...window.__ronin.sfx.played } }));
      record("striking the gong (the first gesture) rings it", gong.running && gong.played.gong === 1 && g.errors.length === 0, JSON.stringify({ ...gong, errors: g.errors.slice(0, 2) }));
      await g.page.close();
    }
  } catch (e) {
    console.error("HARNESS ERROR", e);
    record("harness ran to completion", false, String(e));
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
