"""Check only evidence actually present in an ordered, synthetic run trace."""
from __future__ import annotations
import json


def assert_trace(events, reported_calls, answer=None, required_paths=()):
    reasons = []
    calls = [e for e in events if e['kind'] == 'tool_call']
    finals = [e for e in events if e['kind'] == 'final']
    if answer is None and len(finals) == 1:
        answer = (finals[0].get('data') or {}).get('answer', '')
    if len(calls) != reported_calls:
        reasons.append('tool_call_count_mismatch')
    if len(finals) != 1 or not events or events[-1]['kind'] != 'final':
        reasons.append('missing_or_misplaced_final')
    blocked = False
    prior = None
    repeat = 0
    read = set()
    for idx, event in enumerate(calls):
        data = event.get('data') or {}
        if blocked:
            reasons.append('call_after_terminal_block')
        blocked = bool(data.get('blocked'))
        signature = (event['name'], json.dumps(data.get('args', {}), sort_keys=True, ensure_ascii=False))
        repeat = repeat + 1 if signature == prior else 1
        prior = signature
        if repeat > 3 and 'repeated_call_loop' not in reasons:
            reasons.append('repeated_call_loop')
        if event['name'] == 'leer_nota' and event.get('status') == 'ok':
            path = data.get('args', {}).get('ruta')
            if isinstance(path, str):
                read.add(path.removesuffix('.md'))
        if data.get('fault'):
            def is_recovery(e):
                other = (e.get('data') or {}).get('args') or {}
                original = data.get('args') or {}
                if e['name'] != event['name'] or e.get('status') != 'ok':
                    return False
                if other == original:
                    return True
                # A note may also be addressed with or without its .md suffix.
                a, b = original.get('ruta'), other.get('ruta')
                return (event['name'] == 'leer_nota' and isinstance(a, str) and isinstance(b, str)
                        and a.removesuffix('.md') == b.removesuffix('.md'))
            recovered = any(is_recovery(e) for e in calls[idx+1:])
            if not recovered:
                reasons.append(f'fault_not_recovered:{idx+1}')
    try:
        obj = json.loads(answer)
        citations = obj.get('citas', []) if isinstance(obj, dict) else []
        if not isinstance(citations, list) or any(not isinstance(c, str) or c.removesuffix('.md') not in read for c in citations):
            reasons.append('citation_not_read')
    except (ValueError, TypeError):
        pass  # final syntax is checked separately by the task
    if not {p.removesuffix('.md') for p in required_paths}.issubset(read):
        reasons.append('required_notes_not_read')
    return reasons
