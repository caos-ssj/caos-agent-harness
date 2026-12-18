"""What an agent is doing while it works.

The command-line agents can report each step as one JSON object per line. Here those lines become three facts anybody can read: what it is
doing now, which files it named, and the tokens it says it used. Nothing is inferred: a tool that reports nothing shows nothing, and an
output that is not understood is kept as the answer exactly as it was printed."""
from __future__ import annotations

import json
import re
import threading
import time

MAX_FILES = 40
# The form of each tool that reports its steps. Only what the tool itself documents; the rest run as they always did.
_VERBS = {"read": "Reading", "view": "Reading", "grep": "Searching", "glob": "Searching", "list": "Looking", "ls": "Looking", "edit": "Editing", "write": "Writing",
          "multiedit": "Editing", "patch": "Editing", "apply_patch": "Editing", "bash": "Running", "shell": "Running", "websearch": "Searching the web", "webfetch": "Reading the web",
          "todowrite": "Planning", "task": "Delegating"}


def live_command(cmd: list[str], family: str | None) -> list[str] | None:
    """`cmd` in the form that reports its steps, or None when that tool has none (or the operator already chose an output form)."""
    cmd = list(cmd)
    if family == "claude" and "--output-format" not in cmd and ("-p" in cmd or "--print" in cmd):
        return [*cmd, "--output-format", "stream-json", "--verbose"]
    if family == "codex" and len(cmd) > 1 and cmd[1] == "exec" and "--json" not in cmd:
        return [*cmd[:2], "--json", *cmd[2:]]
    if family == "opencode" and len(cmd) > 1 and cmd[1] == "run" and "--format" not in cmd:
        return [*cmd[:2], "--format", "json", *cmd[2:]]
    return None


_LONG = re.compile(r"(?<![\w.])/(?:[^\s/\"'`;|&]+/)+([^\s/\"'`;|&]+/[^\s/\"'`;|&]+)")


def _short(path: str) -> str:
    parts = [p for p in str(path).replace("\\", "/").split("/") if p]
    return "/".join(parts[-2:])[:80]


