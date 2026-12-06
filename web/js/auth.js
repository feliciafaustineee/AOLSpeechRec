// Status login di halaman utama. Form Masuk/Daftar ada di halaman terpisah: login.html (js/login.js).
// Tanpa login = mode tamu: riwayat di localStorage seperti biasa.
// Saat login, riwayat diambil dari / disimpan ke server (results/umkmspeak.db) agar bisa dibuka dari browser lain.
// Catatan: ini TIDAK berhubungan dengan SID (SID = sesi rekaman per tab di server).

const IKEY = "umkmspeak.imported.v1";   // { username: true } -> tawaran impor riwayat browser sudah ditampilkan
const GKEY = "umkmspeak.guest.v1";      // sessionStorage: user memilih "Lanjut sebagai tamu" di halaman login
const LOGIN_URL = "/login.html";
let authUser = null;                    // { username } atau null (tamu)
let authReachable = true;               // false kalau endpoint login tidak bisa dihubungi

async function authFetch(url, body) {
    const opt = body === undefined ? {} :
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    const r = await fetch(url, { credentials: "same-origin", ...opt });
    let data = {};
    try { data = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, data };
}

function chosenGuest() {
    try { return sessionStorage.getItem(GKEY) === "1"; } catch (e) { return false; }
}

// Dipanggil saat boot. Gagal apa pun -> tetap mode tamu, tanpa error.
async function initAuth() {
    try {
        const r = await authFetch("/api/auth/me");
        authReachable = r.ok;
        if (r.ok && r.data.user) {
            authUser = r.data.user;
            if (!(await loadServerHistory())) useGuest();
        }
    } catch (e) {
        authReachable = false;
        useGuest();
    }
    updateAuthUI();
}

// Belum login dan belum memilih tamu -> ke halaman login. (Kalau server login tidak bisa dihubungi, tetap tamu.)
function needLoginPage() {
    return !authUser && authReachable && !chosenGuest();
}

function goLogin() {
    location.href = LOGIN_URL;
}

async function loadServerHistory() {
    try {
        const r = await authFetch("/api/history");
        if (!r.ok) return false;
        history = r.data.history || {};
        return true;
    } catch (e) {
        return false;
    }
}

function useGuest() {
    authUser = null;
    history = loadHistory();
}

// Satu hasil penilaian baru (dipanggil dari showResult).
function recordAttempt(target, entry) {
    (history[target] = history[target] || []).push(entry);
    if (history[target].length > 20) history[target].shift();
    if (!authUser) { saveHistory(); return; }
    authFetch("/api/history", { idx: idxOf(target), ...entry }).then(r => {
        if (r.status === 401) {               // sesi kedaluwarsa: kembali ke tamu dan simpan di browser
            useGuest();
            (history[target] = history[target] || []).push(entry);
            if (history[target].length > 20) history[target].shift();
            saveHistory();
            refreshAll();
        }
    }).catch(() => {});
}

function refreshAll() {
    updateAuthUI();
    renderStats();
    if (currentTab === "home") renderHome();
    if (currentTab === "history") renderHistory(historyFilter);
    if (currentTab === "phrases") renderPhrases();
}

function updateAuthUI() {
    const btn = $("auth-btn"), box = $("auth-user");
    if (!btn || !box) return;
    btn.classList.toggle("hidden", !!authUser);
    box.classList.toggle("hidden", !authUser);
    box.classList.toggle("flex", !!authUser);
    if (authUser) {
        $("auth-name").textContent = authUser.username;
        $("auth-pill").title = `Masuk sebagai ${authUser.username}. Riwayat tersimpan di akun ini.`;
    }
}

// Sekali per akun di browser ini: tawarkan memindahkan riwayat tamu (localStorage) ke akun.
// Dipanggil saat boot setelah login (pertama kali kembali dari halaman login).
async function offerImport() {
    if (!authUser) return;
    let done = {};
    try { done = JSON.parse(localStorage.getItem(IKEY)) || {}; } catch (e) {}
    const local = loadHistory();
    const entries = Object.entries(local).flatMap(([target, arr]) =>
        idxOf(target) < 0 ? [] : arr.map(e => ({ idx: idxOf(target), ...e })));
    if (done[authUser.username] || !entries.length) return;
    done[authUser.username] = true;
    try { localStorage.setItem(IKEY, JSON.stringify(done)); } catch (e) {}
    if (!confirm(`Impor riwayat dari browser ini? (${entries.length} percobaan latihan akan disimpan ke akun ${authUser.username})`)) return;
    for (const e of entries) {
        try { await authFetch("/api/history", e); } catch (err) {}
    }
    await loadServerHistory();
}

// Keluar -> kembali ke halaman login.
async function doLogout() {
    if (rec.recording || rec.busy) cancelRecord();
    try { await authFetch("/api/auth/logout", {}); } catch (e) {}
    try { sessionStorage.removeItem(GKEY); } catch (e) {}
    location.replace(LOGIN_URL);
}
