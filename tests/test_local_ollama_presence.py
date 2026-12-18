import json
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from caos_harness import app, providers
from caos_harness.web import office_presence
from caos_harness.web.server import Api, make_handler


def _make_local_project(tmp_path):
    app.init(tmp_path)
    with open(tmp_path / "harness.toml", "a", encoding="utf-8") as f:
        f.write(
            '[agents.llama]\n'
            'command = ["ollama", "run", "llama3.2:3b"]\n'
            '[agents.qwen]\n'
            'command = ["ollama", "run", "qwen2.5:7b"]\n'
        )
    return app.load(tmp_path / "harness.toml")


def test_probe_ollama_ps_and_providers_running_models_safe_offline(tmp_path, monkeypatch):
    # Closed loopback port returns offline cleanly within short timeout
    res_off = providers.probe_ollama_ps([{"id": "local", "url": "http://127.0.0.1:9"}], timeout=0.05)
    assert res_off["online"] is False
    assert res_off["models"] == []

    class OllamaMockHandler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path == "/api/tags":
                body = {"models": [{"name": "qwen2.5:7b", "size": 1000, "details": {"parameter_size": "7B"}}]}
            elif self.path == "/api/ps":
                body = {"models": [{"name": "qwen2.5:7b", "model": "qwen2.5:7b", "size_vram": 500}]}
            else:
                self.send_response(404)
                self.end_headers()
                return
            blob = json.dumps(body).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(blob)))
            self.end_headers()
            self.wfile.write(blob)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), OllamaMockHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        app.init(tmp_path)
        project = app.load(tmp_path / "harness.toml")
        monkeypatch.setattr(providers, "ollama_hosts", lambda root=None: [{"id": "local", "label": "Local", "url": url}])
        api = Api(project)
        try:
            info = api.providers_info()
            ollama = info["providers"][0]
            assert ollama["id"] == "ollama"
            assert ollama["status"] == "online"
            assert ollama["models"] == ["qwen2.5:7b"]
            assert ollama["running_models"] == ["qwen2.5:7b"]
            assert ollama["running_model_details"][0]["size_vram"] == 500
        finally:
            api.shutdown()
    finally:
        srv.shutdown()
        srv.server_close()


def test_console_ollama_run_surfaces_in_presence_state_overview_and_sse(tmp_path, monkeypatch):
    monkeypatch.setattr(office_presence, "_processes", lambda: {})
    monkeypatch.setattr(office_presence, "_herdr", lambda args: None)
    monkeypatch.setattr(office_presence, "_read_snapshot", lambda: {"ok": False})
    monkeypatch.setattr(office_presence, "_ollama_ps", lambda hosts=None, timeout=0.35: {"online": False, "models": [], "details": [], "hosts": []})

    entered = threading.Event()
    release = threading.Event()

    class BlockingOllamaChat:
        def __init__(self, model: str, **kw):
            self.model = model

        def chat(self, messages, tools=None):
            entered.set()
            release.wait(timeout=5)
            return {"role": "assistant", "content": "listo"}

    monkeypatch.setattr("caos_harness.engines.workstation.OllamaChat", BlockingOllamaChat)

    project = _make_local_project(tmp_path)
    api = Api(project)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(api))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    sse_events: list[str] = []

    def _read_sse():
        try:
            with urllib.request.urlopen(base + "/api/events", timeout=5) as resp:
                for raw in resp:
                    line = raw.decode("utf-8", errors="ignore").strip()
                    if line.startswith("data: "):
                        payload = line[6:]
                        sse_events.append(payload)
                        if len(sse_events) >= 2 and json.loads(payload).get("runs", 0) > 0:
                            break
        except Exception:
            pass

    try:
        # Prime presence cache before Console Run starts
        p0 = api.office_presence()
        assert p0["queues"]["qwen"]["status"] == "sin_senal"

        sse_thread = threading.Thread(target=_read_sse, daemon=True)
        sse_thread.start()
        deadline = time.monotonic() + 2.0
        while not sse_events and time.monotonic() < deadline:
            time.sleep(0.02)

        sess = api.session_create({})
        res = api.session_add_message(
            sess["id"],
            {"content": "hola qwen", "target_kind": "model", "target": "qwen2.5:7b", "provider": "ollama", "mode": "plan"},
        )
        assert res["run_id"]
        assert entered.wait(timeout=3.0)

        # Immediate presence cache invalidation on bus.versions("board", "runs") change
        p1 = api.office_presence()
        assert p1["queues"]["qwen"]["status"] == "trabajando"
        assert p1["queues"]["qwen"]["source"] == "consola en curso"

        st1 = api.state()
        qwen_agent = next(a for a in st1["agents"] if a["name"] == "qwen")
        assert qwen_agent["working"] >= 1
        assert any(lr["id"] == res["run_id"] and lr["agent"] == "qwen" for lr in st1["active_local_runs"])

        ov1 = api.run_overview()
        qwen_station = next(s for s in ov1["stations"] if s["name"] == "qwen")
        assert qwen_station["running"] is True
        assert qwen_station["live"]["run_id"] == res["run_id"]
        assert qwen_station["live"]["model"] == "qwen2.5:7b"

        release.set()
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            snap = api.run_detail(res["run_id"])
            if snap and snap["status"] == "completed":
                break
            time.sleep(0.02)
        assert api.run_detail(res["run_id"])["status"] == "completed"

        p2 = api.office_presence()
        assert p2["queues"]["qwen"]["status"] == "sin_senal"
        st2 = api.state()
        assert next(a for a in st2["agents"] if a["name"] == "qwen")["working"] == 0
        assert st2["active_local_runs"] == []
        ov2 = api.run_overview()
        assert next(s for s in ov2["stations"] if s["name"] == "qwen")["live"] is None

        sse_thread.join(timeout=2.0)
        assert len(sse_events) >= 2
        first_v = json.loads(sse_events[0])
        last_v = json.loads(sse_events[-1])
        assert last_v["runs"] > first_v["runs"]
    finally:
        release.set()
        api.shutdown()
        srv.shutdown()
        srv.server_close()


