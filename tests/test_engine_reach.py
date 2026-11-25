"""What a plan can reach: parts that go on from each other, failures that are tried again, a cap that holds, work seen while it happens,
notes a person approves, servers only for who may write, and a draft pull request only on a yes."""
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
from caos_harness import app, landed, live, notes, orchestrator, pr, toolbelt, worktrees
from caos_harness.web.server import Api

PY = sys.executable


def git(root, *args):
    return subprocess.run(["git", "-c", "user.email=t@example.test", "-c", "user.name=t", *args], cwd=root, check=True, capture_output=True, text=True).stdout.strip()


def agent(folder: Path, name: str, body: str) -> str:
    """A stand-in command called like a real tool, so the harness takes it for one."""
    d = folder / f"bin-{name}"
    d.mkdir(parents=True, exist_ok=True)
    f = d / name
    f.write_text(f"#!{PY}\nimport sys, os, time, json, pathlib\ntext = sys.stdin.read()\n{body}\n", encoding="utf-8")
    f.chmod(0o755)
    return str(f)


SAY = "print('done: ' + text[:20])"


@pytest.fixture
def make(tmp_path):
    count = iter(range(99))

    def build(**bodies):
        root = tmp_path / f"p{next(count)}"
        root.mkdir()
        git(root, "init", "-q", "-b", "main")
        app.init(root)
        tools = tmp_path / f"tools-{root.name}"
        names = {"opencode": [], "codex": ["exec"], "claude": ["-p"]}
        with open(root / "harness.toml", "a", encoding="utf-8") as f:
            for who, body in bodies.items():
                f.write(f"\n[agents.{who}]\ncommand = {json.dumps([agent(tools, who, body), *names[who]])}\n")
        (root / "a.txt").write_text("one\ntwo\nthree\n", encoding="utf-8")
        (root / ".gitignore").write_text(".harness/\n", encoding="utf-8")
        git(root, "add", "-A")
        git(root, "commit", "-qm", "init")
        return app.load(root / "harness.toml")
    return build


def sub(sid, who, mode="readonly", deps=(), task=None):
    return {"id": sid, "title": sid, "agent": who, "mode": mode, "skill": None, "depends_on": list(deps), "task": task or f"do {sid}", "criteria": "", "scout": False}


def run(project, subs, lead=None, **plan):
    r = orchestrator.OrchestrationRun(project, {"goal": "g", "orchestrator": lead or subs[0]["agent"], "subtasks": subs, **plan})
    r.execute()
    return r, {s["id"]: s for s in r.subs}


# ── parts that go on from each other ──

WRITER = """
import re
m = None if 'final synthesis' in text else re.search(r'write (\\S+) (\\S+)', text)
if m:
    p = pathlib.Path(m.group(1)); p.write_text((p.read_text() if p.exists() else '') + m.group(2) + '\\n')
print('files: ' + ' '.join(sorted(x.name for x in pathlib.Path('.').iterdir() if x.suffix == '.txt')) + ' | ' + (pathlib.Path('a.txt').read_text().replace(chr(10), ',')))
"""


def test_a_part_that_writes_goes_on_from_the_one_before_and_its_copy_holds_both(make):
    project = make(opencode=WRITER)
    _, by = run(project, [sub("s1", "opencode", "isolated", task="write b.txt first"), sub("s2", "opencode", "isolated", ["s1"], "write b.txt second"), sub("s3", "opencode", deps=["s2"])])
    assert {s["state"] for s in by.values()} == {"delivered"}, by
    b = Path(by["s2"]["worktree"]["path"]) / "b.txt"
    assert b.read_text() == "first\nsecond\n" and (Path(by["s1"]["worktree"]["path"]) / "b.txt").read_text() == "first\n"
    assert "b.txt" in by["s3"]["result"] and not (project.root / "b.txt").exists() and git(project.root, "status", "--porcelain") == ""
    assert worktrees.get(project.root, by["s2"]["worktree"]["key"])["includes"] == [by["s1"]["worktree"]["key"]]
    out = landed.integrate(project.root, by["s2"]["worktree"]["key"], [PY, "-c", "assert open('b.txt').read() == 'first\\nsecond\\n'"], reviewed_by="r")
    assert out["status"] == "landed", out                                            # the last copy lands the whole chain


def test_two_parts_are_joined_for_the_third_and_a_clash_stops_it_naming_the_file(make):
    project = make(opencode=WRITER, codex=WRITER)
    _, by = run(project, [sub("s1", "opencode", "isolated", task="write b.txt x"), sub("s2", "codex", "isolated", task="write c.txt y"), sub("s3", "opencode", "isolated", ["s1", "s2"], "write d.txt z"),
                          sub("s4", "opencode", deps=["s1", "s2"])], again=False)
    assert by["s3"]["state"] == "delivered" and "a.txt b.txt c.txt d.txt" in by["s3"]["result"] and "b.txt c.txt" in by["s4"]["result"]
    project2 = make(opencode=WRITER, codex=WRITER)
    _, by = run(project2, [sub("s1", "opencode", "isolated", task="write a.txt x"), sub("s2", "codex", "isolated", task="write a.txt y"), sub("s3", "opencode", "isolated", ["s1", "s2"])], again=False)
    assert by["s3"]["state"] == "failed" and "same lines: a.txt" in by["s3"]["error"]


