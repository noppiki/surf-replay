import { EVENT_COLORS, EVENT_LABELS } from "./store.js";
import { fmtTime } from "./charts.js";

export function mountSidePane(store, el) {
  let lastAnalysis = null;
  store.subscribe((st) => {
    const { analysis, session, time } = st;
    if (analysis !== lastAnalysis) { lastAnalysis = analysis; renderStatic(st); }
    el.events.querySelectorAll("button[data-t0]").forEach((b) => {
      b.setAttribute("aria-current", String(time >= Number(b.dataset.t0) && time <= Number(b.dataset.t1)));
    });
    if (!session) return;
  });

  function renderStatic({ analysis, session, events }) {
    if (!session) return;
    const s = analysis?.stats;
    const stat = (v, label, hero) => `<div class="stat${hero ? " hero" : ""}"><b>${v}</b><span>${label}</span></div>`;
    el.stats.innerHTML = s
      ? [stat(s.rides, "ライド数", true), stat(fmtTime(s.rideTime), "ライド合計"), stat(s.turns, `ターン回数（左 ${s.turnsLeft}・右 ${s.turnsRight}）`),
         stat(s.maxRideRoll == null ? "—" : `${s.maxRideRoll.toFixed(0)}°`, "最大ロール角（ライド中）"),
         stat(`${s.takeoffs}`, "テイクオフ"), stat(s.wipeouts, "ワイプアウト"),
         stat(fmtTime(s.paddleTime), "パドル合計"), stat(fmtTime(session.duration), "記録時間")].join("")
      : [stat(fmtTime(session.duration), "記録時間"), stat(session.n.toLocaleString(), "サンプル数"),
         stat(`${(1 / session.dtStats.mean).toFixed(1)} Hz`, "平均サンプリング"),
         stat(`${(session.dtStats.min * 1000).toFixed(1)}–${(session.dtStats.max * 1000).toFixed(1)} ms`, "サンプル間隔")].join("");
    if (!events.length) {
      const STILL_DPS = 5;
      const why = !s ? analysis?.calib?.text || "姿勢を計算できませんでした。"
        : s.gyroP90 < STILL_DPS ? `パドル・ライドなどの区間は見つかりませんでした。角速度の 90% が ${s.gyroP90.toFixed(1)} °/s 未満で、静止に近い記録です。`
        : "パドル・ライドなどの区間は見つかりませんでした。検出のしきい値は合成データでしか合わせておらず、実海の記録では取りこぼすことがあります。";
      el.events.innerHTML = `<li class="empty-events">${why}</li>`;
    } else {
      el.events.innerHTML = events.map((ev) => `<li><button type="button" data-t0="${ev.t0}" data-t1="${ev.t1}">
        <span class="sw" style="background:${EVENT_COLORS[ev.kind]}"></span>
        <span>${EVENT_LABELS[ev.kind]}${ev.turns ? `<span class="meta">　ターン ${ev.turns}</span>` : ""}</span>
        <span class="meta">${fmtTime(ev.t0)} から ${(ev.t1 - ev.t0).toFixed(1)} 秒</span></button></li>`).join("");
      el.events.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => store.set({ time: Number(b.dataset.t0), playing: false })));
    }
    const b = session.batt;
    const batt = b ? `電池 ${b.v[0].toFixed(2)} V → ${b.v[b.v.length - 1].toFixed(2)} V（最低 ${Math.min(...b.v).toFixed(2)} V、${b.v.length} 件）` : null;
    const files = session.files.length > 1 ? `添付: ${session.files.slice(1).join("、")}` : null;
    el.memoBox.hidden = !session.memo && !session.note && !batt;
    el.memoBox.open = !el.memoBox.hidden;
    el.memo.textContent = [session.note, files, batt, session.memo].filter(Boolean).join("\n\n");
    el.calib.textContent = analysis?.calib?.text || "";
  }
}