def test_local_agent_te_necesita_for_board_review_and_console_approval(tmp_path, monkeypatch):
    monkeypatch.setattr(office_presence, "_processes", lambda: {})
    monkeypatch.setattr(office_presence, "_herdr", lambda args: None)
    monkeypatch.setattr(office_presence, "_read_snapshot", lambda: {"ok": False})
    ps_state = {"online": True, "models": ["qwen2.5:7b"], "details": [], "hosts": []}
    monkeypatch.setattr(office_presence, "_ollama_ps", lambda hosts=None, timeout=0.35: ps_state)

    project = _make_local_project(tmp_path)
    api = Api(project)
    try:
        # 1. Board task delivered on qwen while /api/ps still reports qwen2.5:7b loaded (keep_alive)
        class _NoopDispatcher:
            def is_idle(self, agent):
                return True

            def send(self, agent, text):
                pass

        tid = api.add({"text": "revisa esto", "queue": "qwen"})["id"]
        assert project.board.assign(tid, "qwen", _NoopDispatcher()).ok
        assert project.board.deliver(tid, "resultado local")
        p_rev = api.office_presence()
        assert p_rev["queues"]["qwen"]["status"] == "te_necesita"

        api.review(tid, {"verdict": "verify", "note": "verificando"})
        assert api.office_presence()["queues"]["qwen"]["status"] == "te_necesita"

        api.review(tid, {"verdict": "ok", "note": "aprobado"})
        assert api.office_presence()["queues"]["qwen"]["status"] == "trabajando"  # falls back to /api/ps keep_alive

        ps_state["models"] = []
        ps_state["online"] = False
        assert api.office_presence(max_age=0)["queues"]["qwen"]["status"] == "sin_senal"

        # 2. Console act-mode Ollama Run awaiting approval -> te_necesita
        entered = threading.Event()
        release = threading.Event()

        class ToolApprovalChat:
            def __init__(self, model: str, **kw):
                self.model = model

            def chat(self, messages, tools=None):
                entered.set()
                release.wait(timeout=5)
                return {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {"id": "tc1", "function": {"name": "write_file", "arguments": json.dumps({"path": "out.txt", "content": "hi"})}}
                    ],
                }

        monkeypatch.setattr("caos_harness.engines.workstation.OllamaChat", ToolApprovalChat)
        sess = api.session_create({})
        api.commands_on.add(sess["id"])
        res = api.session_add_message(
            sess["id"],
            {"content": "escribe out.txt", "target_kind": "model", "target": "qwen2.5:7b", "provider": "ollama", "mode": "act"},
        )
        assert entered.wait(timeout=3.0)
        release.set()

        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            snap = api.run_detail(res["run_id"])
            if snap and snap["status"] == "awaiting_approval":
                break
            time.sleep(0.02)
        assert api.run_detail(res["run_id"])["status"] == "awaiting_approval"

        p_app = api.office_presence()
        assert p_app["queues"]["qwen"]["status"] == "te_necesita"
        assert "consola esperando aprobación" in (p_app["queues"]["qwen"]["source"] or "")
    finally:
        api.shutdown()
