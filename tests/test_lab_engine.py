"""What the lab asks of the engine: closing what never answered, editing a plan in motion, naming tasks, checking the tests, starting Ollama."""
import json
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from types import SimpleNamespace

import pytest
from caos_harness import app, orchestrator
from caos_harness.validation import mutation
from caos_harness.web import server
from caos_harness.web.server import Api, NotFound, make_handler


@pytest.fixture
def project(tmp_path):
    app.init(tmp_path)
    with open(tmp_path / "harness.toml", "a") as f:
        f.write('\n[agents.lead]\ncommand = ["cat"]\n[agents.slow]\ncommand = ["sh", "-c", "sleep 30"]\n[agents.quick]\ncommand = ["cat"]\n[agents.mute]\ncommand = ["true"]\n[agents.bad]\ncommand = ["sh", "-c", "exit 3"]\n')
    return app.load(tmp_path / "harness.toml")


def wait_for(cond, seconds=15):
    end = time.time() + seconds
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.02)
    return False


def sub(sid, agent, deps=()):
    return {"id": sid, "title": sid, "agent": agent, "mode": "readonly", "skill": None, "depends_on": list(deps), "task": f"do {sid}", "criteria": "", "scout": False}


def start(project, subs, again=True, cap=None):
    run = orchestrator.OrchestrationRun(project, {"goal": "a goal", "orchestrator": "lead", "subtasks": subs, "again": again, **({"cap": cap} if cap else {})})
    th = threading.Thread(target=run.execute, daemon=True)
    th.start()
    return run, th, lambda sid: next(s for s in run.subs if s["id"] == sid)["state"]


def test_one_subtask_is_stopped_and_the_rest_of_the_plan_goes_on(project):
    run, th, state = start(project, [sub("s1", "slow"), sub("s2", "quick"), sub("s3", "lead", ["s1"])])
    assert wait_for(lambda: state("s1") == "running" and state("s2") == "delivered")
    t0 = time.time()
    run.cancel_sub("s1")
    th.join(10)
    assert not th.is_alive() and time.time() - t0 < 8                      # its process was ended, not waited for
    assert (state("s1"), state("s2"), state("s3")) == ("cancelled", "delivered", "cancelled")
    by = {r["text"].split(" (")[0]: r for r in project.board.rows()}
    assert by["do s1"]["status"] == "discarded" and by["do s2"]["result"] is not None   # stopped on purpose: it does not wait in a queue
    assert run.phase != "delegating"
    with pytest.raises(app.ConfigError, match="no longer handing out work"):
        run.retry_sub("s1")


def test_a_failed_subtask_is_given_to_another_agent_and_what_waited_for_it_runs(project):
    run, th, state = start(project, [sub("s0", "slow"), sub("s1", "bad"), sub("s2", "quick", ["s1"])])
    assert wait_for(lambda: state("s1") == "failed" and state("s2") == "cancelled")
    with pytest.raises(app.ConfigError, match="no agent ghost"):
        run.retry_sub("s1", "ghost")
    with pytest.raises(app.ConfigError, match="no subtask"):
        run.retry_sub("s9")
    run.retry_sub("s1", "quick")
    assert wait_for(lambda: (state("s1"), state("s2")) == ("delivered", "delivered"))
    row = next(r for r in project.board.rows() if r["text"].startswith("do s1"))
    assert row["agent"] == "quick" and row["status"] == "sent"
    with pytest.raises(app.ConfigError, match="only one that has not delivered"):
        run.retry_sub("s1")
    run.cancel()
    th.join(10)
    assert not th.is_alive()


def test_stopping_the_whole_plan_also_ends_what_runs(project):
    run, th, state = start(project, [sub("s1", "slow"), sub("s2", "quick", ["s1"])])
    assert wait_for(lambda: state("s1") == "running")
    run.cancel()
    th.join(8)
    assert not th.is_alive() and state("s1") == "cancelled" and state("s2") == "cancelled" and run.status == "stopped"


def test_a_finished_plan_stays_in_sight_until_its_result_is_decided(project):
    api = Api(project)
    run, th, _ = start(project, [sub("s1", "quick"), sub("s2", "lead", ["s1"])])
    api.runs[run.id] = run
    th.join(15)
    run.status = "completed"
    out = api.office_orchestration()
    assert out["runs"] == [] and out["finished"][0]["goal"] == "a goal" and out["finished"][0]["subtasks"][1]["depends_on"] == ["s1"]
    assert set(out["finished"][0]["subtasks"][0]) == {"id", "agent", "title", "state", "task_id", "depends_on", "mode", "empty", "tried", "check", "race"}
    project.board.review(run.parent_id, "ok")
    assert api.office_orchestration()["finished"] == []


