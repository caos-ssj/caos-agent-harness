"""Pytest plugin for mutation runs: reorder collected tests without filtering any."""
import os


def pytest_collection_modifyitems(items):
    focus = os.environ.get('CAOS_MUTATION_FOCUS', '').replace('\\', '/')
    if focus:
        items.sort(key=lambda item: not str(item.path).replace('\\', '/').endswith('/' + focus))
