// Show mode only: an INVENTED path for storytelling. Nothing here is measured.
// Speed is a story told from the detected segments; heading is the relative yaw.
const SPEED = { paddle: 1.2, takeoff: 3.5, ride: 6.0, wipeout: 1.0 }; // m/s, illustrative
const EASE = 1.5; // s to change speed

export function inventPath(session, att, events) {
  const n = session.n, x = new Float32Array(n), y = new Float32Array(n), speed = new Float32Array(n);
  let v = 0, k = 0;
  for (let i = 1; i < n; i++) {
    const t = session.t[i], dt = t - session.t[i - 1];
    while (k < events.length && events[k].t1 < t) k++;
    const ev = events[k] && t >= events[k].t0 ? events[k] : null;
    let target = ev ? SPEED[ev.kind] : 0;
    if (ev?.kind === "ride") target *= 1 - 0.01 * Math.max(-20, Math.min(20, att.pitch[i])); // nose down runs faster
    v += (target - v) * Math.min(1, dt / EASE);
    const h = (att.yaw[i] * Math.PI) / 180;
    x[i] = x[i - 1] + v * Math.cos(h) * dt;
    y[i] = y[i - 1] + v * Math.sin(h) * dt;
    speed[i] = v;
  }
  return { x, y, speed, invented: true };
}
