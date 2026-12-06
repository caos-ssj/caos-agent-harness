import asyncio

import pytest

from caos_harness.agent_eval.longhorizon.config import Config
from caos_harness.agent_eval.longhorizon.oracle import Oracle, _terms
from caos_harness.agent_eval.longhorizon.runner import run_one
from caos_harness.agent_eval.longhorizon.tasks import TASKS
from caos_harness.traces.store import Trace


@pytest.mark.parametrize('task_id', list(TASKS))
@pytest.mark.parametrize('variant', ['clean', 'faulty'])
def test_oracle_solves_each_task_with_real_tools_and_checkers(task_id, variant):
    trace = Trace()
    try:
        result = asyncio.run(run_one(TASKS[task_id], variant, Oracle(task_id), Config(), trace, 'oracle-test'))
    finally:
        trace.close()
    assert result['status'] == 'PASS', result['reasons']
    assert result['tool_calls'] >= 15


def test_oracle_extracts_values_and_resolves_policy_by_date():
    note = ('Precio unitario: 99. Cantidad: 3.\n'
            'Política vigente 2026-01-01: plazo 9 días.\n'
            'Política anterior 2026-12-01: plazo 7 días.\n'
            'Horas: 8. Tarifa por hora: 15.')
    assert _terms('T1', note) == ('99*3', 0)
    assert _terms('T2', note) == ('7', 0)
    assert _terms('T3', note) == ('8*15', 8)