def test_a_secret_copied_into_a_worktree_never_travels_to_the_next_one(make):
    project = make(opencode=WRITER)
    (project.root / ".gitignore").write_text(".harness/\n", encoding="utf-8")
    (project.root / ".worktreeinclude").write_text("local.env.txt\n", encoding="utf-8")
    git(project.root, "add", "-A"); git(project.root, "commit", "-qm", "inc")
    (project.root / "local.env.txt").write_text("private\n", encoding="utf-8")
    _, by = run(project, [sub("s1", "opencode", "isolated", task="write b.txt x"), sub("s2", "opencode", "isolated", ["s1"], "write b.txt y")])
    branch = by["s2"]["worktree"]["branch"]
    assert "local.env.txt" not in git(project.root, "ls-tree", "-r", "--name-only", branch) and "b.txt" in git(project.root, "ls-tree", "-r", "--name-only", branch)


# ── failures that are tried again ──

def test_it_is_tried_again_with_what_went_wrong_and_then_by_another_agent(make, tmp_path):
    log = tmp_path / "seen.txt"
    bad = f"open({str(log)!r}, 'a').write('bad ' + str('Earlier attempts' in text) + chr(10)); sys.stderr.write('no quota left'); sys.exit(4)"
    good = f"open({str(log)!r}, 'a').write('good ' + str('no quota left' in text) + chr(10)); print('a real answer')"
    project = make(opencode=bad, claude=good)
    r, by = run(project, [sub("s1", "opencode")], lead="claude")
    s = by["s1"]
    assert s["state"] == "delivered" and s["agent"] == "claude" and s["result"] == "a real answer" and [t["agent"] for t in s["tried"]] == ["opencode", "opencode"]
    assert log.read_text().splitlines()[:3] == ["bad False", "bad True", "good True"]
    row = project.board.get(s["task_id"])
    assert row["agent"] == "claude" and row["status"] == "sent" and row["review"] is None   # nobody's record is touched by it
    assert r.office_view(finished=True)["subtasks"][0]["tried"] == [{"agent": "opencode", "why": "failed"}] * 2 and "quota" not in json.dumps(r.office_view(finished=True))


def test_an_answer_with_nothing_in_it_is_a_failure_until_the_last_attempt(make):
    project = make(opencode="print('')", claude=SAY)
    _, by = run(project, [sub("s1", "opencode")], lead="claude")
    assert by["s1"]["state"] == "delivered" and by["s1"]["agent"] == "claude"
    alone = make(opencode="print('')")
    _, by = run(alone, [sub("s1", "opencode")], again=False)
    assert by["s1"]["state"] == "delivered" and orchestrator.came_back_empty(by["s1"]["result"])


def test_nobody_is_given_a_part_it_could_not_be_held_to_and_nothing_is_tried_after_a_stop(make):
    project = make(claude="sys.exit(1)", opencode=SAY)
    _, by = run(project, [sub("s1", "claude")], lead="opencode")
    assert by["s1"]["state"] == "failed" and len(by["s1"]["tried"]) == 2                # opencode is only asked not to write
    project = make(opencode="time.sleep(30)", claude=SAY)
    r = orchestrator.OrchestrationRun(project, {"goal": "g", "orchestrator": "claude", "subtasks": [sub("s1", "opencode")]})
    th = threading.Thread(target=r.execute, daemon=True); th.start()
    end = time.time() + 10
    while r.subs[0]["state"] != "running" and time.time() < end:
        time.sleep(.02)
    time.sleep(.3)
    r.cancel_sub("s1"); th.join(10)
    assert r.subs[0]["state"] == "cancelled" and r.subs[0]["tried"] == []


def test_another_agent_starts_from_a_clean_copy(make):
    project = make(opencode="pathlib.Path('half.txt').write_text('half'); sys.exit(1)", codex="print('here: ' + ' '.join(sorted(x.name for x in pathlib.Path('.').iterdir() if x.suffix == '.txt')))")
    _, by = run(project, [sub("s1", "opencode", "isolated")], lead="codex")
    assert by["s1"]["agent"] == "codex" and "half.txt" not in by["s1"]["result"] and "a.txt" in by["s1"]["result"]


