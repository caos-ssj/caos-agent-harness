"""Regression tests for project and board SQLite resource lifetime."""
import gc
import sqlite3
import weakref

import pytest

from caos_harness import app


def test_board_closes_connections_when_unreferenced(tmp_path):
    app.init(tmp_path)
    enabled = gc.isenabled()
    gc.disable()
    try:
        project = app.load(tmp_path / 'harness.toml')
        board = project.board
        connection = board.conn
        trace_connection = board.trace.db
        board_ref = weakref.ref(board)
        del project
        # A retained board remains usable even after its project is gone.
        assert connection.execute('SELECT 1').fetchone()[0] == 1
        del board
        assert board_ref() is None
        with pytest.raises(sqlite3.ProgrammingError):
            connection.execute('SELECT 1')
        with pytest.raises(sqlite3.ProgrammingError):
            trace_connection.execute('SELECT 1')
    finally:
        if enabled:
            gc.enable()


def test_board_explicit_close_is_idempotent(tmp_path):
    app.init(tmp_path)
    board = app.load(tmp_path / 'harness.toml').board
    board.close()
    board.close()


def test_external_trace_survives_board_collection(tmp_path):
    app.init(tmp_path)
    project = app.load(tmp_path / 'harness.toml')
    board = project.board
    trace = board.trace
    board_ref = weakref.ref(board)
    del project, board
    assert board_ref() is None
    trace.event('run', 'agent', 'final', status='answered')
    assert trace.timeline('run')[0]['status'] == 'answered'
    trace.close()


def test_presence_history_closes_sqlite_on_success_and_error(monkeypatch, tmp_path):
    from caos_harness.web import office_presence
    path = tmp_path / 'history.db'
    original_connect = sqlite3.connect
    with original_connect(path) as conn:
        conn.execute('CREATE TABLE transitions (pane TEXT, name TEXT, too TEXT, t REAL)')
        conn.execute('CREATE TABLE stays (agent TEXT, room TEXT, start REAL, end REAL)')
        conn.execute("INSERT INTO transitions VALUES ('w1:p1', 'agent', 'idle', 1)")
    opened = []
    class TrackingConnection(sqlite3.Connection):
        def close(self):
            opened.append('closed')
            super().close()
    def tracked(*args, **kwargs):
        return original_connect(*args, **kwargs, factory=TrackingConnection)
    monkeypatch.setattr(office_presence.sqlite3, 'connect', tracked)
    assert office_presence._history(path)['w1:p1']['name'] == 'agent'
    assert opened == ['closed']
    assert office_presence._history(tmp_path / 'missing.db') == {}
    broken = tmp_path / 'broken.db'
    original_connect(broken).close()
    assert office_presence._history(broken) == {}
    assert opened == ['closed', 'closed']


def test_metrics_commit_and_close_connection(monkeypatch, tmp_path):
    from caos_harness import metrics
    original_connect = sqlite3.connect
    closed = []
    class TrackingConnection(sqlite3.Connection):
        def close(self):
            closed.append(True)
            super().close()
    def tracked(*args, **kwargs):
        return original_connect(*args, **kwargs, factory=TrackingConnection)
    db = tmp_path / 'telemetry.db'
    monkeypatch.setattr(metrics, '_db_path', lambda: db)
    monkeypatch.setattr(metrics.sqlite3, 'connect', tracked)
    metrics.record_run(tmp_path, 'ollama', 'synthetic', 10, True)
    assert closed == [True]
    conn = original_connect(db)
    try:
        assert conn.execute('SELECT model FROM telemetry').fetchone()[0] == 'synthetic'
    finally:
        conn.close()


def test_api_sampler_does_not_keep_api_alive(tmp_path):
    from caos_harness.web.server import Api
    app.init(tmp_path)
    enabled = gc.isenabled()
    gc.disable()
    try:
        project = app.load(tmp_path / 'harness.toml')
        api = Api(project)
        stop = api._sampling
        ref = weakref.ref(api)
        del api
        assert ref() is None
        assert stop.is_set()
    finally:
        if enabled:
            gc.enable()
