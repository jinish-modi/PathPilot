"""python -m pathpilot_evals.cli --api http://localhost:4000/api/v1 --out report.json --gate"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import gate, runner

BASELINE = Path(__file__).resolve().parents[1] / "baseline.json"


def table(summary: dict) -> str:
    rows = ["| Check | Score |", "| --- | --- |"] + [f"| {k} | {v:.1%} |" for k, v in summary["checks"].items()] + [f"| **overall** | **{summary['overall']:.1%}** |"]
    return "\n".join(rows)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:4000/api/v1")
    ap.add_argument("--out", default="report.json")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--gate", action="store_true")
    ap.add_argument("--update-baseline", action="store_true")
    a = ap.parse_args(argv)
    report = runner.run_all(a.api, a.limit)
    Path(a.out).write_text(json.dumps(report, indent=2))
    print(table(report["summary"]))
    print(f"judge: {', '.join(report['summary']['judge'])}; errors: {report['summary']['errors']}")
    if a.update_baseline:
        BASELINE.write_text(json.dumps(report["summary"], indent=2) + "\n")
    if a.gate:
        baseline = json.loads(BASELINE.read_text()) if BASELINE.exists() else None
        problems = gate.evaluate(report["summary"], baseline)
        for p in problems:
            print("GATE FAIL:", p)
        return 1 if problems else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
