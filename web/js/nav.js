// Navigasi antar halaman dan render halaman Home, History, 10 Frasa, serta statistik di header.

// ===================================================================
// Navigation
// ===================================================================
function switchTab(tab, sub = null) {
    if (currentTab === "practice" && tab !== "practice") cancelRecord();
    currentTab = tab;
    document.querySelectorAll(".view-section").forEach(el => el.classList.add("hidden"));
    $(`view-${tab}`).classList.remove("hidden");

    document.querySelectorAll(".nav-tab").forEach(b => {
        b.classList.remove("bg-white", "text-mint-dark", "shadow-sm");
        b.classList.add("text-slate-600");
    });
    const d = $(`nav-${tab}`);
    if (d) { d.classList.add("bg-white", "text-mint-dark", "shadow-sm"); d.classList.remove("text-slate-600"); }
    document.querySelectorAll(".m-nav-tab").forEach(b => {
        b.classList.remove("text-mint-dark", "bg-mint-light/70");
        b.classList.add("text-slate-500");
    });
    const m = $(`m-nav-${tab}`);
    if (m) { m.classList.add("text-mint-dark", "bg-mint-light/70"); m.classList.remove("text-slate-500"); }

    if (tab === "history") renderHistory(sub || historyFilter);
    if (tab === "home") renderHome();
    if (tab === "phrases") renderPhrases();
    window.scrollTo({ top: 0, behavior: "smooth" });
}

// ===================================================================
// Render: header stats
// ===================================================================
function renderStats() {
    const c = counts();
    const s = streak();
    $("streak-text").textContent = `${s} Hari`;
    document.querySelectorAll(".review-badge").forEach(b => {
        b.textContent = c.review;
        b.classList.toggle("hidden", c.review === 0);
    });
}

