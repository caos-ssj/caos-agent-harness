import json
import re
import subprocess
import sys
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from caos_harness import app
from caos_harness.web.server import Api, make_handler

ROOT = Path(__file__).resolve().parent.parent


def test_office_lab_endpoint_returns_real_mutations_and_repo_test_counts(tmp_path):
    app.init(tmp_path)
    api = Api(app.load(tmp_path / "harness.toml"))
    object.__setattr__(api.p, "root", ROOT)   # this repository's own report, with a board of its own in tmp_path
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(api))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        with urllib.request.urlopen(base + "/api/office/lab") as resp:
            assert resp.status == 200
            payload = json.loads(resp.read())
    finally:
        srv.shutdown()
        srv.server_close()

    mutation = payload["mutation"]
    assert mutation["caught"] == 26
    assert mutation["total"] == 26
    assert mutation["source"] == "reports/validation/mutation.md"
    assert mutation["groups"] == {"pipeline": 11, "board": 8, "router": 7}
    items = mutation["items"]
    assert len(items) == 26
    assert items[0] == {
        "id": 1,
        "group": "pipeline",
        "label": "umbral de confianza a 0",
        "status": "detectada",
    }
    assert items[11]["group"] == "board"
    assert items[11]["label"].startswith("tablero:")
    assert items[19]["group"] == "router"
    assert items[19]["label"].startswith("router:")
    assert all(item["status"] == "detectada" for item in items)

    report_text = (ROOT / "reports" / "validation" / "mutation.md").read_text(encoding="utf-8")
    for item in items:
        assert item["label"] in report_text

    tests = payload["tests"]
    assert tests["source"] == "tests/"
    assert tests["pytest_count"] >= 491
    assert tests["vitest_count"] >= 83

    collected = subprocess.run(
        [sys.executable, "-m", "pytest", "--collect-only", "-q", "-p", "no:cacheprovider"],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    match = re.search(r"(\d+)\s+tests?\s+collected", collected.stdout)
    assert match is not None
    assert tests["pytest_count"] == int(match.group(1))


def test_office_lab_parses_project_reports_and_tests_dynamically(tmp_path):
    app.init(tmp_path)
    (tmp_path / "reports" / "validation").mkdir(parents=True)
    (tmp_path / "reports" / "validation" / "mutation.md").write_text(
        "# Pruebas\n\nDetectadas: **2/3**\n\n| Mutación | Resultado |\n|---|---|\n"
        "| umbral alpha | detectada |\n"
        "| tablero: cola ocupada | SOBREVIVE |\n"
        "| router: ignora latencia | detectada |\n",
        encoding="utf-8",
    )
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "test_sample.py").write_text(
        "def test_one():\n    assert True\n\ndef test_two():\n    assert True\n",
        encoding="utf-8",
    )
    (tmp_path / "web" / "src").mkdir(parents=True)
    (tmp_path / "web" / "src" / "sample.test.ts").write_text(
        "it('a', () => {});\ntest('b', () => {});\n",
        encoding="utf-8",
    )

    api = Api(app.load(tmp_path / "harness.toml"))
    lab = api.office_lab()
    assert lab["mutation"]["caught"] == 2
    assert lab["mutation"]["total"] == 3
    assert lab["mutation"]["groups"] == {"pipeline": 1, "board": 1, "router": 1}
    assert [it["label"] for it in lab["mutation"]["items"]] == [
        "umbral alpha",
        "tablero: cola ocupada",
        "router: ignora latencia",
    ]
    assert lab["tests"]["pytest_count"] == 2
    assert lab["tests"]["vitest_count"] == 2


def test_state_quality_mutation_contract_remains_unchanged(tmp_path):
    app.init(tmp_path)
    api = Api(app.load(tmp_path / "harness.toml"))
    q = api.state()["quality"]
    assert q["mutation"] == {"caught": 26, "total": 26, "source": "make mutation"}


def test_office_lab_shows_nothing_for_a_project_without_report_or_tests(tmp_path):
    """The harness's own 26/26 and test counts must never appear as if they were another project's."""
    app.init(tmp_path)
    lab = Api(app.load(tmp_path / "harness.toml")).office_lab()
    assert (lab["mutation"]["caught"], lab["mutation"]["total"], lab["mutation"]["items"]) == (0, 0, [])
    assert (lab["tests"]["pytest_count"], lab["tests"]["vitest_count"]) == (0, 0)


def test_router_says_when_its_figures_are_not_this_projects(tmp_path):
    app.init(tmp_path)
    assert Api(app.load(tmp_path / "harness.toml")).router_table()["source"] == "reference"


def test_one_local_model_can_be_asked_alone(tmp_path):
    from caos_harness import providers
    out = providers.compare("hi", [{"provider": "ollama", "model": "m:1b"}], root=tmp_path, transport=lambda *a, **k: (_ for _ in ()).throw(OSError("off")))
    assert len(out) == 1 and out[0]["model"] == "m:1b"


def test_an_old_open_task_still_travels_on_a_long_board(tmp_path):
    app.init(tmp_path)
    api = Api(app.load(tmp_path / "harness.toml"))
    first = api.p.board.add("old and still pending", "echo")
    for i in range(420):
        api.p.board.discard(api.p.board.add(f"task {i}", "echo"))
    ids = {t["id"] for t in api.state()["tasks"]}
    assert first in ids and len(ids) == 401