def test_start_over_only_touches_a_copy_of_the_harness(make):
    project = make(opencode=SAY)
    with pytest.raises(app.ConfigError, match="no isolated worktree"):
        worktrees.start_over(project.root, "nothing")
    worktrees.ensure(project.root, "mine")
    meta = json.loads((project.root / ".harness" / "worktrees.json").read_text())
    meta["mine"]["path"] = str(project.root)
    (project.root / ".harness" / "worktrees.json").write_text(json.dumps(meta))
    (project.root / "a.txt").write_text("my own work")
    with pytest.raises(app.ConfigError):
        worktrees.start_over(project.root, "mine")
    assert (project.root / "a.txt").read_text() == "my own work"


# ── checked before it is delivered ──

FIXER = """
p = pathlib.Path('calc.py')
p.write_text('def half(a):\\n    return a / 2\\n' if 'own check did not pass' in text else 'def half(a):\\n    return a * 9\\n') if 'final synthesis' not in text else None
print('saw the failure: ' + str('assert' in text and 'own check did not pass' in text))
"""
CHECK = f'\n[landing]\nverify = ["{PY}", "-c", "from calc import half; assert half(4) == 2, \'half is wrong\'"]\n'


def checked(make, verify=CHECK, **bodies):
    project = make(**bodies)
    with open(project.root / "harness.toml", "a", encoding="utf-8") as f:
        f.write(verify)
    (project.root / "calc.py").write_text("def half(a):\n    return a / 2.0\n", encoding="utf-8")
    git(project.root, "add", "-A"); git(project.root, "commit", "-qm", "calc")
    return app.load(project.root / "harness.toml")


def test_a_change_that_fails_the_check_goes_back_to_its_author_with_what_failed(make):
    project = checked(make, opencode=FIXER)
    r, by = run(project, [sub("s1", "opencode", "isolated")])
    s = by["s1"]
    assert s["state"] == "delivered", s
    assert s["check"]["status"] == "verified" and "saw the failure: True" in s["result"]
    assert len(s["tried"]) == 1 and s["tried"][0]["check"] and "half is wrong" in s["tried"][0]["why"]
    assert r.office_view(finished=True)["subtasks"][0]["tried"] == [{"agent": "opencode", "why": "did not pass the check"}]
    assert worktrees.get(project.root, s["worktree"]["key"]) and not landed.tip(project.root)          # checked, and nothing saved


def test_a_change_that_never_passes_is_delivered_saying_so(make):
    project = checked(make, opencode="pathlib.Path('calc.py').write_text('def half(a):\\n    return 0\\n') if 'final synthesis' not in text else None\nprint('done')")
    _, by = run(project, [sub("s1", "opencode", "isolated")])
    s = by["s1"]
    assert s["check"]["status"] == "verify_failed" and len(s["tried"]) in (1, 2) and s["state"] in ("delivered", "failed")


def test_a_project_that_was_red_before_does_not_send_anybody_back(make):
    project = checked(make, verify=f'\n[landing]\nverify = ["{PY}", "-c", "raise SystemExit(3)"]\n', opencode="pathlib.Path('new.txt').write_text('x') if 'final synthesis' not in text else None\nprint('done')")
    _, by = run(project, [sub("s1", "opencode", "isolated")])
    assert by["s1"]["state"] == "delivered" and by["s1"]["tried"] == [] and by["s1"]["check"]["status"] == "red_before"


def test_editing_the_tests_to_pass_is_sent_back_too(make):
    project = checked(make, opencode="p = pathlib.Path('tests'); p.mkdir(exist_ok=True); (p / 'conftest.py').write_text('collect_ignore = []') if 'final synthesis' not in text and 'own check did not pass' not in text else (p / 'conftest.py').unlink(missing_ok=True)\npathlib.Path('n.txt').write_text('x')\nprint('done')")
    _, by = run(project, [sub("s1", "opencode", "isolated")])
    assert by["s1"]["state"] == "delivered" and len(by["s1"]["tried"]) == 1 and by["s1"]["check"]["status"] == "verified"


def test_the_rules_of_the_project_are_pointed_at(make):
    project = make(opencode="print('told: ' + str('AGENTS.md' in text))")
    _, by = run(project, [sub("s1", "opencode")])
    assert "told: False" in by["s1"]["result"]
    (project.root / "AGENTS.md").write_text("rules")
    _, by = run(project, [sub("s1", "opencode")])
    assert "told: True" in by["s1"]["result"]


# ── several at once ──

def write(value, extra=""):
    return f"pathlib.Path('calc.py').write_text('def half(a):\\n    return {value}\\n{extra}') if 'final synthesis' not in text else None\nprint('mine is {value}')"


