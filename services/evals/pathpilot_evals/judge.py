"""LLM-as-judge for plan quality. Uses Claude when ANTHROPIC_API_KEY is set, else a heuristic (reported as such)."""
from __future__ import annotations

import json
import os

import httpx

from . import scorers

RUBRIC = (
    "You grade a learning roadmap for a person pursuing a target role. Score 0-1 on: (a) it addresses the biggest skill gaps first, "
    "(b) it does not re-teach skills the person already has, (c) order is sensible (prerequisites before advanced topics), "
    "(d) each phase's project is concrete and achievable. Reply with JSON only: {\"score\": <0-1>, \"reason\": \"<one sentence>\"}."
)


def judge_plan(case: dict, roadmap: dict, gaps: list[str]) -> tuple[float, str]:
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        return scorers.plan_quality_heuristic(case["role"], case["expectedSkills"], roadmap), "heuristic"
    model = os.environ.get("EVAL_JUDGE_MODEL", "claude-sonnet-5-5")
    brief = {
        "role": case["role"],
        "has": case["expectedSkills"],
        "top_gaps": gaps[:5],
        "hoursPerWeek": roadmap["hoursPerWeek"],
        "weeks": [{"week": t["week"], "title": t["title"], "hours": t["estHours"]} for p in roadmap["phases"] for t in p["tasks"]],
        "projects": [p["project"]["title"] for p in roadmap["phases"]],
    }
    try:
        r = httpx.post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
            json={"model": model, "max_tokens": 300, "system": RUBRIC, "messages": [{"role": "user", "content": json.dumps(brief)}]},
            timeout=60,
        )
        r.raise_for_status()
        text = r.json()["content"][0]["text"]
        data = json.loads(text[text.index("{") : text.rindex("}") + 1])
        return max(0.0, min(1.0, float(data["score"]))), f"judge:{model}"
    except Exception as exc:  # judge outage must not fail the whole run
        return scorers.plan_quality_heuristic(case["role"], case["expectedSkills"], roadmap), f"heuristic (judge failed: {type(exc).__name__})"
