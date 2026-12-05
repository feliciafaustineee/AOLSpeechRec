// Simulasi pembeli turis: pilih jawaban yang tepat, lalu latih mengucapkannya.

// ===================================================================
// Roleplay
// ===================================================================
let scenarioIdx = -1;
function openRoleplay() {
    nextScenario();
    const m = $("roleplay-modal");
    m.classList.remove("hidden"); m.classList.add("flex");
}
function closeModal(id) { const m = $(id); m.classList.add("hidden"); m.classList.remove("flex"); }
function nextScenario() {
    let k;
    do { k = Math.floor(Math.random() * SCENARIOS.length); } while (k === scenarioIdx && SCENARIOS.length > 1);
    scenarioIdx = k;
    const s = SCENARIOS[k];
    $("rp-question").textContent = `"${s.q}"`;
    $("rp-question-id").textContent = s.qid;
    $("rp-feedback").classList.add("hidden");
    const opts = Math.random() < 0.5 ? [s.ok, s.bad] : [s.bad, s.ok];
    $("rp-options").innerHTML = opts.map(o => `
        <button data-ans="${esc(o)}" class="rp-opt w-full text-left p-3.5 rounded-2xl border border-slate-200 hover:border-mint hover:bg-mint-light/40 transition-all group">
            <p class="text-sm font-bold text-slate-800 group-hover:text-mint-dark">"${esc(o)}"</p>
            <p class="text-xs text-slate-500 mt-0.5">${esc(LESSONS[idxOf(o)].meaning)} — klik untuk menjawab dengan suara Anda →</p>
        </button>`).join("");
    document.querySelectorAll(".rp-opt").forEach(b => b.onclick = () => chooseAnswer(b));
}
function chooseAnswer(btn) {
    const s = SCENARIOS[scenarioIdx], ans = btn.dataset.ans, fb = $("rp-feedback");
    fb.classList.remove("hidden");
    if (ans === s.ok) {
        btn.classList.add("border-emerald-400", "bg-emerald-50");
        fb.className = "text-xs font-semibold text-emerald-700";
        fb.textContent = "Tepat! Sekarang ucapkan jawabannya...";
        setTimeout(() => { closeModal("roleplay-modal"); openPractice(rotated(idxOf(ans)), "Simulasi Pembeli Turis"); }, 700);
    } else {
        btn.classList.add("border-rose-300", "bg-rose-50", "shake");
        setTimeout(() => btn.classList.remove("shake"), 350);
        fb.className = "text-xs font-semibold text-rose-600";
        fb.textContent = "Kurang pas untuk pertanyaan ini — coba pilih jawaban lain.";
    }
}