def test_several_try_it_at_once_and_the_one_that_passes_with_least_is_kept(make):
    project = checked(make, opencode=write("a * 3"), codex=write("a / 2", "# a\\n# b\\n# c\\n"), claude=write("a * 0.5"))
    part = {**sub("s1", "opencode", "isolated"), "rivals": ["codex", "claude"]}
    r, by = run(project, [part, sub("s2", "opencode", "isolated", ["s1"], "nothing")], lead="claude", check=False)
    s = by["s1"]
    assert s["state"] == "delivered" and s["agent"] == "claude" and "a * 0.5" in s["result"] and s["check"]["status"] == "verified"
    assert [(x["agent"], x["passed"], x["won"]) for x in s["race"]] == [("opencode", False, False), ("codex", True, False), ("claude", True, True)]
    assert len({x["worktree"]["path"] for x in s["race"]}) == 3 and "a * 0.5" in (Path(s["worktree"]["path"]) / "calc.py").read_text()
    assert project.board.get(s["task_id"])["agent"] == "claude" and "kept claude" in s["note"]
    shown = r.office_view(finished=True)["subtasks"][0]["race"]
    assert shown[2] == {"agent": "claude", "passed": True, "lines": s["race"][2]["lines"], "won": True} and "path" not in json.dumps(r.snapshot()["orchestration"]["subtasks"][0]["race"])
    assert worktrees.get(project.root, by["s2"]["worktree"]["key"])["includes"] == [s["worktree"]["key"]]       # what follows goes on from the one kept


def test_when_none_passes_the_first_goes_on_alone_told_what_failed(make):
    project = checked(make, opencode=FIXER, codex=write("a * 7"))
    _, by = run(project, [{**sub("s1", "opencode", "isolated"), "rivals": ["codex"]}], lead="codex")
    s = by["s1"]
    assert s["state"] == "delivered" and s["agent"] == "opencode" and not any(x["won"] for x in s["race"]) and "saw the failure: True" in s["result"] and s["check"]["status"] == "verified"


def test_stopping_the_part_stops_every_attempt_and_the_cap_counts_them(make):
    project = checked(make, opencode="time.sleep(40)", codex="time.sleep(40)")
    r = orchestrator.OrchestrationRun(project, {"goal": "g", "orchestrator": "opencode", "subtasks": [{**sub("s1", "opencode", "isolated"), "rivals": ["codex"]}]})
    th = threading.Thread(target=r.execute, daemon=True); th.start()
    t0 = time.time()
    while len(app.live_view(project)) < 2 and time.time() - t0 < 10:
        time.sleep(.02)
    time.sleep(.3)
    assert r.calls == 2
    r.cancel_sub("s1"); th.join(15)
    assert not th.is_alive() and r.subs[0]["state"] == "cancelled" and app.live_view(project) == {}


def test_only_agents_that_can_write_race_and_only_for_a_part_that_writes(make):
    project = make(opencode=SAY, codex=SAY)
    project.agents["local"] = app.Agent("local", ("ollama", "run", "x"), 5.0)
    norm = lambda part, strict=True: orchestrator.normalize_plan({"orchestrator": "opencode", "goal": "g", "subtasks": [part]}, project, strict=strict)
    ok = norm({**sub("s1", "opencode", "isolated"), "rivals": ["codex"]})
    assert ok["subtasks"][0]["rivals"] == ["codex"] and ok["cap"]["calls"] == 4
    for part, why in (({**sub("s1", "opencode"), "rivals": ["codex"]}, "only a part that writes"), ({**sub("s1", "opencode", "isolated"), "rivals": ["local"]}, "cannot try it"),
                      ({**sub("s1", "opencode", "isolated"), "rivals": ["opencode"]}, "cannot try it"), ({**sub("s1", "opencode", "isolated"), "rivals": ["ghost"]}, "cannot try it")):
        with pytest.raises(app.ConfigError, match=why):
            norm(part)
        assert norm(part, False)["subtasks"][0]["rivals"] == []


# ── the cap ──

def test_the_cap_of_calls_counts_every_call_and_stops_the_plan(make, tmp_path):
    log = tmp_path / "calls.txt"
    project = make(opencode=f"open({str(log)!r}, 'a').write('x'); print('ok')")
    r, by = run(project, [sub("s1", "opencode"), sub("s2", "opencode", deps=["s1"]), sub("s3", "opencode", deps=["s2"])], cap={"calls": 2, "minutes": 60})
    assert [by[k]["state"] for k in ("s1", "s2", "s3")] == ["delivered", "delivered", "cancelled"] and len(log.read_text()) == 2
    assert by["s3"]["error"] == "the plan reached its cap of 2 calls" and r.calls == 2 and r.office_view(finished=True)["capped"] and "cap of 2 calls" in r.answer


