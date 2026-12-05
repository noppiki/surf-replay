// Bundle into classic IIFE scripts so index.html works from file:// and offline.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
mkdirSync(join(root, "dist"), { recursive: true });

await build({
  entryPoints: [join(root, "src/ui/app.js")],
  bundle: true, format: "iife", target: "es2020", minify: true,
  outfile: join(root, "dist/app.js"), logLevel: "warning",
});

// Embedded samples: generated dummy sessions first, then the real bench test.
const samples = [];
const sdir = join(root, "samples");
for (const f of readdirSync(sdir).filter((f) => /\.csv$/i.test(f)).sort()) {
  const memo = join(sdir, f.replace(/\.csv$/i, ".memo.txt"));
  const synth = /^SYNTH/i.test(f);
  samples.push({ name: f, kind: synth ? "demo" : "real",
    note: synth ? "ダミーデータ（合成・正解ラベル付き）" : "実測データ（サーフィン中の記録）",
    text: readFileSync(join(sdir, f), "utf8"),
    memo: existsSync(memo) ? readFileSync(memo, "utf8") : null });
}
const real = join(root, "../test-session/SURF001.CSV");
if (existsSync(real)) samples.push({ name: "SURF001.CSV", kind: "bench", note: "机上テスト（実測）", text: readFileSync(real, "utf8") });
writeFileSync(join(root, "dist/samples.js"), `window.SURF_SAMPLES=${JSON.stringify(samples)};`);
console.log(`built dist/app.js, dist/samples.js (${samples.length} samples)`);
