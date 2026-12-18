"""Deterministic synthetic queues. Truth and language stay outside the report."""

from dataclasses import dataclass
from itertools import combinations
from random import Random

from backend.reports import Report

SEED = 41206
SITES = [
    ("Clock arcade", "clock market", "ghadi bazaar"),
    ("East shelter gate", "east gate", "purab gate"),
    ("Green square", "green chowk", "hara chowk"),
    ("Canal stop", "canal bus stand", "nahar stop"),
    ("Depot lane", "depot road", "depot gali"),
    ("Library crossing", "library turn", "library mod"),
]
CUES = [
    ("blue bags", "neele bag", "नीले बैग"),
    ("red blankets", "laal kambal", "लाल कंबल"),
    ("a cart", "ek thela", "एक ठेला"),
    ("grey coats", "grey jacket", "सलेटी कोट"),
    ("a yellow tarp", "peeli sheet", "पीली चादर"),
]
TEXT = [
    ["Group outside in cold, {}", "People waiting by the road with {}", "Need a warm place, {}",
     "Saw a group with {}", "Looking for shelter tonight. {}"],
    ["Thand mein log hain, {}", "Road ke paas group hai, {}", "Raat ko shelter chahiye, {}",
     "Kuch log wait kar rahe, {}", "Thand hai, help chahiye. {}"],
    ["सड़क पर लोग हैं, {}", "ठंड में इंतज़ार कर रहे हैं, {}", "रात के लिए जगह चाहिए, {}"],
]
CHALLENGE = ["Anyone able to find beds for this crowd? {}", "Inke liye jagah milegi kya? {}",
             "इनके लिए कोई जगह मिलेगी? {}"]


@dataclass(frozen=True)
class Incident:
    key: int
    lat: float
    lon: float
    minute: int
    size: int
    access: bool
    site: int
    cue: int


@dataclass(frozen=True)
class Observation:
    truth: int
    language: str
    report: Report


def queues(seed=SEED):
    rng = Random(seed)
    batches = []
    for i in range(270):
        lat, lon = rng.uniform(28.60, 28.69), rng.uniform(77.17, 77.26)
        start, site = rng.randrange(18*60, 21*60), rng.randrange(len(SITES))
        batch = []
        for j in range(5):
            batch.append(Incident(i*5+j, rng.gauss(lat, .0009), rng.gauss(lon, .001),
                                  start+rng.randrange(100), rng.randint(2, 7), rng.random() < .25,
                                  site if rng.random() < .8 else rng.randrange(len(SITES)),
                                  rng.randrange(len(CUES))))
        batches.append(batch)
    rng.shuffle(batches)
    return {"train": batches[:160], "validation": batches[160:200],
            "test": batches[200:240], "challenge": batches[240:]}


def typo(text, rng):
    if text and rng.random() < .23:
        i = rng.randrange(len(text))
        return text[:i] + text[i+1:]
    return text


def observe(batch, challenge=False):
    rng = Random(SEED + 1000 + batch[0].key)
    records = []
    for incident in batch:
        for _ in range(rng.randint(2, 3)):
            lang = rng.choices(range(3), [.45, .40, .15])[0]
            cue = incident.cue if rng.random() < .83 else rng.randrange(len(CUES))
            detail = CUES[cue][lang] if rng.random() < .7 else ""
            phrase = CHALLENGE[lang] if challenge else rng.choice(TEXT[lang])
            text = typo(phrase.format(detail).strip(), rng) if rng.random() < .92 else ""
            site = incident.site if rng.random() < .92 else rng.randrange(len(SITES))
            landmark = typo(rng.choice(SITES[site]), rng) if rng.random() < .76 else ""
            access = incident.access if rng.random() < .9 else not incident.access
            jitter = .0012 if rng.random() < .12 else .00043
            minute = min(1439, incident.minute + int(rng.expovariate(1/15)))
            report = Report(f"R{len(records)+1}", True, rng.gauss(incident.lat, jitter),
                            rng.gauss(incident.lon, jitter), f"2026-12-18T{minute//60:02d}:{minute%60:02d}",
                            max(1, incident.size + rng.choice([0, 0, 0, 0, -1, 1, 0, 2])),
                            text, landmark, access if rng.random() < .58 else None)
            records.append(Observation(incident.key, ("English", "Hinglish", "Hindi")[lang], report))
    rng.shuffle(records)
    return records


def dataset(batches, challenge=False):
    rows, pairs = [], []
    for batch in batches:
        start = len(rows)
        rows.extend(observe(batch, challenge))
        pairs.extend(combinations(range(start, len(rows)), 2))
    return rows, pairs
