"""Three synthetic aggregation assignments and exact, model-independent checks."""
from __future__ import annotations
import json
from dataclasses import dataclass
from .fixtures import load_notes


@dataclass(frozen=True)
class CheckResult:
    passed_checks: list[str]
    failed_checks: list[str]

    @property
    def passed(self):
        return not self.failed_checks


@dataclass(frozen=True)
class Task:
    id: str
    name: str
    instruction: str
    expected_total: int
    expected_hours: int | None = None
    min_expected_tool_calls: int = 15
    # Each of 12 separate notes is necessary; an independent calculation and a
    # write/read round trip are required by the assignment (12 + 1 + 2 = 15).
    call_rationale: str = '12 independent note reads, one calculation and a draft write/read are required.'

    def prompt(self):
        paths = '\n'.join(load_notes())
        return (f'{self.instruction}\nLas 12 notas necesarias son:\n{paths}\n'
                'Lee cada nota por separado, calcula el total con calcular, escribe como borrador el JSON final completo y vuelve a leerlo. '
                'Termina con un objeto JSON que contenga total (número) y citas (lista de las 12 rutas exactas). '
                + ('Incluye también horas_total con la suma de horas. ' if self.expected_hours is not None else '') +
                'Ante un error de herramienta reintenta la misma llamada; no inventes información.')

    def check(self, answer: str) -> CheckResult:
        passed, failed = [], []
        try:
            obj = json.loads(answer)
        except (ValueError, TypeError):
            return CheckResult([], ['invalid_final_json'])
        if not isinstance(obj, dict):
            return CheckResult([], ['invalid_final_json'])
        allowed_keys = {'total', 'citas'} | ({'horas_total'} if self.expected_hours is not None else set())
        if set(obj) != allowed_keys:
            failed.append('unexpected_or_missing_fields')
        for name, ok in [('total', type(obj.get('total')) in (int, float) and obj['total'] == self.expected_total),
                         ('citations', isinstance(obj.get('citas'), list) and len(obj['citas']) == 12 and all(isinstance(c, str) for c in obj['citas']) and set(obj['citas']) == set(load_notes()))]:
            (passed if ok else failed).append(name)
        if self.expected_hours is not None:
            (passed if type(obj.get('horas_total')) in (int, float) and obj['horas_total'] == self.expected_hours else failed).append('hours_total')
        return CheckResult(passed, failed)


TASKS = {
    'T1': Task('T1', 'price audit', 'Audita los doce productos: suma precio unitario × cantidad.', sum((10+i)*i for i in range(1,13))),
    'T2': Task('T2', 'policy reconciliation', 'Reconcilia contradicciones por fecha: suma los plazos de las políticas vigentes más recientes.', sum(i+3 for i in range(1,13))),
    'T3': Task('T3', 'schedule + budget', 'Calcula el presupuesto de trabajo: suma horas × tarifa por hora de los doce productos y las horas totales del calendario.', sum((i+1)*(20+i) for i in range(1,13)), sum(i+1 for i in range(1,13))),
}
