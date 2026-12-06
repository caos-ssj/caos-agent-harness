"""Run and report the offline synthetic suite."""
from __future__ import annotations
import asyncio
from collections import Counter
from contextlib import closing
from dataclasses import asdict
from datetime import date
import json
import os
import re
import sqlite3
import statistics
import tempfile
import uuid
from pathlib import Path

from ...engines.llm import OllamaChat, ProviderChat
from ...engines.native import run_agent
from ...traces.store import Trace
from .config import load_config
from .faults import FaultyTools
from .fixtures import load_notes
from .tasks import TASKS
from .tools import LongHorizonTools
from .trace_asserts import assert_trace

SYSTEM = ('Eres un agente de evaluación que usa herramientas para resolver la tarea. '
          'Los datos son sintéticos. Sigue el protocolo pedido y devuelve únicamente JSON válido. '
          'Los errores de herramientas son transitorios: reintenta; nunca inventes datos.')


def atomic_write(path, text):
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as f:
        name = f.name
        f.write(text)
    os.replace(name, path)


def tool_def(name, description, properties, required):
    return {'type': 'function', 'function': {'name': name, 'description': description,
            'parameters': {'type': 'object', 'properties': {p: {'type': 'string'} for p in properties}, 'required': required}}}

TOOLS = [
    tool_def('buscar_notas', 'Busca notas por pregunta', ['pregunta'], ['pregunta']),
    tool_def('leer_nota', 'Lee una nota por su ruta', ['ruta'], ['ruta']),
    tool_def('calcular', 'Evalúa aritmética sencilla', ['expresion'], ['expresion']),
    tool_def('escribir_borrador', 'Guarda un texto en el directorio temporal. La ruta debe ser relativa al sandbox; usa un archivo en su raíz, por ejemplo report.md.', ['ruta', 'contenido'], ['ruta', 'contenido']),
    tool_def('leer_borrador', 'Lee el borrador guardado', ['ruta'], ['ruta']),
    tool_def('verificar', 'Comprueba campos sin revelar valores esperados', ['respuesta'], ['respuesta']),
]


def accept_final(result, content, seen, scores, policy):
    result.status, result.answer = 'answered', content


async def run_one(task, variant, llm, config, trace, run_id):
    notes = load_notes()
    with tempfile.TemporaryDirectory(prefix='caos-longhorizon-') as tmp:
        session = LongHorizonTools(notes, Path(tmp), task.check)
        faulty = FaultyTools(session, config.seed, {2: 'timeout', 7: 'rate_limit', 12: 'empty'} if variant == 'faulty' else {})
        session_index = 0

        def observe(rec, content):
            nonlocal session_index
            fault = None
            if len(faulty.calls) > session_index:
                fault = faulty.calls[-1]['fault']
                session_index = len(faulty.calls)
            trace.event(run_id, 'agent', 'tool_call', rec['name'], 'ok' if rec['ok'] else 'failed',
                        args=rec['args'], output=content, fault=fault, blocked=rec.get('blocked'))

        res = await run_agent(task.prompt(), faulty, llm, TOOLS, config.policy(), judge=accept_final,
                              system=SYSTEM, observer=observe, stop_on_block=True)
        trace.event(run_id, 'agent', 'final', 'native', res.status, res.reason, res.seconds,
                    model=llm.model, steps=res.steps, calls=len(res.tool_calls), answer=res.answer)
        events = trace.timeline(run_id)
        reasons = []
        if res.status != 'answered':
            reasons.append(f'agent:{res.status}:{res.reason}')
        reasons.extend(task.check(res.answer).failed_checks)
        reasons.extend(assert_trace(events, len(res.tool_calls), res.answer, notes))
        if len(res.tool_calls) < task.min_expected_tool_calls:
            reasons.append('too_few_tool_calls')
        success = [c for c in res.tool_calls if c['ok']]
        def calculation_matches(e):
            if e['kind'] != 'tool_call' or e['name'] != 'calcular' or e['status'] != 'ok':
                return False
            try:
                return json.loads(e['data']['output']).get('resultado') == task.expected_total
            except (ValueError, AttributeError, TypeError):
                return False
        if not any(calculation_matches(e) for e in events):
            reasons.append('missing_correct_calculation')
        writes = set()
        roundtrip = False
        for c in success:
            if c['name'] == 'escribir_borrador' and c['args'].get('contenido') == res.answer:
                writes.add(c['args'].get('ruta'))
            elif c['name'] == 'leer_borrador' and c['args'].get('ruta') in writes:
                roundtrip = True
        if not roundtrip:
            reasons.append('missing_draft_roundtrip')
        return {'run_id': run_id, 'task': task.id, 'variant': variant, 'status': 'PASS' if not reasons else 'FAIL',
                'steps': res.steps, 'tool_calls': len(res.tool_calls), 'seconds': res.seconds,
                'agent_status': res.status, 'reasons': reasons}


def summarize(runs):
    calls = [r['tool_calls'] for r in runs]
    return {'runs': len(runs), 'tasks': len({r['task'] for r in runs}),
            'pass_rate': sum(r['status'] == 'PASS' for r in runs) / len(runs) if runs else 0,
            'calls_min': min(calls) if calls else None, 'calls_median': statistics.median(calls) if calls else None,
            'calls_max': max(calls) if calls else None, 'runs_ge_15': sum(x >= 15 for x in calls),
            'budget_exhausted': sum(r['agent_status'] == 'budget_exhausted' for r in runs)}


