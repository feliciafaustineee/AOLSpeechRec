// State aplikasi + helper umum + riwayat & latensi yang disimpan di localStorage.

// ===================================================================
// State
// ===================================================================
let LESSONS = [];            // [{target, meaning, pron}]
let CFG = { sr: 16000, block: 4000 };
const SID = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
const HKEY = "umkmspeak.history.v1";
const LKEY = "umkmspeak.latency.v1";
let latencyLog = loadLatency();  // [{t, target, mode, total, server, proc, queue, first}]
let history = loadHistory();     // { target: [ {t, tier, score, pairs, heard} ] }
let historyFilter = "all";
let currentTab = "home";

const practice = { queue: [], pos: 0, title: "" };
const rec = { recording: false, busy: false, stream: null, ctx: null, proc: null, src: null, mute: null,
              block: null, fill: 0, acc: 0, cnt: 0, t: 0, next: 0, ratio: 3, levels: [], lastDraw: 0,
              gen: 0, seq: 0, liveSeq: -1, warmedUp: false };

// ===================================================================
// Helpers
// ===================================================================
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icons = () => window.lucide && lucide.createIcons();
const allIdx = () => LESSONS.map((_, i) => i);
const idxOf = target => LESSONS.findIndex(l => l.target === target);
const stageOf = target => STAGES.find(s => s.items.includes(target)) || STAGES[0];
const stageNo = target => STAGES.indexOf(stageOf(target)) + 1;

function loadHistory() {
    try { return JSON.parse(localStorage.getItem(HKEY)) || {}; } catch (e) { return {}; }
}
function loadLatency() {
    try { return JSON.parse(localStorage.getItem(LKEY)) || []; } catch (e) { return []; }
}
function saveLatency() {
    try { localStorage.setItem(LKEY, JSON.stringify(latencyLog.slice(-300))); } catch (e) {}
}
function saveHistory() {
    try { localStorage.setItem(HKEY, JSON.stringify(history)); } catch (e) {}
}
function latest(target) {
    const h = history[target];
    return h && h.length ? h[h.length - 1] : null;
}
// Status tampilan dari hasil penilaian terakhir (tier dari penilai.judge)
function statusOf(target) {
    const l = latest(target);
    if (!l) return "new";
    return l.tier === "bagus" ? "mastered" : l.tier === "hampir" ? "good" : "review";
}
const STATUS_UI = {
    mastered: { label: "🏆 Bagus", pill: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500", text: "text-emerald-600" },
    good:     { label: "👍 Hampir benar", pill: "bg-mint-light text-mint-dark", dot: "bg-mint", text: "text-mint-dark" },
    review:   { label: "⚠️ Perlu diulang", pill: "bg-amber-100 text-amber-800", dot: "bg-amber-500", text: "text-amber-600" },
    new:      { label: "Belum dilatih", pill: "bg-slate-100 text-slate-500", dot: "bg-slate-300", text: "text-slate-400" },
};
function counts() {
    const c = { mastered: 0, good: 0, review: 0, new: 0 };
    LESSONS.forEach(l => c[statusOf(l.target)]++);
    return c;
}
function dayKey(d) {
    const x = new Date(d);
    return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`;
}
function streak() {
    const days = new Set();
    Object.values(history).forEach(arr => arr.forEach(e => days.add(dayKey(e.t))));
    const d = new Date();
    if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
}
function timeAgo(t) {
    const diff = (Date.now() - t) / 1000, d = new Date(t);
    if (diff < 60) return "Baru saja";
    if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
    const hm = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    if (dayKey(t) === dayKey(Date.now())) return `Hari ini, ${hm}`;
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (dayKey(t) === dayKey(y)) return `Kemarin, ${hm}`;
    return `${Math.max(2, Math.round(diff / 86400))} hari lalu`;
}
function pairsHTML(pairs, size = "text-sm", pad = "px-2 py-0.5 rounded-lg") {
    if (!pairs || !pairs.length) return "";
    return pairs.map(([w, ok]) => `<span class="${size} font-semibold ${pad} ${ok
        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
        : "bg-rose-50 text-rose-700 border border-rose-200 line-through decoration-rose-300"}">${esc(w)}</span>`).join(" ");
}
