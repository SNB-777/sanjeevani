"""Small JSON-only inference path. No training dependencies."""

import json
import math
from collections import Counter
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path

from .reports import Report
from .scenario import metres

MODEL = Path(__file__).with_name("duplicate-v1.json")
FEATURES = ("metres", "minutes", "count_gap", "relative_gap", "text", "landmark",
            "landmark_missing", "text_missing", "access_conflict", "access_unknown")


def normalize(text: str) -> str:
    return " ".join(text.lower().split())


def vector(text: str, idf: dict) -> dict:
    text = normalize(text)
    counts = Counter(text[i:i+n] for n in (3, 4) for i in range(len(text)-n+1))
    weights = {k: v * idf[k] for k, v in counts.items() if k in idf}
    norm = math.sqrt(math.fsum(x*x for x in weights.values()))
    return {k: x/norm for k, x in weights.items()}


def cosine(a: dict, b: dict) -> float:
    return math.fsum(v * b.get(k, 0) for k, v in a.items())


def features(a: Report, b: Report, similarity: float) -> list[float]:
    gap = abs(a.size - b.size)
    x, y = sorted((normalize(a.landmark), normalize(b.landmark)))
    unknown = a.needs_access is None or b.needs_access is None
    return [metres(a, b), abs((a.time-b.time).total_seconds()) / 60, gap, gap/max(a.size, b.size),
            similarity, SequenceMatcher(None, x, y).ratio() if x else 0, int(not x),
            int(not normalize(a.description) or not normalize(b.description)),
            int(not unknown and a.needs_access != b.needs_access), int(unknown)]


def probability(values: list[float], model: dict) -> float:
    logit = model["bias"] + math.fsum(v*w for v, w in zip(values, model["weights"], strict=True))
    return 1 / (1 + math.exp(-max(-700, min(700, logit))))


@lru_cache(maxsize=1)
def load_model() -> dict | None:
    try:
        if MODEL.stat().st_size > 1_000_000:
            return None
        obj = json.loads(MODEL.read_text(encoding="utf-8"))
        if (obj["version"] != "duplicate-v1" or obj["features"] != list(FEATURES)
                or not isinstance(obj["weights"], list) or len(obj["weights"]) != len(FEATURES)
                or not isinstance(obj["idf"], dict) or not obj["idf"]
                or not all(type(x) in (float, int) and math.isfinite(x) and abs(x) < 1000
                           for x in [*obj["weights"], obj["bias"], obj["threshold"], *obj["idf"].values()])
                or not 0 <= obj["threshold"] <= 1 or min(obj["idf"].values()) < 1):
            return None
        return obj
    except (OSError, ValueError, KeyError, TypeError, RecursionError, OverflowError):
        return None


def rank(report: Report, reports: list[Report]) -> dict:
    model = load_model()
    idf = model["idf"] if model else {}
    first = vector(report.description, idf)
    rows = []
    for other in reports:
        if other.id == report.id:
            continue
        values = features(report, other, cosine(first, vector(other.description, idf)))
        evidence = dict(zip(FEATURES, values))
        if model:
            score = probability(values, model)
            flag = score >= model["threshold"]
        else:
            score = None
            flag = values[0] <= 150 and values[1] <= 20 and values[2] <= 2
            evidence["text"] = None
        rows.append({"id": other.id, "score": score, "flag": flag, "evidence": evidence})
    rows.sort(key=lambda row: (not row["flag"], -(row["score"] or 0), row["evidence"]["metres"]))
    return {"method": model["version"] if model else "rule",
            "threshold": model["threshold"] if model else None, "matches": rows}
