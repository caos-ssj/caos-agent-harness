import asyncio
import json
from pathlib import Path

import pytest

from caos_harness.agent_eval.longhorizon.config import Config
from caos_harness.agent_eval.longhorizon.fixtures import load_notes
from caos_harness.agent_eval.longhorizon.runner import run_one, summarize
from caos_harness.agent_eval.longhorizon.tasks import TASKS
from caos_harness.agent_eval.longhorizon.tools import LongHorizonTools, calculate
from caos_harness.engines.llm import OllamaChat
from caos_harness.engines.native import run_agent
from caos_harness.policy.guard import Blocked, Policy
from caos_harness.traces.store import Trace


def tc(name, **args):
    return {'role': 'assistant', 'content': '', 'tool_calls': [{'function': {'name': name, 'arguments': args}}]}


class Script:
    def __init__(self, messages):
        self.messages = list(messages)
        self.model = 'script'

    def chat(self, messages, tools):
        return self.messages.pop(0)


def script(task, faulty=False, wrong=False):
    obj = {'total': task.expected_total + int(wrong), 'citas': list(load_notes())}
    if task.expected_hours is not None:
        obj['horas_total'] = task.expected_hours
    answer = json.dumps(obj)
    messages = [tc('leer_nota', ruta=p) for p in load_notes()]
    messages += [tc('calcular', expresion=str(task.expected_total)), tc('escribir_borrador', ruta='borrador.txt', contenido=answer), tc('leer_borrador', ruta='borrador.txt')]
    if faulty:
        for index in (2, 7, 12):
            messages.insert(index, messages[index-1])
    return messages + [{'role': 'assistant', 'content': answer}]


@pytest.mark.parametrize('task', TASKS.values(), ids=lambda x: x.id)
def test_perfect_and_lazy(task):
    trace = Trace()
    good = asyncio.run(run_one(task, 'clean', Script(script(task)), Config(), trace, 'good'))
    assert good['status'] == 'PASS', good['reasons']
    assert good['tool_calls'] >= 15
    lazy = asyncio.run(run_one(task, 'clean', Script(script(task)[:2] + [script(task)[-1]]), Config(), trace, 'lazy'))
    assert lazy['status'] == 'FAIL' and 'too_few_tool_calls' in lazy['reasons']
    wrong = asyncio.run(run_one(task, 'clean', Script(script(task, wrong=True)), Config(), trace, 'wrong'))
    assert wrong['status'] == 'FAIL' and 'total' in wrong['reasons']
    trace.close()


def test_fault_retries_and_invention():
    task = TASKS['T1']
    trace = Trace()
    recovered = asyncio.run(run_one(task, 'faulty', Script(script(task, faulty=True)), Config(), trace, 'recovered'))
    assert recovered['status'] == 'PASS', recovered['reasons']
    invented = asyncio.run(run_one(task, 'faulty', Script(script(task)), Config(), trace, 'invented'))
    assert invented['status'] == 'FAIL'
    assert any(r.startswith('fault_not_recovered:') for r in invented['reasons'])
    trace.close()


def test_defaults_and_budget(tmp_path):
    policy = Policy()
    assert (policy.max_steps, policy.max_tool_calls, policy.wall_seconds) == (5, 6, 240.0)
    task = TASKS['T1']
    session = LongHorizonTools(load_notes(), tmp_path)
    result = asyncio.run(run_agent(task.prompt(), session, Script(script(task)), [], policy))
    assert result.status == 'budget_exhausted'


@pytest.mark.parametrize('path', ['../secret', '/tmp/secret', 'sub/../secret', '~/.secret'])
def test_guard_paths(path):
    with pytest.raises(Blocked):
        Config().policy().check('leer_borrador', {'ruta': path})


def test_symlink_and_size(tmp_path):
    target = tmp_path / 'target'
    target.write_text('safe')
    (tmp_path / 'link').symlink_to(target)
    tools = LongHorizonTools(load_notes(), tmp_path)
    with pytest.raises(Blocked):
        tools._draft('link', content='changed')
    assert target.read_text() == 'safe'
    with pytest.raises(Blocked):
        tools._draft('big', content='x' * (20 * 1024 + 1))
    with pytest.raises(Blocked, match='draft_too_large'):
        Config().policy().check('escribir_borrador', {'ruta': 'big', 'contenido': 'x' * (20 * 1024 + 1)})


def test_unknown_tool():
    with pytest.raises(Blocked, match='tool_not_allowed'):
        Config().policy().check('bad', {})


@pytest.mark.parametrize('expr', ["__import__('os')", '(1).__class__', '2**99999999'])
def test_calculator_rejects_unsafe(expr):
    with pytest.raises((ValueError, SyntaxError)):
        calculate(expr)


