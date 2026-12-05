import { sessionsFromFiles, parseImuCsv } from "../core/session.js";
import { analyzeSession } from "../core/analyze.js";
import { createStore } from "./store.js";
import { createCharts, fmtTime } from "./charts.js";
import { createPlanform } from "./planform.js";
import { mountSidePane } from "./side.js";
import { createScene } from "./scene3d.js";
import { DEFAULT_NOSE_AXIS } from "../core/calib.js";

const $ = (id) => document.getElementById(id);

const store = createStore({
  sessions: [], session: null, analysis: null, events: [], turns: [],
  time: 0, playing: false, speed: 1, mode: "exact", settings: { noseAxis: DEFAULT_NOSE_AXIS },
});

const TRACKS = [
  { key: "amag", label: "|a|", unit: "g", color: "#22302E", digits: 2, range: [0.8, 1.2], min0: true, get: (s) => s.amag },
  { key: "gmag", label: "|ω|", unit: "°/s", color: "#1E9A90", digits: 0, range: [0, 20], min0: true, get: (s) => s.gmag },
  { key: "pitch", label: "ピッチ", unit: "° ノーズ上＋", color: "#2F5BD3", digits: 0, range: [-10, 10],
    get: () => store.get().analysis?.attitude?.pitch ?? null, emptyText: "姿勢を計算できませんでした" },
  { key: "roll", label: "ロール", unit: "° 右レール下＋", color: "#C2410C", digits: 0, range: [-10, 10],
    get: () => store.get().analysis?.attitude?.roll ?? null, emptyText: "姿勢を計算できませんでした" },
];

createCharts($("charts"), store, TRACKS);
createPlanform($("planform"), store);
mountSidePane(store, { stats: $("stats"), events: $("events"), memoBox: $("memo-box"), memo: $("memo"), calib: $("calib-info") });

const scene3d = createScene($("stage"), store);

// ---- sessions ----
const SAMPLE_BADGE = { demo: "ダミーデータで確認中", bench: "机上テスト（実測）", real: "実測データ（サーフィン中の記録）" };
function selectSession(session) {
  const analysis = analyzeSession(session, store.get().settings);
  store.set({ session, analysis, events: analysis.events, turns: analysis.turns, time: 0, playing: false });
  $("empty").hidden = true;
  const badge = SAMPLE_BADGE[session.sampleKind];
  $("sample-badge").hidden = !badge;
  $("sample-badge").textContent = badge || "";
  renderSessionTabs();
}
function addSessions(list) {
  if (!list.length) return;
  store.set({ sessions: [...store.get().sessions, ...list] });
  selectSession(list[0]);
}
function renderSessionTabs() {
  const { sessions, session } = store.get();
  const el = $("sessions");
  el.replaceChildren(...sessions.map((s) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(s === session));
    b.textContent = s.name;
    const sm = document.createElement("small"); sm.textContent = fmtTime(s.duration); b.append(sm);
    b.onclick = () => selectSession(s);
    return b;
  }));
}

function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 5000);
}

async function readFiles(fileList) {
  const files = await Promise.all([...fileList].map(async (f) => ({ name: f.name, text: await f.text() })));
  const { sessions, errors } = sessionsFromFiles(files);
  if (errors.length) toast(errors.join(" / "));
  addSessions(sessions);
}

$("file").addEventListener("change", (e) => { readFiles(e.target.files); e.target.value = ""; });
const drop = $("drop");
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("drag"); });
drop.addEventListener("dragleave", (e) => { if (e.target === drop || !drop.contains(e.relatedTarget)) drop.classList.remove("drag"); });
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("drag"); readFiles(e.dataTransfer.files); });

