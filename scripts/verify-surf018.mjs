// SURF018 3D playback verification: exact + show modes, NaN check, screenshots.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shots = join(root, "docs/screens");
mkdirSync(shots, { recursive: true });
const URL_INDEX = pathToFileURL(join(root, "index.html")).href;

const browser = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) failures++; };

async function openMode(mode, t, w = 1440, h = 900) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${URL_INDEX}?sample=SURF018.CSV&t=${t}&mode=${mode}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__surf.store.get().analysis != null);
  await new Promise((r) => setTimeout(r, 600));
  return { page, errors };
}

// NaN / range check over the whole session attitude
async function attitudeCheck(page, label) {
  const res = await page.evaluate(() => {
    const s = window.__surf.store.get();
    const att = s.analysis.attitude;
    if (!att) return { ok: false, why: "no attitude" };
    let nan = 0, pMin = 1e9, pMax = -1e9, rMin = 1e9, rMax = -1e9;
    for (let i = 0; i < att.pitch.length; i++) {
      const p = att.pitch[i], r = att.roll[i], y = att.yaw[i];
      if (!Number.isFinite(p) || !Number.isFinite(r) || !Number.isFinite(y)) { nan++; continue; }
      pMin = Math.min(pMin, p); pMax = Math.max(pMax, p);
      rMin = Math.min(rMin, r); rMax = Math.max(rMax, r);
    }
    return { ok: nan === 0, nan, pMin, pMax, rMin, rMax, n: att.pitch.length };
  });
  check(res.ok, `${label}: attitude has no NaN over ${res.n} samples`);
  if (res.ok) console.log(`  ${label}: pitch [${res.pMin.toFixed(1)}, ${res.pMax.toFixed(1)}], roll [${res.rMin.toFixed(1)}, ${res.rMax.toFixed(1)}]`);
  return res;
}

// full view screenshot at ride section
{
  const { page, errors } = await openMode("exact", 120);
  await attitudeCheck(page, "exact");
  check(errors.length === 0, `exact: no page errors (${errors.join(" | ") || "none"})`);
  const badge = await page.$eval("#sample-badge", (b) => !b.hidden && b.textContent);
  check(badge === "実測データ（サーフィン中の記録）", `exact: real-data badge visible ("${badge}")`);
  const t = await page.evaluate(() => window.__surf.store.get().time.toFixed(2));
  check(Math.abs(parseFloat(t) - 120) < 1.0, `exact: seeked to ride section (t=${t})`);
  await page.screenshot({ path: join(shots, "surf018-exact-ride-wide.png") });
  await page.close();
}

// show mode
{
  const { page, errors } = await openMode("show", 120);
  await attitudeCheck(page, "show");
  check(errors.length === 0, `show: no page errors (${errors.join(" | ") || "none"})`);
  const note = await page.$eval("#mode-note", (e) => e.textContent);
  check(note.includes("創作") || note.includes("推定"), `show: mode note labels invented path ("${note}")`);
  await page.screenshot({ path: join(shots, "surf018-show-ride-wide.png") });
  await page.close();
}

// close-up: zoom camera in via URL free-view if supported; else smaller viewport crop of stage
for (const mode of ["exact", "show"]) {
  const page = await (await openMode(mode, 118, 900, 700)).page;
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: join(shots, `surf018-${mode}-ride-close.png`), clip: { x: 0, y: 0, width: 900, height: 700 } });
  await page.close();
}

await browser.close();
console.log(failures ? `\n${failures} FAILURES` : "\nALL PASS");
process.exit(failures ? 1 : 0);
