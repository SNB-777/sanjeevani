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


@dataclass(frozen=True)
class Shelter(Location):
    capacity: int
    occupied: int
    reserved: int
    buffer: int
    open: bool
    accessible: bool

    @property
    def available(self) -> int:
        return self.capacity - self.occupied - self.reserved - self.buffer

    def accepts(self, group: Group) -> bool:
        return self.open and (self.accessible or not group.needs_access) and self.available >= group.size


@dataclass(frozen=True)
class Scenario:
    groups: tuple[Group, ...]
    shelters: tuple[Shelter, ...]


def parse_scenario(data: Any) -> Scenario:
    if not isinstance(data, dict) or set(data) != {"groups", "shelters"}:
        raise ValueError("Expected groups and shelters")
    seen = set()
    for key, cls, limit in [("groups", Group, 64), ("shelters", Shelter, 32)]:
        rows = data[key]
        if not isinstance(rows, list) or len(rows) > limit:
            raise ValueError(f"Expected at most {limit} {key}")
        expected = {field.name for field in fields(cls)}
        for row in rows:
            if not isinstance(row, dict) or row.keys() != expected:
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
                value = row[field]
                minimum = 1 if field == "size" else 0
                if type(value) is not kind or (kind is int and not minimum <= value <= 10000):
                    raise ValueError(f"Invalid {field}")
    scenario = Scenario(tuple(Group(**g) for g in data["groups"]),
                        tuple(Shelter(**s) for s in data["shelters"]))
    for shelter in scenario.shelters:
        if shelter.available < 0:
            raise ValueError(f"Review inconsistent capacity counts for {shelter.id}")
    return scenario


def metres(a: Location, b: Location) -> int:
    lat1, lat2 = math.radians(a.lat), math.radians(b.lat)
    dlon = math.radians(b.lon - a.lon)
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return round(2 * 6_371_000 * math.asin(math.sqrt(min(1, h))))
