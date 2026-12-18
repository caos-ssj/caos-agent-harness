"""From the landed branch to a draft pull request, only when a person says so.

`preview` shows exactly what would be published; `publish` does it, and only if the branch is still the one that was shown. Nothing here is
ever called by an agent or by a plan."""
from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

from . import app, chat, landed

URL = re.compile(r"https://\S+/pull/\d+")


def _run(cmd: list[str], root: Path, timeout: float = 60, text_in: str | None = None) -> tuple[int, str]:
    try:
        r = subprocess.run(app.resolve_argv(cmd), cwd=root, capture_output=True, text=True, errors="replace", timeout=timeout, input=text_in if text_in is not None else "")
        return r.returncode, (r.stdout + ("\n" + r.stderr if r.returncode else "")).strip()
    except (OSError, subprocess.TimeoutExpired) as e:
        return 1, type(e).__name__


def _git(root: Path, *args: str) -> tuple[int, str]:
    return _run(["git", *args], root, 20)


def preview(root: Path) -> dict:
    root = root.resolve()
    tip = landed.tip(root)
    out = {"ready": False, "why": "", "branch": landed.BRANCH, "tip": tip or None, "base": None, "remote": None, "commits": [], "files": [], "title": "", "body": ""}

    def no(why: str) -> dict:
        out["why"] = why
        return out

    if not tip:
        return no("nothing has been saved yet")
    rc, remote = _git(root, "remote")
    names = remote.split()
    if rc != 0 or not names:
        return no("this repository has no remote")
    name = "origin" if "origin" in names else names[0]
    rc, url = _git(root, "remote", "get-url", name)
    out["remote"] = {"name": name, "url": re.sub(r"//[^/@]*@", "//", url)}   # never a password written in the address
    rc, ref = _git(root, "symbolic-ref", "--short", f"refs/remotes/{name}/HEAD")
    rc2, here = _git(root, "rev-parse", "--abbrev-ref", "HEAD")
    base = ref.split("/", 1)[1] if rc == 0 and "/" in ref else (here if rc2 == 0 and here != "HEAD" else "main")
    out["base"] = base
    known = _git(root, "rev-parse", "--verify", "-q", f"refs/remotes/{name}/{base}")[0] == 0
    start = f"refs/remotes/{name}/{base}" if known else base
    rc, log = _git(root, "log", "--first-parent", "--format=%h%x09%s", f"{start}..{tip}")
    out["commits"] = [dict(zip(("sha", "title"), x.split("\t", 1))) for x in log.splitlines() if "\t" in x][:50] if rc == 0 else []
    rc, files = _git(root, "diff", "--name-only", f"{start}...{tip}")
    out["files"] = files.splitlines()[:200] if rc == 0 else []
    if not out["commits"]:
        return no(f"{base} already has everything that was saved")
    rc, diff = _git(root, "log", "-p", "-m", "--format=", f"{start}..{tip}")   # every commit travels, not only the last state
    added = "\n".join(x[1:] for x in diff.splitlines() if x.startswith("+") and not x.startswith("+++"))
    if rc != 0 or chat.SECRET_TEXT.search(added):
        return no("the change adds secret-looking content: it is not published" if rc == 0 else "the change could not be read")
    out["title"] = f"{len(out['files'])} file{'' if len(out['files']) == 1 else 's'} checked and saved by the harness"
    entries = [e for e in landed.audit(root)][:20]
    out["body"] = "Each change below was read by another agent and passed the project's own check before it was saved.\n\n" + "\n".join(
        f"- `{e['commit'][:10]}` {e.get('worktree') or 'change'}: reviewed by {e.get('reviewed_by') or 'unknown'}; {e.get('verified') or 'not verified'}" for e in entries) + "\n"
    if shutil.which("gh") is None:
        return no("the GitHub command line (gh) is not installed")
    out["ready"] = True
    return out


def publish(root: Path, expected: str, title: str, body: str) -> dict:
    root = root.resolve()
    p = preview(root)
    if not p["ready"]:
        raise app.ConfigError(p["why"])
    if not expected or expected != p["tip"]:
        raise app.ConfigError("the saved branch changed since you looked at it: look again before publishing")
    title, body = " ".join(str(title or p["title"]).split())[:200], str(body or p["body"])[:20_000]
    if chat.SECRET_TEXT.search(title + "\n" + body):
        raise app.ConfigError("the text looks like it holds a secret: it was not published")
    name = p["remote"]["name"]
    rc, out = _run(["git", "push", name, f"{p['tip']}:refs/heads/{landed.BRANCH}"], root, 180)   # this commit and no other, and never by force
    if rc != 0:
        raise app.ConfigError(f"the branch could not be pushed: {out[-240:]}")
    rc, out = _run(["gh", "pr", "create", "--draft", "--base", p["base"], "--head", landed.BRANCH, "--title", title, "--body-file", "-"], root, 120, body)
    found = URL.search(out)
    if rc != 0 and not found:
        raise app.ConfigError(f"the branch was pushed, but the draft could not be opened: {out[-240:]}")
    return {"url": found.group(0) if found else None, "branch": landed.BRANCH, "draft": True, "existed": rc != 0}
