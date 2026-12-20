"""Offline measurements. Run as a module from the repository root."""
import math
import random
import statistics
import tempfile
import time
import tracemalloc
from dataclasses import asdict
from pathlib import Path

from backend.allocation import greedy, optimize, validate
from backend.api import DEMO, snapshot
from backend.scenario import Group, Scenario, Shelter
from backend.shared import initial
from backend.session_store import SQLite, attributes, encode


def city(n, m):
    randomizer = random.Random(42)
    def point():
        return round(randomizer.uniform(28.52, 28.76), 5), round(randomizer.uniform(77.08, 77.33), 5)
    return Scenario(
        tuple(Group(f"G{i}", True, *point(), 2+i%5, i%7 == 0, f"Group {i}") for i in range(n)),
        tuple(Shelter(f"S{i}", True, *point(), 19, 2, 1, 1, True, i%3 != 0, f"Shelter {i}") for i in range(m)))


def timed(fn):
    start = time.perf_counter()
    value = fn()
    return value, round(1000*(time.perf_counter()-start), 3)


def measure(case, db):
    base, g = timed(lambda: greedy(case))
    result, solve = timed(lambda: optimize(case, seconds_per_stage=1))
    timeout = optimize(case, seconds_per_stage=0)
    for trial in result, timeout:
        assert validate(case, trial.plan.assignments, "Checked").score >= base.score
    item, _ = initial(case, [])
    item["state"]["result"] = dict(asdict(result), baseline=asdict(base))
    attrs = attributes(item)
    size = sum(len(k) + len(v.get("S", "").encode()) for k,v in attrs.items()) + 16
    reads, writes = [], []
    assert db.put(item, None, 0)
    for rev in range(20):
        current, ms = timed(lambda: db.load(item["sessionId"]))
        reads.append(ms)
        current["revision"] += 1
        ok, ms = timed(lambda: db.put(current, rev, 0))
        assert ok
        writes.append(ms)
    tracemalloc.start()
    snapshot(case)
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    print(len(case.groups), len(case.shelters), sum(g.size for g in case.groups),
          len(encode(asdict(case)).encode()), len(encode(snapshot(case)).encode()), size,
          math.ceil(size/4096), math.ceil(size/1024), base.accommodated, g,
          result.plan.accommodated, solve, result.coverage_status, result.distance_status,
          timeout.coverage_status, timeout.distance_status,
          statistics.median(reads), statistics.median(writes), peak)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir=".venv") as folder:
        for scenario in DEMO, city(40, 12), city(100, 25):
            measure(scenario, SQLite(Path(folder)/"benchmark.db"))
