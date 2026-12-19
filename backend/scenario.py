"""Validated, immutable inputs. Group order is arrival order."""

import math
import re
from dataclasses import dataclass, fields
from typing import Any


@dataclass(frozen=True)
class Location:
    id: str
    synthetic: bool
    lat: float
    lon: float


@dataclass(frozen=True)
class Group(Location):
    size: int
    needs_access: bool
    label: str = ""


@dataclass(frozen=True)
class Shelter(Location):
    capacity: int
    occupied: int
    reserved: int
    buffer: int
    open: bool
    accessible: bool
    name: str = ""

    @property
    def available(self) -> int:
        return max(0, self.capacity - self.occupied - self.reserved - self.buffer) if self.open else 0

    def accepts(self, group: Group) -> bool:
        return self.open and (self.accessible or not group.needs_access) and self.available >= group.size


@dataclass(frozen=True)
class Scenario:
    groups: tuple[Group, ...]
    shelters: tuple[Shelter, ...]
    confirmed: tuple[tuple[str, str], ...] = ()
    arrived: tuple[tuple[str, str], ...] = ()
    departed: tuple[str, ...] = ()

    @property
    def fixed(self) -> tuple[tuple[str, str], ...]:
        """Incoming and on-site groups each occupy one slot in the solver."""
        return self.confirmed + self.arrived


def check_confirmations(case: Scenario) -> None:
    groups = {g.id: g for g in case.groups}
    shelters = {s.id: s for s in case.shelters}
    seen = set()
    used = {s.id: 0 for s in case.shelters}
    for gid, sid in case.fixed:
        if gid not in groups or sid not in shelters or gid in seen:
            raise ValueError("Review missing or duplicate confirmed group or shelter")
        seen.add(gid)
        g, s = groups[gid], shelters[sid]
        used[sid] += g.size
        if not s.accepts(g) or used[sid] > s.available:
            raise ValueError(f"Review confirmed placements at {sid}. Check access and capacity "
                             "or explicitly release confirmations before editing.")


def parse_scenario(data: Any) -> Scenario:
    if not isinstance(data, dict) or set(data) - {"confirmed", "arrived", "departed"} != {"groups", "shelters"}:
        raise ValueError("Expected groups and shelters")
    seen = set()
    for key, cls, limit in [("groups", Group, 64), ("shelters", Shelter, 32)]:
        rows = data[key]
        if not isinstance(rows, list) or len(rows) > limit:
            raise ValueError(f"Expected at most {limit} {key}")
        expected = {field.name for field in fields(cls)}
        description = "name" if cls is Shelter else "label"
        for row in rows:
            if not isinstance(row, dict) or row.keys() | {description} != expected:
                raise ValueError(f"Invalid fields in {key}")
            name = row["id"]
            if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,24}", name) or name in seen:
                raise ValueError("Invalid or duplicate ID")
            seen.add(name)
            if row["synthetic"] is not True:
                raise ValueError("Only synthetic records are accepted")
            for field, bound in [("lat", 90), ("lon", 180)]:
                number = row[field]
                if type(number) not in (int, float) or not -bound <= number <= bound:
                    raise ValueError(f"Invalid {field}")
            for field, kind in cls.__annotations__.items():
                if kind is str:
                    text = row.get(field, "")
                    if not isinstance(text, str) or len(text) > 60 or not all(c.isprintable() for c in text):
                        raise ValueError(f"Invalid {field}")
                    if field == "name" and field in row and not text.strip():
                        raise ValueError("Provide a shelter name")
                    continue
                value = row[field]
                minimum = 1 if field == "size" else 0
                if type(value) is not kind or (kind is int and not minimum <= value <= 10000):
                    raise ValueError(f"Invalid {field}")

    def placements(key):
        rows = data.get(key, [])
        if not isinstance(rows, list) or not all(
            isinstance(pair, list) and len(pair) == 2 and all(isinstance(v, str) for v in pair)
            for pair in rows
        ):
            raise ValueError("Invalid confirmations or arrivals")
        return tuple((gid, sid) for gid, sid in rows)

    departed = data.get("departed", [])
    if (not isinstance(departed, list) or len(departed) > 256 or
            any(not isinstance(g, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,24}", g) for g in departed)
            or len(set(departed)) != len(departed) or seen.intersection(departed)):
        raise ValueError("Departed IDs must stay unique and outside active demand")
    scenario = Scenario(
        tuple(Group(**g) for g in data["groups"]),
        tuple(Shelter(**{"name": "Shelter " + s["id"], **s}) for s in data["shelters"]),
        placements("confirmed"), placements("arrived"), tuple(departed),
    )
    for shelter in scenario.shelters:
        if shelter.occupied + shelter.reserved + shelter.buffer > shelter.capacity:
            raise ValueError(f"Review inconsistent capacity counts for {shelter.id}")
    check_confirmations(scenario)
    return scenario


def metres(a: Location, b: Location) -> int:
    lat1, lat2 = math.radians(a.lat), math.radians(b.lat)
    dlon = math.radians(b.lon - a.lon)
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return round(2 * 6_371_000 * math.asin(math.sqrt(min(1, h))))
