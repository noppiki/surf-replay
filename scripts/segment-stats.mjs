// Per-segment stats for docs/analysis-surf018.md
import { readFileSync } from "node:fs";
import { parseImuCsv } from "../src/core/session.js";
import { calibrate, toBoardFrame } from "../src/core/calib.js";
import { runAhrs } from "../src/core/ahrs.js";

const s = parseImuCsv(readFileSync(new URL("../samples/SURF018.CSV", import.meta.url), "utf8"), "SURF018.CSV");
const cal = calibrate(s, "-x");
const b = toBoardFrame(s, cal);
const att = runAhrs(s.t, b);

const RANGES = [
  ["初期パドリング", 0.0, 1.9],
  ["ワイプアウト1", 1.9, 3.2],
  ["ワイプアウト2", 4.9, 6.6],
  ["ワイプアウト3", 7.1, 8.8],
  ["ワイプアウト4", 12.0, 17.5],
  ["ワイプアウト5", 21.8, 26.5],
  ["待機（静止）", 26.5, 33.6],
  ["短いクラッシュ", 33.6, 34.6],
  ["緩やかな水上活動A", 34.6, 41.0],
  ["待機", 41.0, 49.5],
  ["水上活動B", 49.5, 63.0],
  ["待機", 63.0, 75.5],
  ["水上活動C", 76.0, 100.0],
  ["待機", 100.0, 107.5],
  ["テイクオフ", 107.5, 108.5],
  ["ライド", 108.5, 130.8],
  ["待機", 131.0, 142.5],
  ["パドリングD", 143.0, 154.6],
  ["水上活動E", 154.6, 174.0],
  ["待機", 175.0, 182.5],
  ["水上活動F", 183.0, 196.0],
];
function q(a, p) { if (!a.length) return NaN; const s2 = [...a].sort((x, y) => x - y); return s2[Math.min(s2.length - 1, Math.floor(p * s2.length))]; }
for (const [name, t0, t1] of RANGES) {
  const idx = []; for (let i = 0; i < s.n; i++) if (s.t[i] >= t0 && s.t[i] < t1) idx.push(i);
  const a = idx.map((i) => Math.hypot(b.ax[i], b.ay[i], b.az[i]));
  const g = idx.map((i) => Math.hypot(b.gx[i], b.gy[i], b.gz[i]));
  const ps = idx.map((i) => att.pitch[i]), rs = idx.map((i) => att.roll[i]), ys = idx.map((i) => att.yaw[i]);
  const rng = (v) => (Math.max(...v) - Math.min(...v));
  console.log(`${name}\t${t0}-${t1}\t${(t1 - t0).toFixed(1)}s\taMean=${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)} aMax=${Math.max(...a).toFixed(2)}\tgMed=${q(g, 0.5).toFixed(0)} gP90=${q(g, 0.9).toFixed(0)} gMax=${Math.max(...g).toFixed(0)}\tpRng=${rng(ps).toFixed(0)} rRng=${rng(rs).toFixed(0)} yRng=${rng(ys).toFixed(0)}`);
}
