// Measure the real render loop in show mode with SwiftShader and with the machine GPU.
// Usage: node scripts/measure-fps.mjs [output.json]
import puppeteer from "puppeteer-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const url = `${pathToFileURL(join(root, "index.html")).href}?sample=SYNTH01.CSV&mode=show&t=35`;
const outPath = process.argv[2] || join(root, "docs/free-camera/fps.json");
const measureMs = Number(process.argv[3] || 5000);
mkdirSync(dirname(outPath), { recursive: true });

async function measure(kind, args) {
  const browser = await puppeteer.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: "new",
    args,
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => window.__surf?.store.get().analysis != null);
  await new Promise((r) => setTimeout(r, 500));
  await page.click("#play");
  const result = await page.evaluate(async (ms) => {
    const canvas = document.querySelector("#stage canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    let frames = 0;
    const start = performance.now();
    await new Promise((done) => {
      const loop = () => {
        frames++;
        if (performance.now() - start < ms) requestAnimationFrame(loop); else done();
      };
      requestAnimationFrame(loop);
    });
    const elapsed = performance.now() - start;
    return { fps: frames / (elapsed / 1000), renderer, canvas: [canvas.width, canvas.height], elapsedMs: elapsed, frames };
  }, measureMs);
  await browser.close();
  return { kind, ...result, fps: Number(result.fps.toFixed(1)), errors };
}

const rows = [];
rows.push(await measure("swiftshader", ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]));
rows.push(await measure("gpu", []));
writeFileSync(outPath, JSON.stringify(rows, null, 2) + "\n");
console.log(JSON.stringify(rows, null, 2));