def stuck(project, agent="slow"):
    tid = project.board.add("a task that never came back", queue=agent)
    with project.board._write():
        project.board.conn.execute("UPDATE tasks SET status='sending', agent=?, sent_at=1 WHERE id=?", (agent, tid))
    return tid


@pytest.mark.parametrize("how,status", [("retry", "pending"), ("fail", "sent"), ("discard", "discarded")])
def test_a_task_that_never_answered_can_be_closed(project, how, status):
    api, tid = Api(project), stuck(project)
    assert api.close_stalled(tid, {"how": how}) == {"id": tid, "how": how}
    row = project.board.get(tid)
    assert row["status"] == status and api.state()["running_tasks"] == []
    assert (api.task(tid)["state"], row["queue"]) == {"retry": ("pending", "slow"), "fail": ("superseded", "slow"), "discard": ("discarded", "slow")}[how]
    with pytest.raises(app.ConfigError, match="not one that stopped answering"):
        api.close_stalled(tid, {"how": how})


def test_a_task_somebody_is_running_is_never_closed_as_stalled(project):
    api, tid = Api(project), stuck(project)
    for mark in (project._busy.add, ):
        mark("slow")
        with pytest.raises(app.ConfigError, match="working now"):
            api.close_stalled(tid, {"how": "fail"})
        project._busy.discard("slow")
    project._reserved.add(tid)
    with pytest.raises(app.ConfigError, match="working now"):
        api.close_stalled(tid, {"how": "discard"})
    project._reserved.discard(tid)
    for body in ({}, {"how": "ok"}):
        with pytest.raises(app.ConfigError):
            api.close_stalled(tid, body)
    with pytest.raises(NotFound):
        api.close_stalled(999, {"how": "fail"})
    assert project.board.get(tid)["status"] == "sending"


def test_a_title_is_only_for_people(project):
    api, seen = Api(project), []
    tid = project.board.add("a long instruction", queue="quick")
    assert api.rename_task(tid, {"title": "  Short\nname "})["title"] == "Short name"
    assert api.state()["tasks"][0]["title"] == "Short name"
    app.run_task(project, tid, SimpleNamespace(is_idle=lambda a: True, send=lambda a, t: seen.append(t), outputs={}))
    assert seen and "Short name" not in seen[0] and "a long instruction" in seen[0]
    assert api.rename_task(tid, {"title": ""})["title"] is None
    with pytest.raises(app.ConfigError):
        api.rename_task(tid, {"title": 3})


def test_the_engine_says_what_it_can_do_and_if_its_code_is_older_than_the_one_on_disk(project):
    api = Api(project)
    e = api.state()["engine"]
    assert set(e["features"]) >= {"trust", "tasks-run", "stalled", "plan-edit"}
    api.started = 0.0
    assert api.state()["engine"]["stale"] is True
    api.started = time.time() + 60
    assert api.state()["engine"]["stale"] is False


def test_the_check_of_the_tests_runs_only_on_the_harness_itself(project):
    with pytest.raises(app.ConfigError, match="its own folder"):
        Api(project).mutation_start()


def test_the_check_reports_progress_and_can_be_stopped(project, monkeypatch):
    api = Api(project)
    monkeypatch.setattr(mutation, "ROOT", project.root)
    real = subprocess.Popen
    script = "import time\nprint('PROGRESS 3/26', flush=True)\ntime.sleep(30)"
    monkeypatch.setattr(server.subprocess, "Popen", lambda cmd, **k: real([sys.executable, "-c", script], **k))
    api.mutation_start()
    assert wait_for(lambda: api.mutation_state()["done"] == 3 and api.mutation_state()["total"] == 26)
    with pytest.raises(app.ConfigError, match="already running"):
        api.mutation_start()
    assert api.office_lab()["check"]["running"] is True
    api.mutation_stop()
    assert wait_for(lambda: not api.mutation_state()["running"])
    assert api.mutation_state()["error"] == "stopped"
    with pytest.raises(app.ConfigError, match="not running"):
        api.mutation_stop()


