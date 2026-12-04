import { norm, cross, dot } from "./rot.js";

export const NOSE_AXES = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };
// XIAO nRF52840 Sense v1.1 places the LSM6DS3TR-C so its -X axis points at the USB-C edge.
export const XIAO_USB_EDGE_NOSE_AXIS = "-x";
export const DEFAULT_NOSE_AXIS = XIAO_USB_EDGE_NOSE_AXIS;
const WIN_S = 1.0;
const SEARCH_FRACTION = 0.3;

function median(arr) { const a = Float64Array.from(arr).sort(); return a[a.length >> 1]; }
function quantile(arr, q) { const a = Float64Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; }

// Find the stillest 1 s window, preferring the start of the recording (board on the beach).
export function findStillWindow(s) {
  const per = Math.max(10, Math.round(WIN_S / s.dtStats.mean));
  const hop = Math.max(1, per >> 2);
  let best = null;
  for (let i = 0; i + per <= s.n; i += hop) {
    const g = s.gmag.subarray(i, i + per), a = s.amag.subarray(i, i + per);
    let mean = 0; for (const v of a) mean += v; mean /= per;
    let sd = 0; for (const v of a) sd += (v - mean) ** 2; sd = Math.sqrt(sd / per);
    const g90 = quantile(g, 0.9);
    const score = g90 / 3 + sd / 0.01 + Math.abs(mean - 1) / 0.03;
    const early = s.t[i] <= s.duration * SEARCH_FRACTION;
    const still = g90 < 8 && sd < 0.03 && Math.abs(mean - 1) < 0.08;
    const cand = { i0: i, i1: i + per, score, still, early };
    const rank = (c) => (c.still && c.early ? 0 : c.still ? 1 : 2);
    if (!best || rank(cand) < rank(best) || (rank(cand) === rank(best) && cand.score < best.score)) best = cand;
  }
  return best;
}

// Mounting rotation M (rows = board x,y,z in sensor coords) and gyro bias, from the still window.
export function calibrate(s, noseAxis) {
  const w = findStillWindow(s);
  const sl = (c) => c.subarray(w.i0, w.i1);
  const mean = (c) => { let m = 0; for (const v of sl(c)) m += v; return m / (w.i1 - w.i0); };
  const up = norm([mean(s.ax), mean(s.ay), mean(s.az)]);
  const bias = [median(sl(s.gx)), median(sl(s.gy)), median(sl(s.gz))];
  const nose0 = NOSE_AXES[noseAxis];
  const along = dot(nose0, up);
  if (Math.abs(along) > 0.8) {
    return { ok: false, error: `選んだノーズ軸（${noseAxis}）が重力方向とほぼ平行です。別の軸を選んでください。`, window: w, up, bias };
  }
  const x = norm(nose0.map((v, k) => v - along * up[k]));
  const y = cross(up, x);
  const tilt = (Math.acos(Math.max(-1, Math.min(1, dot(up, [0, 0, 1])))) * 180) / Math.PI;
  return { ok: true, M: [x, y, up], bias, window: w, up, tiltDeg: tilt };
}

// Board-frame, bias-free columns. 3-tap gyro median drops the single-sample glitches seen in SURF001 (neutral on synthetic: docs/ahrs-experiment.txt).
export function toBoardFrame(s, cal, { gyroMedian = true } = {}) {
  const n = s.n, M = cal.M;
  const out = { ax: new Float32Array(n), ay: new Float32Array(n), az: new Float32Array(n), gx: new Float32Array(n), gy: new Float32Array(n), gz: new Float32Array(n) };
  const gs = [s.gx, s.gy, s.gz].map((c, k) => {
    const r = new Float32Array(n);
    for (let i = 0; i < n; i++) r[i] = c[i] - cal.bias[k];
    if (!gyroMedian) return r;
    const m = r.slice();
    for (let i = 1; i < n - 1; i++) { const a = r[i - 1], b = r[i], c2 = r[i + 1]; m[i] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c2)); }
    return m;
  });
  for (let i = 0; i < n; i++) {
    const a = [s.ax[i], s.ay[i], s.az[i]], g = [gs[0][i], gs[1][i], gs[2][i]];
    out.ax[i] = dot(M[0], a); out.ay[i] = dot(M[1], a); out.az[i] = dot(M[2], a);
    out.gx[i] = dot(M[0], g); out.gy[i] = dot(M[1], g); out.gz[i] = dot(M[2], g);
  }
  return out;
}