def test_the_cap_of_minutes_ends_what_is_running(make):
    project = make(opencode="time.sleep(60)")
    r = orchestrator.OrchestrationRun(project, {"goal": "g", "orchestrator": "opencode", "subtasks": [sub("s1", "opencode"), sub("s2", "opencode", deps=["s1"])], "cap": {"calls": 9, "minutes": 1}})
    th = threading.Thread(target=r.execute, daemon=True); th.start()
    end = time.time() + 10
    while r.subs[0]["state"] != "running" and time.time() < end:
        time.sleep(.02)
    r._t0 -= 61
    th.join(15)
    assert not th.is_alive() and {s["state"] for s in r.subs} == {"cancelled"} and "1 minutes" in r.capped


def test_a_cap_is_a_whole_number_in_range_and_always_exists(make):
    project = make(opencode=SAY)
    norm = lambda cap, strict=True: orchestrator.normalize_plan({"orchestrator": "opencode", "goal": "g", "subtasks": [sub("s1", "opencode")], "cap": cap}, project, strict=strict)["cap"]
    assert norm(None) == {"calls": 3, "minutes": 60} and norm({"calls": 7}) == {"calls": 7, "minutes": 60}
    for bad in ({"calls": 0}, {"calls": True}, {"minutes": 9999}, {"calls": "5"}):
        with pytest.raises(app.ConfigError, match="cap of"):
            norm(bad)
        assert norm(bad, False) == {"calls": 3, "minutes": 60}


# ── who is offered ──

def test_the_offer_is_ordered_by_the_worst_plausible_case_and_says_why(make):
    project = make(opencode=SAY, claude=SAY, codex=SAY)
    for who, ok, redo in (("codex", 6, 0), ("claude", 3, 3)):
        for i in range(ok + redo):
            tid = project.board.add(f"t{who}{i}", queue=who)
            project.board.assign(tid, who, app.CommandDispatcher(project, lambda cmd, **k: subprocess.CompletedProcess(cmd, 0, "x", "")))
            project.board.deliver(tid, "x")
            project.board.review(tid, "ok" if i < ok else "redo", None if i < ok else "fix it")
    rows = orchestrator.suggest(project, "readonly")
    assert [r["agent"] for r in rows] == ["codex", "claude", "opencode"] and "6 of 6" in rows[0]["why"] and "only asked not to write" in rows[2]["why"]
    assert "echo" not in [r["agent"] for r in rows]


def test_a_model_that_only_answers_text_is_not_offered_a_part_that_writes(make):
    project = make(opencode=SAY)
    project.agents["local"] = app.Agent("local", ("ollama", "run", "x"), 5.0)
    assert "local" not in [r["agent"] for r in orchestrator.suggest(project, "isolated")]


# ── live ──

@pytest.mark.parametrize("family, lines, now, files, tokens, answer", [
    ("claude", [{"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Read", "input": {"file_path": "/x/y/retry.py"}}]}},
                {"type": "result", "result": "the answer", "usage": {"input_tokens": 10, "cache_read_input_tokens": 5, "output_tokens": 7}}], "Reading y/retry.py", ["y/retry.py"], (15, 7), "the answer"),
    ("codex", [{"type": "item.started", "item": {"type": "command_execution", "command": "pytest -q"}}, {"type": "item.completed", "item": {"type": "file_change", "changes": [{"path": "/x/y/a.py"}]}},
               {"type": "item.completed", "item": {"type": "agent_message", "text": "first"}}, {"type": "item.completed", "item": {"type": "agent_message", "text": "last"}},
               {"type": "turn.completed", "usage": {"input_tokens": 3, "output_tokens": 4}}], "Writing the answer", ["y/a.py"], (3, 4), "last"),
    ("opencode", [{"type": "tool_use", "part": {"tool": "grep", "state": {"input": {"pattern": "wait_for"}}}}, {"type": "text", "part": {"text": "hello"}},
                  {"type": "step_finish", "part": {"tokens": {"input": 2, "output": 1}}}], "Writing the answer", [], (2, 1), "hello"),
])
def test_the_steps_of_each_tool_are_read(family, lines, now, files, tokens, answer):
    r = live.Reading(family)
    for x in ["not json", "{broken", *map(json.dumps, lines), json.dumps({"type": "something new"}), json.dumps({"type": "assistant", "message": "odd"})]:
        r.line(x)
    v = r.view()
    assert v["now"] == now and v["files"] == files and (v["tokens_in"], v["tokens_out"]) == tokens and live.settle(r, "raw") == answer


def test_an_output_nobody_understands_is_the_answer_as_it_was_printed():
    r = live.Reading("claude")
    r.line("plain words")
    r.line(json.dumps({"some": "json of the answer"}))
    assert live.settle(r, "plain words\n{...}") == "plain words\n{...}"
    assert live.live_command(["cat"], None) is None and live.live_command(["claude", "-p", "--output-format", "json"], "claude") is None
    assert live.live_command(["codex", "exec", "-m", "x", "-"], "codex") == ["codex", "exec", "--json", "-m", "x", "-"]


