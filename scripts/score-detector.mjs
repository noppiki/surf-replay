// Scores the detector against synthetic ground truth: per-kind IoU and turn counts.
import { parseImuCsv } from "../src/core/session.js";
import { analyzeSession } from "../src/core/analyze.js";
import { synthSession } from "../src/core/synth.js";

export function scoreSeed(seed, opts = {}) {
  const syn = synthSession({ seed, ...opts });
  const s = parseImuCsv(syn.csv, `seed${seed}`);
  const a = analyzeSession(s, { noseAxis: "+x" });
  const res = { seed, kinds: {}, events: a.events, labels: syn.labels, obs: a.obs };
  for (const kind of ["paddle", "takeoff", "ride", "wipeout"]) {
    const L = syn.labels.filter((l) => l.kind === kind), E = a.events.filter((e) => e.kind === kind);
    const inter = L.reduce((x, l) => x + E.reduce((y, e) => y + Math.max(0, Math.min(l.t1, e.t1) - Math.max(l.t0, e.t0)), 0), 0);
    const len = (A) => A.reduce((x, e) => x + e.t1 - e.t0, 0);
    res.kinds[kind] = { truth: L.length, found: E.length, iou: inter / (len(L) + len(E) - inter || 1) };
  }
  res.turnsTruth = syn.labels.filter((l) => l.kind === "ride").map((l) => l.turns);
  res.turnsFound = a.events.filter((e) => e.kind === "ride").map((e) => e.turns);
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const seed of [7, 11, 23, 42]) {
    const r = scoreSeed(seed);
    console.log(`seed ${seed}: ` + Object.entries(r.kinds).map(([k, v]) => `${k} ${v.found}/${v.truth} IoU ${v.iou.toFixed(2)}`).join(" | ") + ` | turns ${JSON.stringify(r.turnsFound)} vs ${JSON.stringify(r.turnsTruth)}`);
    if (process.argv.includes("-v")) console.log(r.events.map((e) => `${e.kind}:${e.t0.toFixed(1)}-${e.t1.toFixed(1)}`).join(" "));
  }
}
