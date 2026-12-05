"""CI gate: overall >= 85%, no check regresses > 5 points against the baseline, no PII leaks, no case errors."""
from __future__ import annotations

OVERALL_MIN = 0.85
MAX_DROP = 0.05


def evaluate(summary: dict, baseline: dict | None) -> list[str]:
    problems = []
    if summary["overall"] < OVERALL_MIN:
        problems.append(f"overall {summary['overall']:.1%} is below {OVERALL_MIN:.0%}")
    if summary.get("pii_leaks"):
        problems.append(f"{summary['pii_leaks']} case(s) leaked PII")
    if summary.get("errors"):
        problems.append(f"{summary['errors']} case(s) errored")
    if baseline:
        for k, v in baseline.get("checks", {}).items():
            now = summary["checks"].get(k, 0.0)
            if v - now > MAX_DROP + 1e-9:
                problems.append(f"{k} dropped {v - now:.1%} (from {v:.1%} to {now:.1%})")
    return problems
