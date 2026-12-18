import sqlite3
from caos_harness.web import office_presence as presence


def test_presence_uses_only_unambiguous_live_signals(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, '_processes', lambda: {'codex': 2})
    snap = {'ok': True, 'panes': [
        {'pane_id': 'w1:p1', 'agent': 'claude', 'status': 'idle', 'since': 90, 'since_exact': True},
        {'pane_id': 'w1:p2', 'agent': 'opencode', 'status': 'working', 'quota': 'límite', 'since': 20},
        {'pane_id': 'w1:p3', 'agent': 'other', 'status': 'working'},
        {'pane_id': 'w1:p4', 'agent': 'other', 'status': 'idle'},
    ]}
    result = presence.read_presence(['claude', 'opencode', 'codex', 'other'], now=100, snapshot=snap, history_db=tmp_path/'missing')
    assert result['queues']['claude']['status'] == 'libre'
    assert result['queues']['claude']['since'] == 90
    assert result['queues']['opencode']['status'] == 'sin_cuota'
    assert result['queues']['opencode']['since'] == 100
    assert result['queues']['opencode']['since_exact'] is False
    assert result['queues']['codex']['status'] == 'proceso'
    assert result['queues']['codex']['processes'] == 2
    assert result['queues']['other']['status'] == 'trabajando'   # one of two sessions is working: the queue is working
    assert result['queues']['other']['sessions'] == 2
    assert '2 sesiones' in result['queues']['other']['source']


def test_old_history_never_claims_continuous_current_state(tmp_path, monkeypatch):
    db = tmp_path/'board.db'
    with sqlite3.connect(db) as c:
        c.executescript('CREATE TABLE transitions (t REAL,pane TEXT,name TEXT,frm TEXT,too TEXT); CREATE TABLE stays (agent TEXT,room TEXT,start REAL,end REAL);')
        c.execute('INSERT INTO transitions VALUES (10,"w1:p1","Kira",NULL,"idle")')
        c.execute('INSERT INTO stays VALUES ("Kira","descanso",10,11)')
    monkeypatch.setattr(presence, '_processes', lambda: {})
    snap = {'ok': True, 'panes': [{'pane_id':'w1:p1','agent':'claude','status':'idle'}]}
    result = presence.read_presence(['claude'], now=1000, snapshot=snap, history_db=db)['queues']['claude']
    assert result['status'] == 'libre'
    assert result['since'] == 1000
    assert result['since_exact'] is False
    assert result['history']['at'] == 10


def test_finished_is_waiting_for_person_not_free(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, '_processes', lambda: {})
    snap = {'ok': True, 'panes': [{'pane_id': 'w1:p1', 'agent': 'claude', 'status': 'finished', 'since': 12}]}
    result = presence.read_presence(['claude'], now=100, snapshot=snap, history_db=tmp_path/'absent')
    assert result['queues']['claude']['status'] == 'te_necesita'


def test_inferred_work_does_not_reuse_idle_timestamp(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, '_processes', lambda: {})
    snap = {'ok': True, 'panes': [{'pane_id': 'w1:p1', 'agent': 'opencode', 'status': 'working', 'inferred': True, 'herdr_status': 'idle', 'since': 30}]}
    result = presence.read_presence(['opencode'], now=100, snapshot=snap, history_db=tmp_path/'missing')['queues']['opencode']
    assert result['status'] == 'trabajando'
    assert result['since'] == 100
    assert result['since_exact'] is False


def test_observed_time_resets_after_gap_or_state_change(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, '_processes', lambda: {})
    def read(at, status):
        snap = {'ok': True, 'panes': [{'pane_id':'w9:p9', 'agent':'codex', 'status':status}]}
        return presence.read_presence(['codex'], now=at, snapshot=snap, history_db=tmp_path/'missing')['queues']['codex']
    assert read(100, 'idle')['since'] == 100
    assert read(110, 'idle')['since'] == 100
    assert read(200, 'idle')['since'] == 200
    assert read(210, 'working')['since'] == 210


def test_harness_records_its_own_transitions_without_inventing_gaps(tmp_path, monkeypatch):
    from caos_harness.web import office_log
    monkeypatch.setattr(presence, '_processes', lambda: {})
    log = office_log.StateLog(tmp_path / 'board.db')
    def read(at, status):
        snap = {'ok': True, 'panes': [{'pane_id': 'w1:p1', 'agent': 'claude', 'status': status}]}
        return presence.read_presence(['claude'], now=at, snapshot=snap, history_db=tmp_path / 'none', log=log)['queues']['claude']
    assert read(100, 'idle')['since'] == 100
    assert read(110, 'idle')['since'] == 100                       # continuous: real duration since the first look
    r = read(120, 'working')
    assert (r['status'], r['since'], r['recorded']) == ('trabajando', 120, True)
    assert read(500, 'working')['since'] == 500                    # recorder was not looking for 380 s: duration is not claimed across the gap
    rows = [(t['from'], t['to']) for t in log.recent()]
    assert (None, 'libre') in rows and ('libre', 'trabajando') in rows and ('trabajando', 'sin_senal') in rows
    # the agent-board's database is never created or written by the recorder
    assert [p.name for p in tmp_path.iterdir() if p.is_file()] == ['board.db']


def test_no_signal_is_never_given_a_duration(tmp_path, monkeypatch):
    from caos_harness.web import office_log
    monkeypatch.setattr(presence, '_processes', lambda: {})
    monkeypatch.setattr(presence, '_herdr', lambda args: None)
    log = office_log.StateLog(tmp_path / 'b.db')
    r = presence.read_presence(['claude'], now=100, snapshot={'ok': False}, history_db=tmp_path / 'x', log=log)['queues']['claude']
    assert r['status'] == 'sin_senal' and r['since'] is None


