// Explicit-state model check of the REAL event detector (src/core/fsm.js), not a hand model.
// 1) BFS over every reachable state of step(), checking per-transition invariants.
// 2) No trap: IDLE is reachable from every reachable state.
// 3) Driver check: segmentWindows() on every observation sequence up to DEPTH, plus random long ones.
// Usage: node scripts/verify-fsm.mjs [path/to/fsm.js]   (a mutant path proves the check can fail)
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const target = resolve(process.argv[2] || new URL("../src/core/fsm.js", import.meta.url).pathname);
const { step, initialState, OBS, P, segmentWindows } = await import(pathToFileURL(target).href);
const DEPTH = 8, RANDOM_RUNS = 20000, RANDOM_LEN = 240;

const key = (s) => `${s.mode}|${s.dwell}|${s.pend}|${s.pendTo}|${s.still}`;
const violations = [];
const report = (name, msg, trace) => { if (!violations.some((v) => v.name === name)) violations.push({ name, msg, trace }); };

// ---- 1. reachable state space ----
const seen = new Map([[key(initialState()), { s: initialState(), prev: null, obs: null }]]);
const edges = new Map();
const queue = [initialState()];
const traceTo = (k) => { const out = []; for (let n = seen.get(k); n && n.prev; n = seen.get(n.prev)) out.unshift(`${n.obs}→${n.s.mode}`); return out.join(", "); };
while (queue.length) {
  const s = queue.shift(), ks = key(s);
  for (const obs of OBS) {
    const { state: t, change } = step(s, obs);
    const kt = key(t);
    if (!edges.has(ks)) edges.set(ks, new Set());
    edges.get(ks).add(kt);
    const where = () => `${traceTo(ks)}${ks === key(initialState()) ? "" : ", "}${obs}→${t.mode}`;
    if (change) {
      if (change.to === "RIDE" && change.from !== "TAKEOFF") report("RideOnlyAfterTakeoff", `RIDE entered from ${change.from}`, where());
      // A takeoff may follow paddling, or a spike after enough stillness; never from anything else.
      if (change.to === "TAKEOFF" && change.from !== "PADDLE" && !(change.from === "IDLE" && s.still >= P.STILL_QUIET))
        report("TakeoffNeedsPaddleOrQuietIdle", `TAKEOFF entered from ${change.from} with still=${s.still}`, where());
      if (change.from === "WIPEOUT" && change.to !== "IDLE") report("WipeoutEndsInIdle", `WIPEOUT left to ${change.to}`, where());
      if (!(change.backdate >= 0 && change.backdate < s.dwell)) report("SegmentsOrdered", `backdate ${change.backdate} with dwell ${s.dwell} would empty or overlap the previous segment`, where());
      const EVIDENCE = { PADDLE: "PERIODIC", TAKEOFF: "SPIKE", RIDE: "SMOOTH", WIPEOUT: "CHAOS" };
      if (EVIDENCE[change.to] && obs !== EVIDENCE[change.to] && !(change.from === "TAKEOFF" && change.to === "PADDLE"))
        report("EntryMatchesEvidence", `${change.to} entered on ${obs}, expected ${EVIDENCE[change.to]}`, where());
      if (change.from === change.to) report("ChangeIsChange", `self change ${change.from}`, where());
    } else if (t.mode !== s.mode) report("ChangeReported", `mode changed ${s.mode}→${t.mode} without a change record`, where());
    if (t.mode === "TAKEOFF" && t.dwell > P.TAKEOFF_MAX) report("TakeoffBounded", `TAKEOFF dwell ${t.dwell} > ${P.TAKEOFF_MAX}`, where());
    if (t.pend < 0 || t.pend > P.DWELL_CAP || t.dwell < 1 || t.dwell > P.DWELL_CAP || t.still < 0 || t.still > P.STILL_CAP)
      report("CountersBounded", `pend ${t.pend} dwell ${t.dwell} still ${t.still}`, where());
    if (!seen.has(kt)) { seen.set(kt, { s: t, prev: ks, obs }); queue.push(t); }
  }
}
// ---- 2. no trap state ----
const canIdle = new Set([...seen.keys()].filter((k) => k.startsWith("IDLE|")));
let grew = true;
while (grew) { grew = false; for (const [k, out] of edges) if (!canIdle.has(k) && [...out].some((x) => canIdle.has(x))) { canIdle.add(k); grew = true; } }
for (const k of seen.keys()) if (!canIdle.has(k)) { report("NoTrap", `state ${k} can never return to IDLE`, traceTo(k)); break; }

// ---- 3. driver: segments well-formed for every sequence up to DEPTH and for random long ones ----
function checkSegs(seq) {
  const segs = segmentWindows(seq, step);
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    if (!(g.w0 < g.w1 && g.w0 >= 0 && g.w1 <= seq.length)) return `segment ${g.kind} [${g.w0},${g.w1}) empty or out of range`;
    if (i && segs[i - 1].w1 > g.w0) return `segments overlap: ${segs[i - 1].kind} ends ${segs[i - 1].w1} after ${g.kind} starts ${g.w0}`;
    if (g.kind === "ride" && !(i && segs[i - 1].kind === "takeoff" && segs[i - 1].w1 === g.w0)) return "ride not directly preceded by its takeoff";
  }
  return null;
}
let sequences = 0;
function dfs(seq) {
  if (seq.length) { sequences++; const e = checkSegs(seq); if (e) { report("DriverSegments", e, seq.join(" ")); return true; } }
  if (seq.length === DEPTH) return false;
  for (const o of OBS) { seq.push(o); const bad = dfs(seq); seq.pop(); if (bad) return true; }
  return false;
}
dfs([]);
let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
for (let r = 0; r < RANDOM_RUNS && !violations.some((v) => v.name === "DriverSegments"); r++) {
  // runs of repeated observations so long dwell/exit paths are exercised
  const seq = []; while (seq.length < RANDOM_LEN) { const o = OBS[Math.floor(rnd() * OBS.length)]; const len = 1 + Math.floor(rnd() * 14); for (let i = 0; i < len; i++) seq.push(o); }
  const e = checkSegs(seq); if (e) report("DriverSegments", e, `random run ${r}`);
}

console.log(`checked ${target}`);
console.log(`reachable states: ${seen.size} (complete: every input sequence of any length), all-sequence driver check to depth ${DEPTH}: ${sequences} sequences, random runs: ${RANDOM_RUNS} x ${RANDOM_LEN}`);
if (!violations.length) { console.log("OK: all invariants hold"); process.exit(0); }
for (const v of violations) console.log(`VIOLATION ${v.name}: ${v.msg}\n  shortest path: ${v.trace}`);
process.exit(1);
