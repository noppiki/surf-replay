// Synthetic surf session with ground truth: attitude, segments, turns.
// Forward model: specific force f_b = R^T (a_w + e_z) [g]; gyro = body rate from R_k^T R_{k+1}.
import { DEG, eulerToQuat, quatToMat, transpose, matVec, quatMul } from "./rot.js";

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

// Default script: beach, sit, paddle, takeoff, ride (4 turns), sit, paddle, takeoff, ride (2 turns), wipeout, sit.
export const DEFAULT_SCRIPT = [
  ["still", 4], ["sit", 6], ["paddle", 18], ["takeoff", 1.2], ["ride", 12, { turns: 4 }],
  ["sit", 8], ["paddle", 14], ["takeoff", 1.2], ["ride", 7, { turns: 2 }], ["wipeout", 3], ["sit", 9],
];

export function synthSession({ script = DEFAULT_SCRIPT, seed = 7, mountTiltDeg = 14, mountYawDeg = 0, biasDps = [0.1, -2.0, 0.4], noiseG = 0.004, noiseDps = 0.25, gyroScale = 1, biasDriftDps = 0 } = {}) {
  const r = rng(seed);
  // segment table
  let t = 0;
  const segs = script.map(([kind, dur, opt = {}]) => { const s = { kind, t0: t, t1: t + dur, ...opt }; t += dur; return s; });
  const T = t;
  // wipeout tumbling: random sinusoid bank
  const tumble = Array.from({ length: 6 }, () => ({ f: 0.8 + 1.2 * r(), ph: 2 * Math.PI * r() }));
  const pitchJolt = (u) => Math.exp(-((u - 0.35) ** 2) / 0.02);

  const BLEND = 0.4; // s, crossfade between segments so attitude stays continuous
  function stateAt(time) {
    const k = Math.max(0, segs.findIndex((x) => time >= x.t0 && time < x.t1));
    const cur = segState(segs[k] || segs[segs.length - 1], time);
    const since = time - (segs[k] || segs[0]).t0;
    if (k === 0 || since >= BLEND) return cur;
    const prev = segState(segs[k - 1], time);
    const w = 0.5 - 0.5 * Math.cos((Math.PI * since) / BLEND);
    const mix = (a, b) => a + (b - a) * w;
    return { pitch: mix(prev.pitch, cur.pitch), roll: mix(prev.roll, cur.roll), yawRate: mix(prev.yawRate, cur.yawRate), aw: prev.aw.map((v, j) => mix(v, cur.aw[j])) };
  }
  function segState(s, time) {
    const u = (time - s.t0) / (s.t1 - s.t0);
    let pitch = 0, roll = 0, yawRate = 0, aw = [0, 0, 0];
    switch (s.kind) {
      case "still": break;
      case "sit":
        pitch = 2.5 * Math.sin(2 * Math.PI * 0.18 * time); roll = 3 * Math.sin(2 * Math.PI * 0.23 * time + 1);
        aw = [0, 0, 0.04 * Math.sin(2 * Math.PI * 0.2 * time)]; break;
      case "paddle": {
        const f = 1.5; // stroke rate
        pitch = 3 + 1.5 * Math.sin(2 * Math.PI * f * time);
        roll = 5 * Math.sin(Math.PI * f * time); // alternating arms
        aw = [0.22 * Math.max(0, Math.sin(2 * Math.PI * f * time)) - 0.07, 0, 0.08 * Math.sin(2 * Math.PI * f * time + 0.6)];
        break;
      }
      case "takeoff":
        pitch = 3 - 18 * pitchJolt(u) + 6 * Math.sin(Math.PI * u);
        roll = 6 * Math.sin(2 * Math.PI * u);
        aw = [0.9 * pitchJolt(u), 0, 1.1 * pitchJolt(u)]; break;
      case "ride": {
        const n = s.turns;
        const ramp = Math.min(1, u * 8, (1 - u) * 8);
        const ph = 2 * Math.PI * (n / 2) * u; // n half-cycles -> n turns
        roll = 34 * Math.sin(ph) * ramp;
        yawRate = -55 * Math.sin(ph) * ramp; // rolling onto the right rail turns right (yaw negative)
        pitch = -4 + 6 * Math.sin(2 * ph + 0.5) * ramp;
        aw = [0.05 * Math.cos(ph), 0.3 * Math.sin(ph) * ramp, 0.25 * Math.abs(Math.sin(ph)) * ramp];
        break;
      }
      case "wipeout": {
        const env = Math.sin(Math.PI * u);
        roll = env * 100 * tumble.slice(0, 3).reduce((a, k) => a + Math.sin(2 * Math.PI * k.f * time + k.ph), 0) / 3;
        pitch = env * 55 * Math.sin(2 * Math.PI * tumble[3].f * time + tumble[3].ph);
        yawRate = env * 260 * Math.sin(2 * Math.PI * tumble[4].f * time + tumble[4].ph);
        aw = [2.2 * env * Math.sin(2 * Math.PI * tumble[5].f * time), 1.8 * env * Math.cos(2 * Math.PI * tumble[4].f * time), 1.5 * env * Math.sin(2 * Math.PI * tumble[3].f * time)];
        break;
      }
    }
    return { pitch, roll, yawRate, aw };
  }

  // time base with jitter like the logger (4..18.5 ms, mean 10 ms)
  const times = [0];
  while (times[times.length - 1] < T) times.push(times[times.length - 1] + Math.min(0.0185, Math.max(0.0039, 0.01 + 0.0018 * gauss(r))));
  const n = times.length;
  // integrate yaw from yaw rate (fine step), build truth attitude
  const truth = { pitch: new Float32Array(n), roll: new Float32Array(n), yaw: new Float32Array(n) };
  const Rs = new Array(n), aws = new Array(n);
  let yaw = 0;
  for (let i = 0; i < n; i++) {
    const st = stateAt(times[i]);
    if (i) yaw += st.yawRate * (times[i] - times[i - 1]);
    truth.pitch[i] = st.pitch; truth.roll[i] = st.roll; truth.yaw[i] = yaw;
    Rs[i] = quatToMat(eulerToQuat(st.pitch, st.roll, yaw));
    aws[i] = st.aw;
  }
  // mounting: sensor yawed by mountYawDeg (90 -> NOSE is sensor -y), then tilted; default nose = +x
  const Mq = quatMul(eulerToQuat(mountTiltDeg, 8, 0), eulerToQuat(0, 0, mountYawDeg));
  const Mbs = quatToMat(Mq); // sensor->board
  const Msb = transpose(Mbs);
  const cols = { ax: [], ay: [], az: [], gx: [], gy: [], gz: [] };
  for (let i = 0; i < n; i++) {
    const Rt = transpose(Rs[i]);
    const fb = matVec(Rt, [aws[i][0], aws[i][1], aws[i][2] + 1]);
    let wb = [0, 0, 0];
    const j = Math.min(n - 1, i + 1), k = j === i ? i - 1 : i;
    const Rrel = multiply(transpose(Rs[k]), Rs[k + 1]); // body rotation over the step
    const dt = times[k + 1] - times[k];
    wb = [(Rrel[2][1] - Rrel[1][2]) / 2, (Rrel[0][2] - Rrel[2][0]) / 2, (Rrel[1][0] - Rrel[0][1]) / 2].map((v) => Math.asin(Math.max(-1, Math.min(1, v))) / dt / DEG);
    const fs = matVec(Msb, fb), ws = matVec(Msb, wb);
    cols.ax.push(fs[0] + noiseG * gauss(r)); cols.ay.push(fs[1] + noiseG * gauss(r)); cols.az.push(fs[2] + noiseG * gauss(r));
    const drift = biasDriftDps * (times[i] / T); // bias wanders linearly over the session (not seen by the still-window calibration)
    cols.gx.push(gyroScale * ws[0] + biasDps[0] + drift + noiseDps * gauss(r)); cols.gy.push(gyroScale * ws[1] + biasDps[1] - drift + noiseDps * gauss(r)); cols.gz.push(gyroScale * ws[2] + biasDps[2] + drift + noiseDps * gauss(r));
  }
  const lines = ["time_us,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps"];
  for (let i = 0; i < n; i++) {
    lines.push([Math.round(1_000_000 + times[i] * 1e6), cols.ax[i].toFixed(5), cols.ay[i].toFixed(5), cols.az[i].toFixed(5), cols.gx[i].toFixed(3), cols.gy[i].toFixed(3), cols.gz[i].toFixed(3)].join(","));
  }
  const labels = segs.filter((s) => ["paddle", "takeoff", "ride", "wipeout"].includes(s.kind)).map(({ kind, t0, t1, turns }) => ({ kind, t0, t1, ...(turns ? { turns } : {}) }));
  return { csv: lines.join("\n") + "\n", truth, times, labels, mount: Mbs };
}

function multiply(A, B) { return [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j])); }
