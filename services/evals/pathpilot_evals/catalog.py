"""Loads the same YAML catalogue the API seeds from (data/)."""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import yaml

DATA_DIR = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parents[3] / "data"))


@lru_cache(maxsize=1)
def skills() -> dict[str, dict]:
    doc = yaml.safe_load((DATA_DIR / "skills.yaml").read_text())
    return {s["slug"]: s for s in doc["skills"]}


@lru_cache(maxsize=1)
def roles() -> dict[str, dict]:
    out = {}
    for p in sorted((DATA_DIR / "roles").glob("*.yaml")):
        r = yaml.safe_load(p.read_text())
        r["requirements"] = {s["skill"]: {"need": s["level"], "weight": s["weight"]} for s in r["skills"]}
        out[r["slug"]] = r
    return out


@lru_cache(maxsize=1)
def resource_urls() -> set[str]:
    urls: set[str] = set()
    for p in sorted((DATA_DIR / "resources").glob("*.yaml")):
        for r in yaml.safe_load(p.read_text())["resources"]:
            urls.add(r["url"])
    return urls
