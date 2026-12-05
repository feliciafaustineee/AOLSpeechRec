// Halaman latihan: rekam mikrofon -> kirim potongan audio -> Berhenti -> tampilkan hasil penilaian & latensi.

// ===================================================================
// Practice page
// ===================================================================
function rotated(i) { const n = LESSONS.length; return LESSONS.map((_, k) => (i + k) % n); }
function stageQueue(s) { return STAGES[s].items.map(idxOf).filter(i => i >= 0); }
function defaultQueue() {
    const first = LESSONS.findIndex(l => statusOf(l.target) !== "mastered");
    return rotated(first < 0 ? 0 : first);
}
function currentLesson() { return LESSONS[practice.queue[practice.pos]]; }

function openPractice(queue, title) {
    cancelRecord();
    practice.queue = queue;
    practice.pos = 0;
    practice.title = title;
    switchTab("practice");
    showLesson();
}

function showLesson() {
    const l = currentLesson(), n = practice.queue.length;
    $("pr-title").textContent = practice.title;
    $("pr-progress").textContent = `Kalimat ${practice.pos + 1} dari ${n}`;
    $("pr-dots").innerHTML = practice.queue.map((qi, k) => {
        const st = statusOf(LESSONS[qi].target);
        const cls = k === practice.pos ? "w-6 bg-slate-900" : `w-2.5 ${STATUS_UI[st].dot}`;
        return `<span class="h-2.5 rounded-full ${cls} transition-all" title="${esc(LESSONS[qi].target)}"></span>`;
    }).join("");
    $("pr-stage").textContent = `Tahap ${stageNo(l.target)} • ${stageOf(l.target).name}`;
    const st = statusOf(l.target), last = latest(l.target);
    $("pr-status").className = `text-xs font-semibold ${STATUS_UI[st].text}`;
    $("pr-status").textContent = last ? `Terakhir: ${Math.round(last.score * 100)}% (${STATUS_UI[st].label.replace(/^\S+ /, "")})` : "Belum dilatih";
    $("pr-meaning").textContent = l.meaning;
    $("pr-target").textContent = l.target;
    $("pr-pron").textContent = l.pron;
    $("pr-tip").textContent = TIPS[l.target] || "";
    resetAttempt();
}

function resultPlaceholder() {
    $("lat-line").classList.add("hidden");
    $("result-body").innerHTML = `
        <div class="h-full flex flex-col items-center justify-center text-center py-8 space-y-2 text-slate-400">
            <i data-lucide="audio-lines" class="w-10 h-10"></i>
            <p class="text-sm">Hasil akan muncul di sini setelah Anda selesai merekam.</p>
        </div>`;
    icons();
}

function resetAttempt() {
    setLive("(tekan Mulai merekam lalu bicara)", true);
    resultPlaceholder();
    setRecButton("idle");
    $("btn-retry").disabled = true;
    $("btn-next").disabled = true;
    $("mic-error").classList.add("hidden");
    drawLevels(true);
}

function setLive(text, muted = false) {
    const el = $("live-text");
    el.textContent = text;
    el.className = muted ? "text-sm sm:text-base text-slate-500" : "text-sm sm:text-base text-slate-800 font-semibold";
}

function setRecButton(state) {
    const b = $("btn-rec"), label = $("rec-label");
    b.classList.remove("btn-pulse-mint", "btn-pulse-rec", "bg-mint", "hover:bg-mint-dark", "bg-rose-600", "hover:bg-rose-700", "bg-slate-400");
    b.disabled = false;
    if (state === "recording") {
        b.classList.add("btn-pulse-rec", "bg-rose-600", "hover:bg-rose-700");
        b.innerHTML = `<i data-lucide="square" class="w-9 h-9 fill-white"></i>`;
        label.textContent = "Berhenti";
    } else if (state === "busy") {
        b.classList.add("bg-mint");
        b.disabled = true;
        b.innerHTML = `<div class="spinner"></div>`;
        label.textContent = "Menilai ucapan...";
        $("btn-speak").disabled = true;
        return;
    } else {
        b.classList.add("btn-pulse-mint", "bg-mint", "hover:bg-mint-dark");
        b.innerHTML = `<i data-lucide="mic" class="w-10 h-10 sm:w-12 sm:h-12"></i>`;
        label.textContent = "Mulai merekam";
    }
    $("btn-speak").disabled = state !== "idle";
    icons();
}

