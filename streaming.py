import gc
import json
from collections import deque
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from vosk import KaldiRecognizer

import penilai as P
from mfcc import features_from_array
from dtw_knn import dtw_distance
from scorer import STEP

try:                                       
    from numba import njit

    @njit(cache=True, nogil=True)
    def _dtw_ea(a, b, bound):
        n, m = a.shape[0], b.shape[0]
        lim = bound * (n + m)              
        prev = np.full(m + 1, np.inf)
        prev[0] = 0.0
        for i in range(1, n + 1):
            cur = np.full(m + 1, np.inf)
            rmin = np.inf
            for j in range(1, m + 1):
                c = 0.0
                for d in range(a.shape[1]):
                    t = a[i - 1, d] - b[j - 1, d]
                    c += t * t
                c = np.sqrt(c)
                best = prev[j]
                if prev[j - 1] < best:
                    best = prev[j - 1]
                if cur[j - 1] < best:
                    best = cur[j - 1]
                cur[j] = c + best
                if cur[j] < rmin:
                    rmin = cur[j]
            if rmin > lim:
                return np.inf
            prev = cur
        return prev[m] / (n + m)
    HAVE_EA = True
except ImportError:
    HAVE_EA = False

_POOL = ThreadPoolExecutor(max_workers=4)  


def _class_min(feat, feats):
    if not HAVE_EA:
        return min(dtw_distance(feat, t) for t in feats)
    best = np.inf
    for t in feats:                       
        d = _dtw_ea(feat, np.ascontiguousarray(t, dtype=np.float64), best)
        if d < best:
            best = d
    return best


def class_distances(feat, templates):
    feat = np.ascontiguousarray(feat, dtype=np.float64)
    labs = list(templates)
    futs = [_POOL.submit(_class_min, feat, templates[l]) for l in labs]
    return {l: f.result() for l, f in zip(labs, futs)}


def _feat_and_cls(audio, templates):
    feat = features_from_array(audio)[::STEP]          # MFCC manual
    return class_distances(feat, templates)

TARGET_PEAK = 0.7                
CALIB_N = 5                     
GAIN_MIN, GAIN_MAX = 0.5, 80.0
DEFAULT_GAIN = 14.5              
RATIO_LO, RATIO_HI = 0.4, 2.5    
MIN_PEAK = 0.003                  
FORCE_STREAM = True               
LAZY_DTW = False               


class Calibrator:
    def __init__(self):
        self.peaks = deque(maxlen=CALIB_N)

    @property
    def median(self):
        return float(np.median(self.peaks)) if self.peaks else None

    def gain(self):
        m = self.median
        return None if m is None else float(np.clip(TARGET_PEAK / m, GAIN_MIN, GAIN_MAX))

    def update(self, peak):
        if peak > MIN_PEAK:
            self.peaks.append(peak)


class StreamSession:
    def __init__(self, model, templates):
        self.model, self.templates = model, templates
        self.calib = Calibrator()
        self.rg = KaldiRecognizer(model, P.SR, P.GRAMMAR)
        self.rf = KaldiRecognizer(model, P.SR)
        self.begin()

    def begin(self):
        self.rg.Reset()
        self.rf.Reset()
        g = self.calib.gain()
        self.calibrated = g is not None
        self.gain = g if g is not None else DEFAULT_GAIN
        self.chunks, self.seg_g, self.seg_f = [], [], []
        self.peak_i16 = 0
        self.n_samples = 0

    def cancel(self):
        self.begin()

    def feed(self, data):
        x = np.frombuffer(data, dtype=np.int16)
        if len(x) == 0:
            return " ".join(self.seg_f)
        self.chunks.append(x)
        self.n_samples += len(x)
        self.peak_i16 = max(self.peak_i16, int(np.abs(x.astype(np.int32)).max()))
        y = np.clip(x.astype(np.float32) * self.gain, -32768, 32767).astype(np.int16).tobytes()
        if self.rg.AcceptWaveform(y):
            t = json.loads(self.rg.Result()).get("text", "")
            if t:
                self.seg_g.append(t)
        if self.rf.AcceptWaveform(y):
            t = json.loads(self.rf.Result()).get("text", "")
            if t:
                self.seg_f.append(t)
            return " ".join(self.seg_f)
        partial = json.loads(self.rf.PartialResult()).get("partial", "")
        return (" ".join(self.seg_f) + " " + partial).strip()

    def finish(self):
        audio = np.concatenate(self.chunks).astype(np.float64) / 32768.0 if self.chunks else np.zeros(0)
        if len(audio) == 0:                                # tidak ada audio sama sekali
            return dict(label=P.OTHER, dist=float("nan"), free="", grammar="", gap=float("nan"), mode="kosong")
        peak = self.peak_i16 / 32768.0
        med = self.calib.median
        stream_ok = FORCE_STREAM or (self.calibrated and med is not None and RATIO_LO <= peak / med <= RATIO_HI)
        self.calib.update(peak)
        if not stream_ok:                             
            a = P.analyze(self.model, audio, self.templates)
            a["mode"] = "offline"
            return a
        gc.disable()                               
        try:
            return self._finish_stream(audio)
        finally:
            gc.enable()

    def _finish_stream(self, audio):
        fut = _POOL.submit(_feat_and_cls, audio, self.templates)
        tg = json.loads(self.rg.FinalResult()).get("text", "")
        tf = json.loads(self.rf.FinalResult()).get("text", "")
        gap = P.speech_noise_gap(audio)
        hyp_g = " ".join(t for t in self.seg_g + [tg] if t)
        hyp_f = " ".join(t for t in self.seg_f + [tf] if t)
        exact = hyp_g.replace("[unk]", " ").split() and " ".join(hyp_g.replace("[unk]", " ").split()) in \
            [p.lower().replace("?", "") for p in P.PHRASES]
        if LAZY_DTW and exact:
            label = next(p for p in P.PHRASES if p.lower().replace("?", "") == " ".join(hyp_g.split()))
            dist = float("nan")
        else:
            label, dist = P.fused_label(hyp_g, None, self.templates, cls=fut.result())
        return dict(label=label, dist=dist, free=hyp_f, grammar=hyp_g, gap=gap, mode="stream")


def warmup(model, templates):
    rng = np.random.default_rng(0)
    x = (rng.standard_normal(int(1.5 * P.SR)) * 0.02).astype(np.float64)
    try:
        P.analyze(model, x, templates)
        ss = StreamSession(model, templates)
        pcm = (x * 32768).astype(np.int16).tobytes()
        for i in range(0, len(pcm), 8000):
            ss.feed(pcm[i:i + 8000])
        ss.calib.update(0.05)
        ss.begin()
        ss.feed(pcm)
        ss.finish()
    except Exception:
        pass
    gc.collect()
    gc.freeze()                                       