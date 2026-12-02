"""Versi web dari app.py: tampilan di browser, LOGIKA & MODEL SAMA PERSIS.

- Konstanta (LESSONS, PRONUNCIATION, SR, BLOCK, MIN_SECONDS, ALLOW_NEXT_ON_HAMPIR, path model)
  diimpor langsung dari app.py, penilaian memakai penilai.analyze / penilai.judge.
- Browser merekam mikrofon, mengubahnya ke 16 kHz int16 mono, lalu mengirim blok BLOCK sampel
  (0,25 detik) ke server -> diperlakukan sama seperti blok dari sounddevice di app.py.
- Tidak butuh paket tambahan (http.server bawaan Python).

Jalankan:  python web_app.py   lalu buka http://127.0.0.1:5000
"""
import json
import os
import pickle
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np
from vosk import KaldiRecognizer, Model

import penilai as P
from scorer import OTHER
from app import (LESSONS, PRONUNCIATION, MODEL_DIR, SCORER_PATH, SR, BLOCK, MIN_SECONDS,
                 ALLOW_NEXT_ON_HAMPIR, App)

HOST, PORT = "127.0.0.1", 5000
WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
TARGETS = [t for t, _ in LESSONS]

VOSK = None
TEMPLATES = None
ANALYZE_LOCK = threading.Lock()      # recognizer di penilai._REC dipakai bersama -> satu analisis sekaligus
SESSIONS = {}
SESSIONS_LOCK = threading.Lock()


class Session:
    """Padanan state rekaman di App: rec, chunks, final_text."""
    def __init__(self):
        self.rec = None
        self.chunks = []
        self.final_text = ""
        self.lock = threading.Lock()


def get_session(sid):
    with SESSIONS_LOCK:
        if sid not in SESSIONS:
            SESSIONS[sid] = Session()
        return SESSIONS[sid]


# ------------------------------------------------------------------ sama dengan App.start_record
def start_record(s):
    with s.lock:
        s.final_text = ""
        s.chunks = []
        s.rec = KaldiRecognizer(VOSK, SR)
        s.rec.SetWords(True)


# ------------------------------------------------------------------ sama dengan App.drain_queue (per blok)
def feed_chunk(s, data):
    with s.lock:
        if s.rec is None:
            return None
        s.chunks.append(np.frombuffer(data, dtype=np.int16))
        if s.rec.AcceptWaveform(data):
            text = json.loads(s.rec.Result()).get("text", "")
            if text:
                s.final_text = (s.final_text + " " + text).strip()
            return None                                   # label "live" tidak diubah
        partial = json.loads(s.rec.PartialResult()).get("partial", "")
        shown = (s.final_text + " " + partial).strip()
        return shown or "Mendengarkan..."


