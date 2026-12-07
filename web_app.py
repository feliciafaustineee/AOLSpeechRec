#Jalankan:  python web_app.py   lalu buka http://127.0.0.1:5000

import csv
import json
import os
import pickle
import sys
import threading
import time
import webbrowser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np
from vosk import KaldiRecognizer, Model

import auth
import penilai as P
import streaming as S
from scorer import OTHER
from app import (LESSONS, PRONUNCIATION, MODEL_DIR, SCORER_PATH, SR, BLOCK, MIN_SECONDS,
                 ALLOW_NEXT_ON_HAMPIR, App)

HOST, PORT = "127.0.0.1", 5000
WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
TARGETS = [t for t, _ in LESSONS]
STATIC_TYPES = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                ".js": "text/javascript; charset=utf-8", ".wav": "audio/wav"}

VOSK = None
TEMPLATES = None
ANALYZE_LOCK = threading.Lock()      
SESSIONS = {}
SESSIONS_LOCK = threading.Lock()
AUTH_COOKIE = "umkm_token"            # login akun; BUKAN sid (sid = sesi rekaman per tab)


class Session:
    def __init__(self):
        self.ss = None
        self.active = False
        self.lock = threading.Lock()
        self.cond = threading.Condition(self.lock)
        self.gen = 0          
        self.next_seq = 0     
        self.pending = {}     
        self.live = None


def _feed_in_order(s):
    """Masukkan potongan sesuai urutan seq (pemanggil memegang s.lock)."""
    while s.next_seq in s.pending:
        data = s.pending.pop(s.next_seq)
        s.next_seq += 1
        if data:
            s.live = s.ss.feed(data)
    s.cond.notify_all()


def get_session(sid):
    with SESSIONS_LOCK:
        if sid not in SESSIONS:
            SESSIONS[sid] = Session()
        return SESSIONS[sid]

def start_record(s, gen):
    with s.lock:
        if s.ss is None:
            s.ss = S.StreamSession(VOSK, TEMPLATES)
        s.ss.begin()
        s.active = True
        s.gen, s.next_seq, s.pending, s.live = gen, 0, {}, None

def feed_chunk(s, gen, seq, data):
    with s.lock:
        if not s.active or gen != s.gen:
            return None
        s.pending[seq] = data
        _feed_in_order(s)
        return (s.live or "Mendengarkan...") if s.next_seq > seq else None

def log_latency(kalimat, mode, ms, proc):
    """Sama dengan App.log_latency (mikrofon & antrean = 0 di web)."""
    try:
        os.makedirs("results", exist_ok=True)
        path = os.path.join("results", "latency_log.csv")
        new = not os.path.exists(path)
        with open(path, "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            if new:
                w.writerow(["waktu", "kalimat", "mode", "ms", "mikrofon", "antrean", "proses"])
            w.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), kalimat, mode, f"{ms:.0f}", "0", "0", f"{proc:.0f}"])
    except Exception:
        pass

