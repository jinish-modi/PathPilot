"""Pure scoring functions. Each returns a float in [0, 1]. No network, no model."""
from __future__ import annotations

from . import catalog

MAX_HOURS_OVER = 1.10


def parse_recall(expected: dict[str, int], got: dict[str, int]) -> float:
    return 1.0 if not expected else sum(1 for s in expected if s in got) / len(expected)


def parse_precision(expected: dict[str, int], got: dict[str, int]) -> float:
    return 1.0 if not got else sum(1 for s in got if s in expected) / len(got)


def level_accuracy(expected: dict[str, int], got: dict[str, int], tolerance: int = 1) -> float:
    common = [s for s in expected if s in got]
    return 1.0 if not common else sum(1 for s in common if abs(expected[s] - got[s]) <= tolerance) / len(common)


def expected_gap_order(role_slug: str, expected: dict[str, int]) -> list[str]:
    reqs = catalog.roles()[role_slug]["requirements"]
    scored = [(r["weight"] * (r["need"] - expected.get(slug, 0)), slug) for slug, r in reqs.items() if r["need"] > expected.get(slug, 0)]
    return [slug for _, slug in sorted(scored, key=lambda t: (-t[0], t[1]))]


def gap_ordering(role_slug: str, expected: dict[str, int], api_gaps: list[str], k: int = 3) -> float:
    """Overlap of the top-k most important gaps between ground truth and the API."""
    truth = expected_gap_order(role_slug, expected)[:k]
    if not truth:
        return 1.0
    return len(set(truth) & set(api_gaps[:k])) / len(truth)


def no_invented_links(roadmap: dict) -> float:
    known = catalog.resource_urls()
    urls = [t["resource"]["url"] for p in roadmap["phases"] for t in p["tasks"] if t.get("resource")]
    return 1.0 if not urls else sum(1 for u in urls if u in known) / len(urls)


def hours_budget(roadmap: dict) -> float:
    per_week: dict[int, float] = {}
    for p in roadmap["phases"]:
        for t in p["tasks"]:
            per_week[t["week"]] = per_week.get(t["week"], 0) + t["estHours"]
    if not per_week:
        return 0.0
    cap = roadmap["hoursPerWeek"] * MAX_HOURS_OVER
    return sum(1 for h in per_week.values() if h <= cap + 1e-9) / len(per_week)


def no_reteaching(role_slug: str, expected: dict[str, int], roadmap: dict) -> float:
    """Tasks must not start with the name of a skill the CV already covers at the required level."""
    sk, reqs = catalog.skills(), catalog.roles()[role_slug]["requirements"]
    satisfied = {sk[s]["name"].lower() for s, r in reqs.items() if expected.get(s, 0) >= r["need"] and s in sk}
    titles = [t["title"].lower() for p in roadmap["phases"] for t in p["tasks"]]
    if not titles:
        return 0.0
    bad = sum(1 for t in titles if any(t.startswith(n + ":") for n in satisfied))
    return 1.0 - bad / len(titles)


def schema_valid(roadmap: dict) -> float:
    try:
        assert roadmap["status"] == "ready" and roadmap["phases"]
        weeks = roadmap["totalWeeks"]
        assert 8 <= weeks <= 16 + 8
        for p in roadmap["phases"]:
            assert p["project"]["title"] and p["tasks"]
            for t in p["tasks"]:
                assert 1 <= t["week"] <= weeks and t["estHours"] > 0 and t["title"] and t["why"]
        return 1.0
    except (AssertionError, KeyError, TypeError):
        return 0.0


def plan_quality_heuristic(role_slug: str, expected: dict[str, int], roadmap: dict) -> float:
    """Fallback for the LLM judge: top gaps covered, a project per phase, weeks progress forward."""
    top = expected_gap_order(role_slug, expected)[:3]
    names = [catalog.skills()[s]["name"].lower() for s in top]
    titles = " ".join(t["title"].lower() for p in roadmap["phases"] for t in p["tasks"])
    coverage = 1.0 if not names else sum(1 for n in names if n in titles) / len(names)
    projects = sum(1 for p in roadmap["phases"] if p["project"]["acceptance"]) / max(1, len(roadmap["phases"]))
    weeks = [t["week"] for p in roadmap["phases"] for t in p["tasks"]]
    ordered = 1.0 if weeks == sorted(weeks) else 0.0
    return round(0.5 * coverage + 0.3 * projects + 0.2 * ordered, 4)


CHECKS = ["parse_recall", "parse_precision", "level_accuracy", "gap_ordering", "no_invented_links", "hours_budget", "no_reteaching", "schema_valid", "plan_quality"]
