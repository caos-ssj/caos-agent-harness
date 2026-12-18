"""Task board: one queue per agent, dispatch only to idle agents, and a review step before a task counts as done.

Lifecycle of a task:

    pending ──claim──▶ sending ──dispatch ok──▶ sent ──review──▶ ok | superseded
       ▲                  │                       │
       │                  └─ dispatch error ──────┤ (back to pending)
       └───────────── review = redo ──────────────┘ (back to its agent's queue, with the reviewer's note first)

Rules the board enforces:
  * A task is claimed with a conditional UPDATE *before* anything is sent, so two simultaneous
    assignments cannot both win.
  * A task is only dispatched to an agent that reports itself idle.
  * A dispatch that fails returns the task to the queue; a dispatch that times out stays in
    `sending`, visible, because the agent may already have received it.
  * Nothing is closed by the agent that did it: closing needs a review verdict.
"""
from __future__ import annotations

import re
import sqlite3
import threading
import time
import weakref
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Protocol

SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, created REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', queue TEXT, skill TEXT, agent TEXT, sent_at REAL,
  result TEXT, review TEXT, review_note TEXT, reviewed_at REAL);
CREATE TABLE IF NOT EXISTS transitions (t REAL, task_id INTEGER, frm TEXT, too TEXT, agent TEXT);
"""
CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")  # a newline would send half a message to a terminal; Ctrl-C would cut it
BUSY_MS = 30_000   # how long a write waits for another connection to release the file
SIDE_LABEL = re.compile(r"^\[(?:A/B MATCH · SIDE|TORNEO A/B · LADO) [AB]\]\s*")
VERDICTS = ("verify", "ok", "superseded", "redo")


class DispatchTimeout(Exception):
    """The agent did not confirm in time: it may or may not have received the task."""


class Dispatcher(Protocol):
    def is_idle(self, agent: str) -> bool: ...
    def send(self, agent: str, text: str) -> None: ...


@dataclass
class Assigned:
    ok: bool
    reason: str = ""


class SafeDispatchError(Exception):
    """A dispatch failure whose message is safe to keep in the board's reason (it never carries task text, output or a key)."""


