// Boundary: raw files -> Session. Everything inside the app trusts these types.
//
// Session = {
//   id, name, n,
//   t: Float64Array        seconds since first sample (from time_us, jitter kept)
//   ax, ay, az: Float32Array   specific force, sensor frame [g]
//   gx, gy, gz: Float32Array   angular rate, sensor frame [deg/s]
//   amag, gmag: Float32Array   |a| [g], |omega| [deg/s] (raw, before bias removal)
//   dtStats: { mean, min, max } [s]
//   memo: string|null, batt: {t:number[], v:number[]}|null, files: string[], sampleKind: "demo"|"bench"|null
// }

const HEADER = ["time_us", "ax_g", "ay_g", "az_g", "gx_dps", "gy_dps", "gz_dps"];

export class ParseError extends Error {}

let nextId = 1;

export function parseImuCsv(text, name = "session.csv") {
  const lines = text.split(/\r?\n/);
  const header = lines[0].trim().split(",").map((s) => s.trim());
  const col = HEADER.map((h) => header.indexOf(h));
  const missing = HEADER.filter((_, i) => col[i] < 0);
  if (missing.length) throw new ParseError(`${name}: 列が足りません (${missing.join(", ")})`);

  const cap = lines.length;
  const tus = new Float64Array(cap);
  const cols = [1, 2, 3, 4, 5, 6].map(() => new Float32Array(cap));
  let n = 0;
  let skipped = 0;
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li];
    if (!line) continue;
    const parts = line.split(",");
    const time = Number(parts[col[0]]);
    const vals = [1, 2, 3, 4, 5, 6].map((k) => Number(parts[col[k]]));
    if (!Number.isFinite(time) || vals.some((v) => !Number.isFinite(v))) { skipped++; continue; }
    if (n > 0 && time <= tus[n - 1]) { skipped++; continue; } // non-monotonic row
    tus[n] = time;
    for (let k = 0; k < 6; k++) cols[k][n] = vals[k];
    n++;
  }
  if (n < 10) throw new ParseError(`${name}: 有効なサンプルが ${n} 行しかありません`);

  const t = new Float64Array(n);
  const t0 = tus[0];
  for (let i = 0; i < n; i++) t[i] = (tus[i] - t0) / 1e6;
  const [ax, ay, az, gx, gy, gz] = cols.map((c) => c.slice(0, n));
  const amag = new Float32Array(n);
  const gmag = new Float32Array(n);
  let dmin = Infinity, dmax = 0;
  for (let i = 0; i < n; i++) {
    amag[i] = Math.hypot(ax[i], ay[i], az[i]);
    gmag[i] = Math.hypot(gx[i], gy[i], gz[i]);
    if (i > 0) { const d = t[i] - t[i - 1]; if (d < dmin) dmin = d; if (d > dmax) dmax = d; }
  }
  return {
    id: nextId++, name, n, t, ax, ay, az, gx, gy, gz, amag, gmag,
    dtStats: { mean: t[n - 1] / (n - 1), min: dmin, max: dmax },
    duration: t[n - 1], skipped,
    memo: null, batt: null, files: [name], sampleKind: null,
  };
}

// BATTLOG.TXT: free-form lines; take the last number with a "V" or a plain voltage-looking number.
export function parseBattLog(text) {
  const t = [], v = [];
  for (const line of text.split(/\r?\n/)) {
    const nums = line.match(/-?\d+(?:\.\d+)?/g);
    if (!nums) continue;
    const volts = nums.map(Number).filter((x) => x > 2 && x < 6);
    if (!volts.length) continue;
    t.push(t.length);
    v.push(volts[volts.length - 1]);
  }
  return t.length ? { t, v } : null;
}

// Index of the last sample with t[i] <= time (binary search; dt has jitter).
export function indexAt(t, time) {
  if (time <= t[0]) return 0;
  const last = t.length - 1;
  if (time >= t[last]) return last;
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t[mid] <= time) lo = mid; else hi = mid;
  }
  return lo;
}

// Group dropped files into sessions: each CSV is a session; memo/battlog attach to all CSVs of the drop.
export function sessionsFromFiles(files) {
  const csvs = files.filter((f) => /\.csv$/i.test(f.name));
  const memo = files.find((f) => /memo.*\.txt$/i.test(f.name));
  const batt = files.find((f) => /batt.*\.txt$/i.test(f.name));
  const errors = [];
  const sessions = [];
  for (const f of csvs) {
    try {
      const s = parseImuCsv(f.text, f.name);
      if (memo) { s.memo = memo.text; s.files.push(memo.name); }
      if (batt) { s.batt = parseBattLog(batt.text); s.files.push(batt.name); }
      sessions.push(s);
    } catch (e) {
      if (e instanceof ParseError) errors.push(e.message); else throw e;
    }
  }
  if (!csvs.length) errors.push("CSV ファイルがありません（SURF001.CSV など）");
  return { sessions, errors };
}
