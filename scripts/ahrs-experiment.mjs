// Settles the Madgwick settings by measurement: pitch/roll RMSE vs synthetic ground truth.
import { parseImuCsv } from "../src/core/session.js";
import { calibrate, toBoardFrame } from "../src/core/calib.js";
import { runAhrs } from "../src/core/ahrs.js";
import { synthSession } from "../src/core/synth.js";

const seeds = [7, 11, 23];
const rows = [];
const IMPERFECT = process.argv.includes("--imperfect"); // 2% gyro scale error + 1.5 dps bias drift
const sessions = seeds.map((seed) => { const syn = synthSession({ seed, ...(IMPERFECT ? { gyroScale: 1.02, biasDriftDps: 1.5 } : {}) }); const s = parseImuCsv(syn.csv, "x"); return { syn, s, cal: calibrate(s, "+x") }; });
for (const gyroMedian of [false, true]) for (const gate of [null, 0.15, 0.3]) for (const beta of [0.01, 0.033, 0.1, 0.3]) {
  const acc = { ride: [], all: [], after: [] };
  for (const { syn, s, cal } of sessions) {
    const a = runAhrs(s.t, toBoardFrame(s, cal, { gyroMedian }), { beta, gate });
    const wipe = syn.labels.find((l) => l.kind === "wipeout");
    const err = (i) => Math.hypot(a.pitch[i] - syn.truth.pitch[i], a.roll[i] - syn.truth.roll[i]);
    for (let i = 0; i < s.n; i++) {
      const e2 = err(i) ** 2;
      if (syn.labels.some((l) => l.kind === "ride" && s.t[i] >= l.t0 && s.t[i] < l.t1)) acc.ride.push(e2);
      if (s.t[i] < wipe.t0 || s.t[i] > wipe.t1) acc.all.push(e2);
      if (s.t[i] > wipe.t1 + 2) acc.after.push(e2);
    }
  }
  const r = (v) => Math.sqrt(v.reduce((x, y) => x + y, 0) / v.length);
  rows.push({ gyroMedian, gate, beta, ride: r(acc.ride), nonWipe: r(acc.all), afterWipe: r(acc.after) });
}
rows.sort((a, b) => a.nonWipe - b.nonWipe);
console.log(`tilt error RMSE [deg] = hypot(pitch err, roll err); 3 seeds; gyro ${IMPERFECT ? "with 2% scale error and 1.5 dps bias drift" : "ideal"}`);
console.log("median gate  beta   ride  non-wipeout  >2s after wipeout");
for (const x of rows) console.log(`${String(x.gyroMedian).padEnd(6)} ${String(x.gate).padEnd(5)} ${String(x.beta).padEnd(6)} ${x.ride.toFixed(2).padStart(5)} ${x.nonWipe.toFixed(2).padStart(9)} ${x.afterWipe.toFixed(2).padStart(10)}`);