// ===================================================================
// Render: home
// ===================================================================
function renderHome() {
    const c = counts();
    const practiced = LESSONS.filter(l => latest(l.target));
    const avg = practiced.length ? Math.round(practiced.reduce((a, l) => a + latest(l.target).score, 0) / practiced.length * 100) : null;
    $("avg-score").textContent = avg === null ? "–" : `${avg}%`;
    $("progress-sub").textContent = `${practiced.length} dari 10 kalimat sudah pernah dilatih`;
    $("cnt-mastered").textContent = c.mastered;
    $("cnt-good").textContent = c.good;
    $("cnt-review").textContent = c.review;
    const n = LESSONS.length || 10;
    $("seg-bar").innerHTML = [["mastered", "bg-emerald-500"], ["good", "bg-mint"], ["review", "bg-amber-400"]]
        .filter(([k]) => c[k] > 0)
        .map(([k, cls]) => `<div class="${cls} h-full rounded-full transition-all duration-500" style="width:${c[k] / n * 100}%"></div>`).join("");

    // Kalimat hari ini
    const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
    const p = LESSONS[day % LESSONS.length];
    $("potd-en").textContent = `"${p.target}"`;
    $("potd-pron").textContent = p.pron;
    $("potd-id").textContent = `Artinya: "${p.meaning}"`;
    $("potd-stage").textContent = `Tahap: ${stageOf(p.target).name}`;
    $("potd-listen").onclick = function () { speak(p.target, this); };
    $("potd-practice").onclick = () => openPractice(rotated(idxOf(p.target)), "Kalimat Pilihan Hari Ini");

    // Perlu dilatih ulang
    const reviews = LESSONS.filter(l => statusOf(l.target) === "review")
        .sort((a, b) => latest(a.target).score - latest(b.target).score);
    const card = $("review-card");
    if (reviews.length) {
        const r = reviews[0], l = latest(r.target);
        card.innerHTML = `
            <div class="space-y-3">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2">
                        <div class="w-8 h-8 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center"><i data-lucide="alert-circle" class="w-4 h-4"></i></div>
                        <h3 class="font-display font-bold text-slate-900">Perlu Dilatih Ulang</h3>
                    </div>
                    <button onclick="switchTab('history','review')" class="text-xs font-semibold text-mint-dark hover:underline">Lihat Semua (${reviews.length}) →</button>
                </div>
                <p class="text-xs text-slate-500">Hasil terakhir belum lulus. Yuk perbaiki pelafalan agar pembeli tidak salah paham!</p>
                <div class="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2">
                    <div class="flex items-start justify-between gap-2">
                        <p class="text-sm font-bold text-slate-800">"${esc(r.target)}"</p>
                        <span class="shrink-0 px-2 py-0.5 rounded-lg bg-amber-500 text-white text-xs font-bold">${Math.round(l.score * 100)}%</span>
                    </div>
                    <div class="flex flex-wrap gap-1">${pairsHTML(l.pairs, "text-xs")}</div>
                    <p class="text-xs text-amber-800 flex items-start gap-1.5">
                        <i data-lucide="lightbulb" class="w-3.5 h-3.5 shrink-0 text-amber-600 mt-0.5"></i><span>Tips: ${esc(TIPS[r.target] || "")}</span>
                    </p>
                </div>
            </div>
            <div class="pt-4">
                <button onclick="openPractice(rotated(${idxOf(r.target)}), 'Latih Ulang')" class="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors">
                    <i data-lucide="rotate-ccw" class="w-4 h-4"></i><span>Latih Ulang Kalimat Ini</span>
                </button>
            </div>`;
    } else {
        const fresh = LESSONS.find(l => statusOf(l.target) === "new");
        card.innerHTML = `
            <div class="space-y-3">
                <div class="flex items-center gap-2">
                    <div class="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center"><i data-lucide="check-circle-2" class="w-4 h-4"></i></div>
                    <h3 class="font-display font-bold text-slate-900">${practiced.length ? "Tidak Ada yang Perlu Diulang" : "Belum Ada Latihan"}</h3>
                </div>
                <p class="text-xs text-slate-500">${practiced.length
                    ? "Mantap! Semua kalimat yang sudah dilatih lulus penilaian."
                    : "Mulai latihan pertama Anda. Kalimat yang belum lulus akan muncul di sini."}</p>
                ${fresh ? `<div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                    <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Coba yang belum dilatih</span>
                    <p class="text-sm font-bold text-slate-800 mt-1">"${esc(fresh.target)}"</p>
                    <p class="text-xs text-slate-500">${esc(fresh.meaning)}</p></div>` : ""}
            </div>
            <div class="pt-4">
                <button onclick="openPractice(${fresh ? `rotated(${idxOf(fresh.target)})` : "allIdx()"}, 'Latihan Bebas')" class="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors">
                    <i data-lucide="mic" class="w-4 h-4"></i><span>${fresh ? "Latih Kalimat Ini" : "Latih Lagi"}</span>
                </button>
            </div>`;
    }

    // Tahapan
    $("stages-container").innerHTML = STAGES.map((s, i) => {
        const done = s.items.filter(t => statusOf(t) === "mastered").length;
        const all = done === s.items.length;
        const pill = all ? "bg-emerald-50 text-emerald-700" : done ? "bg-mint-light text-mint-dark" : "bg-slate-100 text-slate-500";
        return `
            <div class="rounded-2xl bg-white border border-slate-200 p-5 hover:border-mint transition-all shadow-sm flex flex-col justify-between space-y-4">
                <div class="space-y-3">
                    <div class="flex items-center justify-between">
                        <span class="w-9 h-9 rounded-xl ${all ? "bg-emerald-100 text-emerald-700" : "bg-mint-light text-mint-dark"} font-display font-bold flex items-center justify-center text-sm">0${i + 1}</span>
                        <span class="px-2.5 py-1 rounded-full ${pill} text-xs font-bold">${done}/${s.items.length} Bagus</span>
                    </div>
                    <div>
                        <h3 class="font-display font-bold text-slate-900 text-base">${esc(s.name)}</h3>
                        <p class="text-xs text-slate-500 mt-1">${esc(s.desc)}</p>
                    </div>
                    <div class="space-y-1.5">
                        ${s.items.map(t => `<div class="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                            <span class="w-2 h-2 rounded-full ${STATUS_UI[statusOf(t)].dot} shrink-0"></span><span class="italic">"${esc(t)}"</span></div>`).join("")}
                    </div>
                </div>
                <button onclick="openPractice(stageQueue(${i}), 'Tahap ${i + 1}: ${esc(s.name)}')" class="w-full py-2.5 rounded-xl bg-mint-light hover:bg-mint hover:text-white text-mint-dark font-semibold text-xs sm:text-sm transition-colors">
                    Latih Tahap ${i + 1} (${s.items.length} Kalimat)
                </button>
            </div>`;
    }).join("");
    icons();
}

// ===================================================================
// Render: history
// ===================================================================
function renderHistory(filter) {
    historyFilter = filter;
    const c = counts();
    const practicedN = LESSONS.length - c.new;
    const btns = [
        ["all", `Semua (${practicedN})`, "bg-slate-900 text-white"],
        ["review", `⚠️ Perlu diulang (${c.review})`, "bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"],
        ["good", `👍 Hampir (${c.good})`, "bg-mint-light text-mint-dark border border-mint-border hover:bg-mint/20"],
        ["mastered", `🏆 Bagus (${c.mastered})`, "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"],
        ["new", `Belum dilatih (${c.new})`, "bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100"],
    ];
    $("history-filters").innerHTML = btns.map(([k, label, cls]) =>
        `<button onclick="renderHistory('${k}')" class="px-3.5 py-2 rounded-xl text-xs font-bold ${cls} transition-all ${k === filter ? "ring-2 ring-offset-1 ring-slate-400" : ""}">${label}</button>`).join("");

    let items = LESSONS.filter(l => filter === "all" ? statusOf(l.target) !== "new" : statusOf(l.target) === filter);
    items = items.sort((a, b) => (latest(a.target)?.score ?? 2) - (latest(b.target)?.score ?? 2));
    const box = $("history-list-container");
    if (!items.length) {
        box.innerHTML = `<div class="md:col-span-2 rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center space-y-3">
            <div class="w-12 h-12 rounded-2xl bg-mint-light text-mint-dark mx-auto flex items-center justify-center"><i data-lucide="inbox" class="w-6 h-6"></i></div>
            <p class="text-sm text-slate-500">Belum ada kalimat di kategori ini.</p>
            <button onclick="openPractice(defaultQueue(), 'Latihan Bebas')" class="px-4 py-2 rounded-xl bg-mint hover:bg-mint-dark text-white text-xs font-bold">Mulai Latihan</button></div>`;
        icons();
        return;
    }
    box.innerHTML = items.map(item => {
        const st = statusOf(item.target), ui = STATUS_UI[st], l = latest(item.target);
        const arr = history[item.target] || [];
        const best = arr.length ? Math.max(...arr.map(e => e.score)) : 0;
        const i = idxOf(item.target);
        const border = st === "review" ? "border-amber-200 bg-amber-50/20" : "border-slate-200";
        return `
            <div class="rounded-2xl bg-white border ${border} p-5 flex flex-col justify-between space-y-4 shadow-sm fade-up">
                <div class="space-y-2.5">
                    <div class="flex items-center justify-between gap-2">
                        <span class="px-2.5 py-1 rounded-full ${ui.pill} text-xs font-bold">${ui.label}</span>
                        <span class="text-xs text-slate-400">${l ? timeAgo(l.t) : ""}</span>
                    </div>
                    <div class="flex items-start justify-between gap-3">
                        <div>
                            <h3 class="font-display font-bold text-slate-900 text-base leading-snug">"${esc(item.target)}"</h3>
                            <p class="text-xs text-slate-500 mt-0.5">${esc(item.meaning)}</p>
                        </div>
                        <div class="text-right shrink-0">
                            <span class="font-display font-extrabold text-xl ${ui.text}">${l ? Math.round(l.score * 100) + "%" : "–"}</span>
                            <span class="block text-[10px] text-slate-400 uppercase font-semibold">Skor kata</span>
                        </div>
                    </div>
                    ${l ? `<div class="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                        <div class="flex flex-wrap gap-1">${pairsHTML(l.pairs, "text-xs")}</div>
                        <p class="text-[11px] text-slate-500">Terdengar: <span class="font-mono">"${esc(l.heard || "-")}"</span></p>
                    </div>` : ""}
                    <div class="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-600 flex items-start gap-2">
                        <i data-lucide="message-square-quote" class="w-4 h-4 text-mint shrink-0 mt-0.5"></i><span>${esc(TIPS[item.target] || "")}</span>
                    </div>
                    ${arr.length ? `<p class="text-[11px] text-slate-400">${arr.length}× dinilai • skor terbaik ${Math.round(best * 100)}%</p>` : ""}
                </div>
                <div class="flex items-center gap-2 pt-1">
                    <button onclick="speak(LESSONS[${i}].target, this)" class="speak-btn px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors">
                        <i data-lucide="volume-2" class="w-3.5 h-3.5"></i><span>Dengar</span>
                    </button>
                    <button onclick="openPractice(rotated(${i}), 'Latih Ulang')" class="flex-1 py-2 px-4 rounded-xl bg-mint hover:bg-mint-dark text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors">
                        <i data-lucide="mic" class="w-3.5 h-3.5"></i><span>${st === "new" ? "Mulai Latihan" : "Latih Ulang Kalimat"}</span>
                    </button>
                </div>
            </div>`;
    }).join("");
    icons();
}

function resetHistory() {
    if (!confirm("Hapus semua riwayat latihan di browser ini?")) return;
    history = {};
    saveHistory();
    renderStats();
    renderHistory("all");
}

// ===================================================================
// Render: phrases
// ===================================================================
function renderPhrases() {
    $("all-phrases-container").innerHTML = LESSONS.map((item, i) => {
        const st = statusOf(item.target), l = latest(item.target);
        return `
            <div class="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between space-y-4 hover:border-mint transition-all shadow-sm">
                <div class="space-y-2">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-bold text-slate-400">#${i + 1} • ${esc(stageOf(item.target).name)}</span>
                        <div class="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                            <span class="w-2 h-2 rounded-full ${STATUS_UI[st].dot}"></span>
                            <span>${l ? `Skor: ${Math.round(l.score * 100)}%` : "Belum dilatih"}</span>
                        </div>
                    </div>
                    <h3 class="font-display font-bold text-slate-900 text-base sm:text-lg">"${esc(item.target)}"</h3>
                    <p class="text-xs font-mono text-mint-dark">${esc(item.pron)}</p>
                    <p class="text-xs text-slate-600">${esc(item.meaning)}</p>
                </div>
                <div class="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button onclick="speak(LESSONS[${i}].target, this)" class="speak-btn flex-1 py-2.5 px-3 rounded-xl bg-mint-light hover:bg-mint/20 text-mint-dark text-xs font-bold flex items-center justify-center gap-1.5 transition-colors">
                        <i data-lucide="volume-2" class="w-4 h-4"></i><span>Contoh Suara</span>
                    </button>
                    <button onclick="openPractice(rotated(${i}), 'Latihan Kalimat')" class="flex-1 py-2.5 px-3 rounded-xl bg-mint hover:bg-mint-dark text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors">
                        <i data-lucide="mic" class="w-4 h-4"></i><span>Mulai Ucapkan</span>
                    </button>
                </div>
            </div>`;
    }).join("");
    icons();
}
