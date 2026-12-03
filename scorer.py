import pickle
import numpy as np
from dtw_knn import dtw_distance

OTHER = "__OTHER__"
STEP = 2  


def load_scorer(path):
    with open(path, "rb") as f:
        return pickle.load(f)


def classify(feat, templates):
    best_lab, best_d = None, float("inf")
    for lab, feats in templates.items():
        for t in feats:
            d = dtw_distance(feat, t)
            if d < best_d:
                best_lab, best_d = lab, d
    return best_lab, best_d
