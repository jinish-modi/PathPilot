"""Runs every case against a live PathPilot API and aggregates scores."""
from __future__ import annotations

import json
import time
from pathlib import Path

import httpx

from . import judge, scorers

CASES = Path(__file__).resolve().parents[1] / "cases" / "cases.json"


def load_cases() -> list[dict]:
    return json.loads(CASES.read_text())


class Api:
    def __init__(self, base: str, email: str):
        self.c = httpx.Client(base_url=base.rstrip("/"), headers={"x-dev-user": email}, timeout=60)

    def call(self, method: str, path: str, **kw):
        r = self.c.request(method, path, **kw)
        r.raise_for_status()
        return r.json()


def run_case(base: str, case: dict, run_id: str) -> dict:
    api = Api(base, f"eval-{run_id}-{case['id']}@example.com")  # one user per case: dodges per-user daily limits
    out: dict = {"id": case["id"], "role": case["role"], "seniority": case["seniority"], "scores": {}, "notes": []}
    try:
        profile = api.call("POST", "/profiles", json={"text": case["cv"]})
        got = {s["slug"]: s["level"] for s in profile["skills"]}
        exp = case["expectedSkills"]
        out["scores"].update(parse_recall=scorers.parse_recall(exp, got), parse_precision=scorers.parse_precision(exp, got), level_accuracy=scorers.level_accuracy(exp, got))
        gaps = api.call("GET", f"/profiles/{profile['id']}/gaps", params={"role": case["role"]})
        gap_slugs = [g["skillSlug"] for g in gaps["gaps"]]
        out["scores"]["gap_ordering"] = scorers.gap_ordering(case["role"], got, gap_slugs)  # vs the levels the API itself parsed
        rm = api.call("POST", "/roadmaps", json={"profileId": profile["id"], "roleSlug": case["role"], "hoursPerWeek": case["hoursPerWeek"]})
        deadline = time.time() + 180
        while True:
            view = api.call("GET", f"/roadmaps/{rm['id']}")
            if view["status"] != "queued" or time.time() > deadline:
                break
            time.sleep(1)
        if view["status"] != "ready":
            raise RuntimeError(f"roadmap {view['status']}: {view.get('error')}")
        out["scores"].update(
            no_invented_links=scorers.no_invented_links(view),
            hours_budget=scorers.hours_budget(view),
            no_reteaching=scorers.no_reteaching(case["role"], got, view),
            schema_valid=scorers.schema_valid(view),
        )
        q, how = judge.judge_plan({**case, "expectedSkills": got}, view, gap_slugs)
        out["scores"]["plan_quality"] = q
        out["judge"] = how
        out["pii_leak"] = any(p.lower() in json.dumps(profile).lower() for p in case["pii"])
        try:
            api.call("DELETE", "/me")
        except Exception:
            out["notes"].append("cleanup failed")
    except Exception as exc:
        out["error"] = f"{type(exc).__name__}: {exc}"
        out["scores"] = {k: 0.0 for k in scorers.CHECKS}
    return out


def summarize(results: list[dict]) -> dict:
    checks = {}
    for k in scorers.CHECKS:
        vals = [r["scores"].get(k, 0.0) for r in results]
        checks[k] = round(sum(vals) / len(vals), 4) if vals else 0.0
    overall = round(sum(checks.values()) / len(checks), 4)
    return {
        "overall": overall,
        "checks": checks,
        "cases": len(results),
        "errors": sum(1 for r in results if "error" in r),
        "pii_leaks": sum(1 for r in results if r.get("pii_leak")),
        "judge": sorted({r.get("judge", "n/a") for r in results}),
    }


def run_all(base: str, limit: int | None = None) -> dict:
    cases = load_cases()[:limit]
    run_id = str(int(time.time()))
    results = [run_case(base, c, run_id) for c in cases]
    return {"summary": summarize(results), "results": results}
