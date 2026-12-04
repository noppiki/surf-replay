// Event detector v1: hysteresis state machine over per-window observations.
// step() is pure over a finite state, so scripts/verify-fsm.mjs can explore every reachable state.

export const OBS = ["CALM", "PERIODIC", "SPIKE", "SMOOTH", "CHAOS"];
export const MODES = ["IDLE", "PADDLE", "TAKEOFF", "RIDE", "WIPEOUT"];

// Counts are in windows (hop = 0.25 s).
export const P = Object.freeze({
  PADDLE_ENTER: 4,        // 1 s of periodic strokes
  PADDLE_EXIT_QUIET: 8,   // 2 s without strokes
  TAKEOFF_MAX: 10,        // takeoff that does not settle within 2.5 s is abandoned
  RIDE_ENTER: 2,          // smooth attitude change right after the spike
  RIDE_EXIT_CALM: 12,     // 3 s of calm ends the ride
  RIDE_EXIT_PERIODIC: 6,  // 1.5 s of strokes: paddling back out
  WIPE_ENTER: 2,
  WIPE_EXIT: 4,
  DWELL_CAP: 16,          // dwell saturates here; must exceed every backdate
});

export const initialState = () => ({ mode: "IDLE", dwell: P.DWELL_CAP, pend: 0, pendTo: null });

// Each mode: obs -> [target, needed consecutive count, backdate] or "reset" (clears pending) or "hold".
// backdate = needed - 1: the new segment starts at the first window of the run that confirmed it.
const run = (to, needed) => [to, needed, needed - 1];
const TABLE = {
  IDLE:    { PERIODIC: run("PADDLE", P.PADDLE_ENTER), CHAOS: run("WIPEOUT", P.WIPE_ENTER), CALM: "reset", SPIKE: "reset", SMOOTH: "reset" },
  PADDLE:  { SPIKE: ["TAKEOFF", 1, 0], CHAOS: run("WIPEOUT", P.WIPE_ENTER), PERIODIC: "reset",
             CALM: run("IDLE", P.PADDLE_EXIT_QUIET), SMOOTH: run("IDLE", P.PADDLE_EXIT_QUIET) },
  TAKEOFF: { SMOOTH: run("RIDE", P.RIDE_ENTER), CHAOS: run("WIPEOUT", P.WIPE_ENTER), SPIKE: "hold", CALM: "hold", PERIODIC: "hold" },
  RIDE:    { SMOOTH: "reset", SPIKE: "reset", CALM: run("IDLE", P.RIDE_EXIT_CALM),
             PERIODIC: run("PADDLE", P.RIDE_EXIT_PERIODIC), CHAOS: run("WIPEOUT", P.WIPE_ENTER) },
  WIPEOUT: { CHAOS: "reset", CALM: run("IDLE", P.WIPE_EXIT), PERIODIC: run("IDLE", P.WIPE_EXIT),
             SPIKE: run("IDLE", P.WIPE_EXIT), SMOOTH: run("IDLE", P.WIPE_EXIT) },
};

const enter = (to, backdate) => ({ mode: to, dwell: Math.min(P.DWELL_CAP, backdate + 1), pend: 0, pendTo: null });
const stay = (s, pend, pendTo) => ({ mode: s.mode, dwell: Math.min(P.DWELL_CAP, s.dwell + 1), pend, pendTo });

// -> { state, change: null | { from, to, backdate } }
export function step(s, obs) {
  const rule = TABLE[s.mode][obs];
  if (s.mode === "TAKEOFF" && s.dwell + 1 >= P.TAKEOFF_MAX && !(Array.isArray(rule) && s.pendTo === rule[0] && s.pend + 1 >= rule[1])) {
    const to = obs === "PERIODIC" ? "PADDLE" : "IDLE"; // abandoned takeoff
    return { state: enter(to, 0), change: { from: s.mode, to, backdate: 0 } };
  }
  if (rule === "reset") return { state: stay(s, 0, null), change: null };
  if (rule === "hold") return { state: stay(s, s.pend, s.pendTo), change: null };
  const [to, needed, backdate] = rule;
  const pend = s.pendTo === to ? s.pend + 1 : 1;
  if (pend >= needed) return { state: enter(to, backdate), change: { from: s.mode, to, backdate } };
  return { state: stay(s, pend, to), change: null };
}

const OUTPUT = new Set(["PADDLE", "TAKEOFF", "RIDE", "WIPEOUT"]);

// Driver: observations -> segments in window indices [w0, w1). Open segment closes at the end.
export function segmentWindows(obsList, stepFn = step) {
  let s = initialState(), open = null;
  const segs = [];
  obsList.forEach((obs, k) => {
    const { state, change } = stepFn(s, obs);
    if (change) {
      const at = k - change.backdate;
      if (open) { segs.push({ kind: open.kind, w0: open.w0, w1: at }); open = null; }
      if (OUTPUT.has(change.to)) open = { kind: change.to, w0: at };
    }
    s = state;
  });
  if (open) segs.push({ kind: open.kind, w0: open.w0, w1: obsList.length });
  return segs.map((x) => ({ ...x, kind: x.kind.toLowerCase() }));
}