def test_mutation_run_tells_how_far_it_is(monkeypatch, tmp_path):
    monkeypatch.setattr(mutation, "ROOT", tmp_path)
    for target in {mutation.PIPELINE, mutation.BOARD, mutation.ROUTER}:
        (tmp_path / target).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / target).write_text("nothing to break")
    seen = []
    assert len(mutation.run(lambda k, n: seen.append((k, n)))) == 26 and seen[0] == (0, 26) and seen[-1] == (25, 26)


def test_ollama_is_started_by_its_service_and_a_refusal_is_told(project, monkeypatch):
    api, calls = Api(project), []
    monkeypatch.setattr(server.shutil, "which", lambda n: f"/usr/bin/{n}")

    def run(cmd, **k):
        calls.append(cmd)
        return SimpleNamespace(returncode=0 if cmd[1] == "cat" or not refuse else 1)
    refuse = False
    monkeypatch.setattr(server.subprocess, "run", run)
    assert api.ollama_start() == {"started": True, "how": "service"} and calls[-1] == ["systemctl", "start", "ollama.service"]
    refuse = True
    with pytest.raises(app.ConfigError, match="sudo systemctl start ollama"):
        api.ollama_start()
    monkeypatch.setattr(server.shutil, "which", lambda n: None)
    with pytest.raises(app.ConfigError, match="not installed"):
        api.ollama_start()


def test_every_new_write_has_the_same_guard(project):
    api = Api(project)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(api))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        for path in ("/api/task/1/stalled", "/api/task/1/title", "/api/mutation/run", "/api/mutation/stop", "/api/ollama/start", f"/api/orchestrate/{'a' * 32}/s1/cancel"):
            req = urllib.request.Request(f"http://127.0.0.1:{srv.server_address[1]}{path}", data=b"{}", method="POST")
            with pytest.raises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(req, timeout=5)
            assert e.value.code == 403, path
        req = urllib.request.Request(f"http://127.0.0.1:{srv.server_address[1]}/api/orchestrate/{'a' * 32}/s1/retry", data=json.dumps({}).encode(), headers={"X-Harness": "1", "Content-Type": "application/json"}, method="POST")
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(req, timeout=5)
        assert e.value.code == 404
    finally:
        srv.shutdown()
        srv.server_close()


def test_a_delivery_with_nothing_in_it_is_told_apart(project):
    api = Api(project)
    run, th, _ = start(project, [sub("s1", "mute"), sub("s2", "quick")], again=False)
    api.runs[run.id] = run
    th.join(15)
    run.status = "completed"
    assert [s["empty"] for s in api.office_orchestration()["finished"][0]["subtasks"]] == [True, False]
    by = {t["text"].split(" (")[0]: t["empty"] for t in api.state()["tasks"]}
    assert by["do s1"] is True and by["do s2"] is False


def test_a_plan_that_waits_for_approval_is_not_a_result():
    plan = "He preparado el plan de investigación en [implementation_plan.md](file:///x). Confirma si lo apruebas para proceder."
    assert orchestrator.came_back_empty(plan) and orchestrator.came_back_empty("  ")
    assert not orchestrator.came_back_empty("retry.py:9 ignores cap. I confirmed it: wait_for(10) returned 1024.")
    assert not orchestrator.came_back_empty(plan + " " + "Result: " + "x" * 900)


def test_the_next_part_gets_the_whole_report_and_the_check(tmp_path):
    from types import SimpleNamespace
    (tmp_path / "harness.toml").write_text('[landing]\nverify = ["{project}/py", "-m", "pytest"]\n')
    run = orchestrator.OrchestrationRun.__new__(orchestrator.OrchestrationRun)
    run.project = SimpleNamespace(root=tmp_path, agents={})
    report = "\n".join(f"{i}. fault {i} at line {i}" for i in range(1, 200))
    up = {"id": "s1", "title": "look", "agent": "a", "worktree": None, "result": report}
    run.subs = [up]
    _, extra = run._upstream({"depends_on": ["s1"], "worktree": None, "note": ""})
    assert report in extra and "cut here" not in extra
    up["result"] = "x" * 9000
    assert "cut here: 8000 of 9000" in run._upstream({"depends_on": ["s1"], "worktree": None, "note": ""})[1]
    assert f"{tmp_path}/py -m pytest" in run._own_check()
