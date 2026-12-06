"""Login sederhana untuk versi web: akun, sesi, dan riwayat latihan per akun (SQLite, hanya standard library).

Tidak menyentuh logika penilaian. Password di-hash PBKDF2-SHA256; token sesi hanya disimpan dalam bentuk SHA-256.
Setiap fungsi membuka koneksi sendiri, jadi aman dipanggil dari banyak thread server.
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime

DB_PATH = os.path.join("results", "umkmspeak.db")
ITERATIONS = 200_000
SESSION_DAYS = 30
SESSION_SECONDS = SESSION_DAYS * 24 * 3600
MAX_PER_TARGET = 20                       # sama dengan batas riwayat di localStorage
USERNAME_RE = re.compile(r"^[a-z0-9_]{3,20}$")


class AuthError(ValueError):
    """Kesalahan input yang pesannya aman ditampilkan ke pengguna."""


def _conn():
    c = sqlite3.connect(DB_PATH, timeout=5)
    c.execute("PRAGMA foreign_keys = ON")
    return c


def init_db(path=DB_PATH):
    global DB_PATH
    DB_PATH = path
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with _conn() as c:
        c.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                created_at TEXT);
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                expires_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                target TEXT NOT NULL,
                t INTEGER NOT NULL,
                tier TEXT,
                score REAL,
                pairs TEXT,
                heard TEXT);
            CREATE INDEX IF NOT EXISTS idx_history_user ON history(user_id, target, t);
        """)
        c.execute("DELETE FROM sessions WHERE expires_at < ?", (int(time.time()),))
    c.close()


def _hash_password(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt), ITERATIONS).hex()


def _hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def clean_username(username):
    u = str(username or "").strip().lower()
    if not USERNAME_RE.match(u):
        raise AuthError("Username harus 3–20 karakter: huruf, angka, atau garis bawah (_).")
    return u


def register(username, password):
    u = clean_username(username)
    if not isinstance(password, str) or len(password) < 6:
        raise AuthError("Password minimal 6 karakter.")
    salt = secrets.token_hex(16)
    c = _conn()
    try:
        with c:
            c.execute("INSERT INTO users (username, password_hash, salt, created_at) VALUES (?, ?, ?, ?)",
                      (u, _hash_password(password, salt), salt, datetime.now().isoformat(timespec="seconds")))
    except sqlite3.IntegrityError:
        raise AuthError("Username sudah dipakai. Pilih username lain.")
    finally:
        c.close()
    return {"username": u}


def login(username, password):
    """Kembalikan token sesi baru, atau None kalau username/password salah."""
    try:
        u = clean_username(username)
    except AuthError:
        return None
    if not isinstance(password, str):
        return None
    c = _conn()
    try:
        row = c.execute("SELECT id, password_hash, salt FROM users WHERE username = ?", (u,)).fetchone()
        if row is None:
            _hash_password(password, secrets.token_hex(16))      # waktu respons sama dengan username yang ada
            return None
        uid, ph, salt = row
        if not hmac.compare_digest(ph, _hash_password(password, salt)):
            return None
        token = secrets.token_urlsafe(32)
        with c:
            c.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                      (_hash_token(token), uid, int(time.time()) + SESSION_SECONDS))
        return token
    finally:
        c.close()


def user_from_token(token):
    """{id, username} untuk token yang masih berlaku, selain itu None."""
    if not token:
        return None
    c = _conn()
    try:
        row = c.execute("SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id "
                        "WHERE s.token_hash = ? AND s.expires_at > ?",
                        (_hash_token(token), int(time.time()))).fetchone()
        return {"id": row[0], "username": row[1]} if row else None
    finally:
        c.close()


def logout(token):
    if not token:
        return
    c = _conn()
    try:
        with c:
            c.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))
    finally:
        c.close()


def save_attempt(user_id, entry):
    """entry: {target, t, tier, score, pairs, heard} (bentuk sama dengan satu entri riwayat localStorage + target)."""
    score = entry.get("score")
    c = _conn()
    try:
        with c:
            c.execute("INSERT INTO history (user_id, target, t, tier, score, pairs, heard) VALUES (?, ?, ?, ?, ?, ?, ?)",
                      (user_id, entry["target"], int(entry.get("t") or time.time() * 1000), str(entry.get("tier") or ""),
                       None if score is None else float(score), json.dumps(entry.get("pairs") or []),
                       str(entry.get("heard") or "")))
    finally:
        c.close()


def get_history(user_id):
    """{target: [entri, ...]} urut waktu, maksimal 20 entri terakhir per kalimat (sama dengan localStorage)."""
    c = _conn()
    try:
        rows = c.execute("SELECT target, t, tier, score, pairs, heard FROM history WHERE user_id = ? ORDER BY t, id",
                         (user_id,)).fetchall()
    finally:
        c.close()
    out = {}
    for target, t, tier, score, pairs, heard in rows:
        try:
            pairs = json.loads(pairs) if pairs else []
        except ValueError:
            pairs = []
        out.setdefault(target, []).append({"t": t, "tier": tier, "score": score, "pairs": pairs, "heard": heard})
    return {k: v[-MAX_PER_TARGET:] for k, v in out.items()}


def reset_history(user_id):
    c = _conn()
    try:
        with c:
            c.execute("DELETE FROM history WHERE user_id = ?", (user_id,))
    finally:
        c.close()
