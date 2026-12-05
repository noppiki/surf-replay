import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseImuCsv } from "../src/core/session.js";
import { calibrate, toBoardFrame } from "../src/core/calib.js";
import { runAhrs } from "../src/core/ahrs.js";
import { synthSession } from "../src/core/synth.js";

const surf001Url = ["../../test-session/SURF001.CSV", "../samples/SURF001.CSV"]
  .map((u) => new URL(u, import.meta.url)).find((u) => existsSync(fileURLToPath(u)));

const rms = (a, b, mask) => { let s = 0, c = 0; for (let i = 0; i < a.length; i++) if (!mask || mask(i)) { s += (a[i] - b[i]) ** 2; c++; } return Math.sqrt(s / c); };

test("synthetic session: pitch and roll track ground truth outside the wipeout", () => {
  const syn = synthSession();
  const s = parseImuCsv(syn.csv, "synth.csv");
  const cal = calibrate(s, "+x");
  assert.ok(cal.ok);
  const att = runAhrs(s.t, toBoardFrame(s, cal));
  const wipe = syn.labels.find((l) => l.kind === "wipeout");
  const calm = (i) => s.t[i] < wipe.t0 - 0.5;
  assert.ok(rms(att.roll, syn.truth.roll, calm) < 3, `roll rmse ${rms(att.roll, syn.truth.roll, calm)}`);
  assert.ok(rms(att.pitch, syn.truth.pitch, calm) < 3, `pitch rmse ${rms(att.pitch, syn.truth.pitch, calm)}`);
});

test("sign convention: right rail down is positive roll, nose up is positive pitch", () => {
  const syn = synthSession({ script: [["still", 3], ["ride", 6, { turns: 2 }]] });
  const s = parseImuCsv(syn.csv, "synth.csv");
  const att = runAhrs(s.t, toBoardFrame(s, calibrate(s, "+x")));
  const iMax = syn.truth.roll.indexOf(Math.max(...syn.truth.roll));
  assert.ok(att.roll[iMax] > 20, `estimated roll at truth peak +34 is ${att.roll[iMax]}`);
});

test("SURF001 bench test: auto-levelling and bias removal keep attitude near zero", () => {
  const s = parseImuCsv(readFileSync(surf001Url, "utf8"), "SURF001.CSV");
  const cal = calibrate(s, "+x");
  assert.ok(cal.ok && cal.window.still);
  const last = s.n - 1;
  // gyro-only integration (beta = 0) isolates the bias: the -2 dps sits on the board pitch axis
  const fixed = runAhrs(s.t, toBoardFrame(s, cal), { beta: 0, gate: null });
  const raw = runAhrs(s.t, toBoardFrame(s, { ...cal, bias: [0, 0, 0] }), { beta: 0, gate: null });
  assert.ok(Math.abs(fixed.pitch[last]) < 2 && Math.abs(fixed.yaw[last]) < 2, `drift with bias removal p=${fixed.pitch[last]} y=${fixed.yaw[last]}`);
  assert.ok(Math.abs(raw.pitch[last]) > 50, `pitch drift without bias removal ${raw.pitch[last]}`);
  const att = runAhrs(s.t, toBoardFrame(s, cal));
  assert.ok(Math.abs(att.pitch[0]) < 1 && Math.abs(att.roll[0]) < 1, "auto-levelled start");
});
