import sqlite3

from caos_harness.board.core import Board


def test_research_migrates_existing_tasks_idempotently(tmp_path):
    path = tmp_path / 'board.db'
    with sqlite3.connect(path) as db:
        db.execute('CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, created REAL NOT NULL, status TEXT NOT NULL DEFAULT "pending", queue TEXT, skill TEXT, agent TEXT, sent_at REAL, result TEXT, review TEXT, review_note TEXT, reviewed_at REAL)')
        db.execute('INSERT INTO tasks (text, created, queue) VALUES ("Investigar sin etiqueta", 1, "claude")')
    board = Board(path)
    assert board.get(1)['research'] == 0
    task_id = board.add('Consulta', queue='claude', research=True)
    assert board.get(task_id)['research'] == 1
    board.close()
    board = Board(path)
    assert board.get(1)['research'] == 0
    assert board.get(task_id)['research'] == 1
    board.close()
