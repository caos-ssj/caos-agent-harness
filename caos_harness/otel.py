"""What the agents did, in the format other tools read: OpenTelemetry spans (OTLP JSON) with the names of its conventions for generative AI.

The conventions are marked "Development": names may still change there. Only what was measured is written: no prompt, no answer, no price.
It writes to whoever asked for it on this machine; nothing is sent anywhere."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from . import ledger

CONVENTION = "https://github.com/open-telemetry/semantic-conventions-genai"
# Who makes the model behind each tool, when the tool has only one. OpenCode, Antigravity and a local model may run others: they say none.
PROVIDER = {"claude": "anthropic", "codex": "openai"}


def _attr(key: str, value) -> dict:
    kind = "intValue" if isinstance(value, int) and not isinstance(value, bool) else "stringValue"
    return {"key": key, "value": {kind: str(value)}}


def spans(project, since: float = 0.0, limit: int = 5000) -> dict:
    from . import orchestrator, providers
    trace = project.board.trace
    rows = []
    if trace is not None:
        with trace.lock:
            rows = trace.db.execute("SELECT seq, ts, name, status, seconds, data FROM events WHERE run_id=? AND source='agent' AND kind='call' AND ts>=? ORDER BY seq DESC LIMIT ?",
                                    (ledger.RUN, float(since), int(limit))).fetchall()
    out = []
    for seq, ts, name, status, seconds, data in reversed(rows):
        try:
            d = json.loads(data) if data else {}
        except ValueError:
            d = {}
        a = project.agents.get(name)
        fam = orchestrator.family(a) if a else None
        model = providers.model_of(a.command, a.provider, a.model, a.system) if a else None
        end = int(ts * 1_000_000_000)
        ident = hashlib.sha256(f"{project.root}|{seq}".encode()).hexdigest()
        attrs = [_attr("gen_ai.operation.name", "invoke_agent"), _attr("gen_ai.agent.name", name)]
        if PROVIDER.get(fam or ""):
            attrs.append(_attr("gen_ai.provider.name", PROVIDER[fam]))
        if model:
            attrs.append(_attr("gen_ai.request.model", model))
        for key, field in (("gen_ai.usage.input_tokens", "tokens_in"), ("gen_ai.usage.output_tokens", "tokens_out")):
            if isinstance(d.get(field), int):
                attrs.append(_attr(key, d[field]))
        if status != "ok":
            attrs.append(_attr("error.type", "_OTHER"))
        out.append({"traceId": ident[:32], "spanId": ident[32:48], "name": f"invoke_agent {name}", "kind": 3, "startTimeUnixNano": str(end - int((seconds or 0) * 1_000_000_000)),
                    "endTimeUnixNano": str(end), "attributes": attrs, "status": {"code": 1 if status == "ok" else 2}})
    return {"resourceSpans": [{"resource": {"attributes": [_attr("service.name", "caos-agent-harness")]},
                               "scopeSpans": [{"scope": {"name": "caos_harness.otel"}, "schemaUrl": CONVENTION, "spans": out}]}]}


def write(project, path: Path, since: float = 0.0) -> int:
    data = spans(project, since)
    path.write_text(json.dumps(data), encoding="utf-8")
    return len(data["resourceSpans"][0]["scopeSpans"][0]["spans"])
