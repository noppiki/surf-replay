import { EVENT_COLORS } from "./store.js";
import { indexAt } from "../core/session.js";

// Stacked time-series tracks drawn on one canvas, min/max decimated per pixel column.
// tracks: [{ key, label, unit, color, get(session) -> Float32Array|null, range?: [lo, hi] }]
export function createCharts(canvas, store, tracks) {
  const ctx = canvas.getContext("2d");
  const PAD_L = 92, PAD_R = 14, GAP = 10;
  let view = null; // [t0, t1]
  let lastSession = null;
  let hoverX = null;

  function geometry() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const th = (h - GAP * (tracks.length - 1) - 22) / tracks.length;
    return { w, h, th, plotW: w - PAD_L - PAD_R };
  }
  const xOf = (t, g) => PAD_L + ((t - view[0]) / (view[1] - view[0])) * g.plotW;
  const tOf = (x, g) => view[0] + ((x - PAD_L) / g.plotW) * (view[1] - view[0]);

  function draw() {
    const { session, time, events } = store.get();
    const dpr = window.devicePixelRatio || 1;
    const g = geometry();
    if (canvas.width !== Math.round(g.w * dpr) || canvas.height !== Math.round(g.h * dpr)) {
      canvas.width = Math.round(g.w * dpr); canvas.height = Math.round(g.h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, g.w, g.h);
    if (!session) return;
    if (session !== lastSession) { view = [0, session.duration]; lastSession = session; }

    tracks.forEach((tr, k) => {
      const y0 = k * (g.th + GAP);
      const data = tr.get(session);
      // event bands
      for (const ev of events || []) {
        if (ev.t1 < view[0] || ev.t0 > view[1]) continue;
        const a = Math.max(PAD_L, xOf(ev.t0, g)), b = Math.min(g.w - PAD_R, xOf(ev.t1, g));
        ctx.fillStyle = EVENT_COLORS[ev.kind] + "2E";
        ctx.fillRect(a, y0, Math.max(1, b - a), g.th);
      }
      ctx.strokeStyle = "rgba(34,48,46,.28)";
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD_L + 0.5, y0 + 0.5, g.plotW - 1, g.th - 1);
      ctx.fillStyle = "#22302E";
      ctx.font = "600 12px 'Avenir Next Condensed', 'Avenir Next', sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(tr.label, PAD_L - 8, y0 + 14);
      ctx.fillStyle = "#66746F";
      ctx.font = "11px 'Hiragino Sans', sans-serif";
      ctx.fillText(tr.unit, PAD_L - 8, y0 + 29);
      if (!data) {
        ctx.textAlign = "left";
        ctx.fillText(tr.emptyText || "未計算", PAD_L + 10, y0 + g.th / 2 + 4);
        return;
      }
      const i0 = indexAt(session.t, view[0]), i1 = indexAt(session.t, view[1]);
      let lo = Infinity, hi = -Infinity;
      for (let i = i0; i <= i1; i++) { if (data[i] < lo) lo = data[i]; if (data[i] > hi) hi = data[i]; }
      if (tr.range) { lo = Math.min(lo, tr.range[0]); hi = Math.max(hi, tr.range[1]); }
      const span = hi - lo || 1; lo = tr.min0 ? Math.max(0, lo - span * 0.08) : lo - span * 0.08; hi += span * 0.08;
      const yOf = (v) => y0 + g.th - ((v - lo) / (hi - lo)) * g.th;
      // zero line
      if (lo < 0 && hi > 0) {
        ctx.strokeStyle = "rgba(34,48,46,.18)"; ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(PAD_L, yOf(0)); ctx.lineTo(g.w - PAD_R, yOf(0)); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.fillStyle = "#66746F"; ctx.textAlign = "left"; ctx.font = "10px 'Avenir Next', sans-serif";
      ctx.fillText(hi.toFixed(tr.digits ?? 1), PAD_L + 4, y0 + 11);
      ctx.fillText(lo.toFixed(tr.digits ?? 1), PAD_L + 4, y0 + g.th - 4);
      // min/max per pixel column
      ctx.strokeStyle = tr.color; ctx.lineWidth = 1.25;
      ctx.beginPath();
      const cols = Math.max(1, Math.floor(g.plotW));
      let started = false;
      for (let c = 0; c < cols; c++) {
        const ta = tOf(PAD_L + c, g), tb = tOf(PAD_L + c + 1, g);
        const a = indexAt(session.t, ta), b = Math.max(a, indexAt(session.t, tb));
        let mn = Infinity, mx = -Infinity;
        for (let i = a; i <= b; i++) { const v = data[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
        const x = PAD_L + c + 0.5;
        if (!started) { ctx.moveTo(x, yOf(mn)); started = true; } else ctx.lineTo(x, yOf(mn));
        if (mx !== mn) ctx.lineTo(x, yOf(mx));
      }
      ctx.stroke();
      // value at cursor
      const ci = indexAt(session.t, time);
      ctx.fillStyle = tr.color; ctx.textAlign = "right"; ctx.font = "600 12px 'Avenir Next', sans-serif";
      ctx.fillText(data[ci].toFixed(tr.digits ?? 1), g.w - PAD_R - 6, y0 + 14);
    });
    // time axis
    const yAxis = g.h - 8;
    ctx.fillStyle = "#66746F"; ctx.font = "10px 'Avenir Next', sans-serif"; ctx.textAlign = "center";
    const step = niceStep((view[1] - view[0]) / 8);
    for (let s = Math.ceil(view[0] / step) * step; s <= view[1]; s += step) {
      ctx.fillText(fmtTime(s), xOf(s, g), yAxis);
    }
    // cursor
    if (time >= view[0] && time <= view[1]) {
      const x = Math.round(xOf(time, g)) + 0.5;
      ctx.strokeStyle = "#22302E"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, g.h - 20); ctx.stroke();
    }
    if (hoverX != null) {
      ctx.strokeStyle = "rgba(34,48,46,.35)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(hoverX + 0.5, 0); ctx.lineTo(hoverX + 0.5, g.h - 20); ctx.stroke();
    }
  }

  let dragging = false;
  const seekFromEvent = (e) => {
    const g = geometry();
    const r = canvas.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - r.left, PAD_L), g.w - PAD_R);
    store.set({ time: tOf(x, g) });
  };
  canvas.addEventListener("pointerdown", (e) => { if (!view) return; dragging = true; canvas.setPointerCapture(e.pointerId); seekFromEvent(e); });
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect(); hoverX = e.clientX - r.left;
    if (dragging) seekFromEvent(e); else draw();
  });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointerleave", () => { hoverX = null; draw(); });
  canvas.addEventListener("wheel", (e) => {
    const { session } = store.get(); if (!session || !view) return;
    e.preventDefault();
    const g = geometry(); const r = canvas.getBoundingClientRect();
    const tc = tOf(e.clientX - r.left, g);
    const k = Math.exp(e.deltaY * 0.0015);
    let a = tc - (tc - view[0]) * k, b = tc + (view[1] - tc) * k;
    if (b - a < 1) return;
    a = Math.max(0, a); b = Math.min(session.duration, b);
    view = [a, b]; draw();
  }, { passive: false });

  new ResizeObserver(draw).observe(canvas);
  store.subscribe(draw);
  return { draw, resetView() { view = null; lastSession = null; draw(); } };
}

export function fmtTime(s) {
  const m = Math.floor(s / 60), r = s - m * 60;
  return m > 0 ? `${m}:${r.toFixed(0).padStart(2, "0")}` : `${r.toFixed(r < 10 ? 1 : 0)}s`;
}
function niceStep(x) {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 2, 5, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}
