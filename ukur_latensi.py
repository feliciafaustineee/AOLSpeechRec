import argparse, collections, csv, os, pickle, time
import numpy as np
from vosk import Model, SetLogLevel

ap = argparse.ArgumentParser()
ap.add_argument("--loso", action="store_true")
ap.add_argument("--log", action="store_true")
ap.add_argument("--model", default="model")
ap.add_argument("--root", default="dataset")
args = ap.parse_args()


def ringkas(v, nama):
    v = np.array(v)
    print(f"  {nama:<26} n={len(v):<4} median {np.median(v):6.1f} ms   p90 {np.percentile(v, 90):6.1f}   maks {v.max():6.1f}")


if args.log:
    rows = list(csv.DictReader(open("results/latency_log.csv", encoding="utf-8")))
    print(f"{len(rows)} percobaan dari app")
    for mode in ("stream", "offline"):
        v = [float(r["ms"]) for r in rows if r["mode"] == mode]
        if v:
            ringkas(v, f"mode {mode}")
    for k, nama in (("mikrofon", "  - menutup mikrofon"), ("antrean", "  - sisa antrean audio"), ("proses", "  - proses (finish+judge)")):
        v = [float(r[k]) for r in rows if r.get(k) not in (None, "")]
    if v:
        ringkas(v, nama)
    raise SystemExit

import streaming as S
import penilai as P
from mfcc import features, read_wav
from dtw_knn import dtw_distance, wer
from scorer import OTHER, STEP

SetLogLevel(-1)
model = Model(args.model)
BLOCK = 4000
meta = [r for r in csv.DictReader(open(f"{args.root}/metadata.csv", encoding="utf-8")) if r["status"] == "ok"]
lab = lambda r: OTHER if r["condition"] == "other" else r["label"]
speakers = sorted({r["speaker"] for r in meta})

if args.loso:
    F = {r["file"]: features(f"{args.root}/wav/{r['file']}")[::STEP] for r in meta}

    def pick(files, k=20):
        if len(files) <= k:
            return list(files)
        d = {(a, b): dtw_distance(F[a], F[b]) for a in files for b in files if a < b}
        dd = lambda a, b: d[(a, b) if a < b else (b, a)]
        tot = {a: sum(dd(a, b) for b in files if b != a) for a in files}
        ch = [min(files, key=lambda a: tot[a])]
        while len(ch) < k:
            ch.append(max([f for f in files if f not in ch], key=lambda f: min(dd(f, c) for c in ch)))
        return ch

    TEMPL = {}
    for held in speakers:
        g = collections.defaultdict(list)
        for r in meta:
            if r["speaker"] != held:
                g[lab(r)].append(r["file"])
        TEMPL[held] = {l: [F[f] for f in (fs if l == OTHER else pick(fs))] for l, fs in g.items()}
else:
    pk = pickle.load(open("models/scorer_clean+noise.pkl", "rb"))["templates"]
    TEMPL = {s: pk for s in speakers}

w = S.StreamSession(model, TEMPL[speakers[0]])
x = (read_wav(f"{args.root}/wav/{meta[0]['file']}") * 32768).astype(np.int16).tobytes()
for _ in range(3):
    w.begin()
    for i in range(0, len(x), BLOCK * 2):
        w.feed(x[i:i + BLOCK * 2])
    w.finish()
w.begin()

lat = collections.defaultdict(list)
feed_ms = []
res = []
for sp in speakers:
    for cond in ("clean", "noise", "other"):
        seq = sorted([r for r in meta if r["speaker"] == sp and r["condition"] == cond], key=lambda r: r["file"])
        ss = S.StreamSession(model, TEMPL[sp])     
        for r in seq:
            pcm = (read_wav(f"{args.root}/wav/{r['file']}") * 32768).astype(np.int16).tobytes()
            ss.begin()
            for i in range(0, len(pcm), BLOCK * 2):
                t0 = time.perf_counter()
                ss.feed(pcm[i:i + BLOCK * 2])
                feed_ms.append((time.perf_counter() - t0) * 1000)
            t0 = time.perf_counter()
            a = ss.finish()
            tier, score, pairs = P.judge(r["label"] if cond != "other" else "Sold out", a["free"], a["label"], a["gap"])
            ms = (time.perf_counter() - t0) * 1000
            lat[a["mode"]].append(ms)
            res.append((r, cond, a, tier))

print(f"\nLATENSI SETELAH CHUNK TERAKHIR ({len(res)} ucapan, {len(speakers)} sesi per kondisi)")
for m in ("stream", "offline"):
    if lat[m]:
        ringkas(lat[m], f"mode {m}")
ringkas(feed_ms, "per blok 250 ms (live)")

if args.loso:
    print("\nAKURASI (template speaker lain)")
    for c in ("clean", "noise"):
        it = [x for x in res if x[1] == c]
        E = N = 0
        for r, _, a, _ in it:
            k = len(r["label"].split()); N += k
            E += k if a["label"] == OTHER else round(wer(r["label"], a["label"]) * k)
        t = collections.Counter(x[3] for x in it)
        print(f"  {c:<6} WER fusi {E / N:6.1%} | bagus {t['bagus'] / len(it):5.1%} hampir {t['hampir'] / len(it):5.1%} "
              f"ulang {t['ulang'] / len(it):5.1%} berisik {t['berisik'] / len(it):5.1%}")
    it = [x for x in res if x[1] == "other"]
    print(f"  other ditolak: {sum(x[2]['label'] == OTHER for x in it)}/{len(it)}")