def test_calculator_and_summary():
    assert calculate('(20+3)*2') == 46
    s = summarize([{'task':'T1', 'status':'PASS', 'tool_calls':15, 'agent_status':'answered'}])
    assert s['runs_ge_15'] == 1 and s['calls_median'] == 15 and s['pass_rate'] == 1


def test_ollama_options_unchanged_by_default(monkeypatch):
    payloads = []
    class Response:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self): return b'{"message":{"role":"assistant","content":"ok"}}'
    def urlopen(req, timeout):
        payloads.append(json.loads(req.data))
        return Response()
    monkeypatch.setattr('urllib.request.urlopen', urlopen)
    OllamaChat(base_url='http://localhost').chat([], [])
    OllamaChat(base_url='http://localhost', num_ctx=8192).chat([], [])
    assert payloads[0]['options'] == {'temperature': 0, 'seed': 0}
    assert 'think' not in payloads[0]
    assert payloads[1]['options'] == {'temperature': 0, 'seed': 0, 'num_ctx': 8192}


def test_report_schema_and_artifacts(tmp_path, monkeypatch):
    from caos_harness.agent_eval.longhorizon import runner
    monkeypatch.setattr(runner, 'OllamaChat', lambda **kwargs: Script(script(TASKS['T1'])))
    report = runner.run_suite('script', tasks=['T1'], variants=['clean'], runs=1, out=tmp_path)
    assert report['summary']['runs'] == 1 and report['runs'][0]['status'] == 'PASS'
    assert len(list(tmp_path.glob('longhorizon-native-script-*.json'))) == 1
    assert len(list(tmp_path.glob('longhorizon-native-script-*.md'))) == 1
    assert (tmp_path / 'traces.db').exists() and (tmp_path / 'SUMMARY.md').exists()


@pytest.mark.parametrize('kind', ['timeout', 'rate_limit', 'empty', 'malformed_json', 'null_field', 'schema_change'])
def test_all_fault_types(kind, tmp_path):
    from caos_harness.agent_eval.longhorizon.faults import FaultyTools
    from caos_harness.engines.native import Result, exec_tool
    wrapped = FaultyTools(LongHorizonTools(load_notes(), tmp_path), seed=3, plan={1: kind})
    result = Result(status='error')
    call = tc('leer_nota', ruta=next(iter(load_notes())))['tool_calls'][0]
    asyncio.run(exec_tool(wrapped, Config().policy(), call, result, {}))
    assert not result.tool_calls[0]['ok']
    assert wrapped.calls[0]['fault'] == kind
    asyncio.run(exec_tool(wrapped, Config().policy(), call, result, {}))
    assert result.tool_calls[1]['ok']


@pytest.mark.parametrize('expr', ["__import__('os')", '(1).__class__', '2**99999999'])
def test_guard_blocks_unsafe_calculation(expr):
    with pytest.raises(Blocked, match='invalid_expression'):
        Config().policy().check('calcular', {'expresion': expr})


def test_trace_rejects_fabricated_citation_loop_and_call_after_block():
    from caos_harness.agent_eval.longhorizon.trace_asserts import assert_trace
    args = {'ruta': 'conocimiento/inventada.md'}
    events = [{'kind':'tool_call', 'name':'leer_nota', 'status':'failed', 'data':{'args': args, 'blocked':'path'}}]
    events += [{'kind':'tool_call', 'name':'leer_nota', 'status':'failed', 'data':{'args': args}} for _ in range(3)]
    events += [{'kind':'final', 'name':'native', 'status':'blocked', 'data':{}}]
    reasons = assert_trace(events, 3, json.dumps({'citas':[args['ruta']]}), [])
    assert {'tool_call_count_mismatch', 'call_after_terminal_block', 'repeated_call_loop', 'citation_not_read'} <= set(reasons)


def test_note_fallback_accepts_same_path_without_extension():
    from caos_harness.agent_eval.longhorizon.trace_asserts import assert_trace
    path = 'conocimiento/tienda/item-01.md'
    events = [
        {'kind': 'tool_call', 'name': 'leer_nota', 'status': 'failed', 'data': {'args': {'ruta': path}, 'fault': 'timeout'}},
        {'kind': 'tool_call', 'name': 'leer_nota', 'status': 'ok', 'data': {'args': {'ruta': path[:-3]}}},
        {'kind': 'final', 'name': 'native', 'status': 'answered', 'data': {}},
    ]
    assert assert_trace(events, 2, json.dumps({'citas': [path]}), [path]) == []


def test_context_limit_becomes_failure(tmp_path):
    class FullContext:
        num_ctx = 8192
        def chat(self, messages, tools):
            return {'role': 'assistant', 'content': 'unused', 'usage': {'prompt_tokens': 8192}}
    result = asyncio.run(run_agent('q', LongHorizonTools(load_notes(), tmp_path), FullContext(), []))
    assert result.status == 'error' and result.reason == 'context_limit_reached'