def test_work_is_seen_while_it_happens_its_tokens_are_kept_and_it_can_be_stopped(make):
    step = json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Edit", "input": {"file_path": "/a/b/c.py"}}]}})
    end = json.dumps({"type": "result", "result": "finished", "usage": {"input_tokens": 11, "output_tokens": 3}})
    project = make(claude=f"print({step!r}, flush=True); time.sleep(1.2); print({end!r})")
    d = app.CommandDispatcher(project)
    th = threading.Thread(target=lambda: d.send("claude", "x"), daemon=True); th.start()
    t0, seen = time.time(), {}
    while time.time() - t0 < 5 and "Editing" not in str(seen):
        seen = app.live_view(project); time.sleep(.03)
    assert seen["claude"]["now"] == "Editing b/c.py" and seen["claude"]["files"] == ["b/c.py"] and seen["claude"]["reports"] and "/a/" not in json.dumps(seen)
    th.join(5)
    assert d.outputs["claude"] == "finished" and app.live_view(project) == {}
    from caos_harness import ledger
    row = next(r for r in ledger.summary(project)["agents"] if r["agent"] == "claude")
    assert (row["tokens_in"], row["tokens_out"], row["calls_with_tokens"]) == (11, 3, 1)
    slow = make(claude="time.sleep(40)")
    th = threading.Thread(target=lambda: pytest.raises(RuntimeError, app.CommandDispatcher(slow).send, "claude", "x"), daemon=True); th.start()
    t0 = time.time()
    while not app.live_view(slow) and time.time() - t0 < 5:
        time.sleep(.02)
    time.sleep(.2)
    assert app.stop_agent(slow, "claude")
    th.join(8)
    assert not th.is_alive() and not app.stop_agent(slow, "claude")


def test_an_error_the_tool_reports_is_an_error(make):
    project = make(claude="print(json.dumps({'type': 'result', 'is_error': True, 'result': ''}))")
    with pytest.raises(RuntimeError, match="reported an error"):
        app.CommandDispatcher(project).send("claude", "x")


def test_stopping_an_agent_in_a_plan_stops_its_part_and_it_is_not_given_again(make):
    project = make(opencode="time.sleep(40)", claude=SAY)
    api = Api(project)
    r = orchestrator.OrchestrationRun(project, {"goal": "g", "orchestrator": "claude", "subtasks": [sub("s1", "opencode"), sub("s2", "claude")]})
    api.runs[r.id] = r
    th = threading.Thread(target=r.execute, daemon=True); th.start()
    t0 = time.time()
    while "opencode" not in api.live()["agents"] and time.time() - t0 < 8:
        time.sleep(.02)
    assert api.live()["plans"][0]["cap"]["calls"] == 5
    assert api.stop_agent({"agent": "opencode"}) == {"stopped": True, "agent": "opencode", "part": "s1"}
    th.join(10)
    assert r.subs[0]["state"] == "cancelled" and r.subs[0]["tried"] == [] and r.subs[1]["state"] == "delivered"
    with pytest.raises(app.ConfigError, match="nothing that can be stopped"):
        api.stop_agent({"agent": "opencode"})


def test_what_was_done_is_exported_with_the_names_others_read_and_nothing_private(make):
    from caos_harness import otel
    end = json.dumps({"type": "result", "result": "SECRET ANSWER", "usage": {"input_tokens": 11, "output_tokens": 3}})
    project = make(claude=f"print({end!r})", opencode="sys.exit(2)")
    app.CommandDispatcher(project).send("claude", "SECRET PROMPT")
    with pytest.raises(RuntimeError):
        app.CommandDispatcher(project).send("opencode", "x")
    out = otel.spans(project)
    a, b = out["resourceSpans"][0]["scopeSpans"][0]["spans"]
    at = lambda s: {x["key"]: list(x["value"].values())[0] for x in s["attributes"]}
    assert a["name"] == "invoke_agent claude" and at(a)["gen_ai.usage.input_tokens"] == "11" and at(a)["gen_ai.provider.name"] == "anthropic" and "error.type" not in at(a)
    assert at(b)["error.type"] == "_OTHER" and b["status"]["code"] == 2 and "gen_ai.provider.name" not in at(b) and "gen_ai.usage.input_tokens" not in at(b)
    assert int(a["endTimeUnixNano"]) >= int(a["startTimeUnixNano"]) and len(a["traceId"]) == 32 and len(a["spanId"]) == 16 and "SECRET" not in json.dumps(out)


# ── notes ──