class Board:
    def __init__(self, path: str | Path = ":memory:", clock=time.time, trace=None):
        self.on_change = None  # optional callable, run after every committed write
        self.skill_rules = None  # optional callable: name of a skill -> its rules as text, sent with the tasks that use it
        self.trace = trace  # optional traces.Trace: every transition and verdict is also written there as run "task:<id>"
        # One connection shared by the server threads, guarded by `self.lock`. Another process (the CLI, a second `serve`) may write the
        # same file: it gets BUSY_MS to finish before sqlite gives up with "database is locked".
        self.conn = sqlite3.connect(str(path), check_same_thread=False, timeout=BUSY_MS / 1000)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute(f"PRAGMA busy_timeout={BUSY_MS}")
        self.conn.executescript(SCHEMA)
        self._migrate()
        self.lock = threading.Lock()
        self.clock = clock
        # SQLite connections may otherwise remain open until cyclic GC runs.
        # The callbacks retain the resources, never the owning Board.
        self._finalize_connection = weakref.finalize(self, self.conn.close)

    def _migrate(self) -> None:
        """Adds the columns of orchestration, of the order inside a queue (`position`) and of the effort a task asks for to a board
        written by an older version. Idempotent: only what is missing is added. A task with no `position` is ordered by its id."""
        have = {r[1] for r in self.conn.execute("PRAGMA table_info(tasks)").fetchall()}
        for col, kind in (("parent_id", "INTEGER"), ("criteria", "TEXT"), ("worktree_key", "TEXT"),
                          ("position", "REAL"), ("effort", "TEXT"), ("title", "TEXT"), ("research", "INTEGER NOT NULL DEFAULT 0")):
            if col not in have:
                self.conn.execute(f"ALTER TABLE tasks ADD COLUMN {col} {kind}")
        self.conn.commit()

    @contextmanager
    def _write(self):
        """Holds the lock for one write and commits it; if anything fails half way the transaction is rolled back, so it never stays
        open holding sqlite's write lock against every other connection."""
        with self.lock:
            try:
                yield
                self.conn.commit()
            except BaseException:
                self.conn.rollback()
                raise
            cb = self.on_change
            if cb is not None:
                try:
                    cb()   # tells the dashboard's event stream that the board moved; it never reads the board back from here
                except Exception:
                    pass

    def close(self) -> None:
        """Closes the connection (and the trace's). The board is not usable afterwards."""
        with self.lock:
            self._finalize_connection()
        if self.trace:
            self.trace.close()

    # ─ writes ─
    def _move(self, task_id: int, frm: str, too: str, agent: str | None = None) -> None:
        self.conn.execute("INSERT INTO transitions VALUES (?,?,?,?,?)", (self.clock(), task_id, frm, too, agent))
        if self.trace:
            self.trace.event(f"task:{task_id}", "board", "transition", agent or "", too, f"from:{frm}" if frm else "")

    def add(self, text: str, queue: str | None = None, skill: str | None = None, parent_id: int | None = None,
            criteria: str | None = None, worktree_key: str | None = None, effort: str | None = None, research: bool = False) -> int:
        """`skill` names the role skill the agent must load first (see `caos_harness.skills`). `parent_id` groups a subtask under the task
        that split it; `criteria` is what the delivery must demonstrate; `worktree_key` names the isolated checkout it works in;
        `effort` (low, medium or high) is how hard its agent is asked to think, where the agent's tool takes that setting."""
        text = " ".join(CONTROL_RE.sub(" ", text).split())
        if not text:
            raise ValueError("empty task")
        criteria = " ".join(CONTROL_RE.sub(" ", criteria or "").split()) or None
        with self._write():
            cur = self.conn.execute("INSERT INTO tasks (text, created, queue, skill, parent_id, criteria, worktree_key, effort, research) VALUES (?,?,?,?,?,?,?,?,?)",
                                    (text, self.clock(), queue, skill, parent_id, criteria, worktree_key, effort or None, int(research)))
            self._move(cur.lastrowid, "", "pending")
        return cur.lastrowid

    def prompt_for(self, row) -> str:
        """What an agent receives for this task: the rules of its skill, what it must prove, and the task, with the note first if it was returned."""
        text = SIDE_LABEL.sub("", row["text"])   # which side of an A/B match it is stays on the board: an agent that knows it is not compared blind
        if row["review"] == "redo" and row["review_note"]:  # what to fix goes first
            note = " ".join(CONTROL_RE.sub(" ", re.sub(r"\s*\n\s*", " | ", row["review_note"].strip())).split())   # several notes, one per line, travel as one line
            text = f"Returned by the reviewer, fix this and keep what was already right: {note} — Original task: {text}"
        crit = row["criteria"] if "criteria" in row.keys() else None
        if row["skill"]:  # the rules of the skill go first, so the agent starts from the same ones every time
            rules = self.skill_rules(row["skill"]) if self.skill_rules else ""
            head = f"{rules}\n\n" if rules else f"Load the skill '{row['skill']}' before starting. "   # no rules at hand: at least its name
            text = head + (f"Acceptance criteria: {crit}. " if crit else "") + f"Task: {text}"
        elif crit:
            text = f"Acceptance criteria: {crit}. Task: {text}"
        return text

    def assign(self, task_id: int, agent: str, dispatcher: Dispatcher, on_active: Callable[[int, bool], None] | None = None) -> Assigned:
        row = self.get(task_id)
        if not row or row["status"] != "pending":
            return Assigned(False, "not_pending")
        if not dispatcher.is_idle(agent):
            return Assigned(False, "agent_busy")
        text = self.prompt_for(row)
        with self._write():  # claim before sending: atomic, only one caller wins
            claimed = self.conn.execute("UPDATE tasks SET status='sending', agent=?, sent_at=? WHERE id=? AND status='pending'",
                                        (agent, self.clock(), task_id)).rowcount
            if claimed:
                self._move(task_id, "pending", "sending", agent)
        if not claimed:
            return Assigned(False, "not_pending")
        def notify_active(active: bool) -> None:
            # A UI observer must never decide whether a dispatch succeeds.
            if on_active:
                try:
                    on_active(task_id, active)
                except Exception:
                    pass

        try:
            notify_active(True)
            dispatcher.send(agent, text)
        except DispatchTimeout:
            return Assigned(False, "dispatch_unconfirmed")  # stays in `sending`: resending could duplicate the work
        except Exception as e:
            with self._write():
                self.conn.execute("UPDATE tasks SET status='pending', agent=NULL WHERE id=? AND status='sending'", (task_id,))
                self._move(task_id, "sending", "pending", agent)
            return Assigned(False, f"dispatch_failed:{e}" if isinstance(e, SafeDispatchError) else f"dispatch_failed:{type(e).__name__}")
        finally:
            notify_active(False)
        with self._write():
            self.conn.execute("UPDATE tasks SET status='sent', review=NULL, result=NULL WHERE id=? AND status='sending'", (task_id,))
            self._move(task_id, "sending", "sent", agent)
        return Assigned(True)

    def deliver(self, task_id: int, result: str) -> bool:
        """The agent hands in its result. The task stays open until it is reviewed."""
        with self._write():
            n = self.conn.execute("UPDATE tasks SET result=? WHERE id=? AND status='sent'", (result, task_id)).rowcount
        return n == 1

    def review(self, task_id: int, verdict: str, note: str = "") -> bool:
        """`ok` and `superseded` close the task; `verify` keeps it open for a check with evidence; `redo` returns it to its agent."""
        if verdict not in VERDICTS:
            raise ValueError(f"unknown verdict: {verdict}")
        now = self.clock()
        with self._write():
            if verdict == "redo":
                n = self.conn.execute("UPDATE tasks SET status='pending', queue=COALESCE(agent, queue), review='redo', review_note=?, "
                                      "reviewed_at=? WHERE id=? AND status='sent'", (note, now, task_id)).rowcount
                if n:
                    self._move(task_id, "sent", "pending")
            elif verdict == "verify":
                n = self.conn.execute("UPDATE tasks SET review='verify', review_note=?, reviewed_at=? WHERE id=? AND status='sent' "
                                      "AND (review IS NULL OR review='verify')", (note, now, task_id)).rowcount
            else:
                n = self.conn.execute("UPDATE tasks SET review=?, review_note=?, reviewed_at=? WHERE id=? AND status='sent'",
                                      (verdict, note, now, task_id)).rowcount
        if n and self.trace:
            self.trace.event(f"task:{task_id}", "review", "verdict", "", verdict, note)
        return n == 1

    def requeue(self, task_id: int, queue: str) -> bool:
        """Moves a task that has not been sent to another queue. A task being sent, delivered or closed stays where it is:
        the claim made when it was sent is never undone from here."""
        with self._write():
            row = self.conn.execute("SELECT queue FROM tasks WHERE id=? AND status='pending'", (task_id,)).fetchone()
            if not row or row["queue"] == queue:
                return False
            n = self.conn.execute("UPDATE tasks SET queue=? WHERE id=? AND status='pending'", (queue, task_id)).rowcount
            if n and self.trace:
                self.trace.event(f"task:{task_id}", "board", "requeue", queue, "pending", f"from:{row['queue']}")
        return n == 1

    def reorder(self, task_id: int, before_id: int | None = None) -> bool:
        """Moves a task that has not been sent to just before `before_id` in its own queue, or to the end of that queue with None.
        The tasks of the queue keep the same set of places and only trade them, so other queues and later tasks are not disturbed.
        A task being sent, delivered or closed is never reordered, and neither is one placed against a task of another queue."""
        if before_id == task_id:
            return False
        with self._write():
            row = self.conn.execute("SELECT queue FROM tasks WHERE id=? AND status='pending'", (task_id,)).fetchone()
            if not row:
                return False
            lane = self.conn.execute("SELECT id, COALESCE(position, id) AS place FROM tasks WHERE status='pending' AND queue IS ? "
                                     "ORDER BY place, id", (row["queue"],)).fetchall()
            ids, places = [r["id"] for r in lane], [r["place"] for r in lane]
            if before_id is not None and before_id not in ids:
                return False
            ids.remove(task_id)
            ids.insert(ids.index(before_id) if before_id is not None else len(ids), task_id)
            if ids == [r["id"] for r in lane]:
                return False
            self.conn.executemany("UPDATE tasks SET position=? WHERE id=?", list(zip(places, ids)))
            if self.trace:
                self.trace.event(f"task:{task_id}", "board", "reorder", row["queue"] or "", "pending", f"before:{before_id}" if before_id else "end")
        return True

    def discard(self, task_id: int) -> bool:
        with self._write():
            n = self.conn.execute("UPDATE tasks SET status='discarded' WHERE id=? AND status='pending'", (task_id,)).rowcount
            if n:
                self._move(task_id, "pending", "discarded")
        return n == 1

    def rename(self, task_id: int, title: str) -> bool:
        """A short name for a task, only for people: the agent always receives the text. An empty one goes back to the name taken from the text."""
        title = " ".join(CONTROL_RE.sub(" ", title).split())[:80]
        with self._write():
            n = self.conn.execute("UPDATE tasks SET title=? WHERE id=?", (title or None, task_id)).rowcount
        return n == 1

    def close_stalled(self, task_id: int, how: str, note: str = "") -> bool:
        """A task that was sent and never came back, closed by a person who checked that nobody is running it: `retry` puts it back in its
        queue (nothing is sent), `fail` closes it with no delivery, `discard` takes it off the board. Only a task still marked as being sent."""
        if how not in ("retry", "fail", "discard"):
            raise ValueError(f"unknown way to close it: {how}")
        too = {"retry": "pending", "fail": "sent", "discard": "discarded"}[how]
        with self._write():
            if how == "fail":
                n = self.conn.execute("UPDATE tasks SET status='sent', result='', review='superseded', review_note=?, reviewed_at=? WHERE id=? AND status='sending'",
                                      (note or "no response: closed without a delivery", self.clock(), task_id)).rowcount
            elif how == "retry":
                n = self.conn.execute("UPDATE tasks SET status='pending', queue=COALESCE(queue, agent), agent=NULL, sent_at=NULL WHERE id=? AND status='sending'", (task_id,)).rowcount
            else:
                n = self.conn.execute("UPDATE tasks SET status='discarded' WHERE id=? AND status='sending'", (task_id,)).rowcount
            if n:
                self._move(task_id, "sending", too)
        return n == 1

    # ─ reads ─
    def rows(self, descending: bool = False, limit: int | None = None) -> list:
        """Every task row, read under the lock: callers outside the board use this instead of the raw connection."""
        q = "SELECT * FROM tasks ORDER BY id" + (" DESC" if descending else "") + (f" LIMIT {int(limit)}" if limit else "")
        with self.lock:
            return self.conn.execute(q).fetchall()

    def get(self, task_id: int):
        with self.lock:
            return self.conn.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()

    def children(self, parent_id: int) -> list:
        """The subtasks a task was split into, in the order they were made."""
        with self.lock:
            return self.conn.execute("SELECT * FROM tasks WHERE parent_id=? ORDER BY id", (parent_id,)).fetchall()

    def pending(self, queue: str | None = None) -> list:
        q = "SELECT * FROM tasks WHERE status='pending'" + (" AND queue=?" if queue else "") + " ORDER BY COALESCE(position, id), id"
        with self.lock:
            return self.conn.execute(q, (queue,) if queue else ()).fetchall()

    def to_review(self) -> list:
        """Delivered and not closed: the reviewer's queue."""
        with self.lock:
            return self.conn.execute("SELECT * FROM tasks WHERE status='sent' AND result IS NOT NULL AND (review IS NULL OR review='verify') ORDER BY id").fetchall()

    def stats(self) -> dict:
        """Aggregates only: safe to publish, no task text."""
        with self.lock:
            by_status = dict(self.conn.execute("SELECT status, COUNT(*) FROM tasks GROUP BY 1").fetchall())
            by_review = dict(self.conn.execute("SELECT COALESCE(review,'unreviewed'), COUNT(*) FROM tasks WHERE status='sent' GROUP BY 1").fetchall())
            redone = self.conn.execute("SELECT COUNT(DISTINCT task_id) FROM transitions WHERE frm='sent' AND too='pending'").fetchone()[0]
            by_agent = dict(self.conn.execute("SELECT agent, COUNT(*) FROM tasks WHERE agent IS NOT NULL GROUP BY 1").fetchall())
        return {"tasks": sum(by_status.values()), "by_status": by_status, "review": by_review, "returned_at_least_once": redone, "by_agent": by_agent}
