"""The harness records its own state transitions per queue (new tables in its SQLite; the agent-board's `board.db` is never touched).

`office_state_log` keeps one row per change of state; `office_state_now` keeps, per queue, the current state, since when it has
held, and when it was last seen. Duration is only claimed while observation is continuous: if the recorder was not looking for more
than `GAP` seconds, the old state is closed as `sin_senal` and a new one starts, so a stopped server never invents a duration.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

GAP = 45.0   # seconds without a sample after which continuity is lost (the sampler runs every 10 s)
SCHEMA = """
CREATE TABLE IF NOT EXISTS office_state_log (t REAL NOT NULL, queue TEXT NOT NULL, frm TEXT, too TEXT NOT NULL, source TEXT);
CREATE INDEX IF NOT EXISTS office_state_log_q ON office_state_log (queue, t);
CREATE TABLE IF NOT EXISTS office_state_now (queue TEXT PRIMARY KEY, state TEXT NOT NULL, since REAL NOT NULL, seen REAL NOT NULL, source TEXT);
"""


class StateLog:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.lock = threading.Lock()
        self.conn: sqlite3.Connection | None = None

    def _db(self) -> sqlite3.Connection:
        if self.conn is None:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.conn = sqlite3.connect(str(self.path), check_same_thread=False, timeout=5)
            self.conn.execute("PRAGMA busy_timeout=5000")
            self.conn.executescript(SCHEMA)
        return self.conn

    def record(self, queue: str, state: str, now: float | None = None, source: str | None = None) -> dict:
        """Notes one observation. Returns {'since': float, 'exact': bool, 'previous': str|None}: `exact` is True only when the state
        has been observed without a gap since `since`."""
        now = time.time() if now is None else now
        with self.lock:
            try:
                db = self._db()
                row = db.execute("SELECT state, since, seen FROM office_state_now WHERE queue=?", (queue,)).fetchone()
                if row and row[0] == state and 0 <= now - row[2] <= GAP:
                    db.execute("UPDATE office_state_now SET seen=?, source=? WHERE queue=?", (now, source, queue))
                    db.commit()
                    return {"since": row[1], "exact": True, "previous": None}
                frm = row[0] if row else None
                if row and now - row[2] > GAP and row[0] != "sin_senal":
                    db.execute("INSERT INTO office_state_log VALUES (?,?,?,?,?)", (row[2], queue, row[0], "sin_senal", "sin observación"))
                    frm = "sin_senal"
                db.execute("INSERT INTO office_state_log VALUES (?,?,?,?,?)", (now, queue, frm, state, source))
                db.execute("INSERT OR REPLACE INTO office_state_now VALUES (?,?,?,?,?)", (queue, state, now, now, source))
                db.commit()
                return {"since": now, "exact": True, "previous": frm}
            except sqlite3.Error:
                return {"since": None, "exact": False, "previous": None}

    def recent(self, limit: int = 50) -> list[dict]:
        with self.lock:
            try:
                rows = self._db().execute("SELECT t, queue, frm, too, source FROM office_state_log ORDER BY t DESC, rowid DESC LIMIT ?", (limit,)).fetchall()
            except sqlite3.Error:
                return []
        return [{"at": t, "queue": q, "from": f, "to": s, "source": src} for t, q, f, s, src in rows]

    def close(self) -> None:
        with self.lock:
            if self.conn is not None:
                self.conn.close()
                self.conn = None
