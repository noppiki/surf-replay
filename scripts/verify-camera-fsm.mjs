// Explicit-state check of the camera ownership machine (src/ui/camera.js).
// The machine is tiny, so the checker validates the complete state x event product,
// ownership invariants, reachability, and context-reset/return-cancellation properties.
// Usage: node scripts/verify-camera-fsm.mjs [path/to/camera.js]
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const target = resolve(process.argv[2] || new URL("../src/ui/camera.js", import.meta.url).pathname);
const { CAMERA_STATES, CAMERA_EVENTS, cameraTransitions, transitionCameraState, cameraWriter } = await import(pathToFileURL(target).href);
const violations = [];
const report = (name, msg) => { if (!violations.some((v) => v.name === name)) violations.push({ name, msg }); };

const expectedStates = ["default", "free", "returning"];
const expectedEvents = ["ORBIT", "RESET", "CONTEXT", "DONE", "LOAD_FREE"];
if (!Array.isArray(CAMERA_STATES) || CAMERA_STATES.join() !== expectedStates.join()) report("StateAlphabet", `states ${CAMERA_STATES}`);
if (!Array.isArray(CAMERA_EVENTS) || CAMERA_EVENTS.join() !== expectedEvents.join()) report("EventAlphabet", `events ${CAMERA_EVENTS}`);

let pairs = 0;
for (const state of expectedStates) {
  const row = cameraTransitions?.[state];
  if (!row) { report("TotalTable", `missing row for ${state}`); continue; }
  for (const event of expectedEvents) {
    pairs++;
    if (!Object.hasOwn(row, event)) { report("TotalTable", `missing ${state} x ${event}`); continue; }
    let next;
    try { next = transitionCameraState(state, event); } catch (e) { report("TotalTable", `${state} x ${event}: ${e.message}`); continue; }
    if (!expectedStates.includes(next)) report("ValidTargets", `${state} x ${event} -> ${next}`);
    if (event === "CONTEXT" && next !== "default") report("ContextResets", `${state} --CONTEXT--> ${next}`);
    if (event === "ORBIT" && next !== "free") report("OrbitEntersFree", `${state} --ORBIT--> ${next}`);
    if (state === "free" && event === "RESET" && next !== "returning") report("ResetStartsReturn", `free --RESET--> ${next}`);
    if (state === "returning" && event === "ORBIT" && next !== "free") report("OrbitCancelsReturn", `returning --ORBIT--> ${next}`);
    if (state === "returning" && event === "DONE" && next !== "default") report("ReturnCompletes", `returning --DONE--> ${next}`);
    if (state === "free" && event === "DONE" && next !== "free") report("LateDoneIgnored", `free --DONE--> ${next}`);
    if (state === "default" && event === "DONE" && next !== "default") report("LateDoneIgnored", `default --DONE--> ${next}`);
  }
}
if (pairs !== expectedStates.length * expectedEvents.length) report("ExhaustiveProduct", `${pairs} pairs instead of ${expectedStates.length * expectedEvents.length}`);

const writerExpected = { default: "default-camera", free: "orbit-controls", returning: "return-tween" };
const writers = new Set();
for (const state of expectedStates) {
  let writer;
  try { writer = cameraWriter(state); } catch (e) { report("WriterTotal", `${state}: ${e.message}`); continue; }
  writers.add(writer);
  if (writer !== writerExpected[state]) {
    const name = state === "free" ? "FreeWriterOrbit" : state === "default" ? "DefaultWriterDefault" : "ReturnWriterTween";
    report(name, `${state} writer is ${writer}`);
  }
}
if (writers.size !== expectedStates.length) report("WriterExclusive", `writers ${[...writers].join(",")}`);

// BFS reachability from default, and inverse reachability back to default.
const edges = new Map(expectedStates.map((s) => [s, new Set()]));
for (const s of expectedStates) for (const e of expectedEvents) {
  try { edges.get(s).add(transitionCameraState(s, e)); } catch {}
}
const forward = new Set(["default"]); let grew = true;
while (grew) { grew = false; for (const s of [...forward]) for (const n of edges.get(s) || []) if (!forward.has(n)) { forward.add(n); grew = true; } }
for (const s of expectedStates) if (!forward.has(s)) report("AllStatesReachable", `${s} unreachable from default`);
const reverse = new Map(expectedStates.map((s) => [s, new Set()]));
for (const [s, outs] of edges) for (const n of outs) reverse.get(n).add(s);
const canDefault = new Set(["default"]); grew = true;
while (grew) { grew = false; for (const s of expectedStates) if (!canDefault.has(s) && [...edges.get(s)].some((n) => canDefault.has(n))) { canDefault.add(s); grew = true; } }
for (const s of expectedStates) if (!canDefault.has(s)) report("NoTrap", `${s} can never return to default`);

console.log(`checked ${target}`);
console.log(`state/event product: ${expectedStates.length} states x ${expectedEvents.length} events = ${pairs} pairs; writers: ${[...writers].join(", ")}`);
if (!violations.length) { console.log("OK: camera state machine invariants hold"); process.exit(0); }
for (const v of violations) console.log(`VIOLATION ${v.name}: ${v.msg}`);
process.exit(1);
