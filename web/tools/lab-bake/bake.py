"""Compose, unwrap, bake, and export the pilot and cutting-edge AI lab Blender scene (Step 4B · Checkpoint 1b)."""
from array import array
from pathlib import Path
import json
import struct
import sys
import time
import zlib
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pilot import Workshop, rgb, select, xyz


def seconds(start):
    return round(time.perf_counter() - start, 3)


def lighting(cache):
    world = bpy.data.worlds.new('Estudio de referencia')
    bpy.context.scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    env = tree.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(str(cache / 'studio_small_08_1k.hdr'))
    back = tree.nodes.get('Background')
    tree.links.new(env.outputs['Color'], back.inputs[0])

    def area(name, at, target, watts, width, length, color):
        light = bpy.data.lights.new(name, 'AREA')
        light.color = rgb(color)
        light.energy = watts
        light.shape = 'RECTANGLE'
        light.size, light.size_y = width, length
        ob = bpy.data.objects.new(name, light)
        bpy.context.collection.objects.link(ob)
        ob.location = xyz(at)
        ob.rotation_euler = (Vector(xyz(target)) - ob.location).to_track_quat('-Z', 'Y').to_euler()
        return light

    # ONE warm champagne hero light (#EBD3BB) focused on the central Data-Core & main console
    hero = area('Champán · héroe núcleo', (-.55, 3.65, .28), (-.45, .58, -.55), 540, 1.35, .48, 'EBD3BB')
    # Crisp neutral silver-white & cold steel ceiling lights (clear studio readability at night, natural fill by day)
    north = area('Plata fría norte', (-.55, 3.65, -1.85), (-.47, .35, -.35), 420, 6.4, .55, 'E4E8EE')
    front = area('Contraluz plata frontal', (-1.45, 3.35, 2.55), (-.82, .28, -.05), 340, 7.2, 2.4, 'DCE0E8')
    window = area('Ventanal norte neutro', (-.20, 4.10, -4.65), (-.35, .25, .60), 360, 10.2, 3.2, 'DCEBFF')
    east_window = area('Ventanal este diurno', (8.90, 3.85, -.50), (2.40, .25, .45), 240, 3.6, 8.2, 'FFF0DA')
    fill = area('Plata zona orquestación y director', (4.20, 3.45, 2.20), (4.10, .35, 1.45), 420, 4.4, 2.8, 'E4E8EE')
    # Technical silver lights for GPU Racks, Supercomputer Core, Analysis Table, Local Room & Curved Data Wall
    racks_key = area('Plata técnica · Racks y Supercomputador', (-4.85, 3.55, -2.55), (-4.85, 1.32, -4.75), 580, 5.8, 1.15, 'E6EAF0')
    local_key = area('Plata técnica · Sala local y bancos', (-6.35, 3.25, 1.15), (-8.55, .75, 1.00), 540, 3.0, 4.0, 'E2E7EE')
    west_rim = area('Borde plata oeste', (-9.85, 3.55, -.40), (-8.65, 1.10, -.40), 400, 1.4, 8.8, 'E8ECF2')
    east_wall = area('Plata técnica · Video wall curvo', (5.35, 3.55, -.65), (5.35, 1.35, -2.65), 560, 4.6, 1.6, 'E6E9EE')
    # Zone 4 · Balcony lighting: cool skylight + warm champagne table lamp (#EBD3BB)
    balcony_sky = area('Balcón cielo frío', (12.10, 4.20, .10), (11.85, .20, -.30), 260, 4.4, 6.4, 'DCEAFF')
    balc_lamp_data = bpy.data.lights.new('Balcón lamparita champán', 'POINT')
    balc_lamp_data.color = rgb('EBD3BB')
    balc_lamp_data.energy = 75
    balc_lamp_data.shadow_soft_size = .18
    balc_lamp_ob = bpy.data.objects.new('Balcón lamparita champán', balc_lamp_data)
    bpy.context.collection.objects.link(balc_lamp_ob)
    balc_lamp_ob.location = xyz((12.18, .76, -.78))
    # Direct daytime sunlight streaming through the north and east curtain walls
    sun_data = bpy.data.lights.new('Sol norte-este diurno', 'SUN')
    sun_data.color = rgb('FFF2DC')
    sun_data.energy = 0.0
    sun_data.angle = .075
    sun_ob = bpy.data.objects.new('Sol norte-este diurno', sun_data)
    bpy.context.collection.objects.link(sun_ob)
    sun_ob.location = xyz((14.0, 11.5, -13.0))
    sun_ob.rotation_euler = (Vector(xyz((-1.0, 0.0, 0.0))) - sun_ob.location).to_track_quat('-Z', 'Y').to_euler()

    def phase(name):
        day = name == 'dia'
        back.inputs['Strength'].default_value = .95 if day else .26
        sun_data.energy = 1.85 if day else 0.0
        hero.energy = 200 if day else 520
        north.energy = 520 if day else 320
        front.energy = 480 if day else 250
        window.energy = 2300 if day else 260
        east_window.energy = 1800 if day else 180
        fill.energy = 520 if day else 310
        racks_key.energy = 720 if day else 480
        local_key.energy = 680 if day else 440
        west_rim.energy = 520 if day else 340
        east_wall.energy = 640 if day else 440
        balcony_sky.energy = 720 if day else 200
        balc_lamp_data.energy = 14 if day else 68

    return phase


