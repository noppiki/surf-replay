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

// Embedded samples: the real bench test plus generated synthetic sessions.
const samples = [];
const real = join(root, "../test-session/SURF001.CSV");
if (existsSync(real)) samples.push({ name: "SURF001.CSV", note: "机上テスト（実測）", text: readFileSync(real, "utf8") });
const sdir = join(root, "samples");
for (const f of readdirSync(sdir).filter((f) => /\.csv$/i.test(f)).sort()) {
  const memo = join(sdir, f.replace(/\.csv$/i, ".memo.txt"));
  samples.push({ name: f, note: "合成データ（正解ラベル付き）", text: readFileSync(join(sdir, f), "utf8"),
    memo: existsSync(memo) ? readFileSync(memo, "utf8") : null });
}
writeFileSync(join(root, "dist/samples.js"), `window.SURF_SAMPLES=${JSON.stringify(samples)};`);
console.log(`built dist/app.js, dist/samples.js (${samples.length} samples)`);