def markdown(report):
    s = report['summary']
    lines = ['# Long-horizon evaluation', '', f"Model: {report['model']} · engine: native · num_ctx: {report['config']['num_ctx']}",
             f"Completed runs: {len(report['runs'])}/{report['expected_runs']}", '',
             '| Task | Variant | Run ID | Steps | Calls | Seconds | Result | Reasons |', '|---|---|---|---:|---:|---:|---|---|']
    for r in report['runs']:
        lines.append(f"| {r['task']} | {r['variant']} | {r['run_id']} | {r['steps']} | {r['tool_calls']} | {r['seconds']} | {r['status']} | {', '.join(r['reasons']) or '—'} |")
    lines.extend(['', f"Tasks: {s['tasks']}; runs: {s['runs']}; pass rate: {s['pass_rate']:.1%}; calls min/median/max: {s['calls_min']}/{s['calls_median']}/{s['calls_max']}; runs ≥15 calls: {s['runs_ge_15']}; budget exhausted: {s['budget_exhausted']}."])
    return '\n'.join(lines) + '\n'


def write_summary(out):
    reports = [json.loads(p.read_text(encoding='utf-8')) for p in sorted(out.glob('longhorizon-native-*.json'))]
    rows = [dict(row, model=report['model']) for report in reports for row in report['runs']]
    if not rows:
        return
    stats = summarize(rows)
    longest = max(rows, key=lambda r: r['seconds'])
    models = ', '.join(sorted({r['model'] for r in reports}))
    contexts = ', '.join(str(n) for n in sorted({r['config']['num_ctx'] for r in reports}))
    lines = ['# Long-horizon: resumen medido', '',
             f"Tareas: {stats['tasks']}; corridas: {stats['runs']}; modelos: {models}; num_ctx configurado: {contexts}.",
             f"Aprobación: {stats['pass_rate']:.1%}; llamadas por corrida (mín./mediana/máx.): {stats['calls_min']}/{stats['calls_median']}/{stats['calls_max']}.",
             f"Corrida más larga: {longest['run_id']} ({longest['model']}, {longest['seconds']} s).",
             f"Corridas con al menos 15 llamadas: {stats['runs_ge_15']}."]
    incomplete = [f"{r['model']} ({len(r['runs'])}/{r.get('expected_runs', len(r['runs']))})" for r in reports if len(r['runs']) < r.get('expected_runs', len(r['runs']))]
    if incomplete:
        lines.append('Evaluaciones incompletas: ' + ', '.join(incomplete) + '.')
    if not stats['runs_ge_15'] or not any(r['status'] == 'PASS' for r in rows):
        counts = Counter(reason for row in rows for reason in row['reasons'])
        if not stats['runs_ge_15']:
            lines.append('Ninguna corrida reportada alcanzó 15 llamadas.')
        if not any(r['status'] == 'PASS' for r in rows):
            lines.append('Ninguna corrida reportada aprobó.')
        lines.append('Tres razones más frecuentes: ' + '; '.join(f'{reason} ({n})' for reason, n in counts.most_common(3)) + '.')
    known = {r['run_id'] for r in rows}
    with closing(sqlite3.connect(out / 'traces.db')) as db:
        orphaned = [(rid, count) for rid, count in db.execute("SELECT run_id, SUM(kind='tool_call') FROM events WHERE run_id LIKE 'longhorizon:%' GROUP BY run_id") if rid not in known]
    if orphaned:
        lines.append('Trazas sin resultado evaluado en los reportes: ' + '; '.join(f'{rid} ({count} llamadas)' for rid, count in orphaned) + '.')
    provider_description = 'modelos locales' if all(r['provider'] == 'ollama' for r in reports) else 'proveedores configurados por el usuario'
    lines.extend(['', f'Limitaciones: suite sintética pequeña, {provider_description}, hecha en diciembre de 2026; no demuestra rendimiento en producción. La descripción de escritura no especifica explícitamente que la ruta debe ser relativa.'])
    atomic_write(out / 'SUMMARY.md', '\n'.join(lines) + '\n')


def run_suite(model, provider='ollama', base_url=None, tasks=None, variants=('clean', 'faulty'), runs=2, config_path=None, out=Path('reports/longhorizon')):
    config = load_config(config_path) if config_path else load_config()
    selected = list(TASKS) if tasks is None else tasks
    if runs < 1 or not selected or any(t not in TASKS for t in selected) or any(v not in ('clean', 'faulty') for v in variants) or not variants:
        raise ValueError('invalid_selection')
    if provider == 'ollama':
        llm = OllamaChat(model=model, base_url=base_url, timeout=config.wall_seconds, num_ctx=config.num_ctx, think=config.think)
    elif provider == 'openai':
        llm = ProviderChat(provider='openai', model=model, base_url=base_url, timeout=config.wall_seconds, key=os.environ.get('OPENAI_API_KEY', ''))
    else:
        raise ValueError('invalid_provider')
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    trace = Trace(out / 'traces.db')
    rows = []
    report = {'engine': 'native', 'provider': provider, 'model': model, 'date': date.today().isoformat(),
              'config': asdict(config), 'expected_runs': len(selected) * len(variants) * runs, 'runs': rows, 'summary': summarize(rows)}
    safe_model = re.sub(r'[^a-zA-Z0-9_.-]+', '_', model)
    stem = out / f"longhorizon-native-{safe_model}-{report['date']}"

    def save():
        report['summary'] = summarize(rows)
        atomic_write(Path(str(stem) + '.json'), json.dumps(report, indent=2, ensure_ascii=False) + '\n')
        atomic_write(Path(str(stem) + '.md'), markdown(report))
        write_summary(out)

    try:
        for task_id in selected:
            for variant in variants:
                for _ in range(runs):
                    rid = f"longhorizon:{task_id}:{variant}:{uuid.uuid4().hex}"
                    rows.append(asyncio.run(run_one(TASKS[task_id], variant, llm, config, trace, rid)))
                    save()
    finally:
        trace.close()
    return report