def join_and_unwrap(groups, resolution):
    merged = {}
    for label, parts in groups.items():
        select(parts)
        bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = 'Pilot_' + label
        obj.data.validate()
        work = bmesh.new()
        work.from_mesh(obj.data)
        bmesh.ops.dissolve_degenerate(work, dist=1e-7, edges=list(work.edges))
        work.to_mesh(obj.data)
        work.free()
        obj.data.validate()
        if label != 'cristal':
            for layer in list(obj.data.uv_layers):
                obj.data.uv_layers.remove(layer)
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.uv.smart_project(angle_limit=1.12, island_margin=5.0 / resolution, scale_to_bounds=True)
            bpy.ops.object.mode_set(mode='OBJECT')
        merged[label] = obj
    return merged


def bake(obj, size, kind):
    select([obj])
    image = bpy.data.images.new(f'{obj.name}-{kind}', width=size, height=size, alpha=False, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    tags = []
    for mat in obj.data.materials:
        if not mat or not mat.use_nodes:
            raise RuntimeError(f'Material no horneable en {obj.name}')
        node = mat.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        mat.node_tree.nodes.active = node
        tags.append((mat, node))
    if 'FINISHED' not in bpy.ops.object.bake(type=kind, margin=5, margin_type='EXTEND'):
        raise RuntimeError(f'Falló el horneado {kind} de {obj.name}')
    channels = array('f', [0.0]) * (size * size * 4)
    image.pixels.foreach_get(channels)
    if not any(channels[i] > .001 for i in range(0, len(channels), 4)):
        raise RuntimeError(f'El horneado {kind} de {obj.name} quedó vacío')
    bpy.data.images.remove(image)
    for mat, node in tags:
        mat.node_tree.nodes.remove(node)
    return channels


def png(path, size, beauty, ao, exposure=1.08):
    def block(kind, contents):
        return struct.pack('>I', len(contents)) + kind + contents + struct.pack('>I', zlib.crc32(kind + contents))

    def srgb(linear):
        linear = min(linear / (1 + .38 * linear), 1)
        result = 12.92 * linear if linear <= .0031308 else 1.055 * linear ** (1 / 2.4) - .055
        return round(result * 255)

    lookup = bytes(srgb(i / 4096) for i in range(6401))
    stride = size * 3 + 1
    pixels = bytearray(stride * size)
    for y in range(size):
        source = (size - 1 - y) * size * 4
        target = y * stride + 1
        for x in range(size):
            base = source + x * 4
            light = (.62 + .38 * max(0, min(1, ao[base]))) * exposure * 4096
            for channel in range(3):
                pixels[target] = lookup[min(6400, max(0, int(beauty[base + channel] * light)))]
                target += 1
    header = struct.pack('>2I5B', size, size, 8, 2, 0, 0, 0)
    path.write_bytes(
        b'\x89PNG\r\n\x1a\n'
        + block(b'IHDR', header)
        + block(b'IDAT', zlib.compress(pixels, 7))
        + block(b'IEND', b'')
    )


def baked_material(name, source):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    pixels = nodes.new('ShaderNodeTexImage')
    pixels.image = bpy.data.images.load(str(source), check_existing=True)
    pixels.image.colorspace_settings.name = 'sRGB'
    unlit = nodes.new('ShaderNodeEmission')
    target = nodes.new('ShaderNodeOutputMaterial')
    links.new(pixels.outputs['Color'], unlit.inputs['Color'])
    links.new(unlit.outputs['Emission'], target.inputs['Surface'])
    return mat


def finalize_gltf(path, merged):
    model = json.loads(path.read_text())
    for node in model['nodes']:
        label = node['name'].removeprefix('Pilot_')
        obj = merged[label]
        obj.data.calc_loop_triangles()
        primitives = model['meshes'][node['mesh']]['primitives']
        count = sum(model['accessors'][p['indices']]['count'] // 3 for p in primitives)
        if count != len(obj.data.loop_triangles):
            raise RuntimeError(f'Exportación incompleta de {node["name"]}')
    if {node['name'] for node in model['nodes']} != {obj.name for obj in merged.values()}:
        raise RuntimeError('El glTF no contiene todos los grupos horneados')
    model.setdefault('extensionsUsed', []).append('KHR_materials_unlit')
    model.setdefault('extensionsRequired', []).append('KHR_materials_unlit')
    for mat in model['materials']:
        if mat.get('name', '').startswith('Horneado_'):
            mat['pbrMetallicRoughness'] = {'baseColorTexture': mat.pop('emissiveTexture')}
            mat.pop('emissiveFactor')
            mat['extensions'] = {'KHR_materials_unlit': {}}
    path.write_text(json.dumps(model, separators=(',', ':')) + '\n')


def main():
    try:
        import numpy  # Blender 4.0 glTF exporter dependency.
    except ImportError as error:
        raise RuntimeError('El exportador glTF de Blender requiere python3-numpy o --python-deps.') from error
    values = sys.argv[sys.argv.index('--') + 1:]
    cache, kit, dest = map(Path, values[:3])
    atlas, samples, threads = map(int, values[3:6])
    stats = {'origen_y_extraccion_s': round(float(values[6]), 3)}
    scene = bpy.context.scene
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    scene.render.engine = 'CYCLES'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = threads
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .09
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 2
    scene.cycles.seed = 414
    scene.view_settings.view_transform = 'Standard'
    t = time.perf_counter()
    workshop = Workshop(cache, kit)
    groups = workshop.finish()
    use_phase = lighting(cache)
    stats['composicion_s'] = seconds(t)
    t = time.perf_counter()
    merged = join_and_unwrap(groups, atlas)
    stats['uv_s'] = seconds(t)
    stats['atlas'] = {}
    for name, obj in merged.items():
        if name == 'cristal':
            continue
        t = time.perf_counter()
        ao = bake(obj, atlas, 'AO')
        stat = {'ao_s': seconds(t)}
        exposure = .82 if name in ('suelo', 'balcon') else (.92 if name == 'tecnologia' else .86)
        for phase in ('noche', 'dia'):
            use_phase(phase)
            t = time.perf_counter()
            beauty = bake(obj, atlas, 'COMBINED')
            stat[phase + '_luz_s'] = seconds(t)
            t = time.perf_counter()
            phase_exp = (
                1.08 if name == 'tecnologia' else .88 if name == 'balcon' else .98 if name == 'suelo' else 1.04
            ) if phase == 'dia' else exposure
            png(dest / f'{name}-{phase}.png', atlas, beauty, ao, exposure=phase_exp)
            stat[phase + '_textura_s'] = seconds(t)
        stats['atlas'][name] = stat
        print(f'LAB_ATLAS {name} {stat}', flush=True)

    t = time.perf_counter()
    for name, obj in merged.items():
        if name == 'cristal':
            continue
        obj.data.materials.clear()
        obj.data.materials.append(baked_material('Horneado_' + name, dest / f'{name}-noche.png'))
        for face in obj.data.polygons:
            face.material_index = 0
    select(list(merged.values()))
    bpy.ops.export_scene.gltf(
        filepath=str(dest / 'piloto.gltf'), export_format='GLTF_SEPARATE',
        use_selection=True, export_yup=True, export_animations=False, export_extras=True,
        export_lights=False, export_cameras=False,
    )
    finalize_gltf(dest / 'piloto.gltf', merged)

    # Export normalized CC0 City Kit Commercial skyscraper archetypes to ciudad.gltf for GPU-instanced metropolis
    city_specs = (
        ('Skyscraper_A', 'building-skyscraper-a.obj'),
        ('Skyscraper_B', 'building-skyscraper-b.obj'),
        ('Skyscraper_C', 'building-skyscraper-c.obj'),
        ('Skyscraper_D', 'building-skyscraper-d.obj'),
        ('Skyscraper_E', 'building-skyscraper-e.obj'),
        ('Midrise_A', 'building-a.obj'),
        ('Midrise_B', 'building-d.obj'),
        ('Midrise_C', 'building-h.obj'),
    )
    city_objs = []
    city_mat = bpy.data.materials.new('CityTower')
    city_mat.use_nodes = True
    for cname, cfile in city_specs:
        cpath = kit / cfile
        if not cpath.exists():
            continue
        before = set(bpy.data.objects)
        bpy.ops.wm.obj_import(filepath=str(cpath), forward_axis='NEGATIVE_Z', up_axis='Y')
        imported = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
        if not imported:
            continue
        select(imported)
        if len(imported) > 1:
            bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = cname
        obj.data.materials.clear()
        obj.data.materials.append(city_mat)
        # Normalize mesh to unit footprint (1x1) and unit height (1.0) with base resting at y = 0
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        bbox = [Vector(c) for c in obj.bound_box]
        min_x = min(v.x for v in bbox)
        max_x = max(v.x for v in bbox)
        min_y = min(v.y for v in bbox)
        max_y = max(v.y for v in bbox)
        min_z = min(v.z for v in bbox)
        max_z = max(v.z for v in bbox)
        sx = max(0.01, max_x - min_x)
        sy = max(0.01, max_y - min_y)
        sz = max(0.01, max_z - min_z)
        cx = (min_x + max_x) / 2
        cy = (min_y + max_y) / 2
        for v in obj.data.vertices:
            v.co.x = (v.co.x - cx) / sx
            v.co.y = (v.co.y - cy) / sy
            v.co.z = (v.co.z - min_z) / sz
        obj.data.update()
        obj.location = (0, 0, 0)
        obj.rotation_euler = (0, 0, 0)
        obj.scale = (1, 1, 1)
        city_objs.append(obj)
    if city_objs:
        select(city_objs)
        bpy.ops.export_scene.gltf(
            filepath=str(dest / 'ciudad.gltf'), export_format='GLTF_SEPARATE',
            use_selection=True, export_yup=True, export_animations=False,
            export_lights=False, export_cameras=False,
        )

    stats['export_s'] = seconds(t)
    stats['resolucion_atlas'] = atlas
    stats['muestras_cycles'] = samples
    stats['hilos'] = threads
    stats['assets'] = {}
    for name, obj in merged.items():
        obj.data.calc_loop_triangles()
        stats['assets'][name] = {
            'triangulos': len(obj.data.loop_triangles),
            'bytes_atlas_noche': (dest / f'{name}-noche.png').stat().st_size if name != 'cristal' else 0,
            'bytes_atlas_dia': (dest / f'{name}-dia.png').stat().st_size if name != 'cristal' else 0,
        }
    (dest / 'horneado.json').write_text(json.dumps(stats, indent=2) + '\n')
    print('LAB_BAKE', json.dumps(stats), flush=True)


if __name__ == '__main__':
    main()
