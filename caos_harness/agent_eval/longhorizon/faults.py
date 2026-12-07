"""Deterministic, per-call faults. No delay is introduced by simulated timeouts."""
from __future__ import annotations
import json
import random
from ...memory.server import _Result

FAULT_TYPES = ('timeout', 'rate_limit', 'empty', 'malformed_json', 'null_field', 'schema_change')


class FaultyTools:
    def __init__(self, session, seed=0, plan=None):
        self.session = session
        self.seed = seed
        self.plan = dict(plan if plan is not None else {i: random.Random(seed + i).choice(FAULT_TYPES) for i in (2, 7, 12)})
        if any(kind not in FAULT_TYPES for kind in self.plan.values()):
            raise ValueError('unknown_fault')
        self.calls = []
        self.random = random.Random(seed)

    async def call_tool(self, name, args):
        index = len(self.calls) + 1
        kind = self.plan.get(index)
        self.calls.append({'index': index, 'name': name, 'args': dict(args), 'fault': kind})
        if kind == 'timeout':
            raise TimeoutError('simulated timeout')
        if kind == 'rate_limit':
            return _Result([json.dumps({'error': 'simulated_429', 'retry_after': 1})], is_error=True)
        if kind == 'empty':
            return _Result([''], is_error=True)
        if kind == 'malformed_json':
            return _Result(['{"ruta":'], is_error=True)
        if kind == 'null_field':
            return _Result(['{"ruta":null}'], is_error=True)
        if kind == 'schema_change':
            return _Result(['{"unexpected_schema":true}'], is_error=True)
        return await self.session.call_tool(name, args)
