// Halaman Masuk / Daftar (login.html). Berdiri sendiri: tidak memakai state.js atau file lain.
// Berhasil masuk -> ke halaman utama. "Lanjut sebagai tamu" -> halaman utama tanpa akun (dicatat di sessionStorage).

const GKEY = "umkmspeak.guest.v1";      // harus sama dengan js/auth.js
const UKEY = "umkmspeak.lastuser.v1";   // username terakhir yang masuk di browser ini (untuk mengisi form)
const $ = id => document.getElementById(id);
let mode = "register";

async function post(url, body) {
    const r = await fetch(url, { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let data = {};
    try { data = await r.json(); } catch (e) {}
    return { ok: r.ok, data };
}

function setMode(m) {
    mode = m;
    const reg = m === "register";
    [["register", reg], ["login", !reg]].forEach(([k, on]) => {
        const b = $(`tab-${k}`);
        b.classList.toggle("bg-white", on);
        b.classList.toggle("text-mint-dark", on);
        b.classList.toggle("shadow-sm", on);
        b.classList.toggle("text-slate-600", !on);
    });
    $("form-title").textContent = reg ? "Buat akun baru" : "Selamat datang kembali";
    $("form-sub").textContent = reg
        ? "Daftar sekali, riwayat latihan Anda tersimpan dan bisa dibuka dari browser lain."
        : "Masuk untuk melanjutkan latihan dan melihat riwayat Anda.";
    $("submit-text").textContent = reg ? "Daftar" : "Masuk";
    $("form-hint").classList.toggle("hidden", !reg);
    $("password").autocomplete = reg ? "new-password" : "current-password";
    showError("");
}

function showError(msg) {
    $("form-error").textContent = msg;
    $("form-error").classList.toggle("hidden", !msg);
}

function togglePassword() {
    const pw = $("password"), show = pw.type === "password";
    pw.type = show ? "text" : "password";
    $("pw-toggle").title = show ? "Sembunyikan password" : "Tampilkan password";
    $("pw-toggle").innerHTML = `<i data-lucide="${show ? "eye-off" : "eye"}" class="w-4 h-4"></i>`;
    if (window.lucide) lucide.createIcons();
}

async function submitForm(ev) {
    ev.preventDefault();
    const username = $("username").value.trim(), password = $("password").value;
    if (!username || !password) return showError("Isi username dan password.");
    const btn = $("submit-btn");
    btn.disabled = true;
    showError("");
    try {
        if (mode === "register") {
            const r = await post("/api/auth/register", { username, password });
            if (!r.ok) return showError(r.data.error || "Gagal mendaftar.");
        }
        const r = await post("/api/auth/login", { username, password });
        if (!r.ok) return showError(r.data.error || "Gagal masuk.");
        try {
            localStorage.setItem(UKEY, r.data.user.username);
            sessionStorage.removeItem(GKEY);
        } catch (e) {}
        location.replace("/");
    } catch (e) {
        showError("Tidak bisa terhubung ke server. Anda tetap bisa berlatih sebagai tamu.");
    } finally {
        btn.disabled = false;
    }
}

function continueAsGuest() {
    try { sessionStorage.setItem(GKEY, "1"); } catch (e) {}
    location.href = "/";
}

window.addEventListener("DOMContentLoaded", async () => {
    if (window.lucide) lucide.createIcons();
    // Pernah masuk di browser ini -> buka tab Masuk dan isi username. User baru -> tab Daftar.
    let last = null;
    try { last = localStorage.getItem(UKEY); } catch (e) {}
    setMode(location.hash === "#daftar" ? "register" : location.hash === "#masuk" || last ? "login" : "register");
    if (last && mode === "login") { $("username").value = last; $("password").focus(); }
    // Sudah login -> langsung ke halaman utama.
    try {
        const r = await fetch("/api/auth/me", { credentials: "same-origin" });
        const d = await r.json();
        if (d.user) location.replace("/");
    } catch (e) {}
});
