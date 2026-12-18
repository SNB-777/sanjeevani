import json
from dataclasses import replace

import numpy as np
import pytest

from backend import matching, report_api
from backend.allocation import optimize
from backend.api import DEMO
from backend.reports import ledger, parse_report, review
from backend.simulation import confirm
from training.generate import dataset, queues
from training.train import export, fit, matrix, portable_scores


CASE, RAW = report_api.demo(DEMO)
ROWS = ledger(CASE, RAW)
R1, R2, R3, R4 = ROWS
LINK = {"action": "link", "incident": "I1", "size": 4, "needs_access": False}


def test_generation_and_split():
    batches = queues()
    assert batches == queues()
    assert dataset(batches["train"][:2]) == dataset(queues()["train"][:2])
    seen = set()
    for name, split in batches.items():
        observations, pairs = dataset(split, name == "challenge")
        ids = {r.truth for r in observations}
        assert not seen.intersection(ids)
        seen.update(ids)
        assert all(observations[i].truth in ids and observations[j].truth in ids for i, j in pairs)
        assert not any(r.report.description in {s.description for s in ROWS} for r in observations)
    assert len(seen) == 1350


def test_training_isolation_and_export():
    batches = queues()
    train = dataset(batches["train"][:6])
    tfidf, pipeline, _ = fit(train)
    before = export(tfidf, pipeline, .4)
    validation = dataset(batches["validation"][:2])
    row = validation[0][0]
    validation[0][0] = replace(row, report=replace(row.report, description="zzzzzz"))
    x, _ = matrix(validation, tfidf)
    assert "zzz" not in tfidf.vocabulary_
    assert before == export(tfidf, pipeline, .4)
    np.testing.assert_allclose(portable_scores(validation, before),
                               pipeline.predict_proba(x)[:, 1], atol=1e-12, rtol=0)


def test_model_and_symmetry():
    model = matching.load_model()
    assert model and model["version"] == "duplicate-v1"
    result = matching.rank(R2, ROWS)
    assert len(result["matches"]) == 3
    first = result["matches"][0]
    assert first["id"] == "R1" and first["flag"]
    assert first["evidence"]["access_unknown"] == 1
    assert first["evidence"]["access_conflict"] == 0
    for a in ROWS:
        for b in ROWS:
            if a != b:
                left = matching.rank(a, [b])["matches"][0]
                right = matching.rank(b, [a])["matches"][0]
                assert left["score"] == right["score"]
                assert left["evidence"] == right["evidence"]
    masked = replace(R1, landmark="", description="", needs_access=None)
    evidence = matching.rank(masked, [R4])["matches"][0]["evidence"]
    assert evidence["landmark_missing"] == evidence["text_missing"] == evidence["access_unknown"] == 1
    assert evidence["landmark"] == evidence["text"] == 0
    conflicting = matching.rank(R1, [R4])["matches"][0]["evidence"]
    assert conflicting["count_gap"] == conflicting["access_conflict"] == 1
    renamed = replace(R2, id="unrelated", status="deferred")
    assert matching.rank(renamed, [R1])["matches"][0] == first


@pytest.mark.parametrize("field,value", [
    ("lat", float("nan")), ("lon", -181), ("id", ""), ("size", 0), ("size", True),
    ("needs_access", 0), ("timestamp", "2026-12-18T31:10"), ("description", "a"*161),
    ("landmark", "x"*49), ("description", "1234567890"), ("incident", "I1"),
    ("status", "invalid"), ("synthetic", False), ("landmark", None), ("score", 1),
])
def test_invalid_inputs(field, value):
    with pytest.raises(ValueError):
        parse_report({**RAW[1], field: value})


def test_reject_invalid_ledger():
    for rows in [RAW + [RAW[0]], RAW*4, [{**RAW[0], "incident": "missing"}],
                 [RAW[0], {**RAW[2], "incident": "I1"}]]:
        with pytest.raises(ValueError):
            ledger(CASE, rows)


def test_human_review_only_and_originals():
    assert sum(r.size for r in ROWS) == 16
    assert sum(g.size for g in CASE.groups) == 7
    case, rows = review(CASE, ROWS, "R2", {"action": "defer"})
    assert case == CASE and rows[1].status == "deferred"
    case, rows = review(case, rows, "R2", LINK)
    assert rows[1] == replace(R2, incident="I1", status="linked")
    assert case == CASE and optimize(case).plan.unassigned == 0
    with pytest.raises(ValueError):
        review(case, rows, "R2", LINK)
    case, rows = review(case, rows, "R4", {**LINK, "needs_access": True})
    assert rows[3].size == 5 and rows[0].needs_access is False
    assert case.groups[0].size == 4 and case.groups[0].needs_access
    assert ROWS == ledger(CASE, RAW)


def test_keep_separate_and_conflict():
    case, rows = review(CASE, ROWS, "R2", {**LINK, "action": "separate", "incident": "I3"})
    assert rows[1].status == "verified"
    assert sum(g.size for g in case.groups) == 11
    assert optimize(case).plan.unassigned == 3
    locked = confirm(CASE, optimize(CASE).plan)
    with pytest.raises(ValueError, match="Review confirmed"):
        review(locked, ROWS, "R4", {**LINK, "size": 6})


@pytest.mark.parametrize("decision", [
    {"action": "link", "incident": "I1"}, {**LINK, "action": "separate"},
    {**LINK, "incident": "unknown"}, {**LINK, "needs_access": None},
    {**LINK, "size": 0}, {**LINK, "action": "drop"}, {"action": "defer", "size": 5},
])
def test_explicit_resolution(decision):
    with pytest.raises(ValueError):
        review(CASE, ROWS, "R4", decision)


def test_missing_or_invalid_artifact(tmp_path, monkeypatch):
    path = tmp_path / "missing.json"
    monkeypatch.setattr(matching, "MODEL", path)
    try:
        for body in [None, "not JSON", json.dumps({"version": "duplicate-v1"})]:
            if body:
                path.write_text(body)
            matching.load_model.cache_clear()
            reply = matching.rank(R2, ROWS)
            assert reply["method"] == "rule" and reply["threshold"] is None
            assert all(item["score"] is None for item in reply["matches"])
    finally:
        matching.load_model.cache_clear()
