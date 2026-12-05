// Proves verify-camera-fsm can fail: each mutant is a one-line scratch break of src/ui/camera.js.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const src = readFileSync(join(root, "src/ui/camera.js"), "utf8");
const rowFree = 'free: Object.freeze({ ORBIT: "free", RESET: "returning", CONTEXT: "default", DONE: "free", LOAD_FREE: "free" }),';
const rowReturning = 'returning: Object.freeze({ ORBIT: "free", RESET: "returning", CONTEXT: "default", DONE: "default", LOAD_FREE: "free" }),';
const MUTANTS = [
  ["mode/session switch stays free", rowFree, rowFree.replace('CONTEXT: "default"', 'CONTEXT: "free"'), "ContextResets"],
  ["free view is written by the default camera", 'if (state === "free") return "orbit-controls";', 'if (state === "free") return "default-camera";', "FreeWriterOrbit"],
  ["input during return is ignored", rowReturning, rowReturning.replace('ORBIT: "free"', 'ORBIT: "returning"'), "OrbitCancelsReturn"],
  ["return never completes", rowReturning, rowReturning.replace('DONE: "default"', 'DONE: "returning"'), "ReturnCompletes"],
  ["late completion steals free view", rowFree, rowFree.replace('DONE: "free"', 'DONE: "default"'), "LateDoneIgnored"],
];
const dir = mkdtempSync(join(tmpdir(), "camera-fsm-mutant-"));
let ok = true;
for (const [name, from, to, expect] of MUTANTS) {
  if (!src.includes(from)) { console.log(`STALE mutant "${name}": anchor not found in camera.js`); ok = false; continue; }
  const file = join(dir, "camera.js");
  writeFileSync(file, src.replace(from, to));
  const r = spawnSync(process.execPath, [join(root, "scripts/verify-camera-fsm.mjs"), file], { encoding: "utf8" });
  const line = r.stdout.split("\n").find((l) => l.startsWith(`VIOLATION ${expect}`)) || r.stdout.split("\n").find((l) => l.startsWith("VIOLATION")) || "(no violation)";
  const caught = r.status !== 0 && line.startsWith(`VIOLATION ${expect}`);
  console.log(`${caught ? "CAUGHT" : "MISSED"}  ${name}\n        ${line}`);
  ok &&= caught;
}
rmSync(dir, { recursive: true });
console.log(ok ? "every camera mutant was caught" : "SOME CAMERA MUTANTS SURVIVED");
process.exit(ok ? 0 : 1);
