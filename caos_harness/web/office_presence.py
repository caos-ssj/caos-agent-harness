"""Read-only, minimal presence signals for Oficina; never return session contents."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import subprocess
import threading
import time
import urllib.error
import urllib.request
from contextlib import closing
from pathlib import Path

QUOTA = re.compile(r'usage limit reached.*\[retrying in|\[retrying in [0-9hms ]+attempt', re.I)
PANE = re.compile(r'^w[0-9A-Za-z]+:p[0-9A-Za-z]+$')
STATE = {'idle': 'libre', 'finished': 'te_necesita', 'done': 'te_necesita', 'working': 'trabajando', 'blocked': 'te_necesita'}
PROCESS_NAMES = {'claude', 'codex', 'opencode', 'ollama'}
_OBSERVED = {}
_OBSERVED_LOCK = threading.Lock()


def _observed_since(pane, state, now):
    """A lower bound based only on uninterrupted recent observations in this server."""
    if not isinstance(pane, str) or not pane:
        return now
    with _OBSERVED_LOCK:
        old = _OBSERVED.get(pane)
        first = old[1] if old and old[0] == state and 0 <= now - old[2] <= 30 else now
        _OBSERVED[pane] = (state, first, now)
        for key, value in list(_OBSERVED.items()):
            if now - value[2] > 300:
                _OBSERVED.pop(key, None)
        return first


def _read_snapshot():
    try:
        with urllib.request.urlopen('http://127.0.0.1:8790/api/snapshot', timeout=1) as response:
            return json.load(response)
    except (OSError, ValueError):
        return None


def _herdr(args):
    try:
        p = subprocess.run([str(Path.home() / '.local/bin/herdr'), *args], capture_output=True, text=True, timeout=2, check=True)
        return json.loads(p.stdout).get('result')
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _herdr_quota(pane):
    if not isinstance(pane, str) or not PANE.fullmatch(pane):
        return None
    try:
        p = subprocess.run([str(Path.home() / '.local/bin/herdr'), 'pane', 'read', pane, '--source', 'recent', '--lines', '40', '--format', 'text'], capture_output=True, text=True, timeout=2, check=True)
        return bool(QUOTA.search(p.stdout))
    except (OSError, subprocess.SubprocessError):
        return None


def _processes():
    """Process names and ages only; neither command lines nor transcripts are read."""
    try:
        p = subprocess.run(['ps', '-eo', 'comm,etimes'], capture_output=True, text=True, timeout=2, check=True)
    except (OSError, subprocess.SubprocessError):
        return {}
    out = {}
    for line in p.stdout.splitlines()[1:]:
        parts = line.rsplit(None, 1)
        if len(parts) == 2 and parts[0] in PROCESS_NAMES and parts[1].isdigit():
            out[parts[0]] = out.get(parts[0], 0) + 1
    return out


def _ollama_ps(hosts=None, timeout: float = 0.35) -> dict:
    """Best-effort short-timeout query to Ollama /api/ps; returns offline fallback on error."""
    try:
        from .. import providers
        return providers.probe_ollama_ps(hosts=hosts, timeout=timeout)
    except Exception:
        return {'online': False, 'models': [], 'details': [], 'hosts': []}


def _match_local_queue(model_name: str, local_queues: dict[str, str | None]) -> str | None:
    """Maps an Ollama model name to the best matching local queue name."""
    if not local_queues:
        return None
    target = (model_name or '').strip().lower()
    if not target:
        return next(iter(local_queues), None)
    for q, qm in local_queues.items():
        if qm and qm.strip().lower() == target:
            return q
    base = target.split(':', 1)[0]
    for q, qm in local_queues.items():
        if qm and qm.strip().lower().split(':', 1)[0] == base:
            return q
    for q in local_queues:
        if base.startswith(q.lower()):
            return q
    return next(iter(local_queues), None)


def _history(db: Path):
    out = {}
    if not db.is_file():
        return out
    try:
        with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=1)) as conn:
            for pane, name, status, at in conn.execute('SELECT pane,name,too,t FROM transitions AS x WHERE rowid = (SELECT rowid FROM transitions AS y WHERE y.pane=x.pane ORDER BY y.t DESC, y.rowid DESC LIMIT 1)'):
                if name:
                    out[pane] = {'name': name, 'status': status, 'at': at}
            for name, room, start, end in conn.execute('SELECT agent,room,start,end FROM stays AS x WHERE rowid = (SELECT rowid FROM stays AS y WHERE y.agent=x.agent ORDER BY y.end DESC, y.rowid DESC LIMIT 1)'):
                for entry in out.values():
                    if entry['name'] == name:
                        entry['stay'] = {'room': room, 'start': start, 'end': end}
    except sqlite3.Error:
        return {}
    return out


def read_presence(
    queues,
    now=None,
    snapshot=None,
    history_db=None,
    log=None,
    needs=(),
    working=(),
    local_queues=None,
    ollama_ps=None,
    working_sources=None,
    needs_sources=None,
):
    now = time.time() if now is None else now
    history = _history(history_db or Path.home() / '.local/state/agent-board/board.db')
    snap = _read_snapshot() if snapshot is None else snapshot
    panes = []
    source = 'sin conexión'
    if isinstance(snap, dict) and snap.get('ok') and isinstance(snap.get('panes'), list):
        panes = snap['panes']
        source = 'agent-board'
    else:
        raw = _herdr(['pane', 'list'])
        if isinstance(raw, dict) and isinstance(raw.get('panes'), list):
            from concurrent.futures import ThreadPoolExecutor
            listed = raw['panes']
            with ThreadPoolExecutor(max_workers=8) as pool:   # one `pane read` per agent pane, all at once
                quotas = list(pool.map(lambda p: _herdr_quota(p.get('pane_id')) if p.get('agent') in queues else None, listed))
            panes = [{'pane_id': p.get('pane_id'), 'agent': p.get('agent'), 'status': p.get('agent_status'), 'quota': q} for p, q in zip(listed, quotas)]
            source = 'Herdr'
    processes = _processes()
    if local_queues is not None:
        local_map = {q: local_queues[q] for q in queues if q in local_queues}
    else:
        defaults = {'llama': 'llama3.2:3b', 'qwen': 'qwen2.5:7b'}
        local_map = {q: defaults[q] for q in queues if q in defaults}
    ps_data = ollama_ps if ollama_ps is not None else (_ollama_ps() if local_map else {'online': False, 'models': []})
    ps_models = list(ps_data.get('models') or [])
    ps_active_queues = {q for m in ps_models if (q := _match_local_queue(m, local_map))}
    ollama_procs = processes.get('ollama', 0)
    items = {}
    for queue in queues:
        matches = [p for p in panes if p.get('agent') == queue]
        proc_count = max(processes.get(queue, 0), ollama_procs) if queue in local_map else processes.get(queue, 0)
        item = {'status': 'sin_senal', 'source': None, 'since': None, 'processes': proc_count, 'history': None, 'quota_signal': 'sin dato'}
        if len(matches) > 1:
            # Several sessions of the same provider: one state for the queue, by what the person must know first.
            def one(pane):
                return 'sin_cuota' if pane.get('quota') else STATE.get(pane.get('status'), 'indeterminado')
            states = [one(p) for p in matches]
            for state in ('sin_cuota', 'trabajando', 'te_necesita', 'libre'):
                if state in states:
                    break
            else:
                state = 'indeterminado'
            counts = {k: states.count(k) for k in set(states)}
            item.update(status=state, source=f'{source}: {len(matches)} sesiones ' + ', '.join(f'{n} {k.replace("_", " ")}' for k, n in sorted(counts.items())), sessions=len(matches), since_exact=False,
                        quota_signal='agotada' if state == 'sin_cuota' else 'sin bloqueo detectado' if all(p.get('quota') is False for p in matches) else 'sin dato')
        elif len(matches) == 1:
            pane = matches[0]
            raw_status = pane.get('status')
            state = 'sin_cuota' if pane.get('quota') else STATE.get(raw_status, 'indeterminado')
            reported_since = pane.get('since')
            credible = (source == 'agent-board' and state != 'sin_cuota' and not pane.get('inferred') and pane.get('since_exact') and isinstance(reported_since, (int, float)) and 0 <= now - reported_since <= 30)
            item.update(status=state, source=source, since=reported_since if credible else None, since_exact=bool(credible), quota_signal=('agotada' if pane.get('quota') else 'sin bloqueo detectado' if pane.get('quota') is False else 'sin dato'))
            hist = history.get(pane.get('pane_id'))
            if hist:
                stay = hist.get('stay')
                # A stopped recorder cannot establish continuous current-state duration.
                if state != 'sin_cuota' and not pane.get('inferred') and item['since'] is None and hist['status'] == raw_status and stay and 0 <= now - stay['end'] <= 30 and 0 <= now - hist['at'] <= 30:
                    item['since'] = hist['at']
                item['history'] = {'at': hist['at'], 'status': hist['status'], 'room': stay['room'] if stay else None}
            if state != 'indeterminado' and item['since'] is None:
                item['since'] = _observed_since(pane.get('pane_id'), state, now)
                item['since_exact'] = False
            elif state != 'indeterminado':
                _observed_since(pane.get('pane_id'), state, now)
        elif queue in processes:
            item.update(status='proceso', source='proceso del proveedor detectado; sin atribución a esta cola ni actividad o cuota conocidas')
        elif queue in local_map:
            if queue in ps_active_queues:
                item.update(status='trabajando', source='ollama /api/ps')
            elif ps_data.get('online'):
                item.update(status='libre', source='ollama /api/ps')
            elif ollama_procs > 0:
                item.update(status='proceso', source='proceso local')
        # What the harness itself knows outranks the provider signal, in the same order the page shows it.
        item['raw_status'] = item['status']
        if item['status'] != 'sin_cuota':
            if queue in working:
                src = (working_sources or {}).get(queue, 'ejecución del harness')
                item.update(status='trabajando', source=src, since=None, since_exact=False)
            elif (item['status'] != 'trabajando' or item.get('source') == 'ollama /api/ps') and queue in needs:
                note = (needs_sources or {}).get(queue, 'entregas por decidir en el tablero')
                item.update(status='te_necesita', source=(item['source'] + ' · ' if item['source'] else '') + note, since=None, since_exact=False)
        if log is not None:
            # The harness's own record wins: a state it has watched without gaps has an exact, real duration from now on.
            seen = log.record(queue, item['status'], now, item['source'])
            if item['status'] not in ('sin_senal', 'indeterminado') and seen['since'] is not None:
                item['since'], item['since_exact'], item['recorded'] = seen['since'], True, True
        items[queue] = item
    return {'queues': items, 'herdr': source, 'observed_at': now, 'history': sorted(history.values(), key=lambda e: e['at'], reverse=True)[:30], 'transitions': log.recent(30) if log is not None else []}