function drawLevels(reset = false) {
    const N = 32, now = performance.now();
    if (!reset && rec.recording && now - rec.lastDraw < 60) return;
    rec.lastDraw = now;
    if (reset) rec.levels = [];
    const lv = rec.levels.slice(-N);
    while (lv.length < N) lv.unshift(0);
    $("level-bars").innerHTML = lv.map(v => {
        const h = Math.max(4, Math.min(48, v * 48));
        return `<span class="level-bar w-1.5 rounded-full ${rec.recording ? "bg-rose-400" : "bg-slate-200"}" style="height:${h}px"></span>`;
    }).join("");
}

// ---------------------------------------------------------------- rekaman (tombol sama seperti app.py)
function toggleRecord() {
    if (rec.busy) return;
    if (rec.recording) stopRecord(); else startRecord();
}

async function api(path, body) {
    const r = await fetch(`${path}${path.includes("?") ? "&" : "?"}sid=${SID}`, { method: "POST", body });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    return j;
}

// Potongan dikirim langsung tanpa menunggu respons sebelumnya; server menyusun urutannya lewat seq.
function sendChunk(int16) {
    const seq = rec.seq++, gen = rec.gen;
    api(`/api/chunk?gen=${gen}&seq=${seq}`, int16.buffer)
        .then(d => {
            if (d.live !== null && rec.recording && gen === rec.gen && seq > rec.liveSeq) {
                rec.liveSeq = seq;
                setLive(d.live);
            }
        })
        .catch(() => {});
}

function setLiveBadge(on) {
    const b = $("live-badge");
    b.classList.toggle("hidden", !on);
    b.classList.toggle("inline-flex", on);
}

function micError(msg) {
    const el = $("mic-error");
    el.textContent = msg;
    el.classList.remove("hidden");
}

async function startRecord() {
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    $("mic-error").classList.add("hidden");
    rec.busy = true;
    try {
        rec.stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        });
    } catch (e) {
        rec.busy = false;
        micError("Mikrofon tidak bisa diakses. Izinkan akses mikrofon di browser lalu coba lagi.");
        return;
    }
    rec.gen++;
    rec.seq = 0;
    rec.liveSeq = -1;
    try {
        await api(`/api/start?gen=${rec.gen}`);
    } catch (e) {
        rec.busy = false;
        rec.stream.getTracks().forEach(t => t.stop());
        rec.stream = null;
        micError("Server tidak merespons. Pastikan web_app.py masih berjalan.");
        return;
    }

    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    rec.ctx = ctx;
    rec.src = ctx.createMediaStreamSource(rec.stream);
    rec.proc = ctx.createScriptProcessor(1024, 1, 1);      // buffer kecil: audio yang tertahan saat Berhenti < 25 ms
    rec.mute = ctx.createGain();
    rec.mute.gain.value = 0;
    rec.src.connect(rec.proc); rec.proc.connect(rec.mute); rec.mute.connect(ctx.destination);

    // Resampling ke SR (16 kHz) dengan rata-rata per jendela, blok BLOCK sampel int16 (= sounddevice di app.py)
    rec.ratio = ctx.sampleRate / CFG.sr;
    rec.block = new Int16Array(CFG.block); rec.fill = 0;
    rec.acc = 0; rec.cnt = 0; rec.t = 0; rec.next = rec.ratio;
    rec.levels = [];

    rec.proc.onaudioprocess = e => {
        if (!rec.recording) return;
        const x = e.inputBuffer.getChannelData(0);
        let sq = 0;
        for (let i = 0; i < x.length; i++) {
            const s = x[i];
            sq += s * s;
            rec.acc += s; rec.cnt++; rec.t++;
            if (rec.t >= rec.next) {
                const v = Math.max(-1, Math.min(1, rec.acc / rec.cnt));
                rec.block[rec.fill++] = v < 0 ? v * 32768 : v * 32767;
                rec.acc = 0; rec.cnt = 0; rec.next += rec.ratio;
                if (rec.fill === rec.block.length) { sendChunk(rec.block); rec.block = new Int16Array(CFG.block); rec.fill = 0; }
            }
        }
        rec.levels.push(Math.min(1, Math.sqrt(sq / x.length) * 6));
        drawLevels();
    };

    rec.recording = true;
    rec.busy = false;
    resultPlaceholder();
    setLive("Mendengarkan...");
    setLiveBadge(true);
    setRecButton("recording");
    $("btn-retry").disabled = true;
    $("btn-next").disabled = true;
}