function openSample(name) {
  const samples = window.SURF_SAMPLES || [];
  const list = name ? samples.filter((s) => s.name === name) : samples;
  if (!list.length) return;
  const current = store.get().sessions;
  const opened = list.map((smp) => current.find((s) => s.name === smp.name && s.sampleKind === smp.kind) || (() => {
    const s = parseImuCsv(smp.text, smp.name);
    s.memo = smp.memo || null;
    s.note = smp.note;
    s.sampleKind = smp.kind || null;
    return s;
  })());
  const fresh = opened.filter((s) => !current.includes(s));
  if (fresh.length) store.set({ sessions: [...current, ...fresh] });
  selectSession(opened[0]);
}
$("open-sample").addEventListener("click", () => openSample(null));
$("empty-sample").addEventListener("click", () => openSample("SYNTH01.CSV"));
$("empty-sample-real").addEventListener("click", () => openSample("SURF018.CSV"));

// ---- settings ----
$("nose-axis").value = store.get().settings.noseAxis;
$("nose-axis").addEventListener("change", (e) => {
  store.set({ settings: { ...store.get().settings, noseAxis: e.target.value } });
  const { session, time } = store.get();
  if (session) { const analysis = analyzeSession(session, store.get().settings);
    store.set({ analysis, events: analysis.events, turns: analysis.turns, time }); }
});

// ---- mode ----
document.querySelectorAll(".modes button").forEach((b) => b.addEventListener("click", () => store.set({ mode: b.dataset.mode })));
store.subscribe(({ mode }) => {
  document.querySelectorAll(".modes button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === mode)));
  document.querySelector(".stage").classList.toggle("is-show", mode === "show");
  $("mode-note").textContent = mode === "show"
    ? "演出モード：波・泡・軌跡は創作です。ボードの姿勢は実測ベースですが、位置は実測していません。"
    : "姿勢のみ実測ベース。ボードはその場で傾き・回転します。ヨーは相対値です。";
});

// ---- transport ----
$("play").addEventListener("click", () => {
  const { session, playing, time } = store.get(); if (!session) return;
  store.set({ playing: !playing, time: !playing && time >= session.duration ? 0 : time });
});
$("speed").addEventListener("change", (e) => store.set({ speed: Number(e.target.value) }));
document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !/INPUT|SELECT|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); $("play").click(); }
});
let last = null;
function tick() {
  const now = performance.now();
  const { playing, session, time, speed } = store.get();
  if (playing && session && last != null) {
    const nt = time + ((now - last) / 1000) * speed;
    store.set(nt >= session.duration ? { time: session.duration, playing: false } : { time: nt });
  }
  last = now;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
store.subscribe(({ time, playing, session, analysis }) => {
  $("play").textContent = playing ? "一時停止" : "再生";
  $("play").setAttribute("aria-label", playing ? "一時停止" : "再生");
  $("clock").textContent = session ? `${fmtTime(time)} / ${fmtTime(session.duration)}` : "—";
  const att = analysis?.attitude;
  const el = $("attitude");
  if (!session || !att) { el.replaceChildren(); return; }
  const i = indexOf(session, time);
  const cell = (label, v, unit) => { const d = document.createElement("div"); d.innerHTML = `<span>${label}</span><b>${Math.round(v) || 0}°</b><span>${unit}</span>`; return d; };
  el.replaceChildren(cell("ピッチ", att.pitch[i], "ノーズ上＋"), cell("ロール", att.roll[i], "右レール下＋"), cell("ヨー（相対）", att.yaw[i], "ドリフトあり"));
});
function indexOf(s, t) { let lo = 0, hi = s.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s.t[m] <= t) lo = m; else hi = m; } return lo; }

// ---- URL params for reproducible screenshots: ?sample=NAME&t=12.5&mode=show ----
const params = new URLSearchParams(location.search);
if (params.has("sample")) {
  openSample(params.get("sample"));
  if (params.has("t")) store.set({ time: Number(params.get("t")) });
  if (params.has("mode")) store.set({ mode: params.get("mode") });
}
scene3d.applyCameraParams(params);
window.__surf = { store, openSample, idx: (t) => indexOf(store.get().session, t) };
