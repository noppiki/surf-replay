import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseImuCsv } from "../src/core/session.js";
import { analyzeSession } from "../src/core/analyze.js";
import { synthSession } from "../src/core/synth.js";
import { scoreSeed } from "../scripts/score-detector.mjs";
import { DEFAULT_NOSE_AXIS } from "../src/core/calib.js";

const surf001Url = ["../../test-session/SURF001.CSV", "../samples/SURF001.CSV"]
  .map((u) => new URL(u, import.meta.url)).find((u) => existsSync(fileURLToPath(u)));

for (const seed of [7, 11, 23, 42]) {
  test(`synthetic seed ${seed}: every labelled event found once, IoU >= 0.5, turns counted`, () => {
    const r = scoreSeed(seed);
    for (const [kind, v] of Object.entries(r.kinds)) {
      assert.equal(v.found, v.truth, `${kind} count`);
      assert.ok(v.iou >= 0.5, `${kind} IoU ${v.iou}`);
    }
    assert.deepEqual(r.turnsFound, r.turnsTruth);
  });
}

test("a failed takeoff (paddle, no ride) produces no ride", () => {
  const syn = synthSession({ script: [["still", 4], ["sit", 5], ["paddle", 12], ["sit", 10]], seed: 3 });
  const a = analyzeSession(parseImuCsv(syn.csv, "x"), { noseAxis: "+x" });
  assert.deepEqual(a.events.map((e) => e.kind), ["paddle"]);
});

test("nose axis setting: a sensor mounted 90 deg rotated needs -y", () => {
  const syn = synthSession({ mountYawDeg: 90, seed: 5 });
  const s = parseImuCsv(syn.csv, "x");
  const good = analyzeSession(s, { noseAxis: "-y" }), bad = analyzeSession(s, { noseAxis: "+x" });
  assert.equal(good.stats.rides, 2);
  assert.deepEqual(good.events.filter((e) => e.kind === "ride").map((e) => e.turns), [4, 2]);
  const ride = syn.labels.find((l) => l.kind === "ride");
  let i = 0; for (let k = 0; k < s.n; k++) if (s.t[k] >= ride.t0 && s.t[k] < ride.t1 && syn.truth.roll[k] > syn.truth.roll[i]) i = k;
  assert.ok(good.attitude.roll[i] > 25, `right axis: roll ${good.attitude.roll[i]} at truth ${syn.truth.roll[i]}`);
  assert.ok(Math.abs(bad.attitude.roll[i]) < Math.abs(good.attitude.roll[i]) / 2, "wrong axis reads roll as pitch");
});

test("XIAO USB-edge nose mount: the default axis reads a 180 deg mounted sensor", () => {
  const syn = synthSession({ mountYawDeg: 180, seed: 5 });
  const s = parseImuCsv(syn.csv, "x");
  const good = analyzeSession(s, { noseAxis: DEFAULT_NOSE_AXIS }), bad = analyzeSession(s, { noseAxis: "+x" });
  assert.equal(DEFAULT_NOSE_AXIS, "-x");
  const ride = syn.labels.find((l) => l.kind === "ride");
  let i = 0; for (let k = 0; k < s.n; k++) if (s.t[k] >= ride.t0 && s.t[k] < ride.t1 && syn.truth.roll[k] > syn.truth.roll[i]) i = k;
  assert.ok(good.attitude.roll[i] > 25, `USB-edge nose axis: roll ${good.attitude.roll[i]} at truth ${syn.truth.roll[i]}`);
  assert.ok(bad.attitude.roll[i] < -25, `reversed axis flips the measured rail: roll ${bad.attitude.roll[i]}`);
});

test("nose axis parallel to gravity is refused with a message", () => {
  const s = parseImuCsv(readFileSync(surf001Url, "utf8"), "SURF001.CSV");
  const a = analyzeSession(s, { noseAxis: "+z" });
  assert.equal(a.attitude, null);
  assert.match(a.calib.text, /重力方向/);
});

test("SURF001 bench test (nearly still): no events", () => {
  const s = parseImuCsv(readFileSync(surf001Url, "utf8"), "SURF001.CSV");
  const a = analyzeSession(s, { noseAxis: "+x" });
  assert.deepEqual(a.events, []);
  assert.equal(a.stats.rides, 0);
});

test("formal check of the detector state machine passes", () => {
  const r = spawnSync(process.execPath, [new URL("../scripts/verify-fsm.mjs", import.meta.url).pathname], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout);
});
