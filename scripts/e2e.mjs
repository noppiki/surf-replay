// End-to-end check on the real artifact: index.html opened from file:// in headless Chrome.
// Loads CSVs through the real file input, drives the UI, asserts state, writes screenshots.
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shots = join(root, "docs/screens");
mkdirSync(shots, { recursive: true });
const URL_INDEX = pathToFileURL(join(root, "index.html")).href;
const SAMPLE = [join(root, "../test-session/SURF001.CSV"), join(root, "samples/SURF001.CSV")].find((p) => existsSync(p));
const only = process.argv[2]; // optional scenario filter

const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: process.env.HEADFUL ? false : "new",
  args: process.env.HEADFUL ? [] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failures++; };

async function newPage(w = 1440, h = 900) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(URL_INDEX, { waitUntil: "load" });
  return { page, errors };
}
const st = (page, expr) => page.evaluate(`(() => { const s = window.__surf.store.get(); return ${expr}; })()`);
const settle = (page, ms = 300) => new Promise((r) => setTimeout(r, ms));
const camSnap = (page) => page.evaluate(() => window.__surfCamera.snapshot());
const vecDiff = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const vecSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
async function installMoveWriteProbe(page) {
  await page.evaluate(() => {
    window.__moveWrites = [];
    window.__probeBefore = null;
    document.addEventListener("pointermove", () => {
      if (window.__surfCamera) window.__probeBefore = window.__surfCamera.snapshot().position;
    }, true);
  });
}
async function armMoveWriteProbe(page) {
  await page.evaluate(() => {
    window.__moveWrites = [];
    document.addEventListener("pointermove", () => {
      if (!window.__probeBefore) return;
      const after = window.__surfCamera.snapshot().position, before = window.__probeBefore;
      window.__moveWrites.push(Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]));
    }, false);
  });
}
async function dragCamera(page, dx = 120, dy = 42, button = "left") {
  const box = await page.$eval("#stage canvas", (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
  const x = box.x + box.width * 0.52, y = box.y + box.height * 0.52;
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up({ button });
}

const SYN = JSON.parse((await import("node:fs")).readFileSync(join(root, "samples/SYNTH01.labels.json"), "utf8"));
async function openUrl(qs, w, h, viewport = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: w || 1440, height: h || 900, deviceScaleFactor: 1, ...viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${URL_INDEX}?${qs}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__surf.store.get().analysis != null);
  await settle(page, 400);
  return { page, errors };
}

async function chipGeometry(page) {
  return page.evaluate(() => {
    const e = document.querySelector(".stage-view .stamp");
    if (!e) return null;
    const r = e.getBoundingClientRect(), v = document.querySelector("#stage").getBoundingClientRect();
    return { hidden: e.hidden, text: e.textContent, w: r.width, h: r.height, right: v.right - r.right, bottom: v.bottom - r.bottom, transform: getComputedStyle(e).transform };
  });
}
function checkSmallChip(chip, label) {
  check(chip && !chip.hidden && chip.text.includes("創作") && chip.text.includes("位置・波・泡"), `${label}: edge chip names the invented position, wave, and foam ("${chip?.text || "missing"}")`);
  check(chip && chip.w < 180 && chip.h < 30 && chip.right >= 5 && chip.right <= 24 && chip.bottom >= 5 && chip.bottom <= 24 && chip.transform === "none",
    `${label}: chip stays small and flush to the lower-right edge (${chip ? `${chip.w.toFixed(0)}x${chip.h.toFixed(0)}, right ${chip.right.toFixed(1)}, bottom ${chip.bottom.toFixed(1)}` : "missing"})`);
}

const scenarios = {
  async samplemode() {
    const { page, errors } = await newPage();
    check((await page.$eval("#empty-sample", (b) => b.textContent)) === "ダミーデータで動作確認", "empty state offers a dummy-data operation check");
    check((await page.$eval("#empty-sample-real", (b) => b.textContent)) === "実測データ（SURF018）で確認", "empty state offers a one-click real-data check");
    await page.click("#empty-sample");
    await page.waitForFunction(() => window.__surf.store.get().session != null);
    await settle(page, 400);
    check((await st(page, "s.session.name")) === "SYNTH01.CSV", "the dummy-data button opens the synthetic session directly");
    check((await page.$eval("#sample-badge", (b) => !b.hidden && b.textContent)) === "ダミーデータで確認中", "dummy provenance badge is visible");
    check((await page.$eval("#nose-axis", (s) => s.value)) === "-x", "XIAO USB-edge nose mount is the default axis");
    check((await page.$eval(".settings .hint", (p) => p.textContent)).includes("USB-C 端子側をノーズ"), "mounting hint names the USB-C edge as the nose side");
    const stats = await page.$$eval(".stat", (els) => els.map((e) => e.textContent));
    check(stats.some((x) => x.startsWith("2ライド数")) && stats.some((x) => x.startsWith("6ターン回数")), "dummy session immediately shows 2 rides and 6 turns");
    check((await page.$$eval("#events button", (bs) => bs.length)) === SYN.length, `dummy session shows ${SYN.length} labelled intervals`);
    await page.screenshot({ path: join(shots, "sample-mode.png") });
    await page.click("#open-sample");
    await page.waitForFunction(() => window.__surf.store.get().sessions.length >= 3);
    await settle(page, 400);
    const tabs0 = await page.$$eval("#sessions button", (bs) => bs.map((b) => b.textContent));
    check(tabs0.length === 3 && tabs0[0].startsWith("SYNTH01.CSV") && tabs0[1].startsWith("SURF018.CSV") && tabs0[2].startsWith("SURF001.CSV"), `sample mode opens all samples in demo/real/bench order (${tabs0.join(" | ")})`);
    await page.click("#sessions button:nth-child(2)");
    await page.waitForFunction(() => window.__surf.store.get().session.name === "SURF018.CSV");
    await settle(page, 300);
    check((await page.$eval("#sample-badge", (b) => !b.hidden && b.textContent)) === "実測データ（サーフィン中の記録）", "SURF018 tab keeps the real-session badge");
    await page.click("#sessions button:nth-child(3)");
    await settle(page, 300);
    check((await page.$eval("#sample-badge", (b) => !b.hidden && b.textContent)) === "机上テスト（実測）", "bench sample keeps a distinct real-measurement badge");
    await page.click("#open-sample");
    await settle(page, 300);
    const tabs1 = await page.$$eval("#sessions button", (bs) => bs.map((b) => b.textContent));
    check(tabs1.length === 3, "clicking sample mode again reuses the sample sessions instead of duplicating them");
    check(errors.length === 0, `no page errors (${errors.join(" | ") || "none"})`);
    await page.close();
    // the one-click real-data button from a fresh empty state
    const real = await newPage();
    await real.page.click("#empty-sample-real");
    await real.page.waitForFunction(() => window.__surf.store.get().session != null);
    await settle(real.page, 400);
    check((await st(real.page, "s.session.name")) === "SURF018.CSV", "one click on the real-data button opens SURF018.CSV");
    check((await real.page.$eval("#sample-badge", (b) => !b.hidden && b.textContent)) === "実測データ（サーフィン中の記録）", "SURF018 keeps the real-session badge");
    check(real.errors.length === 0, `no page errors on the real-data button (${real.errors.join(" | ") || "none"})`);
    await real.page.close();
  },
  async surf018() {
    // real surf session: attitude must stay finite across the whole 195.9 s recording
    for (const mode of ["exact", "show"]) {
      const { page, errors } = await openUrl(`sample=SURF018.CSV&t=120&mode=${mode}`);
      const res = await page.evaluate(() => {
        const s = window.__surf.store.get();
        const att = s.analysis.attitude;
        let nan = 0;
        for (let i = 0; i < att.pitch.length; i++) {
          if (!Number.isFinite(att.pitch[i]) || !Number.isFinite(att.roll[i]) || !Number.isFinite(att.yaw[i])) nan++;
        }
        return { nan, n: att.pitch.length, name: s.session.name };
      });
      check(res.name === "SURF018.CSV" && res.nan === 0, `${mode}: SURF018 attitude is finite over ${res.n} samples (${res.nan} NaN)`);
      check(errors.length === 0, `${mode}: no page errors (${errors.join(" | ") || "none"})`);
      await page.screenshot({ path: join(shots, `surf018-${mode}-ride-wide.png`) });
      await page.close();
    }
  },
  async phase1() {
    const { page, errors } = await newPage();
    await page.screenshot({ path: join(shots, "p1-empty.png") });
    const input = await page.$("#file");
    await input.uploadFile(SAMPLE);
    await page.waitForFunction(() => window.__surf.store.get().session != null);
    check(await st(page, "s.session.n") === 3837, "file input loads SURF001.CSV with 3837 samples");
    check(Math.abs(await st(page, "s.session.duration") - 38.36) < 0.05, "duration 38.36 s from time_us");
    // play 1.5 s at 2x -> about 3 s of session time
    await page.select("#speed", "2");
    await page.click("#play");
    const play0 = await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve({ t: window.__surf.store.get().time, now: performance.now() }))));
    await settle(page, 1500);
    const play1 = await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve({ t: window.__surf.store.get().time, now: performance.now() }))));
    await page.click("#play");
    const rate = (play1.t - play0.t) / ((play1.now - play0.now) / 1000);
    check(rate > 1.6 && rate < 2.4, `play at 2x advances session time at measured rate ${rate.toFixed(2)}x`);
    // seek with the planform: click at 50% of its width
    const pf = await page.$eval("#planform", (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await page.mouse.click(pf.x + 18 + (pf.w - 36) * 0.5, pf.y + pf.h / 2);
    const tSeek = await st(page, "s.time");
    check(Math.abs(tSeek - 19.18) < 0.3, `planform click at 50% seeks to mid-session (${tSeek.toFixed(2)} s)`);
    // seek with the charts: click at 25% of the plot width
    const ch = await page.$eval("#charts", (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await page.mouse.click(ch.x + 92 + (ch.w - 106) * 0.25, ch.y + 40);
    const tChart = await st(page, "s.time");
    check(Math.abs(tChart - 9.59) < 0.3, `chart click at 25% seeks (${tChart.toFixed(2)} s) and the shared clock follows`);
    const clock = await page.$eval("#clock", (e) => e.textContent);
    check(clock.startsWith(tChart.toFixed(1)), `clock text matches store time (${clock})`);
    await settle(page);
    await page.screenshot({ path: join(shots, "p1-loaded.png") });
    // drag & drop path: dispatch a real DataTransfer drop with the same file content
    const csv = await (await import("node:fs/promises")).readFile(SAMPLE, "utf8");
    await page.evaluate((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], "SURF001-dropped.CSV", { type: "text/csv" }));
      document.getElementById("drop").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, csv);
    await page.waitForFunction(() => window.__surf.store.get().sessions.length === 2);
    check(await st(page, "s.session.name") === "SURF001-dropped.CSV", "drop event loads a second session and selects it");
    check(errors.length === 0, `no page errors (${errors.join(" | ") || "none"})`);
    await page.close();
  },
  async phase2() {
    // real bench test: attitude near zero after auto-levelling
    let { page, errors } = await openUrl("sample=SURF001.CSV&t=20");
    const a = await st(page, "[s.analysis.attitude.pitch[2000], s.analysis.attitude.roll[2000], s.analysis.calib.tiltDeg]");
    check(Math.abs(a[0]) < 3 && Math.abs(a[1]) < 3, `SURF001 pitch/roll near 0 after levelling (${a[0].toFixed(1)}, ${a[1].toFixed(1)}), sensor tilt ${a[2].toFixed(1)} deg`);
    const px = await page.evaluate(() => { const c = document.querySelector("#stage canvas"); const g = c.getContext("webgl2") || c.getContext("webgl"); const p = new Uint8Array(4); g.readPixels(c.width >> 1, c.height >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); return [...p]; });
    check(px[3] > 0 && !(px[0] === 0xee && px[1] === 0xf2), `WebGL draws the board at canvas centre (rgba ${px})`);
    await page.screenshot({ path: join(shots, "p2-surf001.png") });
    check(errors.length === 0, `no page errors (${errors.join(" | ") || "none"})`);
    await page.close();
    // synthetic: at the first ride's right-rail peak the board must lean right (roll > 0)
    const ride = SYN.find((l) => l.kind === "ride");
    const tPeak = ride.t0 + (ride.t1 - ride.t0) / 8; // first half-cycle peak of 4 turns
    ({ page, errors } = await openUrl(`sample=SYNTH01.CSV&t=${tPeak}`));
    const r = await st(page, "s.analysis.attitude.roll[window.__surf.idx(s.time)]");
    check(r > 20, `synthetic right-rail turn shows roll +${r.toFixed(0)} deg (truth +34)`);
    await page.screenshot({ path: join(shots, "p2-synth-roll-right.png") });
    await page.close();
  },
  async phase3() {
    let { page, errors } = await openUrl("sample=SYNTH01.CSV&t=0");
    const kinds = await page.$$eval("#events button", (bs) => bs.map((b) => b.textContent.replace(/\s+/g, " ").trim()));
    check(kinds.length === SYN.length, `event list shows ${kinds.length} items (truth ${SYN.length})`);
    const rideIdx = kinds.findIndex((k) => k.startsWith("ライド"));
    await page.click(`#events li:nth-child(${rideIdx + 1}) button`);
    await settle(page);
    const [t, ev0] = await st(page, "[s.time, s.events.find((e) => e.kind === 'ride').t0]");
    check(Math.abs(t - ev0) < 1e-6, `clicking the first ride jumps to ${t.toFixed(2)} s`);
    const cur = await page.$eval(`#events li:nth-child(${rideIdx + 1}) button`, (b) => b.getAttribute("aria-current"));
    check(cur === "true", "jumped item is marked current");
    const stats = await page.$$eval(".stat", (els) => els.map((e) => e.textContent));
    check(stats.some((x) => x.startsWith("2ライド数")) && stats.some((x) => x.startsWith("6ターン回数")), `stats show 2 rides and 6 turns (${stats.slice(0, 3).join(" / ")})`);
    await page.click("#play"); await settle(page, 1200); await page.click("#play");
    await page.screenshot({ path: join(shots, "p3-synth-events.png") });
    check(errors.length === 0, `no page errors (${errors.join(" | ") || "none"})`);
    await page.close();
    ({ page, errors } = await openUrl("sample=SURF001.CSV&t=10"));
    const empty = await page.$eval("#events", (e) => e.textContent.trim());
    check(empty.includes("見つかりませんでした"), `SURF001 shows an explicit empty state ("${empty.slice(0, 30)}…")`);
    await page.screenshot({ path: join(shots, "p3-surf001-empty.png") });
    await page.select("#nose-axis", "+z");
    await settle(page);
    const msg = await page.$eval("#events", (e) => e.textContent.trim());
    check(msg.includes("重力方向とほぼ平行"), `nose axis +Z (parallel to gravity) explains itself in the events pane ("${msg.slice(0, 28)}…")`);
    await page.select("#nose-axis", "-x");
    await page.click('.modes button[data-mode="show"]');
    await settle(page, 400);
    checkSmallChip(await chipGeometry(page), "SURF001 in show mode");
    await page.screenshot({ path: join(shots, "p4-surf001-show-mode.png") });
    await page.close();
  },
  async phase4() {
    const { writeFileSync, mkdtempSync } = await import("node:fs");
    const tmp = mkdtempSync(join((await import("node:os")).tmpdir(), "surf-e2e-"));
    writeFileSync(join(tmp, "memo.txt"), "場所: テスト用メモ\n波: 腰\n装着: デッキ後方、XIAO USB-C 端子側をノーズへ\n");
    writeFileSync(join(tmp, "BATTLOG.TXT"), "0 4.12V\n60 4.05V\n120 3.98V\n");
    const { page, errors } = await newPage();
    const input = await page.$("#file");
    await input.uploadFile(SAMPLE, join(root, "samples/SYNTH01.CSV"), join(tmp, "memo.txt"), join(tmp, "BATTLOG.TXT"));
    await page.waitForFunction(() => window.__surf.store.get().sessions.length === 2);
    check(true, "one drop with 2 CSVs + memo + battlog makes 2 sessions");
    const tabs = await page.$$eval("#sessions button", (bs) => bs.map((b) => b.textContent));
    check(tabs.length === 2, `session tabs: ${tabs.join(" | ")}`);
    await page.click("#sessions button:nth-child(2)");
    await page.waitForFunction(() => window.__surf.store.get().session.name === "SYNTH01.CSV");
    const memo = await page.$eval("#memo", (e) => e.textContent);
    check(memo.includes("テスト用メモ") && memo.includes("4.12 V → 3.98 V"), "memo text and battery summary are shown for the session");
    // show mode at the middle of the first ride
    const ride = SYN.find((l) => l.kind === "ride");
    await page.evaluate((t) => window.__surf.store.set({ time: t }), (ride.t0 + ride.t1) / 2);
    await page.click('.modes button[data-mode="show"]');
    await settle(page, 400);
    const note = await page.$eval("#mode-note", (e) => e.textContent);
    check(note.includes("波・泡・軌跡は創作") && note.includes("実測していません"), `show mode says the wave, foam, and path are invented ("${note.slice(0, 24)}…")`);
    checkSmallChip(await chipGeometry(page), "show mode ride");
    const [px, sp] = await st(page, "[Math.hypot(s.analysis.path.x[window.__surf.idx(s.time)], s.analysis.path.y[window.__surf.idx(s.time)]), s.analysis.path.speed[window.__surf.idx(s.time)]]");
    check(px > 20 && sp > 3, `board has travelled ${px.toFixed(0)} m (invented) at ${sp.toFixed(1)} m/s during the ride`);
    await page.screenshot({ path: join(shots, "p4-show-mode.png") });
    await page.click('.modes button[data-mode="exact"]');
    await settle(page, 300);
    check(await page.$eval(".stage-view .stamp", (e) => e.hidden), "exact mode hides the edge provenance chip");
    await page.screenshot({ path: join(shots, "p4-exact-mode-same-time.png") });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await settle(page, 400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow === 0, `390 px wide: no horizontal scroll (${overflow}px)`);
    await page.screenshot({ path: join(shots, "p4-mobile.png"), fullPage: true });
    check(errors.length === 0, `no page errors (${errors.join(" | ") || "none"})`);
    await page.close();
    (await import("node:fs")).rmSync(tmp, { recursive: true, force: true });
  },
  async freecamera() {
    let { page, errors } = await openUrl("sample=SYNTH01.CSV&t=35&mode=show");
    let snap = await camSnap(page);
    check(snap.state === "default" && snap.writer === "default-camera", `show mode starts on the default camera (${snap.state}/${snap.writer})`);
    check(vecDiff(snap.position, snap.defaultPosition) < 0.001, `default camera transform is the cinematic camera (delta ${vecDiff(snap.position, snap.defaultPosition).toFixed(4)})`);
    check((await page.$eval("#camera-state", (e) => e.textContent)).includes("視点: 演出"), "camera status names the cinematic default");
    check(await page.$eval("#camera-reset", (b) => b.disabled), "reset button is disabled while the default camera owns the view");

    const before = snap;
    await dragCamera(page);
    await settle(page, 700);
    snap = await camSnap(page);
    check(snap.state === "free" && snap.writer === "orbit-controls", `drag enters the free orbit state (${snap.state}/${snap.writer})`);
    check(vecDiff(snap.position, before.position) > 0.01, `drag changes the camera transform (moved ${vecDiff(snap.position, before.position).toFixed(3)} m)`);
    check((await page.$eval("#camera-state", (e) => e.textContent)).includes("視点: 自由"), "camera status changes to free");
    check(await page.$eval("#camera-reset", (b) => !b.disabled), "reset button is enabled in free view");
    await page.screenshot({ path: join(shots, "free-camera-show-drag.png") });

    const zoomBefore = snap.distance;
    const cbox = await page.$eval("#stage canvas", (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
    await page.mouse.move(cbox.x + cbox.width / 2, cbox.y + cbox.height / 2);
    await page.mouse.wheel({ deltaY: -260 });
    await settle(page, 700);
    snap = await camSnap(page);
    check(snap.distance < zoomBefore - 0.03, `mouse wheel zooms in free view (${zoomBefore.toFixed(2)} -> ${snap.distance.toFixed(2)} m)`);

    const panBeforeRel = vecSub(snap.target, snap.board);
    await dragCamera(page, 76, 8, "right");
    await settle(page, 700);
    snap = await camSnap(page);
    const panAfterRel = vecSub(snap.target, snap.board);
    check(vecDiff(panBeforeRel, panAfterRel) > 0.01, `right-drag pans the board-following target (offset moved ${vecDiff(panBeforeRel, panAfterRel).toFixed(3)} m)`);

    await page.click("#camera-reset");
    await settle(page, 700);
    snap = await camSnap(page);
    check(snap.state === "default" && vecDiff(snap.position, snap.defaultPosition) < 0.01, `reset button returns to the default camera (${snap.state}, delta ${vecDiff(snap.position, snap.defaultPosition).toFixed(4)})`);

    await dragCamera(page, -100, 36);
    await settle(page, 400);
    await page.keyboard.press("KeyR");
    await settle(page, 700);
    snap = await camSnap(page);
    check(snap.state === "default" && vecDiff(snap.position, snap.defaultPosition) < 0.01, `R key returns to the default camera (${snap.state}, delta ${vecDiff(snap.position, snap.defaultPosition).toFixed(4)})`);

    await dragCamera(page, 70, -24);
    await settle(page, 300);
    await page.keyboard.press("KeyR");
    await settle(page, 100);
    snap = await camSnap(page);
    check(snap.state === "returning" && snap.controls?.enabled === false, `reset starts a controlled return (${snap.state}, input ${snap.controls?.enabled})`);
    await dragCamera(page, 64, 22);
    await settle(page, 300);
    snap = await camSnap(page);
    check(snap.state === "free" && snap.writer === "orbit-controls" && snap.controls?.enabled === true,
      `a fresh drag during return cancels back into free view (${snap.state}/${snap.writer}, input ${snap.controls?.enabled})`);
    await page.click("#camera-reset");
    await settle(page, 700);

    await dragCamera(page, 80, -30);
    await settle(page, 400);
    await page.click('.modes button[data-mode="exact"]');
    await settle(page, 500);
    snap = await camSnap(page);
    check(snap.state === "default" && vecDiff(snap.position, snap.defaultPosition) < 0.01, "mode switch resets to the exact-mode default camera");
    check((await page.$eval("#camera-state", (e) => e.textContent)).includes("視点: 既定"), "exact mode status names the fixed default");
    await page.screenshot({ path: join(shots, "free-camera-exact-default.png") });

    await dragCamera(page, 110, 28);
    await settle(page, 500);
    snap = await camSnap(page);
    check(snap.state === "free", "exact mode also enters free view");
    await page.click('.modes button[data-mode="show"]');
    await settle(page, 500);
    snap = await camSnap(page);
    check(snap.state === "default" && vecDiff(snap.position, snap.defaultPosition) < 0.01, "switching back to show mode resets to the cinematic default");

    await dragCamera(page, 90, 25);
    await settle(page, 500);
    const rel0snap = await camSnap(page);
    const rel0 = vecSub(rel0snap.target, rel0snap.board);
    const d0 = rel0snap.distance;
    await page.click("#play");
    await settle(page, 1200);
    await page.click("#play");
    await settle(page, 250);
    const rel1snap = await camSnap(page);
    const rel1 = vecSub(rel1snap.target, rel1snap.board);
    check(vecDiff(rel0, rel1) < 0.01 && Math.abs(d0 - rel1snap.distance) < 0.03,
      `while playing, the target follows the board with the same offset (delta ${vecDiff(rel0, rel1).toFixed(4)} m) and distance (d ${d0.toFixed(3)} -> ${rel1snap.distance.toFixed(3)})`);

    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await settle(page, 400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow === 0, `free camera controls at 390 px wide: no horizontal scroll (${overflow}px)`);
    await page.close();

    ({ page, errors } = await openUrl("sample=SYNTH01.CSV&t=35&mode=exact"));
    {
      const box = await page.$eval("#stage canvas", (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
      const x = box.x + box.width * 0.52, y = box.y + box.height * 0.52;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let k = 1; k <= 8; k++) await page.mouse.move(x + k * 18, y + k * 5);
      await page.mouse.up();
      await settle(page, 80);
      await page.keyboard.press("KeyR");
      await settle(page, 750);
      snap = await camSnap(page);
      check(snap.state === "default" && vecDiff(snap.position, snap.defaultPosition) < 0.01, "flick reset reaches the default camera before reuse");
      check(snap.controls && snap.controls.enabled === false && snap.controls.motion === 0,
        `reset clears stored orbit inertia before the next drag (${snap.controls ? `enabled ${snap.controls.enabled}, motion ${snap.controls.motion}` : "controls snapshot missing"})`);
      await installMoveWriteProbe(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await settle(page, 30);
      await armMoveWriteProbe(page);
      await page.mouse.move(x + 1, y + 1);
      await settle(page, 100);
      snap = await camSnap(page);
      const firstMoveWrites = await page.evaluate(() => window.__moveWrites.slice());
      const firstMoveDisplacement = firstMoveWrites[0] ?? Infinity;
      check(firstMoveDisplacement < 0.06,
        `a one-pixel first move after reset has no inherited-inertia jump (${firstMoveDisplacement.toFixed(4)} m, bound 0.06 m)`);
      check(snap.controls && snap.controls.enabled === true,
        `a fresh drag re-enables orbit input (${snap.controls ? `enabled ${snap.controls.enabled}` : "controls snapshot missing"})`);
      await page.mouse.up();
      await page.close();
    }

    ({ page, errors } = await openUrl("sample=SYNTH01.CSV&t=35&mode=show&cam=free&az=120&el=25&dist=5"));
    snap = await camSnap(page);
    const horizontal = Math.hypot(snap.position[0] - snap.target[0], snap.position[2] - snap.target[2]);
    const elevation = Math.atan2(snap.position[1] - snap.target[1], horizontal) * 180 / Math.PI;
    check(snap.state === "free" && Math.abs(snap.distance - 5) < 0.02 && Math.abs(elevation - 25) < 1.5,
      `URL camera spec opens a reproducible free view (state ${snap.state}, dist ${snap.distance.toFixed(3)}, el ${elevation.toFixed(1)})`);
    check(snap.position[1] - snap.waterY >= 0.034, `camera stays above the local water surface (clearance ${(snap.position[1] - snap.waterY).toFixed(2)} m)`);
    await page.screenshot({ path: join(shots, "free-camera-url-az120.png") });
    check(errors.length === 0, `no page errors in free camera scenario (${errors.join(" | ") || "none"})`);
    await page.close();

    const touchCtx = await openUrl("sample=SYNTH01.CSV&t=35&mode=exact", 390, 844, { hasTouch: true, isMobile: true });
    const tpage = touchCtx.page;
    check((await tpage.$eval("#stage canvas", (el) => getComputedStyle(el).touchAction)) === "none", "canvas opts out of browser touch gestures");
    const touchBox = await tpage.$eval("#stage canvas", (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
    const tx = touchBox.x + touchBox.width / 2, ty = touchBox.y + touchBox.height / 2;
    const one = await tpage.touchscreen.touchStart(tx - 35, ty);
    await one.move(tx + 42, ty + 24);
    await one.end();
    await settle(tpage, 700);
    let tsnap = await camSnap(tpage);
    check(tsnap.state === "free" && tsnap.writer === "orbit-controls", "one-finger drag rotates into touch free view");

    await tpage.click("#camera-reset");
    await settle(tpage, 700);
    tsnap = await camSnap(tpage);
    const twoD0 = tsnap.distance;
    const twoRel0 = vecSub(tsnap.target, tsnap.board);
    let ta = await tpage.touchscreen.touchStart(tx - 45, ty);
    let tb = await tpage.touchscreen.touchStart(tx + 45, ty);
    for (let k = 1; k <= 4; k++) { await ta.move(tx - 45 + 18 * k, ty); await tb.move(tx + 45 + 18 * k, ty); }
    await ta.end(); await tb.end();
    await settle(tpage, 900);
    tsnap = await camSnap(tpage);
    check(Math.abs(tsnap.distance - twoD0) < 0.03 && vecDiff(vecSub(tsnap.target, tsnap.board), twoRel0) > 0.05,
      `two-finger translation pans without changing distance (d ${twoD0.toFixed(2)} -> ${tsnap.distance.toFixed(2)}, target offset ${vecDiff(vecSub(tsnap.target, tsnap.board), twoRel0).toFixed(2)} m)`);

    await tpage.click("#camera-reset");
    await settle(tpage, 700);
    tsnap = await camSnap(tpage);
    const pinchD0 = tsnap.distance;
    ta = await tpage.touchscreen.touchStart(tx - 70, ty);
    tb = await tpage.touchscreen.touchStart(tx + 70, ty);
    for (let k = 1; k <= 4; k++) { await ta.move(tx - 70 + 13 * k, ty); await tb.move(tx + 70 - 13 * k, ty); }
    await ta.end(); await tb.end();
    await settle(tpage, 900);
    tsnap = await camSnap(tpage);
    check(Math.abs(tsnap.distance - pinchD0) > 0.25, `pinch zoom changes camera distance (${pinchD0.toFixed(2)} -> ${tsnap.distance.toFixed(2)} m)`);

    await installMoveWriteProbe(tpage);
    const held = await tpage.touchscreen.touchStart(tx - 35, ty);
    await held.move(tx + 20, ty + 15);
    await armMoveWriteProbe(tpage);
    await settle(tpage, 150);
    await tpage.keyboard.press("KeyR");
    await settle(tpage, 80);
    for (let k = 1; k <= 5; k++) {
      await held.move(tx + 20 + k * 12, ty + 15 + k * 3);
      await settle(tpage, 10);
    }
    const heldWrites = await tpage.evaluate(() => window.__moveWrites.slice());
    const maxHeldWrite = Math.max(0, ...heldWrites);
    check(maxHeldWrite < 1e-7,
      `held touch input after reset cannot write the camera during return (max event write ${maxHeldWrite.toFixed(6)} m)`);
    tsnap = await camSnap(tpage);
    check(tsnap.state === "returning" && tsnap.writer === "return-tween",
      `the return tween is the only camera writer while the interrupted drag continues (${tsnap.state}/${tsnap.writer})`);
    check(tsnap.controls && tsnap.controls.enabled === false,
      `reset disables orbit input while returning (${tsnap.controls ? `enabled ${tsnap.controls.enabled}` : "controls snapshot missing"})`);
    await held.end();
    await settle(tpage, 550);
    tsnap = await camSnap(tpage);
    check(tsnap.state === "default" && vecDiff(tsnap.position, tsnap.defaultPosition) < 0.01,
      `after the held drag ends the interrupted return completes (${tsnap.state}, delta ${vecDiff(tsnap.position, tsnap.defaultPosition).toFixed(4)})`);
    check(touchCtx.errors.length === 0, `no page errors in touch scenario (${touchCtx.errors.join(" | ") || "none"})`);
    await tpage.close();
  },
};

for (const [name, fn] of Object.entries(scenarios)) {
  if (only && name !== only) continue;
  console.log(`== ${name}`);
  await fn();
}
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