def test_several_sessions_of_one_provider_collapse_to_the_most_urgent_state(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, '_processes', lambda: {})
    panes = [{'pane_id': 'w1:p1', 'agent': 'opencode', 'status': s} for s in ('idle', 'done', 'idle')]
    r = presence.read_presence(['opencode'], now=1, snapshot={'ok': True, 'panes': panes}, history_db=tmp_path / 'x')['queues']['opencode']
    assert r['status'] == 'te_necesita' and r['sessions'] == 3


def test_board_knowledge_outranks_the_provider_signal_and_is_recorded(tmp_path, monkeypatch):
    from caos_harness.web import office_log
    monkeypatch.setattr(presence, '_processes', lambda: {})
    log = office_log.StateLog(tmp_path / 'board.db')
    snap = {'ok': True, 'panes': [{'pane_id': 'w1:p1', 'agent': 'claude', 'status': 'idle'}, {'pane_id': 'w1:p2', 'agent': 'opencode', 'status': 'idle'}, {'pane_id': 'w1:p3', 'agent': 'codex', 'status': 'idle', 'quota': True}]}
    r = presence.read_presence(['claude', 'opencode', 'codex'], now=50, snapshot=snap, history_db=tmp_path / 'x', log=log, needs={'claude', 'codex'}, working={'opencode'})['queues']
    assert r['claude']['status'] == 'te_necesita' and r['claude']['raw_status'] == 'libre' and r['claude']['since'] == 50
    assert r['opencode']['status'] == 'trabajando' and r['opencode']['source'] == 'ejecución del harness'
    assert r['codex']['status'] == 'sin_cuota'            # no quota is never hidden behind a pending review


def test_local_ollama_process_ps_and_offline_fallback(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, '_herdr', lambda args: None)
    local_q = {'qwen': 'qwen2.5:7b', 'llama': 'llama3.2:3b'}

    # 1. Offline: no ollama process, /api/ps offline -> sin_senal
    monkeypatch.setattr(presence, '_processes', lambda: {})
    r_off = presence.read_presence(
        ['qwen', 'llama'],
        now=100,
        snapshot={'ok': False},
        history_db=tmp_path / 'missing',
        local_queues=local_q,
        ollama_ps={'online': False, 'models': []},
    )['queues']
    assert r_off['qwen']['status'] == 'sin_senal' and r_off['qwen']['processes'] == 0
    assert r_off['llama']['status'] == 'sin_senal' and r_off['llama']['processes'] == 0

    # 2. Process only: ollama OS process running while /api/ps offline -> proceso
    monkeypatch.setattr(presence, '_processes', lambda: {'ollama': 1})
    r_proc = presence.read_presence(
        ['qwen', 'llama'],
        now=110,
        snapshot={'ok': False},
        history_db=tmp_path / 'missing',
        local_queues=local_q,
        ollama_ps={'online': False, 'models': []},
    )['queues']
    assert r_proc['qwen']['status'] == 'proceso' and r_proc['qwen']['source'] == 'proceso local'
    assert r_proc['qwen']['processes'] == 1
    assert r_proc['llama']['status'] == 'proceso'

    # 3. /api/ps online idle (no loaded models) -> libre
    r_idle = presence.read_presence(
        ['qwen', 'llama'],
        now=120,
        snapshot={'ok': False},
        history_db=tmp_path / 'missing',
        local_queues=local_q,
        ollama_ps={'online': True, 'models': []},
    )['queues']
    assert r_idle['qwen']['status'] == 'libre' and r_idle['qwen']['source'] == 'ollama /api/ps'
    assert r_idle['llama']['status'] == 'libre'

    # 4. /api/ps active with qwen2.5:7b -> qwen trabajando, llama libre
    r_busy = presence.read_presence(
        ['qwen', 'llama'],
        now=130,
        snapshot={'ok': False},
        history_db=tmp_path / 'missing',
        local_queues=local_q,
        ollama_ps={'online': True, 'models': ['qwen2.5:7b']},
    )['queues']
    assert r_busy['qwen']['status'] == 'trabajando' and r_busy['qwen']['source'] == 'ollama /api/ps'
    assert r_busy['llama']['status'] == 'libre'


def test_local_te_necesita_outranks_ollama_ps_keepalive_unless_working(tmp_path, monkeypatch):
    monkeypatch.setattr(presence, '_processes', lambda: {'ollama': 1})
    monkeypatch.setattr(presence, '_herdr', lambda args: None)
    local_q = {'qwen': 'qwen2.5:7b', 'llama': 'llama3.2:3b'}
    ps_keepalive = {'online': True, 'models': ['qwen2.5:7b']}

    r_needs = presence.read_presence(
        ['qwen', 'llama'],
        now=200,
        snapshot={'ok': False},
        history_db=tmp_path / 'missing',
        needs={'qwen'},
        local_queues=local_q,
        ollama_ps=ps_keepalive,
    )['queues']
    assert r_needs['qwen']['status'] == 'te_necesita'
    assert r_needs['qwen']['raw_status'] == 'trabajando'

    r_work = presence.read_presence(
        ['qwen', 'llama'],
        now=210,
        snapshot={'ok': False},
        needs={'qwen'},
        working={'qwen'},
        working_sources={'qwen': 'consola en curso'},
        history_db=tmp_path / 'missing',
        local_queues=local_q,
        ollama_ps=ps_keepalive,
    )['queues']
    assert r_work['qwen']['status'] == 'trabajando'
    assert r_work['qwen']['source'] == 'consola en curso'