def log_browser_latency(kalimat, mode, total, server, proc):
    """Latensi yang dirasakan pengguna (klik Berhenti -> hasil tampil), diukur di browser."""
    try:
        os.makedirs("results", exist_ok=True)
        path = os.path.join("results", "latency_browser.csv")
        new = not os.path.exists(path)
        with open(path, "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            if new:
                w.writerow(["waktu", "kalimat", "mode", "browser_ms", "server_ms", "proses"])
            w.writerow([time.strftime("%Y-%m-%d %H:%M:%S"), kalimat, mode, f"{total:.1f}", f"{server:.0f}", f"{proc:.0f}"])
    except Exception:
        pass

def stop_record(s, target, gen, last_seq, tail):
    t0 = time.perf_counter()                              # perf_counter: time.time() di Windows beresolusi ~16 ms
    with s.lock:
        if s.active and gen == s.gen:
            s.pending[last_seq] = tail
            _feed_in_order(s)
            s.cond.wait_for(lambda: s.next_seq > last_seq, timeout=1.0)
        s.active = False
        n = s.ss.n_samples if s.ss is not None else 0
    queue_ms = (time.perf_counter() - t0) * 1000

    out = dict(tier="senyap", live="", heard="", pairs=[], verdict="", color="", detail="",
                score=None, label=None, recognized="", gap=None, can_next=False)

    if n < MIN_SECONDS * SR:
        out.update(live="Tidak ada suara terdengar", verdict="Tidak terdengar, coba lagi", color="red")
    else:
        tp = time.perf_counter()
        with ANALYZE_LOCK:                                # jalur offline (ucapan pertama) memakai recognizer bersama
            a = s.ss.finish()
        out["mode"] = a["mode"]
        tier, score, pairs = P.judge(target, a["free"], a["label"], a["gap"])
        proc = (time.perf_counter() - tp) * 1000
        out["proc_ms"] = round(proc, 1)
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

    out["latency_ms"] = round((time.perf_counter() - t0) * 1000, 1)
    out["queue_ms"] = round(queue_ms, 1)
    if s.ss is not None:
        out["calib_n"], out["calib_max"] = len(s.ss.calib.peaks), S.CALIB_N
    if "mode" in out:
        log_latency(target, out["mode"], out["latency_ms"], proc)
    return out

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True   

    def log_message(self, *args):
        pass

    def _json(self, obj, code=200, cookies=None):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for c in cookies or []:
            self.send_header("Set-Cookie", c)
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def _token(self):
        """Token login dari cookie umkm_token (None kalau tidak ada)."""
        try:
            m = SimpleCookie(self.headers.get("Cookie") or "").get(AUTH_COOKIE)
            return m.value if m else None
        except Exception:
            return None

    def _user(self):
        return auth.user_from_token(self._token())

    def _auth_get(self, path):
        """Endpoint login/riwayat (GET). True kalau path ditangani."""
        if path == "/api/auth/me":
            try:
                u = self._user()
                self._json({"user": {"username": u["username"]} if u else None})
            except Exception:
                self._json({"user": None, "error": "Gagal membaca sesi."}, 500)
        elif path == "/api/history":
            try:
                u = self._user()
                if not u:
                    return self._json({"error": "Belum masuk."}, 401) or True
                self._json({"history": auth.get_history(u["id"])})
            except Exception:
                self._json({"error": "Gagal membaca riwayat."}, 500)
        else:
            return False
        return True

    def _auth_post(self, path, data):
        """Endpoint login/riwayat (POST). True kalau path ditangani."""
        if not (path.startswith("/api/auth/") or path in ("/api/history", "/api/history/reset")):
            return False
        try:
            d = json.loads(data or b"{}") if path in ("/api/auth/register", "/api/auth/login", "/api/history") else {}
            if not isinstance(d, dict):
                raise ValueError
        except ValueError:
            self._json({"error": "Data tidak valid."}, 400)
            return True
        try:
            if path == "/api/auth/register":
                try:
                    self._json({"ok": True, "user": auth.register(d.get("username"), d.get("password"))})
                except auth.AuthError as e:
                    self._json({"error": str(e)}, 400)
            elif path == "/api/auth/login":
                token = auth.login(d.get("username"), d.get("password"))
                if not token:
                    self._json({"error": "Username atau password salah."}, 401)
                else:
                    u = auth.user_from_token(token)
                    self._json({"ok": True, "user": {"username": u["username"]}}, cookies=[
                        f"{AUTH_COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={auth.SESSION_SECONDS}"])
            elif path == "/api/auth/logout":
                auth.logout(self._token())
                self._json({"ok": True}, cookies=[f"{AUTH_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"])
            elif path == "/api/history":
                u = self._user()
                if not u:
                    return self._json({"error": "Belum masuk."}, 401) or True
                idx = int(d.get("idx", -1))
                if not 0 <= idx < len(TARGETS):
                    return self._json({"error": "Kalimat tidak dikenal."}, 400) or True
                auth.save_attempt(u["id"], dict(target=TARGETS[idx], t=d.get("t"), tier=d.get("tier"),
                                                score=d.get("score"), pairs=d.get("pairs"), heard=d.get("heard")))
                self._json({"ok": True})
            elif path == "/api/history/reset":
                u = self._user()
                if not u:
                    return self._json({"error": "Belum masuk."}, 401) or True
                auth.reset_history(u["id"])
                self._json({"ok": True})
            else:
                self._json({"error": "not found"}, 404)
        except (TypeError, ValueError):
            self._json({"error": "Data tidak valid."}, 400)
        except Exception:
            self._json({"error": "Terjadi kesalahan di server."}, 500)
        return True

    def _static(self, rel):
        """Kirim file dari folder web/ (index.html, css/, js/). Path di luar web/ ditolak."""
        full = os.path.realpath(os.path.join(WEB_DIR, rel))
        ctype = STATIC_TYPES.get(os.path.splitext(full)[1])
        if not full.startswith(os.path.realpath(WEB_DIR) + os.sep) or ctype is None or not os.path.isfile(full):
            return self._json({"error": "not found"}, 404)
        with open(full, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            self._static("index.html")
        elif path in ("/login", "/login.html"):            # halaman Masuk / Daftar
            self._static("login.html")    
        elif path.startswith(("/css/", "/js/", "/audio/")):
            self._static(path.lstrip("/"))
        elif path == "/api/lessons":
            self._json(dict(
                lessons=[dict(target=t, meaning=m, pron=PRONUNCIATION.get(t, "")) for t, m in LESSONS],
                sr=SR, block=BLOCK, min_seconds=MIN_SECONDS, allow_next_on_hampir=ALLOW_NEXT_ON_HAMPIR))
        elif self._auth_get(path):
            pass
        else:
            self._json({"error": "not found"}, 404)

    def do_POST(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        sid = (q.get("sid") or [""])[0]
        gen = int((q.get("gen") or ["0"])[0])
        seq = int((q.get("seq") or ["0"])[0])
        data = self._body()
        try:
            if url.path == "/api/start":
                start_record(get_session(sid), gen)
                self._json({"ok": True})
            elif url.path == "/api/chunk":
                if len(data) % 2:
                    data = data[:-1]
                self._json({"live": feed_chunk(get_session(sid), gen, seq, data), "seq": seq})
            elif url.path == "/api/stop":
                idx = int((q.get("idx") or ["0"])[0])
                if len(data) % 2:
                    data = data[:-1]
                self._json(stop_record(get_session(sid), TARGETS[idx], gen, seq, data))
            elif url.path == "/api/latency":
                d = json.loads(data or b"{}")
                idx = int(d.get("idx", 0))
                log_browser_latency(TARGETS[idx], d.get("mode", "-"), float(d.get("total", 0)),
                                    float(d.get("server", 0)), float(d.get("proc", 0)))
                self._json({"ok": True})
            elif url.path == "/api/cancel":
                s = get_session(sid)
                with s.lock:
                    s.active = False
                    s.pending = {}
                    s.cond.notify_all()
                    if s.ss is not None:
                        s.ss.cancel()
                self._json({"ok": True})
            elif url.path == "/api/speak":                
                text = json.loads(data or b"{}").get("text", "")
                if text in TARGETS:
                    threading.Thread(target=App._say, args=(None, text), daemon=True).start()
                self._json({"ok": True})
            elif self._auth_post(url.path, data):
                pass
            else:
                self._json({"error": "not found"}, 404)
        except Exception as e:                            
            self._json({"error": str(e)}, 500)


def no_power_throttling():
    """Windows (CPU hybrid P/E-core): proses konsol di latar belakang sering di-throttle / dipindah ke E-core,
    sehingga proses penilaian bisa 3x lebih lambat. Matikan throttling hanya untuk proses ini."""
    if sys.platform != "win32":
        return
    try:
        import ctypes
        from ctypes import wintypes

        class PowerThrottlingState(ctypes.Structure):
            _fields_ = [("Version", wintypes.ULONG), ("ControlMask", wintypes.ULONG), ("StateMask", wintypes.ULONG)]

        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = wintypes.HANDLE
        k32.SetProcessInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        k32.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        h = k32.GetCurrentProcess()
        st = PowerThrottlingState(1, 0x1, 0)          # EXECUTION_SPEED dikendalikan, state 0 = tidak di-throttle
        k32.SetProcessInformation(h, 4, ctypes.byref(st), ctypes.sizeof(st))   # 4 = ProcessPowerThrottling
        k32.SetPriorityClass(h, 0x8000)               # ABOVE_NORMAL_PRIORITY_CLASS
    except Exception:
        pass


def main():
    global VOSK, TEMPLATES
    no_power_throttling()
    missing = []
    if not os.path.isdir(MODEL_DIR):
        missing.append(f"Folder '{MODEL_DIR}' (model Vosk)")
    if not os.path.isfile(SCORER_PATH):
        missing.append(f"File '{SCORER_PATH}' (jalankan train_scorer.py dulu)")
    for page in ("index.html", "login.html"):
        if not os.path.isfile(os.path.join(WEB_DIR, page)):
            missing.append(f"File 'web/{page}'")
    if missing:
        print("Berkas tidak ditemukan:\n  " + "\n  ".join(missing))
        sys.exit(1)
    auth.init_db(auth.DB_PATH)

    print("Memuat model Vosk dan scorer...")
    VOSK = Model(MODEL_DIR)
    with open(SCORER_PATH, "rb") as f:
        TEMPLATES = pickle.load(f)["templates"]
    S.warmup(VOSK, TEMPLATES) 

    url = f"http://{HOST}:{PORT}"
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Siap! Buka {url} di browser (Ctrl+C untuk berhenti).")
    if sys.platform == "win32":
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