function teardownAudio() {
    try { rec.proc && (rec.proc.onaudioprocess = null, rec.proc.disconnect()); } catch (e) {}
    try { rec.src && rec.src.disconnect(); } catch (e) {}
    try { rec.stream && rec.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    try { rec.ctx && rec.ctx.close(); } catch (e) {}
    rec.proc = rec.src = rec.stream = rec.ctx = null;
}

// Urutan saat Berhenti: 1) hentikan audio baru + kirim potongan terakhir di badan permintaan stop,
// 2) langsung panggil stop (tidak menunggu permintaan chunk yang masih berjalan; server menjaga urutan),
// 3) setelah hasil tampil, baru tutup mikrofon.
async function stopRecord() {
    const t0 = performance.now();
    rec.recording = false;
    rec.busy = true;
    const tail = rec.block.slice(0, rec.fill);
    rec.fill = 0;
    const idx = practice.queue[practice.pos];
    const req = api(`/api/stop?gen=${rec.gen}&seq=${rec.seq++}&idx=${idx}`, tail.buffer);
    setRecButton("busy");
    setLiveBadge(false);
    let res;
    try {
        res = await req;
    } catch (e) {
        teardownAudio();
        rec.busy = false;
        setRecButton("idle");
        $("btn-retry").disabled = false;
        $("result-body").innerHTML = `<div class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700">Gagal menilai: ${esc(e.message)}</div>`;
        return;
    }
    rec.busy = false;
    showResult(res, LESSONS[idx].target, t0, idx);
    setTimeout(() => { teardownAudio(); drawLevels(); }, 0);
}

function cancelRecord() {
    if (!rec.recording) return;
    rec.recording = false;
    rec.gen++;
    teardownAudio();
    rec.fill = 0;
    api("/api/cancel").catch(() => {});
    setLiveBadge(false);
    drawLevels(true);
    setRecButton("idle");
}

// ---------------------------------------------------------------- tampilan hasil (isi dari server = show_result app.py)
const VERDICT_UI = {
    green:  { box: "bg-emerald-50 border-emerald-200 text-emerald-800", icon: "party-popper", iconBox: "bg-emerald-500" },
    orange: { box: "bg-amber-50 border-amber-200 text-amber-800", icon: "alert-triangle", iconBox: "bg-amber-500" },
    red:    { box: "bg-rose-50 border-rose-200 text-rose-800", icon: "rotate-ccw", iconBox: "bg-rose-500" },
};

function showResult(r, target, t0, idx) {
    setLive(r.live, r.tier === "senyap");
    const v = VERDICT_UI[r.color] || VERDICT_UI.red;
    let html = `
        <div class="p-5 rounded-2xl border ${v.box} flex items-center gap-4 fade-up">
            <div class="w-12 h-12 rounded-2xl ${v.iconBox} text-white flex items-center justify-center shrink-0 shadow-sm"><i data-lucide="${v.icon}" class="w-6 h-6"></i></div>
            <div>
                <p class="font-display font-extrabold text-lg sm:text-xl leading-snug">${esc(r.verdict)}</p>
                ${r.score !== null && r.tier !== "berisik" ? `<p class="text-sm font-medium mt-0.5 opacity-80">Skor kata ${Math.round(r.score * 100)}%</p>` : ""}
            </div>
        </div>`;
    if (r.pairs.length) {
        html += `
            <div class="space-y-3 fade-up">
                <p class="text-xs font-semibold text-slate-500 uppercase tracking-wider">Transkripsi (merah = kata tidak terdengar benar)</p>
                <div class="flex flex-wrap gap-2">${pairsHTML(r.pairs, "text-base sm:text-lg", "px-3 py-1 rounded-xl")}</div>
            </div>`;
    }
    if (r.score !== null) {
        html += `
            <div class="grid grid-cols-2 gap-3 fade-up">
                <div class="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-100">
                    <span class="block text-xs font-semibold text-slate-400 uppercase tracking-wider">Kalimat terdeteksi</span>
                    <span class="block text-base sm:text-lg font-bold text-slate-800 mt-2 break-words leading-snug">${esc(r.recognized)}</span>
                </div>
                <div class="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-100">
                    <span class="block text-xs font-semibold text-slate-400 uppercase tracking-wider">Skor kata</span>
                    <span class="block font-display text-3xl sm:text-4xl font-extrabold text-slate-800 mt-1.5">${Math.round(r.score * 100)}%</span>
                </div>
            </div>`;
    }
    $("result-body").innerHTML = html;

    setRecButton("idle");
    $("btn-retry").disabled = false;
    $("btn-next").disabled = !r.can_next;
    updateCalibChip(r);

    // Latensi yang dirasakan: dari klik Berhenti (t0) sampai frame berikut setelah hasil dirender.
    if (r.mode) {
        requestAnimationFrame(() => {
            const total = performance.now() - t0;
            const entry = { t: Date.now(), target, mode: r.mode, total, server: r.latency_ms, proc: r.proc_ms || 0,
                            queue: r.queue_ms || 0, first: !rec.warmedUp };
            rec.warmedUp = true;
            latencyLog.push(entry);
            saveLatency();
            fillLatencyPanel(entry);
            fetch(`/api/latency?sid=${SID}`, { method: "POST",
                body: JSON.stringify({ idx, mode: r.mode, total, server: r.latency_ms, proc: r.proc_ms || 0 }) }).catch(() => {});
        });
    }

    // simpan riwayat (hanya rekaman yang benar-benar dinilai)
    if (["bagus", "hampir", "ulang"].includes(r.tier)) {
        (history[target] = history[target] || []).push({ t: Date.now(), tier: r.tier, score: r.score, pairs: r.pairs, heard: r.heard });
        if (history[target].length > 20) history[target].shift();
        saveHistory();
        renderStats();
        const st = statusOf(target);
        $("pr-status").className = `text-xs font-semibold ${STATUS_UI[st].text}`;
        $("pr-status").textContent = `Terakhir: ${Math.round(r.score * 100)}% (${STATUS_UI[st].label.replace(/^\S+ /, "")})`;
        const dot = $("pr-dots").children[practice.pos];
        if (dot) dot.title = target;
    }
    icons();
}

function fillLatencyPanel(e) {
    const el = $("lat-line");
    el.textContent = `Latency : ${Math.round(e.total)}ms`;
    el.classList.remove("hidden");
}
function updateCalibChip(r) {
    if (r.calib_n === undefined) return;
    const chip = $("calib-chip"), done = r.calib_n >= r.calib_max;
    chip.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-semibold ${done
        ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-mint-light border-mint-border text-mint-dark"}`;
    chip.innerHTML = `<i data-lucide="${done ? "badge-check" : "sliders-horizontal"}" class="w-3.5 h-3.5"></i>
        <span>${done ? "Mikrofon terkalibrasi" : `Kalibrasi mikrofon ${r.calib_n}/${r.calib_max}`}</span>
        <span class="flex gap-0.5">${Array.from({ length: r.calib_max }, (_, i) =>
            `<span class="w-1.5 h-1.5 rounded-full ${i < r.calib_n ? (done ? "bg-emerald-500" : "bg-mint") : "bg-slate-300"}"></span>`).join("")}</span>`;
    icons();
}



function retry() { if (!rec.busy && !rec.recording) resetAttempt(); }

function nextLesson() {
    if (rec.busy || rec.recording) return;
    practice.pos = (practice.pos + 1) % practice.queue.length;
    showLesson();
}