class Reading:
    """Takes the lines one by one. Safe to read from another thread."""
    def __init__(self, family: str | None):
        self.family, self._mu = family, threading.Lock()
        self.now, self.at, self.steps = "Starting", time.time(), 0
        self.files: list[str] = []
        self.tokens_in: int | None = None
        self.tokens_out: int | None = None
        self.answer: str | None = None
        self.error: str = ""
        self._texts: list[str] = []
        self.understood = 0

    def view(self) -> dict:
        with self._mu:
            return {"now": self.now, "at": self.at, "steps": self.steps, "files": list(self.files), "tokens_in": self.tokens_in, "tokens_out": self.tokens_out}

    def _doing(self, what: str, path: str | None = None) -> None:
        self.now, self.at = " ".join(what.split())[:120], time.time()
        self.steps += 1
        if path:
            p = _short(path)
            if p and p not in self.files and len(self.files) < MAX_FILES:
                self.files.append(p)

    def _tool(self, name: str, args: dict) -> None:
        key = str(name or "").lower()
        verb = _VERBS.get(key, f"Using {name}" if not key.startswith("mcp__") else f"Using {name[5:].replace('__', ' · ')}")
        path = next((args[k] for k in ("file_path", "filePath", "path", "notebook_path") if isinstance(args.get(k), str)), None)
        if path:
            self._doing(f"{verb} {_short(path)}", path)
        elif isinstance(args.get("command"), str):
            first = args["command"].strip().splitlines()[0] if args["command"].strip() else ""
            first = re.sub(r"^/bin/(?:ba)?sh -l?c\s+['\"]?", "", first).rstrip("'\"")
            self._doing(f"Running {_LONG.sub(lambda m: m.group(1), first)}"[:100])
        elif isinstance(args.get("pattern") or args.get("query"), str):
            self._doing(f"{verb} {args.get('pattern') or args.get('query')}")
        else:
            self._doing(verb)

    def _add(self, tokens_in, tokens_out) -> None:
        for name, v in (("tokens_in", tokens_in), ("tokens_out", tokens_out)):
            if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0:
                setattr(self, name, (getattr(self, name) or 0) + int(v))

    def line(self, raw: str) -> None:
        raw = raw.strip()
        if not raw.startswith("{"):
            return
        try:
            ev = json.loads(raw)
        except ValueError:
            return
        if not isinstance(ev, dict):
            return
        with self._mu:
            try:
                {"claude": self._claude, "codex": self._codex, "opencode": self._opencode}.get(self.family, lambda e: None)(ev)
            except (AttributeError, TypeError, KeyError):   # a shape this version does not know
                pass

    def _claude(self, ev: dict) -> None:
        kind = ev.get("type")
        if kind == "assistant":
            self.understood += 1
            for b in (ev.get("message") or {}).get("content") or []:
                if b.get("type") == "tool_use":
                    self._tool(b.get("name"), b.get("input") or {})
                elif b.get("type") == "text" and str(b.get("text") or "").strip():
                    self._doing("Writing the answer")
        elif kind == "result":
            self.understood += 1
            u = ev.get("usage") or {}
            self._add((u.get("input_tokens") or 0) + (u.get("cache_read_input_tokens") or 0) + (u.get("cache_creation_input_tokens") or 0), u.get("output_tokens"))
            if ev.get("is_error"):
                self.error = str(ev.get("result") or ev.get("subtype") or "the tool reported an error")[:300]
            self.answer = str(ev.get("result") or "")

    def _codex(self, ev: dict) -> None:
        kind, item = str(ev.get("type") or ""), ev.get("item") or {}
        if kind.startswith("item."):
            self.understood += 1
            what = item.get("type")
            if what == "agent_message" and kind == "item.completed":
                self.answer = str(item.get("text") or "")   # the last one is the answer
                self._doing("Writing the answer")
            elif what == "command_execution" and kind == "item.started":
                self._tool("bash", {"command": str(item.get("command") or "")})
            elif what == "file_change":
                for c in item.get("changes") or []:
                    self._doing(f"Editing {_short(c.get('path', ''))}", c.get("path"))
            elif what == "mcp_tool_call" and kind == "item.started":
                self._doing(f"Using {item.get('server')} · {item.get('tool')}")
            elif what == "web_search" and kind == "item.started":
                self._doing(f"Searching the web {item.get('query') or ''}")
            elif what == "reasoning":
                self._doing("Thinking")
        elif kind == "turn.completed":
            self.understood += 1
            u = ev.get("usage") or {}
            self._add(u.get("input_tokens"), u.get("output_tokens"))
        elif kind in ("turn.failed", "error"):
            self.understood += 1
            err = ev.get("error")
            self.error = str((err.get("message") if isinstance(err, dict) else err) or ev.get("message") or "the tool reported an error")[:300]

    def _opencode(self, ev: dict) -> None:
        kind, part = ev.get("type"), ev.get("part") or {}
        if kind == "tool_use" or part.get("type") == "tool":
            self.understood += 1
            self._tool(part.get("tool"), (part.get("state") or {}).get("input") or {})
        elif kind == "text":
            self.understood += 1
            if str(part.get("text") or "").strip():
                self._texts.append(str(part["text"]).strip())
                self.answer = "\n".join(self._texts)
                self._doing("Writing the answer")
        elif kind in ("step_finish", "step-finish"):
            self.understood += 1
            t = part.get("tokens") or {}
            self._add((t.get("input") or 0) + ((t.get("cache") or {}).get("read") or 0), t.get("output"))
        elif kind == "error":
            self.understood += 1
            err = ev.get("error")
            self.error = str(((err.get("data") or {}).get("message") or err.get("name")) if isinstance(err, dict) else err or "the tool reported an error")[:300]


def settle(reading: Reading, stdout: str) -> str:
    """The answer of a finished call: what the tool said it was, or everything it printed when nothing of it was understood."""
    if reading.understood and reading.answer is not None:
        return reading.answer
    return "" if reading.understood else stdout
