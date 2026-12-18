"""The tools an agent takes to work: the MCP servers of the project, and leave to write in the copy that is its own.

Only a part that may write gets them. A server can do anything its program does, so a part that was promised to be read-only runs without
any. `.mcp.json` is read from the project folder and never from a worktree, where the worker itself could have changed it."""
from __future__ import annotations

import json
import re
import shlex
from pathlib import Path

NAME = re.compile(r"[A-Za-z0-9_-]{1,40}")
TAKES = ("claude", "codex")   # tools with a documented way to receive servers for one call


def servers(root: Path) -> dict[str, dict]:
    try:
        raw = json.loads((root / ".mcp.json").read_text(encoding="utf-8")).get("mcpServers")
    except (OSError, ValueError, AttributeError):
        return {}
    return {n: e for n, e in raw.items() if isinstance(n, str) and NAME.fullmatch(n) and isinstance(e, dict)} if isinstance(raw, dict) else {}


def holds_back(cmd: list[str], family: str | None) -> bool:
    """True when this form of the command is the read-only one."""
    pairs = list(zip(cmd, cmd[1:]))
    if family == "claude":
        return ("--permission-mode", "plan") in pairs
    if family == "codex":
        return any(p in pairs for p in (("--sandbox", "read-only"), ("-s", "read-only")))
    if family == "agy":
        return ("--mode", "plan") in pairs
    return False


def attach(cmd: list[str], family: str | None, root: Path) -> list[str]:
    """`cmd` with the servers of the project. Unchanged for a read-only form, for a tool that has no way to take them, or with none set.
    The values of a server's environment are never put in an argument, where every process of the machine could read them: Codex
    receives only the servers that need none."""
    cmd = list(cmd)
    if family not in TAKES or holds_back(cmd, family):
        return cmd
    have = servers(root)
    if not have:
        return cmd
    if family == "claude":
        if "--mcp-config" in cmd:
            return cmd
        allowed = ",".join(f"mcp__{n}" for n in have)
        if "--allowedTools" in cmd:   # one list: what it may already use, and the servers
            k = cmd.index("--allowedTools") + 1
            return [*cmd[:k], f"{cmd[k]},{allowed}", *cmd[k + 1:], "--mcp-config", str(root / ".mcp.json")]
        return [*cmd, "--mcp-config", str(root / ".mcp.json"), "--allowedTools", allowed]
    extra: list[str] = []
    for n, e in have.items():
        args = e.get("args") or []
        if not isinstance(e.get("command"), str) or e.get("env") or not isinstance(args, list) or not all(isinstance(a, str) for a in args):
            continue
        extra += ["-c", f"mcp_servers.{n}.command={json.dumps(e['command'])}", "-c", f"mcp_servers.{n}.args={json.dumps(args)}"]
    return [*cmd[:2], *extra, *cmd[2:]] if len(cmd) > 1 and cmd[1] == "exec" else cmd


def may_write(cmd: list[str], family: str | None, check: list[str] | None = None) -> list[str]:
    """`cmd` able to edit the files of the folder it runs in, for a part that has a copy of its own. Claude Code and Codex refuse to write
    when nobody is there to say yes; whatever the operator chose in harness.toml stays as it is. With `check`, the command the project
    checks itself with, Claude Code may also run that one and no other: a worker that cannot run the tests cannot know if it is done."""
    cmd = list(cmd)
    if family == "claude" and not any(f in cmd for f in ("--permission-mode", "--dangerously-skip-permissions")):
        out = [*cmd, "--permission-mode", "acceptEdits"]
        line = shlex.join(check or [])
        if line and not any(c in line for c in "(),*") and "--allowedTools" not in out:
            out += ["--allowedTools", f"Bash({line}:*)"]
        return out
    if family == "codex" and len(cmd) > 1 and cmd[1] == "exec" and not any(f in cmd for f in ("--sandbox", "-s", "--full-auto", "--dangerously-bypass-approvals-and-sandbox", "--yolo")):
        return [*cmd[:2], "--sandbox", "workspace-write", *cmd[2:]]
    return cmd


def view(root: Path, families: dict[str, str | None]) -> dict:
    """What a person sees: the names of the servers and which agents receive them. No argument and no environment."""
    have = servers(root)
    return {"servers": [{"name": n, "needs_env": bool(e.get("env"))} for n, e in sorted(have.items())],
            "agents": sorted(a for a, f in families.items() if f in TAKES)}
