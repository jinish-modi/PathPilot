"""Deterministic generator for the 30 synthetic CVs (5 per role: 2 fresher, 2 mid, 1 senior).

Each case carries the *expected* skills (what the CV genuinely evidences) so parsing can be scored
without a model. Run `python -m pathpilot_evals.generate` to rewrite cases/cases.json.
"""
from __future__ import annotations

import json
import random
from pathlib import Path

from . import catalog

LEVELS = [("fresher", 0.3, 1), ("fresher", 0.35, 1), ("mid", 0.6, 2), ("mid", 0.65, 2), ("senior", 0.85, 3)]
FIRST = ["Asha", "Ben", "Chen", "Dara", "Eli", "Farah", "Gus", "Hana", "Ivo", "Jun", "Kira", "Leo", "Mina", "Noor", "Omar"]
LAST = ["Patel", "Okafor", "Silva", "Novak", "Tanaka", "Haddad", "Reyes", "Larsen", "Mensah", "Kowalski"]
VERBS = ["Built", "Deployed", "Designed", "Implemented", "Automated", "Integrated", "Shipped", "Optimised"]
TITLES = {"fresher": "Graduate Software Engineer", "mid": "Software Engineer", "senior": "Senior Software Engineer"}
HOURS = {"fresher": 12, "mid": 8, "senior": 6}
OUT = Path(__file__).resolve().parents[1] / "cases" / "cases.json"


def _mention(rng: random.Random, slug: str, strong: bool) -> str:
    sk = catalog.skills()[slug]
    alias = rng.choice(sk["aliases"])
    verb = rng.choice(VERBS)
    if strong:
        return f"{verb} and led production {alias} work serving real users; owned {alias} for 3 years."
    return f"{verb} a project using {alias}."


def build_case(idx: int, role_slug: str, seniority: str, frac: float, exp_level: int, seed: int = 7) -> dict:
    rng = random.Random(f"{seed}-{role_slug}-{idx}")
    role = catalog.roles()[role_slug]
    role_skills = [s["skill"] for s in role["skills"]]
    k = max(2, round(len(role_skills) * frac))
    have = rng.sample(role_skills, k)
    others = [s for s in catalog.skills() if s not in role_skills]
    have += rng.sample(others, 1 if seniority == "fresher" else 2)
    expected = {slug: exp_level for slug in have}

    name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
    email = f"{name.lower().replace(' ', '.')}@example.com"
    lines = [name, f"{email} | +44 7700 9{rng.randint(10000, 99999)} | linkedin.com/in/{name.lower().replace(' ', '-')}", "", f"{TITLES[seniority]}", ""]
    lines.append("EXPERIENCE" if seniority != "fresher" else "PROJECTS AND INTERNSHIPS")
    for slug in have:
        lines.append("- " + _mention(rng, slug, strong=exp_level == 3))
    lines += ["", "EDUCATION", "BSc Computer Science"]
    return {
        "id": f"{role_slug}-{seniority}-{idx}",
        "role": role_slug,
        "seniority": seniority,
        "hoursPerWeek": HOURS[seniority],
        "cv": "\n".join(lines),
        "pii": [email],
        "expectedSkills": expected,
    }


def generate() -> list[dict]:
    cases = []
    for role_slug in sorted(catalog.roles()):
        for i, (sen, frac, lvl) in enumerate(LEVELS):
            cases.append(build_case(i, role_slug, sen, frac, lvl))
    return cases


if __name__ == "__main__":
    cases = generate()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(cases, indent=2) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")
