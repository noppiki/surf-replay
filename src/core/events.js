import { segmentWindows } from "./fsm.js";
import { windowFeatures, classify, HOP } from "./features.js";
import { indexAt } from "./session.js";

const TURN_ENTER = 15, TURN_EXIT = 7.5, TURN_MIN_YAW = 20; // deg

export function detectEvents(session, board, att) {
  const feats = windowFeatures(session, board, att);
  const obs = feats.map(classify);
  const toTime = (w) => Math.min(session.duration, Math.max(0, w * HOP - HOP / 2));
  const events = segmentWindows(obs).map((s) => ({ kind: s.kind, t0: toTime(s.w0), t1: toTime(s.w1) }));
  const turns = [];
  for (const ev of events) {
    if (ev.kind !== "ride") continue;
    ev.turns = 0;
    for (const tn of findTurns(session, att, ev.t0, ev.t1)) { turns.push(tn); ev.turns++; }
  }
  return { events, turns, obs, feats };
}

// Hysteresis on roll inside a ride; direction from the yaw change over the excursion.
export function findTurns(session, att, t0, t1) {
  const i0 = indexAt(session.t, t0), i1 = indexAt(session.t, t1);
  const out = [];
  let cur = null;
  for (let i = i0; i <= i1; i++) {
    const r = att.roll[i];
    if (!cur && Math.abs(r) > TURN_ENTER) cur = { i0: i, sign: Math.sign(r), peak: Math.abs(r) };
    else if (cur) {
      cur.peak = Math.max(cur.peak, Math.abs(r));
      if (Math.abs(r) < TURN_EXIT || Math.sign(r) !== cur.sign || i === i1) {
        const dYaw = att.yaw[i] - att.yaw[cur.i0];
        if (Math.abs(dYaw) >= TURN_MIN_YAW) out.push({ t0: session.t[cur.i0], t1: session.t[i], dir: dYaw > 0 ? "left" : "right", peakRoll: cur.peak * cur.sign, dYaw });
        cur = null;
      }
    }
  }
  return out;
}

export function sessionStats(events, turns, att, session) {
  const of = (k) => events.filter((e) => e.kind === k);
  const sum = (a) => a.reduce((x, e) => x + (e.t1 - e.t0), 0);
  const rides = of("ride");
  let maxRideRoll = null;
  for (const r of rides) {
    for (let i = indexAt(session.t, r.t0); i <= indexAt(session.t, r.t1); i++) maxRideRoll = Math.max(maxRideRoll ?? 0, Math.abs(att.roll[i]));
  }
  return {
    rides: rides.length, rideTime: sum(rides), longestRide: Math.max(0, ...rides.map((r) => r.t1 - r.t0)),
    turns: turns.length, turnsLeft: turns.filter((t) => t.dir === "left").length, turnsRight: turns.filter((t) => t.dir === "right").length,
    maxRideRoll, takeoffs: of("takeoff").length, wipeouts: of("wipeout").length, paddleTime: sum(of("paddle")),
  };
}