# ------------------------------------------------------------------ sama dengan App.stop_record + show_result
def stop_record(s, target):
    t0 = time.time()
    with s.lock:
        if s.rec is not None:
            last = json.loads(s.rec.FinalResult()).get("text", "")
            if last:
                s.final_text = (s.final_text + " " + last).strip()
        chunks, s.chunks, s.rec = s.chunks, [], None

    audio = np.concatenate(chunks).astype(np.float64) / 32768.0 if chunks else np.zeros(0)
    out = dict(tier="senyap", live="", heard="", pairs=[], verdict="", color="", detail="",
               score=None, label=None, recognized="", gap=None, can_next=False)

    if len(audio) < MIN_SECONDS * SR:
        out.update(live="Tidak ada suara terdengar", verdict="Tidak terdengar, coba lagi", color="red")
    else:
        with ANALYZE_LOCK:
            a = P.analyze(VOSK, audio, TEMPLATES)
        tier, score, pairs = P.judge(target, a["free"], a["label"], a["gap"])
        out["tier"] = tier
        out["heard"] = a["free"]
        out["live"] = f"Terdengar: \"{a['free']}\"" if a["free"] else "Tidak ada kata terdengar"
        out["pairs"] = [[w, bool(ok)] for w, ok in pairs]
        if tier == "berisik":
            out.update(verdict="Terlalu banyak gangguan. Pindah ke tempat lebih tenang, lalu coba lagi.", color="orange")
        elif tier == "bagus":
            out.update(verdict="Bagus!", color="green", can_next=True)
        elif tier == "hampir":
            out.update(verdict="Hampir benar. Ucapkan kata yang merah dengan lebih jelas.", color="orange",
                       can_next=ALLOW_NEXT_ON_HAMPIR)
        else:
            out.update(verdict="Coba lagi", color="red")
        if a["label"] == OTHER:
            dikenali = "di luar 10 kalimat latihan"
        else:
            dikenali = "sama dengan target" if a["label"] == target else f"mirip \"{a['label']}\""
        gap = f"{a['gap']:.0f} dB" if a["gap"] == a["gap"] else "-"
        out.update(score=float(score), label=None if a["label"] == OTHER else a["label"], recognized=dikenali,
                   gap=float(a["gap"]) if a["gap"] == a["gap"] else None,
                   detail=f"Kalimat terdeteksi: {dikenali}   |   skor kata: {score:.0%}   |   ucapan di atas noise: {gap}")

    out["latency_ms"] = round((time.time() - t0) * 1000)
    return out


# ------------------------------------------------------------------ HTTP
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            with open(os.path.join(WEB_DIR, "index.html"), "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        elif path == "/api/lessons":
            self._json(dict(
                lessons=[dict(target=t, meaning=m, pron=PRONUNCIATION.get(t, "")) for t, m in LESSONS],
                sr=SR, block=BLOCK, min_seconds=MIN_SECONDS, allow_next_on_hampir=ALLOW_NEXT_ON_HAMPIR))
        else:
            self._json({"error": "not found"}, 404)

    def do_POST(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        sid = (q.get("sid") or [""])[0]
        data = self._body()
        try:
            if url.path == "/api/start":
                start_record(get_session(sid))
                self._json({"ok": True})
            elif url.path == "/api/chunk":
                if len(data) % 2:
                    data = data[:-1]
                self._json({"live": feed_chunk(get_session(sid), data) if data else None})
            elif url.path == "/api/stop":
                idx = int((q.get("idx") or ["0"])[0])
                self._json(stop_record(get_session(sid), TARGETS[idx]))
            elif url.path == "/api/cancel":
                s = get_session(sid)
                with s.lock:
                    s.rec, s.chunks, s.final_text = None, [], ""
                self._json({"ok": True})
            elif url.path == "/api/speak":                 # cadangan bila browser tidak punya speechSynthesis
                text = json.loads(data or b"{}").get("text", "")
                if text in TARGETS:
                    threading.Thread(target=App._say, args=(None, text), daemon=True).start()
                self._json({"ok": True})
            else:
                self._json({"error": "not found"}, 404)
        except Exception as e:                            # jangan matikan server karena satu request
            self._json({"error": str(e)}, 500)


def main():
    global VOSK, TEMPLATES
    missing = []
    if not os.path.isdir(MODEL_DIR):
        missing.append(f"Folder '{MODEL_DIR}' (model Vosk)")
    if not os.path.isfile(SCORER_PATH):
        missing.append(f"File '{SCORER_PATH}' (jalankan train_scorer.py dulu)")
    if not os.path.isfile(os.path.join(WEB_DIR, "index.html")):
        missing.append("File 'web/index.html'")
    if missing:
        print("Berkas tidak ditemukan:\n  " + "\n  ".join(missing))
        sys.exit(1)

    print("Memuat model Vosk dan scorer...")
    VOSK = Model(MODEL_DIR)
    with open(SCORER_PATH, "rb") as f:
        TEMPLATES = pickle.load(f)["templates"]

    url = f"http://{HOST}:{PORT}"
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Siap! Buka {url} di browser (Ctrl+C untuk berhenti).")
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
