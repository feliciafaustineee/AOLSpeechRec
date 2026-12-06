window.addEventListener("DOMContentLoaded", async () => {
    icons();
    try {
        const r = await fetch("/api/lessons");
        const d = await r.json();
        LESSONS = d.lessons;
        CFG = d;
    } catch (e) {
        $("boot-msg").innerHTML = `<p class="font-semibold text-rose-600">Tidak bisa terhubung ke server.</p>
            <p class="text-sm mt-1">Jalankan <code class="px-1.5 py-0.5 rounded bg-slate-100">python web_app.py</code> lalu buka halaman lewat alamat yang ditampilkan.</p>`;
        return;
    }
    await initAuth();            
    if (needLoginPage()) { location.replace(LOGIN_URL); return; }   // user baru -> halaman Masuk/Daftar
    $("boot-msg").remove();
    renderStats();
    switchTab("home");
    if (authUser) { await offerImport(); refreshAll(); }   // sekali per akun: pindahkan riwayat tamu ke akun
});

// Spasi = mulai/berhenti merekam (hanya di halaman latihan)
document.addEventListener("keydown", e => {
    if (currentTab !== "practice" || e.code !== "Space" || e.repeat) return;
    if (["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    e.preventDefault();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    toggleRecord();
});
