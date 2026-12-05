// Proves verify-fsm can fail: each mutant is a one-line scratch break of src/core/fsm.js.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const src = readFileSync(join(root, "src/core/fsm.js"), "utf8");
const MUTANTS = [
  ["paddle can jump straight into a ride", 'SMOOTH: run("IDLE", P.PADDLE_EXIT_QUIET) }', 'SMOOTH: run("RIDE", 2) }', "RideOnlyAfterTakeoff"],
  ["takeoff from idle on any spike", "if (s.still >= P.STILL_QUIET) {", "if (s.still >= 0) {", "TakeoffNeedsPaddleOrQuietIdle"],
  ["wipeout recovers directly into paddling", 'PERIODIC: run("IDLE", P.WIPE_EXIT),', 'PERIODIC: run("PADDLE", P.WIPE_EXIT),', "WipeoutEndsInIdle"],
  ["backdate off by one", "const run = (to, needed) => [to, needed, needed - 1];", "const run = (to, needed) => [to, needed, needed];", "SegmentsOrdered"],
  ["takeoff timeout removed", 'if (s.mode === "TAKEOFF" && s.dwell + 1 >= P.TAKEOFF_MAX', 'if (false && s.mode === "TAKEOFF"', "TakeoffBounded"],
  ["wipeout never ends", "WIPEOUT: { CHAOS: \"reset\", CALM: run(\"IDLE\", P.WIPE_EXIT), STILL: run(\"IDLE\", P.WIPE_EXIT),\n             PERIODIC: run(\"IDLE\", P.WIPE_EXIT), SPIKE: run(\"IDLE\", P.WIPE_EXIT), SMOOTH: run(\"IDLE\", P.WIPE_EXIT) },", "WIPEOUT: { CHAOS: \"reset\", CALM: \"reset\", STILL: \"reset\", PERIODIC: \"reset\", SPIKE: \"reset\", SMOOTH: \"reset\" },", "NoTrap"],
  ["driver keeps the old segment open", "if (open) { segs.push({ kind: open.kind, w0: open.w0, w1: at }); open = null; }", "if (open && change.to === \"IDLE\") { segs.push({ kind: open.kind, w0: open.w0, w1: at }); open = null; }", "DriverSegments"],
  ["chaos during a takeoff becomes a ride", 'TAKEOFF: { SMOOTH: run("RIDE", P.RIDE_ENTER), CHAOS: run("WIPEOUT", P.WIPE_ENTER),', 'TAKEOFF: { SMOOTH: run("RIDE", P.RIDE_ENTER), CHAOS: run("RIDE", P.WIPE_ENTER),', "EntryMatchesEvidence"],
];
const dir = mkdtempSync(join(tmpdir(), "fsm-mutant-"));
let ok = true;
for (const [name, from, to, expect] of MUTANTS) {
  if (!src.includes(from)) { console.log(`STALE mutant "${name}": anchor not found in fsm.js`); ok = false; continue; }
  const file = join(dir, "fsm.js");
  writeFileSync(file, src.replace(from, to));
  const r = spawnSync(process.execPath, [join(root, "scripts/verify-fsm.mjs"), file], { encoding: "utf8" });
  const caught = r.status !== 0 && r.stdout.includes(`VIOLATION ${expect}`);
  const line = r.stdout.split("\n").find((l) => l.startsWith(`VIOLATION ${expect}`)) || r.stdout.split("\n").find((l) => l.startsWith("VIOLATION")) || "(no violation)";
  const path = (r.stdout.split("\n").find((l, i, a) => a[i - 1] === line && l.includes("shortest path")) || "").trim();
  console.log(`${caught ? "CAUGHT" : "MISSED"}  ${name}\n        ${line}\n        ${path}`);
  ok &&= caught;
}
rmSync(dir, { recursive: true });
console.log(ok ? "every mutant was caught" : "SOME MUTANTS SURVIVED");
process.exit(ok ? 0 : 1);
