import { EVENT_COLORS } from "./store.js";

// The session drawn as a surfboard planform: tail at t=0, nose at the end.
// Event bands are painted inside the outline; the playhead crosses the board.
export function halfWidth(u) {
  const s = Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.08));
  return Math.pow(Math.max(0, s), 0.55);
}

export function createPlanform(canvas, store) {
  const ctx = canvas.getContext("2d");
  const PAD = 18;

  function outline(w, h) {
    const cy = h / 2, W = h / 2 - 6, L = w - PAD * 2;
    const p = new Path2D();
    const N = 160;
    for (let k = 0; k <= N; k++) { const u = k / N; const x = PAD + u * L; const y = cy - W * halfWidth(u); k ? p.lineTo(x, y) : p.moveTo(x, y); }
    for (let k = N; k >= 0; k--) { const u = k / N; p.lineTo(PAD + u * L, cy + W * halfWidth(u)); }
    p.closePath();
    return { p, cy, W, L };
  }

  function draw() {
    const { session, time, events, turns } = store.get();
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { p, cy, W, L } = outline(w, h);
    const D = session ? session.duration : 1;
    const xOf = (t) => PAD + (t / D) * L;

    ctx.fillStyle = "#F7F8F2";
    ctx.fill(p);
    ctx.save();
    ctx.clip(p);
    for (const ev of events || []) {
      ctx.fillStyle = EVENT_COLORS[ev.kind];
      ctx.globalAlpha = ev.kind === "ride" ? 0.85 : 0.6;
      ctx.fillRect(xOf(ev.t0), 0, Math.max(1.5, xOf(ev.t1) - xOf(ev.t0)), h);
    }
    ctx.globalAlpha = 1;
    // played portion: slight graphite tint, like sanded resin
    if (session) { ctx.fillStyle = "rgba(34,48,46,.07)"; ctx.fillRect(PAD, 0, xOf(time) - PAD, h); }
    ctx.restore();
    // rails + stringer
    ctx.strokeStyle = "#22302E"; ctx.lineWidth = 1.5; ctx.stroke(p);
    ctx.strokeStyle = "rgba(34,48,46,.55)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(PAD + 2, cy); ctx.lineTo(PAD + L - 2, cy); ctx.stroke();
    // turn marks on the stringer
    for (const tn of turns || []) {
      const x = xOf((tn.t0 + tn.t1) / 2), d = tn.dir === "left" ? -1 : 1;
      ctx.fillStyle = "#22302E";
      ctx.beginPath(); ctx.moveTo(x - 4, cy); ctx.lineTo(x + 4, cy); ctx.lineTo(x, cy + d * 7); ctx.closePath(); ctx.fill();
    }
    // fins at the tail (orientation cue)
    ctx.fillStyle = "#22302E";
    for (const dy of [-W * 0.32, 0, W * 0.32]) { ctx.fillRect(PAD + 10, cy + dy - 1, 9, 2); }
    if (!session) return;
    const x = Math.round(xOf(time)) + 0.5;
    ctx.strokeStyle = "#22302E"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x, h - 2); ctx.stroke();
    ctx.fillStyle = "#22302E";
    ctx.beginPath(); ctx.arc(x, cy, 5, 0, Math.PI * 2); ctx.fill();
  }

  let drag = false;
  const seek = (e) => {
    const { session } = store.get(); if (!session) return;
    const r = canvas.getBoundingClientRect();
    const L = canvas.clientWidth - PAD * 2;
    const u = Math.min(1, Math.max(0, (e.clientX - r.left - PAD) / L));
    store.set({ time: u * session.duration });
  };
  canvas.addEventListener("pointerdown", (e) => { drag = true; canvas.setPointerCapture(e.pointerId); seek(e); });
  canvas.addEventListener("pointermove", (e) => { if (drag) seek(e); });
  canvas.addEventListener("pointerup", () => { drag = false; });
  canvas.addEventListener("keydown", (e) => {
    const { session, time } = store.get(); if (!session) return;
    const step = e.shiftKey ? 5 : 0.5;
    if (e.key === "ArrowRight") { store.set({ time: Math.min(session.duration, time + step) }); e.preventDefault(); }
    if (e.key === "ArrowLeft") { store.set({ time: Math.max(0, time - step) }); e.preventDefault(); }
  });
  new ResizeObserver(draw).observe(canvas);
  store.subscribe(draw);
  return { draw };
}
