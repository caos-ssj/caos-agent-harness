"""Load the versioned synthetic notes without external services."""
import json
from importlib.resources import files


def load_notes() -> dict[str, str]:
    path = files('caos_harness').joinpath('data/longhorizon/corpus.json')
    rows = json.loads(path.read_text(encoding='utf-8'))
    notes = {r['ruta']: r['texto'] for r in rows}
    if len(notes) != len(rows):
        raise ValueError('duplicate_note_path')
    return notes
