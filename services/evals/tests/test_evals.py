import json
import os

import httpx
import pytest

from pathpilot_evals import catalog, gate, generate, runner, scorers


def test_thirty_cases_cover_all_roles_and_levels():
    cases = json.loads(runner.CASES.read_text())
    assert len(cases) == 30
    assert {c["role"] for c in cases} == set(catalog.roles())
    assert {c["seniority"] for c in cases} == {"fresher", "mid", "senior"}
    assert len({c["id"] for c in cases}) == 30


def test_committed_cases_match_generator():
    assert json.loads(runner.CASES.read_text()) == generate.generate()


def test_cases_reference_real_skills_and_contain_pii_to_strip():
    for c in generate.generate():
        assert all(s in catalog.skills() for s in c["expectedSkills"])
        assert all(p in c["cv"] for p in c["pii"])


def test_parse_scorers():
    exp, got = {"a": 2, "b": 2}, {"a": 2, "c": 1}
    assert scorers.parse_recall(exp, got) == 0.5
    assert scorers.parse_precision(exp, got) == 0.5
    assert scorers.level_accuracy({"a": 3}, {"a": 1}) == 0.0
    assert scorers.level_accuracy({"a": 3}, {"a": 2}) == 1.0
    assert scorers.parse_recall({}, {}) == 1.0


def test_gap_ordering_and_truth():
    role = "ai-engineer"
    order = scorers.expected_gap_order(role, {})
    assert order[0] in ("llm-apis", "rag", "llm-evals")  # weight 3 x need 3 outranks the rest
    assert scorers.gap_ordering(role, {}, order[:3]) == 1.0
    assert scorers.gap_ordering(role, {}, ["git", "sql", "docker"]) < 1.0


def _rm(**over):
    base = {"status": "ready", "totalWeeks": 8, "hoursPerWeek": 10, "phases": [{"project": {"title": "p", "acceptance": ["x"]}, "tasks": [{"week": 1, "estHours": 5, "title": "Docker: intro", "why": "w", "resource": {"url": next(iter(catalog.resource_urls()))}}, {"week": 1, "estHours": 5, "title": "Git: intro", "why": "w", "resource": {"url": "https://invented.example/x"}}]}]}
    base.update(over)
    return base


def test_plan_scorers():
    rm = _rm()
    assert scorers.no_invented_links(rm) == 0.5
    assert scorers.hours_budget(rm) == 1.0
    over = _rm(hoursPerWeek=4)
    assert scorers.hours_budget(over) == 0.0
    assert scorers.schema_valid(rm) == 1.0
    assert scorers.schema_valid(_rm(phases=[])) == 0.0
    assert scorers.schema_valid({"status": "failed"}) == 0.0
    # Docker is required at level 2 for ai-engineer: having it at 3 and still being taught it is re-teaching.
    assert scorers.no_reteaching("ai-engineer", {"docker": 3}, rm) == 0.5
    assert scorers.no_reteaching("ai-engineer", {}, rm) == 1.0


def test_gate():
    good = {"overall": 0.9, "checks": {"a": 0.9}, "pii_leaks": 0, "errors": 0}
    assert gate.evaluate(good, {"checks": {"a": 0.92}}) == []
    assert any("below" in p for p in gate.evaluate({**good, "overall": 0.8}, None))
    assert any("dropped" in p for p in gate.evaluate(good, {"checks": {"a": 0.97}}))
    assert any("PII" in p for p in gate.evaluate({**good, "pii_leaks": 1}, None))
    assert any("errored" in p for p in gate.evaluate({**good, "errors": 2}, None))


def test_summarize_averages_and_counts_errors():
    r = [{"scores": {k: 1.0 for k in scorers.CHECKS}}, {"scores": {k: 0.0 for k in scorers.CHECKS}, "error": "x"}]
    s = runner.summarize(r)
    assert s["overall"] == 0.5 and s["errors"] == 1


API = os.environ.get("PATHPILOT_API", "http://localhost:4000/api/v1")


def _api_up() -> bool:
    try:
        return httpx.get(API + "/health", timeout=2).status_code == 200
    except Exception:
        return False


@pytest.mark.skipif(not _api_up(), reason="PathPilot API not running")
def test_live_smoke_three_cases():
    report = runner.run_all(API, limit=3)
    assert report["summary"]["errors"] == 0
    assert report["summary"]["pii_leaks"] == 0