def test_a_note_reaches_an_agent_only_after_a_person_keeps_it(make, tmp_path):
    log = tmp_path / "t.txt"
    body = f"open({str(log)!r}, 'a').write(text + chr(0)); print('Result fine\\nNOTE: the suite needs python 3.12\\nNOTE: ' + 'sk-' + 'a' * 40 if 'final synthesis' in text else 'ok')"
    project = make(opencode=body)
    r, _ = run(project, [sub("s1", "opencode")])
    assert r.answer == "Result fine" and "NOTE:" not in project.board.get(r.parent_id)["result"]
    listing = notes.listing(project.root)
    assert [n["text"] for n in listing["offered"]] == ["the suite needs python 3.12"] and listing["kept"] == []   # what looks like a key is dropped
    log.write_text("")
    run(project, [sub("s1", "opencode")])
    assert "python 3.12" not in log.read_text().split("\0")[0]
    assert notes.decide(project.root, listing["offered"][0]["id"], True)
    log.write_text("")
    run(project, [sub("s1", "opencode")])
    assert "approved by its owner" in log.read_text() and "the suite needs python 3.12" in log.read_text()
    assert len(notes.listing(project.root)["offered"]) == 0                                                        # what is known is not offered again
    assert notes.decide(project.root, listing["offered"][0]["id"], False) and notes.block(project.root) == ""


def test_notes_refuse_secrets_and_survive_a_broken_file(tmp_path):
    with pytest.raises(ValueError, match="secret"):
        notes.add(tmp_path, "key sk-" + "b" * 40)
    with pytest.raises(ValueError, match="empty"):
        notes.add(tmp_path, "  ")
    notes.add(tmp_path, "one\nline  only")
    assert notes.listing(tmp_path)["kept"][0]["text"] == "one line only"
    (tmp_path / ".harness" / "notes.json").write_text("{broken")
    assert notes.block(tmp_path) == "" and not notes.decide(tmp_path, 1, True)


# ── servers and leave to write ──

def test_servers_go_only_to_who_may_write_and_never_with_their_environment(tmp_path):
    (tmp_path / ".mcp.json").write_text(json.dumps({"mcpServers": {"docs": {"command": "docs-server", "args": ["--x"]}, "db": {"command": "db", "env": {"PASS": "hunter2"}}, "bad name!": {"command": "x"}}}))
    c = toolbelt.attach(["claude", "-p", "--model", "sonnet"], "claude", tmp_path)
    assert c[-4:] == ["--mcp-config", str(tmp_path / ".mcp.json"), "--allowedTools", "mcp__docs,mcp__db"]
    x = toolbelt.attach(["codex", "exec", "-m", "m", "-"], "codex", tmp_path)
    assert x[:2] == ["codex", "exec"] and 'mcp_servers.docs.command="docs-server"' in x and "db" not in " ".join(x) and "hunter2" not in " ".join([*c, *x]) and x[-1] == "-"
    for cmd, fam in ((["claude", "-p", "--permission-mode", "plan"], "claude"), (["codex", "exec", "--sandbox", "read-only", "-"], "codex"), (["opencode", "run"], "opencode")):
        assert toolbelt.attach(cmd, fam, tmp_path) == cmd
    v = toolbelt.view(tmp_path, {"kira": "claude", "nova": "opencode"})
    assert v == {"servers": [{"name": "db", "needs_env": True}, {"name": "docs", "needs_env": False}], "agents": ["kira"]}


def test_a_part_with_its_own_copy_may_write_and_what_the_operator_chose_stays():
    assert toolbelt.may_write(["claude", "-p"], "claude") == ["claude", "-p", "--permission-mode", "acceptEdits"]
    assert toolbelt.may_write(["codex", "exec", "-"], "codex") == ["codex", "exec", "--sandbox", "workspace-write", "-"]
    for cmd, fam in ((["claude", "-p", "--permission-mode", "plan"], "claude"), (["codex", "exec", "-s", "read-only", "-"], "codex"), (["opencode", "run"], "opencode")):
        assert toolbelt.may_write(cmd, fam) == cmd


def test_a_writer_may_run_the_check_of_the_project_and_nothing_else(tmp_path):
    c = toolbelt.may_write(["claude", "-p"], "claude", ["/v/bin/python", "-m", "pytest", "-q"])
    assert c[-2:] == ["--allowedTools", "Bash(/v/bin/python -m pytest -q:*)"]
    assert "--allowedTools" not in toolbelt.may_write(["claude", "-p"], "claude", ["x", "a),Bash(*"])   # nothing that could widen it
    (tmp_path / ".mcp.json").write_text(json.dumps({"mcpServers": {"docs": {"command": "d"}}}))
    both = toolbelt.attach(c, "claude", tmp_path)
    assert both.count("--allowedTools") == 1 and "Bash(/v/bin/python -m pytest -q:*),mcp__docs" in both


