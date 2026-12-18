"""Run from repository root with python -m training.train."""

import json
from statistics import median
from time import perf_counter

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, confusion_matrix, precision_recall_curve, precision_recall_fscore_support
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from backend.matching import FEATURES, MODEL, cosine, features, load_model, normalize, probability, rank, vector
from .generate import dataset, queues


def matrix(data, tfidf, fit=False):
    rows, pairs = data
    texts = [normalize(r.report.description) for r in rows]
    sparse = tfidf.fit_transform(texts) if fit else tfidf.transform(texts)
    left, right = np.array(pairs).T
    similarities = np.asarray(sparse[left].multiply(sparse[right]).sum(axis=1)).ravel()
    x = np.array([features(rows[i].report, rows[j].report, sim)
                  for (i, j), sim in zip(pairs, similarities)])
    y = np.array([int(rows[i].truth == rows[j].truth) for i, j in pairs])
    return x, y


def fit(train):
    tfidf = TfidfVectorizer(analyzer="char", ngram_range=(3, 4), lowercase=False, min_df=2)
    x, y = matrix(train, tfidf, True)
    pipeline = make_pipeline(StandardScaler(), LogisticRegression(max_iter=500, random_state=0))
    pipeline.fit(x, y)
    return tfidf, pipeline, y


def export(tfidf, pipeline, threshold):
    scaler, classifier = pipeline.steps[0][1], pipeline.steps[1][1]
    w = classifier.coef_[0] / scaler.scale_
    return {"version": "duplicate-v1", "features": list(FEATURES), "weights": w.tolist(),
            "bias": float(classifier.intercept_[0] - w @ scaler.mean_), "threshold": float(threshold),
            "idf": dict(zip(tfidf.get_feature_names_out().tolist(), tfidf.idf_.tolist()))}


def threshold(y, score):
    p, r, values = precision_recall_curve(y, score)
    f = 2*p*r / np.maximum(1e-12, p+r)
    return float(values[np.argmax(f[:-1])])


def rule(x, d, t, gap):
    return (x[:, 0] <= d) & (x[:, 1] <= t) & (x[:, 2] <= gap)


def select(x, y, pipeline):
    def f1(params):
        pred = rule(x, *params)
        return 2 * (pred & (y == 1)).sum() / (pred.sum() + y.sum())

    grid = [(d, t, g) for d in (50, 75, 100, 125, 150, 200, 300)
            for t in (10, 20, 30, 45, 60, 90) for g in (0, 1, 2, 3)]
    return {"distance": threshold(y, -x[:, 0]), "rule": max(grid, key=f1),
            "text": threshold(y, x[:, 4]), "model": threshold(y, pipeline.predict_proba(x)[:, 1])}


def metrics(y, score, cutoff):
    pred = score >= cutoff
    p, r, f, _ = precision_recall_fscore_support(y, pred, average="binary", zero_division=0)
    return {"pairs": len(y), "positive": int(y.sum()), "precision": round(float(p), 4),
            "recall": round(float(r), 4), "f1": round(float(f), 4),
            "ap": round(float(average_precision_score(y, score)), 4),
            "tn_fp_fn_tp": confusion_matrix(y, pred, labels=[0, 1]).ravel().tolist()}


def portable_scores(data, model):
    rows, pairs = data
    vectors = [vector(r.report.description, model["idf"]) for r in rows]
    return np.array([probability(features(rows[i].report, rows[j].report,
                                          cosine(vectors[i], vectors[j])), model) for i, j in pairs])


def main():
    splits = queues()
    train = dataset(splits["train"])
    start = perf_counter()
    tfidf, pipeline, labels = fit(train)
    duration = perf_counter() - start
    validation = dataset(splits["validation"])
    vx, vy = matrix(validation, tfidf)
    cuts = select(vx, vy, pipeline)
    print("Training seconds", round(duration, 3), "validation thresholds", cuts)
    artifact = export(tfidf, pipeline, cuts["model"])
    MODEL.write_text(json.dumps(artifact, ensure_ascii=False, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    load_model.cache_clear()
    model = load_model()
    assert model
    print("Bytes", MODEL.stat().st_size, "ngrams", len(model["idf"]))

    def counts(name, data, y):
        print(name, "incidents/reports/pairs/positive", sum(map(len, splits[name])),
              len(data[0]), len(y), int(y.sum()))

    counts("train", train, labels)
    counts("validation", validation, vy)
    for split in ["test", "challenge"]:
        data = dataset(splits[split], split == "challenge")
        rows, pairs = data
        x, y = matrix(data, tfidf)
        counts(split, data, y)
        scores = pipeline.predict_proba(x)[:, 1]
        portable = portable_scores(data, model)
        np.testing.assert_allclose(portable, scores, rtol=0, atol=1e-12)
        print("Max probability error", np.max(np.abs(scores-portable)))
        for name, score in [("distance", -x[:, 0]), ("rule", rule(x, *cuts["rule"]).astype(int)),
                            ("text", x[:, 4]), ("model", scores)]:
            print(name, metrics(y, score, 1 if name == "rule" else cuts[name]))
        if split == "test":
            for lang in ["English", "Hinglish", "Hindi", "mixed"]:
                mask = np.array([bool(a.report.description and b.report.description) and
                                 (a.language != b.language if lang == "mixed" else a.language == b.language == lang)
                                 for i, j in pairs for a, b in [(rows[i], rows[j])]])
                print(lang, metrics(y[mask], scores[mask], cuts["model"]))
            for actual in [0, 1]:
                k = np.flatnonzero((y == actual) & ((scores >= cuts["model"]) != y))[0]
                i, j = pairs[k]
                print("First error, truth", actual, rows[i].report, rows[j].report, x[k], scores[k])
            candidates = [r.report for r in rows[:15]]
            timings = []
            rank(candidates[0], candidates)
            for _ in range(100):
                start = perf_counter()
                rank(candidates[0], candidates)
                timings.append((perf_counter()-start)*1000)
            print("Warm rank 14, ms median/p95", median(timings), np.percentile(timings, 95))


if __name__ == "__main__":
    main()