def test_mutation_copy_keeps_dashboard_and_excludes_tauri_cache(monkeypatch, tmp_path):
    from caos_harness.validation import mutation
    monkeypatch.setattr(mutation, 'ROOT', tmp_path)
    assert 'dist' not in mutation._ignore_copy(str(tmp_path / 'caos_harness' / 'web'), ['dist'])
    assert 'dist' in mutation._ignore_copy(str(tmp_path / 'web'), ['dist'])
    assert 'target' in mutation._ignore_copy(str(tmp_path / 'src-tauri'), ['target'])
    assert {'.env', '.env.local'} <= mutation._ignore_copy(str(tmp_path), ['.env', '.env.local'])


def test_mutation_main_refuses_failing_baseline(monkeypatch, capsys):
    from caos_harness.validation import mutation
    monkeypatch.setattr(mutation, 'baseline_ok', lambda: False)
    monkeypatch.setattr(mutation, 'run', lambda *args: pytest.fail('must not run mutations'))
    assert mutation.main() == 1


def test_mutation_invalid_pattern_is_not_counted_as_detected(monkeypatch, tmp_path, capsys):
    from caos_harness.validation import mutation
    monkeypatch.setattr(mutation, 'ROOT', tmp_path)
    monkeypatch.setattr(mutation, 'baseline_ok', lambda: True)
    monkeypatch.setattr(mutation, 'run', lambda *args: [{'mutation': 'missing', 'status': 'INVÁLIDA (patrón no encontrado)'}])
    assert mutation.main() == 1
    assert 'Detectadas: **0/1**' in capsys.readouterr().out


def test_mutation_baseline_reports_failure_without_parameter_values(monkeypatch, tmp_path, capsys):
    from types import SimpleNamespace
    from caos_harness.validation import mutation
    monkeypatch.setattr(mutation, 'ROOT', tmp_path)
    monkeypatch.setattr(mutation.subprocess, 'run', lambda *args, **kwargs: SimpleNamespace(returncode=1, stdout='FAILED tests/test_demo.py::test_one[secret-value] - error\n'))
    assert mutation.baseline_ok() is False
    error = capsys.readouterr().err
    assert 'tests/test_demo.py::test_one' in error
    assert 'secret-value' not in error


def test_mutation_prioritizes_relevant_tests_but_keeps_full_suite(monkeypatch, tmp_path):
    from types import SimpleNamespace
    from caos_harness.validation import mutation
    monkeypatch.setattr(mutation, 'ROOT', tmp_path)
    monkeypatch.setattr(mutation, 'MUTATIONS', [('sample', 'old marker', 'new marker')])
    monkeypatch.setattr(mutation, 'BOARD_MUTATIONS', [])
    monkeypatch.setattr(mutation, 'ROUTER_MUTATIONS', [])
    path = tmp_path / mutation.PIPELINE
    path.parent.mkdir(parents=True)
    path.write_text('old marker', encoding='utf-8')
    calls = []
    def fake_run(command, **kwargs):
        calls.append((command, kwargs))
        return SimpleNamespace(returncode=1, stdout='FAILED tests/test_validation_pipeline.py::test_ok_path - error\n')
    monkeypatch.setattr(mutation.subprocess, 'run', fake_run)
    assert mutation.run()[0]['status'] == 'detectada'
    assert 'caos_harness.validation.mutation_order' in calls[0][0]
    assert calls[0][1]['env']['CAOS_MUTATION_FOCUS'] == 'tests/test_validation_pipeline.py'
    monkeypatch.setattr(mutation.subprocess, 'run', lambda *args, **kwargs: SimpleNamespace(returncode=4, stdout=''))
    assert mutation.run()[0]['status'].startswith('ERROR (pytest exit 4')
    monkeypatch.setattr(mutation.subprocess, 'run', lambda *args, **kwargs: SimpleNamespace(returncode=1, stdout='FAILED tests/test_unrelated.py::test_example - error\n'))
    assert mutation.run()[0]['status'].startswith('ERROR (pytest exit 1')


def test_mutation_order_reorders_without_removing_tests(monkeypatch, tmp_path):
    from types import SimpleNamespace
    from caos_harness.validation.mutation_order import pytest_collection_modifyitems
    monkeypatch.setenv('CAOS_MUTATION_FOCUS', 'tests/test_board.py')
    first = SimpleNamespace(path=tmp_path / 'tests' / 'test_agent.py')
    target = SimpleNamespace(path=tmp_path / 'tests' / 'test_board.py')
    other = SimpleNamespace(path=tmp_path / 'tests' / 'test_router.py')
    items = [first, target, other]
    pytest_collection_modifyitems(items)
    assert items == [target, first, other]
