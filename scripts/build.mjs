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

// Embedded samples: synthetic demos first, then real sessions, then the bench test.
// SURF001.CSV lives in samples/ so the build is reproducible without ../test-session.
const KIND_NOTE = {
  demo: "ダミーデータ（合成・正解ラベル付き）",
  real: "実測データ（サーフィン中の記録）",
  bench: "机上テスト（実測）",
};
const kindOf = (f) => (/^SYNTH/i.test(f) ? "demo" : /^SURF001/i.test(f) ? "bench" : "real");
const rank = { demo: 0, real: 1, bench: 2 };
const samples = [];
const sdir = join(root, "samples");
for (const f of readdirSync(sdir).filter((f) => /\.csv$/i.test(f)).sort()) {
  const memo = join(sdir, f.replace(/\.csv$/i, ".memo.txt"));
  const kind = kindOf(f);
  samples.push({ name: f, kind, note: KIND_NOTE[kind], text: readFileSync(join(sdir, f), "utf8"),
    memo: existsSync(memo) ? readFileSync(memo, "utf8") : null });
}
samples.sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name));
writeFileSync(join(root, "dist/samples.js"), `window.SURF_SAMPLES=${JSON.stringify(samples)};`);
console.log(`built dist/app.js, dist/samples.js (${samples.length} samples)`);
