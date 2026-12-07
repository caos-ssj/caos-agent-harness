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
