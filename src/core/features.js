// Per-window features on a uniform grid, then a priority classifier into FSM observations.
export const HOP = 0.25;            // s between windows
const FS = 50;                       // Hz, uniform resample
const LONG = 2.0, SHORT = 0.5;       // s, window lengths
export const TH = Object.freeze({
  chaosG: 1.8, chaosDps: 250,        // wipeout: high G and high rotation together
  spikeG: 1.5, spikePitch: 10,       // takeoff: accel spike with a pitch swing
  surgeDps: 120, surgePitch: 18,     // pop-up takeoff: rotation surge with a large pitch swing, accel may stay low
  periodR: 0.45, periodStd: 0.035,   // paddle: 1-2 Hz autocorrelation peak on |a|
  smoothDps: 5, smoothHf: 0.6,       // ride: steady rotation, little high-frequency content
  stillG: 1.5, stillA: 1.15,         // stillness: board floating quietly before a takeoff
});

function resample(t, v, n) {
  const out = new Float32Array(n);
  let j = 0;
  for (let k = 0; k < n; k++) {
    const tk = k / FS;
    while (j < t.length - 2 && t[j + 1] < tk) j++;
    const a = Math.min(1, Math.max(0, (tk - t[j]) / (t[j + 1] - t[j] || 1)));
    out[k] = v[j] + (v[j + 1] - v[j]) * a;
  }
  return out;
}

export function windowFeatures(session, board, att) {
  const n = Math.floor(session.duration * FS) + 1;
  const gm = new Float32Array(session.n), am = new Float32Array(session.n);
  for (let i = 0; i < session.n; i++) { gm[i] = Math.hypot(board.gx[i], board.gy[i], board.gz[i]); am[i] = Math.hypot(board.ax[i], board.ay[i], board.az[i]); }
  const A = resample(session.t, am, n), G = resample(session.t, gm, n), Pt = resample(session.t, att.pitch, n);
  // smoothed gyro magnitude (0.3 s) for the high-frequency residual
  const sw = Math.round(0.3 * FS), Gs = new Float32Array(n);
  { let acc = 0; for (let k = 0; k < n; k++) { acc += G[k]; if (k >= sw) acc -= G[k - sw]; Gs[k] = acc / Math.min(k + 1, sw); } }
  const half = (s) => Math.round((s * FS) / 2);
  const out = [];
  for (let c = 0; c * HOP <= session.duration; c++) {
    const k = Math.round(c * HOP * FS);
    const a0 = Math.max(0, k - half(SHORT)), a1 = Math.min(n, k + half(SHORT));
    let aMax = 0, gMax = 0, gSum = 0, hf = 0, pMin = Infinity, pMax = -Infinity;
    for (let i = a0; i < a1; i++) {
      if (A[i] > aMax) aMax = A[i]; if (G[i] > gMax) gMax = G[i]; gSum += G[i];
      hf += Math.abs(G[i] - Gs[i]); if (Pt[i] < pMin) pMin = Pt[i]; if (Pt[i] > pMax) pMax = Pt[i];
    }
    const m = a1 - a0, gMean = gSum / m;
    // periodicity on the long window: normalized autocorrelation peak at 0.5-1.0 s lag (1-2 Hz)
    const l0 = Math.max(0, k - half(LONG)), l1 = Math.min(n, k + half(LONG)), L = l1 - l0;
    let mu = 0; for (let i = l0; i < l1; i++) mu += A[i]; mu /= L;
    let v0 = 0; for (let i = l0; i < l1; i++) v0 += (A[i] - mu) ** 2;
    let r = 0, freq = 0;
    if (v0 > 0 && L > FS) {
      for (let lag = Math.round(0.5 * FS); lag <= Math.round(1.0 * FS) && lag < L; lag++) {
        let s = 0; for (let i = l0; i + lag < l1; i++) s += (A[i] - mu) * (A[i + lag] - mu);
        const rr = s / v0 * (L / (L - lag));
        if (rr > r) { r = rr; freq = FS / lag; }
      }
    }
    out.push({ t: c * HOP, aMax, gMax, gMean, hfRatio: gMean > 0 ? hf / m / gMean : 0, pitchRange: pMax - pMin, r, freq, aStd: Math.sqrt(v0 / L) });
  }
  return out;
}

export function classify(f) {
  if (f.aMax > TH.chaosG && f.gMax > TH.chaosDps) return "CHAOS";
  // Two spike flavours: an accel spike with a pitch swing, or a rotation surge (pop-up)
  // whose accel stays low but whose pitch swing is larger.
  if ((f.aMax > TH.spikeG && f.pitchRange > TH.spikePitch) ||
      (f.gMax > TH.surgeDps && f.pitchRange > TH.surgePitch)) return "SPIKE";
  if (f.r > TH.periodR && f.aStd > TH.periodStd) return "PERIODIC";
  if (f.gMean > TH.smoothDps && f.hfRatio < TH.smoothHf) return "SMOOTH";
  if (f.gMean < TH.stillG && f.aMax < TH.stillA) return "STILL";
  return "CALM";
}
