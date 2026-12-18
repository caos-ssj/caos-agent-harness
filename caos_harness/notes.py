"""What a project has learnt, one sentence at a time, and only what a person approved.

A plan that ends may propose notes. They come out of what agents wrote, so until a person reads one and says yes it is kept apart and no
agent ever receives it: a sentence planted in a file must not become an instruction for every plan that follows."""
from __future__ import annotations

import json
import os
import re
import threading
import time
from pathlib import Path

from . import chat

MAX_NOTE, MAX_OFFERED, MAX_KEPT, MAX_BLOCK = 240, 3, 60, 2400
_LINE = re.compile(r"^\s*(?:[-*]\s*)?NOTE:\s*(.+?)\s*$", re.M)
_LOCK = threading.Lock()


def _path(root: Path) -> Path:
    return root / ".harness" / "notes.json"


def _load(root: Path) -> list[dict]:
    try:
        raw = json.loads(_path(root).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [n for n in raw if isinstance(n, dict) and isinstance(n.get("text"), str) and n.get("state") in ("offered", "kept")] if isinstance(raw, list) else []


def _save(root: Path, rows: list[dict]) -> None:
    p = _path(root)
    p.parent.mkdir(exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, p)


def clean(text: str) -> str:
    return " ".join("".join(c if c.isprintable() else " " for c in str(text)).split())[:MAX_NOTE]


def listing(root: Path) -> dict:
    rows = _load(root)
    return {"kept": [n for n in rows if n["state"] == "kept"], "offered": [n for n in rows if n["state"] == "offered"]}


def collect(root: Path, synthesis: str, task_id: int | None) -> str:
    """Takes the NOTE: lines out of a synthesis and keeps them apart, waiting for a person. Returns the synthesis without them."""
    found = [clean(m.group(1)) for m in _LINE.finditer(synthesis or "")][:MAX_OFFERED]
    if not found:
        return synthesis
    rest = _LINE.sub("", synthesis).strip()
    try:
        with _LOCK:
            rows = _load(root)
            have = {n["text"].lower() for n in rows}
            top = max((n.get("id", 0) for n in rows), default=0)
            for text in found:
                if text and text.lower() not in have and not chat.SECRET_TEXT.search(text):
                    top += 1
                    rows.append({"id": top, "text": text, "state": "offered", "task": task_id, "at": time.time()})
                    have.add(text.lower())
            _save(root, rows)
    except OSError:
        return synthesis
    return rest or synthesis


def add(root: Path, text: str) -> dict:
    """A note a person writes: approved by being written."""
    text = clean(text)
    if not text:
        raise ValueError("the note is empty")
    if chat.SECRET_TEXT.search(text):
        raise ValueError("the note looks like a secret: it was not kept")
    with _LOCK:
        rows = _load(root)
        if sum(n["state"] == "kept" for n in rows) >= MAX_KEPT:
            raise ValueError(f"at most {MAX_KEPT} notes: let one go first")
        note = {"id": max((n.get("id", 0) for n in rows), default=0) + 1, "text": text, "state": "kept", "task": None, "at": time.time()}
        _save(root, [*rows, note])
    return note


def decide(root: Path, note_id: int, keep: bool) -> bool:
    """Keeps an offered note, or lets any note go. False when there is no such note."""
    with _LOCK:
        rows = _load(root)
        mine = next((n for n in rows if n.get("id") == note_id), None)
        if mine is None:
            return False
        if keep:
            if mine["state"] != "kept" and sum(n["state"] == "kept" for n in rows) >= MAX_KEPT:
                raise ValueError(f"at most {MAX_KEPT} notes: let one go first")
            mine["state"] = "kept"
        else:
            rows.remove(mine)
        _save(root, rows)
    return True


def block(root: Path) -> str:
    """What a part of a plan is told, newest first until it would be too long. Empty when nothing was approved."""
    kept = [n["text"] for n in reversed(_load(root)) if n["state"] == "kept"]
    out, size = [], 0
    for text in kept:
        if size + len(text) > MAX_BLOCK:
            break
        out.append(text)
        size += len(text)
    return " What is known about this project (approved by its owner): " + " ".join(f"- {t}" for t in out) if out else ""
