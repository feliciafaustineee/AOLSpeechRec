let voices = [];
function loadVoices() { if ("speechSynthesis" in window) voices = speechSynthesis.getVoices(); }
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function pickVoice() {
    return voices.find(v => /Zira|David/.test(v.name)) || voices.find(v => v.lang === "en-US") || voices.find(v => /^en/.test(v.lang));
}
function speak(text, btn = null) {
    if (rec.recording || rec.busy) return;
        const noVoice = !("speechSynthesis" in window) || !voices.some(v => /^en/.test(v.lang));
    if (noVoice) {                                  
        const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        new Audio(`/audio/${slug}.wav`).play().catch(() => {});
        return;
    }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = 0.85;
    const v = pickVoice(); if (v) u.voice = v;
    if (btn) {
        const html = btn.innerHTML;
        btn.innerHTML = `<i data-lucide="radio" class="w-4 h-4 animate-pulse"></i><span>Memutar...</span>`;
        icons();
        const restore = () => { btn.innerHTML = html; icons(); };
        u.onend = restore; u.onerror = restore;
    }
    speechSynthesis.speak(u);
}
function speakTarget() { speak(currentLesson().target, $("btn-speak")); }
