#!/usr/bin/env python3
"""Verify origin files, then run the Blender bake with a pinned executable."""
import argparse
import hashlib
import http.cookiejar
import json
import os
from pathlib import Path
import subprocess
import tempfile
import urllib.request
import zipfile
import time

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]


def file_hash(path):
    with path.open('rb') as input_file:
        return hashlib.file_digest(input_file, 'sha256').hexdigest()


def download_asset(url, target):
    if url.startswith('https://kenney.nl/assets/'):
        slug = url.rstrip('/').split('/')[-1]
        cj = http.cookiejar.CookieJar()
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
        opener.addheaders = [('User-Agent', 'Mozilla/5.0 (CAOS lab-bake/1.0)'), ('Referer', url)]
        opener.open(url, timeout=45).read()
        hex_id = f'assets/{slug}'.encode().hex()
        meta = json.loads(opener.open(f'https://kenney.nl/download-link/{hex_id}', timeout=45).read().decode())
        with opener.open(meta['url'], timeout=60) as remote, target.open('wb') as local:
            while data := remote.read(65536):
                local.write(data)
        return
    request = urllib.request.Request(url, headers={'User-Agent': 'CAOS lab-bake/1.0'})
    with urllib.request.urlopen(request, timeout=45) as remote, target.open('wb') as local:
        while data := remote.read(65536):
            local.write(data)


def extract_models(archive_path, prefix, files, unpacked):
    with zipfile.ZipFile(archive_path) as archive:
        names = set(archive.namelist())
        for file in files:
            member = f'{prefix}{file}'
            if member not in names:
                raise SystemExit(f'Falta {member} dentro de {archive_path.name}.')
            (unpacked / file).write_bytes(archive.read(member))
            mtl = file[:-4] + '.mtl' if file.endswith('.obj') else None
            if mtl and f'{prefix}{mtl}' in names:
                (unpacked / mtl).write_bytes(archive.read(f'{prefix}{mtl}'))
        for name in names:
            if name.startswith(prefix) and name.endswith('.mtl'):
                (unpacked / Path(name).name).write_bytes(archive.read(name))
            if name.endswith('Textures/colormap.png'):
                tex_dir = unpacked / 'Textures'
                tex_dir.mkdir(exist_ok=True)
                (tex_dir / 'colormap.png').write_bytes(archive.read(name))


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('--cache', type=Path, required=True, help='Caché fuera del repo. Coloca los ZIP descartables aquí.')
    cli.add_argument('--output', type=Path, default=REPO / 'web/public/prueba3d/piloto')
    cli.add_argument('--atlas', type=int, choices=[512, 1024, 2048], default=1024)
    cli.add_argument('--samples', type=int, default=48)
    cli.add_argument('--threads', type=int, default=8)
    cli.add_argument('--python-deps', type=Path, help='site-packages externo para Blender cuando falta NumPy del sistema.')
    args = cli.parse_args()
    if args.samples < 1 or args.threads < 1:
        cli.error('Las muestras y los hilos deben ser positivos.')
    cache = args.cache.resolve()
    if cache.is_relative_to(REPO):
        cli.error('La caché de descargas debe estar fuera del repositorio.')
    cache.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    assets = json.loads((HERE / 'origen.json').read_text())
    for asset in assets:
        if asset.get('uses_existing_runtime'):
            continue
        path = cache / asset['file']
        if not path.exists():
            if not asset['url']:
                raise SystemExit(f'Guarda {asset["file"]} en {cache} desde {asset["page"]}.')
            partial = path.with_suffix(path.suffix + '.partial')
            download_asset(asset['url'], partial)
            if file_hash(partial) != asset['sha256']:
                raise SystemExit(f'SHA-256 distinto al fijado para {path.name}.')
            partial.replace(path)
        if file_hash(path) != asset['sha256']:
            raise SystemExit(f'SHA-256 distinto al fijado para {path.name}.')
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='lab-bake-', dir=output.parent) as temp:
        unpacked = Path(temp) / 'kit'
        unpacked.mkdir()
        staged = Path(temp) / 'export'
        staged.mkdir()
        extract_models(
            cache / 'kenney-furniture.zip',
            'Models/',
            (
                'computerMouse.obj',
                'speakerSmall.obj',
                'books.obj',
                'laptop.obj',
                'computerScreen.obj',
                'loungeSofa.obj',
                'loungeChairRelax.obj',
                'loungeChair.obj',
                'tableCoffeeGlass.obj',
                'lampRoundTable.obj',
                'sideTable.obj',
                'rugRounded.obj',
            ),
            unpacked,
        )
        extract_models(
            cache / 'kenney-nature-kit.zip',
            'Models/OBJ format/',
            (
                'tree_palmDetailedShort.obj',
                'plant_bushDetailed.obj',
                'plant_bushLarge.obj',
                'grass_leafsLarge.obj',
                'plant_flatTall.obj',
            ),
            unpacked,
        )
        extract_models(
            cache / 'kenney-city-commercial.zip',
            'Models/OBJ format/',
            (
                'building-skyscraper-a.obj',
                'building-skyscraper-b.obj',
                'building-skyscraper-c.obj',
                'building-skyscraper-d.obj',
                'building-skyscraper-e.obj',
                'building-a.obj',
                'building-d.obj',
                'building-h.obj',
            ),
            unpacked,
        )
        extract_models(
            cache / 'kenney-space-station.zip',
            'Models/OBJ format/',
            (
                'computer-system.obj',
                'computer-wide.obj',
                'computer-screen.obj',
                'computer.obj',
                'container-tall.obj',
                'container-wide.obj',
                'container-flat.obj',
                'display-wall-wide.obj',
                'display-wall.obj',
                'pipe.obj',
                'pipe-bend.obj',
                'pipe-ring.obj',
                'rail-narrow.obj',
                'table-display.obj',
                'table-display-small.obj',
                'table-display-planet.obj',
                'table-inset.obj',
                'table-inset-small.obj',
                'structure-panel.obj',
                'wall-detail.obj',
                'floor-panel.obj',
            ),
            unpacked,
        )
        extract_models(
            cache / 'kenney-space-kit.zip',
            'Models/OBJ format/',
            (
                'machine_generator.obj',
                'machine_generatorLarge.obj',
                'machine_barrel.obj',
                'machine_wireless.obj',
                'machine_wirelessCable.obj',
                'desk_computer.obj',
                'desk_computerCorner.obj',
                'desk_computerScreen.obj',
                'pipe_ring.obj',
                'pipe_straight.obj',
                'pipe_cornerRound.obj',
                'satelliteDish_detailed.obj',
            ),
            unpacked,
        )
        seconds = time.perf_counter() - started
        env = os.environ.copy()
        options = []
        if args.python_deps:
            env['PYTHONPATH'] = str(args.python_deps.resolve())
            options.append('--python-use-system-env')
        subprocess.run(
            [
                '/usr/bin/blender',
                '--background',
                '--factory-startup',
                *options,
                '--threads',
                str(args.threads),
                '--python-exit-code',
                '3',
                '--python',
                str(HERE / 'bake.py'),
                '--',
                str(cache),
                str(unpacked),
                str(staged),
                str(args.atlas),
                str(args.samples),
                str(args.threads),
                str(seconds),
            ],
            check=True,
            env=env,
        )
        files = sorted(staged.iterdir(), key=lambda path: (path.suffix == '.gltf', path.name))
        output.mkdir(parents=True, exist_ok=True)
        for path in files:
            path.replace(output / path.name)


if __name__ == '__main__':
    main()
