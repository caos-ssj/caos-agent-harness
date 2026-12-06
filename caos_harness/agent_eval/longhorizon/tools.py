"""Offline tools for the synthetic evaluation; drafts stay in a per-run directory."""
from __future__ import annotations

import ast
import json
import math
import operator
import os
import stat
from pathlib import Path

from ...memory.server import InMemoryKnowledge, _Result
from ...policy.guard import Blocked

MAX_BYTES = 20 * 1024
_OPERATORS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
              ast.Div: operator.truediv, ast.Mod: operator.mod}


def calculate(expression: str) -> float:
    if len(expression) > 256:
        raise ValueError("expression_too_long")
    tree = ast.parse(expression, mode="eval")
    if sum(1 for _ in ast.walk(tree)) > 64:
        raise ValueError("expression_too_complex")

    def visit(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            value = node.value
        elif isinstance(node, ast.UnaryOp) and type(node.op) in (ast.UAdd, ast.USub):
            operand = visit(node.operand)
            value = operand if isinstance(node.op, ast.UAdd) else -operand
        elif isinstance(node, ast.BinOp) and type(node.op) in _OPERATORS:
            value = _OPERATORS[type(node.op)](visit(node.left), visit(node.right))
        else:
            raise ValueError("unsupported_expression")
        if abs(value) > 10**12 or not math.isfinite(value):
            raise ValueError("number_out_of_range")
        return value
    return visit(tree.body)


class LongHorizonTools:
    def __init__(self, notes: dict[str, str], sandbox: Path, check=None):
        self.knowledge = InMemoryKnowledge(notes)
        self.sandbox = Path(sandbox)
        self.check = check

    def _draft(self, ruta: str, *, content: str | None = None) -> str:
        # Directory file descriptors and O_NOFOLLOW prevent symlink traversal, including races.
        if not isinstance(ruta, str) or not ruta or ruta.startswith(("/", "~")) or "\\" in ruta or "\x00" in ruta:
            raise Blocked("path_outside_sandbox")
        parts = ruta.split("/")
        if any(p in ("", ".", "..") for p in parts):
            raise Blocked("path_outside_sandbox")
        if content is not None and len(content.encode("utf-8")) > MAX_BYTES:
            raise Blocked("draft_too_large")
        fd = os.open(self.sandbox, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            for component in parts[:-1]:
                nxt = os.open(component, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                os.close(fd)
                fd = nxt
            flags = os.O_NOFOLLOW | os.O_NONBLOCK | (os.O_RDONLY if content is None else os.O_WRONLY | os.O_CREAT)
            target = os.open(parts[-1], flags, 0o600, dir_fd=fd)
            try:
                info = os.fstat(target)
                if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                    raise Blocked("invalid_draft_file")
                if content is None:
                    data = os.read(target, MAX_BYTES + 1)
                    if len(data) > MAX_BYTES:
                        raise Blocked("draft_too_large")
                    return data.decode("utf-8")
                os.ftruncate(target, 0)
                data = content.encode("utf-8")
                while data:
                    data = data[os.write(target, data):]
                return "saved"
            finally:
                os.close(target)
        except OSError as exc:
            raise Blocked("invalid_draft_path") from exc
        finally:
            os.close(fd)

    async def call_tool(self, name, args):
        if name in ("buscar_notas", "leer_nota"):
            return await self.knowledge.call_tool(name, args)
        if name == "calcular":
            return _Result([json.dumps({"resultado": calculate(args["expresion"])})])
        if name == "escribir_borrador":
            return _Result([self._draft(args["ruta"], content=args["contenido"])])
        if name == "leer_borrador":
            return _Result([self._draft(args["ruta"])])
        if name == "verificar" and self.check:
            verdict = self.check(args.get("respuesta", ""))
            return _Result([json.dumps({"pasados": verdict.passed_checks, "fallados": verdict.failed_checks}, ensure_ascii=False)])
        raise Blocked(f"tool_not_allowed:{name}")
