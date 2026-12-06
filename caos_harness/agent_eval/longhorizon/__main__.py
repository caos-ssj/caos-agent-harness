import argparse
import json
from pathlib import Path
from .runner import run_suite


def main():
    p = argparse.ArgumentParser(description='Offline synthetic long-horizon agent evaluation')
    p.add_argument('--model', required=True)
    p.add_argument('--provider', choices=('ollama', 'openai'), default='ollama')
    p.add_argument('--base-url')
    p.add_argument('--tasks', default='all')
    p.add_argument('--variants', default='clean,faulty')
    p.add_argument('--runs', type=int, default=2)
    p.add_argument('--config')
    p.add_argument('--out', type=Path, default=Path('reports/longhorizon'))
    a = p.parse_args()
    report = run_suite(a.model, a.provider, a.base_url, None if a.tasks == 'all' else a.tasks.split(','), a.variants.split(','), a.runs, a.config, a.out)
    print(json.dumps(report['summary'], ensure_ascii=False))


if __name__ == '__main__':
    main()
