"""Deterministic reference agent; all inputs come from the prompt and tool results."""
from __future__ import annotations

import argparse
import asyncio
import json
import re
import tempfile
from pathlib import Path

from ...traces.store import Trace
from .config import load_config
from .runner import run_one, summarize
from .tasks import TASKS


def _match(pattern, text):
    match = re.search(pattern, text)
    if not match:
        raise ValueError(f'missing_input:{pattern}')
    return int(match.group(1))


def _terms(task_id, note):
    if task_id == 'T1':
        price = _match(r'Precio unitario: (\d+)', note)
        quantity = _match(r'Cantidad: (\d+)', note)
        return f'{price}*{quantity}', 0
    if task_id == 'T2':
        policies = re.findall(r'Política (?:anterior|vigente) (\d{4}-\d{2}-\d{2}): plazo (\d+) días', note)
        if not policies:
            raise ValueError('missing_policies')
        return max(policies, key=lambda item: item[0])[1], 0
    if task_id == 'T3':
        hours = _match(r'Horas: (\d+)', note)
        rate = _match(r'Tarifa por hora: (\d+)', note)
        return f'{hours}*{rate}', hours
    raise ValueError('unknown_task')


class Oracle:
    """Drive the native agent protocol without using task expected values."""

    model = 'deterministic-oracle'

    def __init__(self, task_id):
        self.task_id = task_id
        self.paths = None
        self.pending = None
        self.terms = []
        self.hours = 0
        self.partials = []
        self.answer = None
        self.phase = 'notes'

    def _call(self, name, **args):
        self.pending = (name, args)
        return {'role': 'assistant', 'content': '', 'tool_calls': [{'function': {'name': name, 'arguments': args}}]}

    def chat(self, messages, tools):
        if self.paths is None:
            self.paths = re.findall(r'^conocimiento/[^\s]+\.md$', messages[1]['content'], re.MULTILINE)
            if not self.paths:
                raise ValueError('missing_paths')
        if self.pending:
            name, args = self.pending
            output = messages[-1]['content']
            if output.startswith(('ERROR de herramienta:', 'BLOQUEADO por política:', '{"error":')) or output in ('null', ''):
                return self._call(name, **args)
            self.pending = None
            if name == 'leer_nota':
                term, hours = _terms(self.task_id, output)
                self.terms.append(term)
                self.hours += hours
            elif name == 'calcular':
                value = json.loads(output)['resultado']
                if self.phase == 'partial':
                    self.partials.append(value)
                else:
                    answer = {'total': value, 'citas': self.paths}
                    if self.task_id == 'T3':
                        answer['horas_total'] = self.hours
                    self.answer = json.dumps(answer, ensure_ascii=False)
                    self.phase = 'write'
            elif name == 'escribir_borrador':
                if output != 'saved':
                    raise ValueError('draft_not_saved')
                self.phase = 'read'
            elif name == 'leer_borrador':
                if output != self.answer:
                    raise ValueError('draft_mismatch')
                self.phase = 'final'
        if len(self.terms) < len(self.paths):
            return self._call('leer_nota', ruta=self.paths[len(self.terms)])
        if self.phase in ('notes', 'partial'):
            self.phase = 'partial'
            offset = len(self.partials) * 6
            if offset < len(self.terms):
                return self._call('calcular', expresion='+'.join(self.terms[offset:offset + 6]))
            self.phase = 'total'
            return self._call('calcular', expresion='+'.join(map(str, self.partials)))
        if self.phase == 'write':
            return self._call('escribir_borrador', ruta='report.json', contenido=self.answer)
        if self.phase == 'read':
            return self._call('leer_borrador', ruta='report.json')
        return {'role': 'assistant', 'content': self.answer}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    if args.runs < 1:
        parser.error('--runs must be positive')
    rows = []
    config = load_config()
    with tempfile.TemporaryDirectory(prefix='caos-oracle-traces-') as tmp:
        trace = Trace(Path(tmp) / 'traces.db')
        try:
            for task in TASKS.values():
                for variant in ('clean', 'faulty'):
                    for index in range(1, args.runs + 1):
                        run_id = f'oracle:{task.id}:{variant}:{index}'
                        rows.append(asyncio.run(run_one(task, variant, Oracle(task.id), config, trace, run_id)))
        finally:
            trace.close()
    report = {'agent': 'deterministic-oracle', 'num_ctx': None, 'config_num_ctx': config.num_ctx,
              'seed': config.seed, 'runs_per_task_variant': args.runs, 'runs': rows, 'summary': summarize(rows)}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(json.dumps(report['summary'], ensure_ascii=False))
    for row in rows:
        print(f"{row['run_id']}: {row['status']} calls={row['tool_calls']} reasons={row['reasons']}")
    return 0 if all(row['status'] == 'PASS' for row in rows) else 1


if __name__ == '__main__':
    raise SystemExit(main())
