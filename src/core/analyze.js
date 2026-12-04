import { calibrate, toBoardFrame } from "./calib.js";
import { runAhrs } from "./ahrs.js";
import { detectEvents, sessionStats } from "./events.js";
import { inventPath } from "./show.js";

// Session -> derived analysis (pure). The UI only reads this.
export function analyzeSession(session, settings) {
  const cal = calibrate(session, settings.noseAxis);
  if (!cal.ok) return { attitude: null, board: null, events: [], turns: [], stats: null, calib: { ...cal, text: cal.error } };
  const board = toBoardFrame(session, cal);
  const attitude = runAhrs(session.t, board);
  const w = cal.window;
  const calText = `静止区間 ${session.t[w.i0].toFixed(1)}–${session.t[w.i1 - 1].toFixed(1)}s${w.still ? "" : "（十分に静止した区間が無く、推定の信頼度は低め）"}で補正。センサーの傾き ${cal.tiltDeg.toFixed(1)}°、ジャイロのバイアス ${cal.bias.map((b) => b.toFixed(2)).join(" / ")} °/s を差し引いています。`;
  const { events, turns, obs } = detectEvents(session, board, attitude);
  const stats = sessionStats(events, turns, attitude, session);
  const path = inventPath(session, attitude, events);
  // measured stillness: 90th percentile of bias-free |omega| (deg/s)
  const gm = Float64Array.from({ length: session.n }, (_, i) => Math.hypot(board.gx[i], board.gy[i], board.gz[i])).sort();
  stats.gyroP90 = gm[Math.floor(0.9 * (session.n - 1))];
  return { attitude, board, events, turns, obs, stats, path, calib: { ...cal, text: calText } };
}
