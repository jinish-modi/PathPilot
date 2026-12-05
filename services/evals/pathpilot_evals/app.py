"""Tiny FastAPI wrapper so evals can be triggered and read over HTTP (e.g. by the weekly production run)."""
from __future__ import annotations

import os
import threading

from fastapi import FastAPI, HTTPException

from . import gate, runner

app = FastAPI(title="PathPilot evals")
_state: dict = {"running": False, "report": None}


@app.get("/health")
def health():
    return {"ok": True, "running": _state["running"]}


def _work(api: str, limit: int | None):
    try:
        _state["report"] = runner.run_all(api, limit)
    finally:
        _state["running"] = False


@app.post("/runs", status_code=202)
def start(limit: int | None = None):
    if _state["running"]:
        raise HTTPException(409, "A run is already in progress")
    _state["running"] = True
    threading.Thread(target=_work, args=(os.environ.get("PATHPILOT_API", "http://localhost:4000/api/v1"), limit), daemon=True).start()
    return {"started": True}


@app.get("/report")
def report():
    if not _state["report"]:
        raise HTTPException(404, "No report yet")
    return {**_state["report"], "gate": gate.evaluate(_state["report"]["summary"], None)}
