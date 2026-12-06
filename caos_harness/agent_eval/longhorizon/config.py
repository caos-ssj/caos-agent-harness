from __future__ import annotations
from dataclasses import dataclass
from pathlib import Path
import tomllib
from ...policy.guard import Policy

TOOLS = {'buscar_notas', 'leer_nota', 'calcular', 'escribir_borrador', 'leer_borrador', 'verificar'}
DEFAULT_PATH = Path(__file__).resolve().parent.parent / 'longhorizon.toml'


@dataclass(frozen=True)
class Config:
    max_steps: int = 40
    max_tool_calls: int = 35
    wall_seconds: float = 900.0
    max_result_chars: int = 3000
    num_ctx: int = 8192
    seed: int = 0
    think: bool = False

    def policy(self):
        return Policy(max_steps=self.max_steps, max_tool_calls=self.max_tool_calls,
                      wall_seconds=self.wall_seconds, max_result_chars=self.max_result_chars, allowed=set(TOOLS))


def load_config(path=DEFAULT_PATH):
    with open(path, 'rb') as f:
        config = Config(**tomllib.load(f))
    if min(config.max_steps, config.max_tool_calls, config.wall_seconds, config.max_result_chars, config.num_ctx) <= 0:
        raise ValueError('config_values_must_be_positive')
    return config