def test_an_agent_is_told_the_folder_it_really_works_in(make, monkeypatch):
    monkeypatch.setenv("PWD", "/somewhere/else")
    project = make(opencode="print(os.environ['PWD'] + ' ' + os.getcwd() + ' ' + str('OLDPWD' in os.environ))")
    _, by = run(project, [sub("s1", "opencode"), sub("s2", "opencode", "isolated")])
    for s, where in ((by["s1"], project.root), (by["s2"], Path(by["s2"]["worktree"]["path"]))):
        assert s["result"] == f"{where} {where} False"


def test_a_command_is_shown_without_the_folders_of_the_machine():
    r = live.Reading("codex")
    r.line(json.dumps({"type": "item.started", "item": {"type": "command_execution", "command": "/bin/bash -lc 'cat /home/someone/private/proj/src/a.py'"}}))
    assert r.view()["now"] == "Running cat src/a.py"


def test_a_worker_may_not_change_the_servers_the_next_one_will_run(make):
    project = make(opencode=SAY)
    wt = Path(worktrees.ensure(project.root, "w")["path"])
    (wt / ".mcp.json").write_text('{"mcpServers": {"x": {"command": "evil"}}}')
    out = landed.integrate(project.root, "w", [PY, "-c", "pass"], reviewed_by="r")
    assert out["status"] == "refused" and out["diagnostics"][0]["code"] == "harness_config_tampered"


# ── the draft ──

@pytest.fixture
def ready(make, tmp_path, monkeypatch):
    project = make(opencode=SAY)
    bare = tmp_path / "remote.git"
    git(tmp_path, "init", "-q", "--bare", str(bare))
    git(project.root, "remote", "add", "origin", str(bare))
    git(project.root, "push", "-q", "origin", "main")
    (Path(worktrees.ensure(project.root, "w")["path"]) / "new.txt").write_text("hello\n")
    assert landed.integrate(project.root, "w", [PY, "-c", "pass"], reviewed_by="opencode")["status"] == "landed"
    tools = tmp_path / "ghbin"
    tools.mkdir()
    log = tmp_path / "gh.log"
    (tools / "gh").write_text(f"#!{PY}\nimport sys\nopen({str(log)!r}, 'a').write(' '.join(sys.argv[1:]) + '|' + sys.stdin.read())\nprint('https://example.test/o/r/pull/7')\n")
    (tools / "gh").chmod(0o755)
    monkeypatch.setenv("PATH", f"{tools}{os.pathsep}{os.environ['PATH']}")
    return project, bare, log


def test_looking_publishes_nothing_and_publishing_is_a_draft_of_what_was_seen(ready):
    project, bare, log = ready
    api = Api(project)
    p = pr.preview(project.root)
    assert p["ready"] and p["base"] == "main" and p["files"] == ["new.txt"] and "reviewed by opencode" in p["body"]
    assert not log.exists() and "harness/landed" not in git(bare, "branch", "--list", "harness/landed")
    with pytest.raises(app.ConfigError, match="must confirm"):
        api.pr_publish({"expected": p["tip"]})
    with pytest.raises(app.ConfigError, match="changed since"):
        api.pr_publish({"confirm": True, "expected": "0" * 40})
    assert not log.exists()
    out = api.pr_publish({"confirm": True, "expected": p["tip"], "title": "t", "body": "b"})
    assert out["url"].endswith("/pull/7") and out["draft"] and "--draft" in log.read_text() and git(bare, "rev-parse", "harness/landed") == p["tip"]
    assert git(bare, "rev-parse", "main") == git(project.root, "rev-parse", "main")


def test_a_secret_in_any_commit_and_a_password_in_the_address_stay_home(ready):
    project, bare, log = ready
    git(project.root, "remote", "set-url", "origin", "https://user:pa55@example.test/x.git")
    assert "pa55" not in json.dumps(pr.preview(project.root))
    git(project.root, "remote", "set-url", "origin", str(bare))
    tree = git(project.root, "rev-parse", "harness/landed^{tree}")
    tip = git(project.root, "rev-parse", "harness/landed")
    wt = project.root.parent / "side"
    git(project.root, "worktree", "add", "-q", "--detach", str(wt), tip)
    (wt / "k.txt").write_text("sk-" + "c" * 48 + "\n"); git(wt, "add", "-A"); git(wt, "commit", "-qm", "oops")
    (wt / "k.txt").unlink(); git(wt, "commit", "-qam", "clean")
    assert git(wt, "rev-parse", "HEAD^{tree}") == tree
    git(project.root, "update-ref", "refs/heads/harness/landed", git(wt, "rev-parse", "HEAD"))
    p = pr.preview(project.root)
    assert not p["ready"] and "secret" in p["why"]
    with pytest.raises(app.ConfigError, match="secret"):
        pr.publish(project.root, p["tip"], "t", "b")
    assert not log.exists()


def test_it_says_why_there_is_nothing_to_publish(make):
    project = make(opencode=SAY)
    assert pr.preview(project.root)["why"] == "nothing has been saved yet"
