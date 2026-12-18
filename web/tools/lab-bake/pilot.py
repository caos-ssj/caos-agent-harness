"""Static pilot, 4-zone CAOS AI lab & cinematic balcony in Three.js coordinates (Step 4B · Checkpoint 2)."""
from math import cos, pi, sin
from mathutils import Vector
import bmesh
import bpy


DESK = .674
CORE = (-.45, -.55)
RACK_XS = (-7.20, -5.96, -4.72)
RACK_Z = -5.00
LOCAL_ANCHOR = (-8.50, 1.55)
ARCHIVE_ANCHOR = (-9.00, -4.90)
SCOPE_ANCHOR = (-8.60, .43)
WEST_BENCH_2 = (-8.60, -2.10)
MUTATION_ANCHOR = (-9.70, 4.25)
SUPERCOMPUTE_ANCHOR = (-2.35, -4.35)
ANALYSIS_TABLE_ANCHOR = (-3.55, -2.15)
DATA_WALL_ANCHOR = (5.35, -2.55)
MEETING_ANCHOR = (4.55, .88)
DIRECTOR_ANCHOR = (3.65, 2.75)

SEATS = (
    (-2.35, -.55, -1, False), (-2.35, -.55, 1, False),
    (-.47, -.55, -1, False), (-.47, -.55, 1, False),
    (1.41, -.55, -1, False), (1.41, -.55, 1, False),
    (3.65, 2.75, 1, True),
)

GROUPS = ('suelo', 'consola', 'asientos', 'equipo', 'tecnologia', 'balcon', 'cristal')


def xyz(p):
    x, y, z = p
    return (x, -z, y)


def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def rgb(color):
    def linear(channel):
        value = int(channel, 16) / 255
        return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4
    return tuple(linear(color[i:i + 2]) for i in (0, 2, 4))


def material(name, color, metal=0.0, rough=.55, emit_color=None, emit_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb(color), 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if emit_color and emit_strength > 0 and 'Emission Color' in shader.inputs:
        shader.inputs['Emission Color'].default_value = (*rgb(emit_color), 1)
        shader.inputs['Emission Strength'].default_value = emit_strength
    return mat


def pbr_material(name, color, metal, rough, asset, cache, anchor, tiles, low_mul=.34, high_mul=.96):
    mat = material(name, color, metal, rough)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get('Principled BSDF')
    ref = nodes.new('ShaderNodeTexCoord')
    ref.object = anchor
    coords = nodes.new('ShaderNodeVectorMath')
    coords.operation = 'MULTIPLY'
    coords.inputs[1].default_value = tiles
    links.new(ref.outputs['Object'], coords.inputs[0])

    def texture(role, color_space):
        node = nodes.new('ShaderNodeTexImage')
        node.image = bpy.data.images.load(str(cache / f'{asset}_{role}_1k.jpg'), check_existing=True)
        node.image.colorspace_settings.name = color_space
        links.new(coords.outputs[0], node.inputs['Vector'])
        return node.outputs['Color']

    sampled = texture('diff', 'sRGB')
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = .04
    ramp.color_ramp.elements[0].color = (*(v * low_mul for v in rgb(color)), 1)
    ramp.color_ramp.elements[1].position = .72
    ramp.color_ramp.elements[1].color = (*(min(1.0, v * high_mul) for v in rgb(color)), 1)
    links.new(sampled, ramp.inputs[0])
    links.new(ramp.outputs[0], shader.inputs['Base Color'])
    remap = nodes.new('ShaderNodeMapRange')
    remap.inputs['To Min'].default_value = max(.08, rough - .08)
    remap.inputs['To Max'].default_value = min(.92, rough + .14)
    links.new(texture('rough', 'Non-Color'), remap.inputs[0])
    links.new(remap.outputs[0], shader.inputs['Roughness'])

    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = .22
    bump.inputs['Distance'].default_value = .007
    links.new(texture('nor_gl', 'Non-Color'), bump.inputs['Height'])
    if asset == 'blue_metal_plate':
        fibres = nodes.new('ShaderNodeTexNoise')
        fibre_dir = nodes.new('ShaderNodeVectorMath')
        fibre_dir.operation = 'MULTIPLY'
        fibre_dir.inputs[1].default_value = (3, 470, 190)
        links.new(ref.outputs['Object'], fibre_dir.inputs[0])
        links.new(fibre_dir.outputs[0], fibres.inputs['Vector'])
        fibres.inputs['Scale'].default_value = 1.4
        scrape = nodes.new('ShaderNodeBump')
        scrape.inputs['Strength'].default_value = .14
        scrape.inputs['Distance'].default_value = .003
        links.new(fibres.outputs['Fac'], scrape.inputs['Height'])
        links.new(bump.outputs['Normal'], scrape.inputs['Normal'])
        links.new(scrape.outputs[0], shader.inputs['Normal'])
    else:
        links.new(bump.outputs[0], shader.inputs['Normal'])
    return mat


class Workshop:
    def __init__(self, cache, kit):
        self.kit = kit
        self.parts = {kind: [] for kind in GROUPS}
        self._templates = {}
        anchor = bpy.data.objects.new('Escala de materiales', None)
        bpy.context.collection.objects.link(anchor)
        # Architectural Slate-Graphite & Brushed Titanium CAOS palette (balanced reflectance for clean day/night Cycles bakes)
        self.floor = pbr_material(
            'Grafito pulido de sala', '4C525C', .18, .40, 'slate_floor', cache, anchor, (.70, .70, .70),
            low_mul=.68, high_mul=1.06,
        )
        self.steel = pbr_material(
            'Metal anodizado grafito CAOS', '505763', .34, .34, 'blue_metal_plate', cache, anchor, (.62, .62, .62),
            low_mul=.68, high_mul=1.06,
        )
        self.graphite = material('Grafito profundo CAOS', '343944', .24, .40)
        self.enamel = material('Titanio grafito satinado', '565D6A', .30, .34)
        self.rubber = material('Negro absorción', '22252D', .06, .70)
        self.fabric = material('Tapizado técnico carbón', '3A404B', .04, .72)
        self.nickel = material('Plata metálica CAOS', 'C4C9D2', .44, .26)
        self.silver_edge = material('Filo de plata bruñida', 'BFC4CC', .46, .24, emit_color='C8CCD4', emit_strength=.02)
        self.champagne = material('Héroe champán CAOS', 'EBD3BB', .40, .24, emit_color='EBD3BB', emit_strength=.20)
        self.coolant_housing = material('Colector criogénico', '325262', .34, .28, emit_color='5CE1E6', emit_strength=.20)
        self.foliage = material('Follaje técnico', '3D6856', .04, .60)
        self.ink = material('Acero medio técnico', '7E848E', .28, .34)
        self.ceramic = material('Cerámica técnica', '9CA2AA', .12, .36)
        self.glass = material('Vidrio ahumado', '13151A', .30, .10)
        p = self.glass.node_tree.nodes.get('Principled BSDF')
        p.inputs['Alpha'].default_value = .26
        self.glass.blend_method = 'BLEND'
        self.lens = material('Óptica del núcleo', '467894', .22, .16, emit_color='74D8F0', emit_strength=.22)

    def register(self, group, obj, mat):
        if mat:
            obj.data.materials.clear()
            obj.data.materials.append(mat)
        self.parts[group].append(obj)
        return obj

    def sculpt(self, group, mesh, at, mat, bevel=0, yaw=0, segments=2):
        if bevel:
            work = bmesh.new()
            work.from_mesh(mesh)
            bmesh.ops.bevel(
                work, geom=list(work.edges), offset=bevel,
                segments=segments, affect='EDGES',
            )
            work.normal_update()
            work.to_mesh(mesh)
            work.free()
        obj = bpy.data.objects.new(mat.name if mat else 'Pieza', mesh)
        obj.location = xyz(at)
        obj.rotation_euler.z = yaw
        bpy.context.collection.objects.link(obj)
        return self.register(group, obj, mat)

    def box(self, group, at, size, mat, radius=.012, yaw=0):
        w, h, d = (v / 2 for v in size)
        mesh = bpy.data.meshes.new('Carcasa')
        corners = [(-w, -d), (w, -d), (w, d), (-w, d)]
        verts = [(x, y, z) for z in (-h, h) for x, y in corners]
        faces = [
            (3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4),
            (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
        ]
        mesh.from_pydata(verts, [], faces)
        return self.sculpt(group, mesh, at, mat, min(radius, w * .45, h * .45, d * .45), yaw)

    def panel(self, group, center, size, cut, mat, bevel=.01, yaw=0):
        w, h, d = size
        w, d = w / 2, d / 2
        cross = [
            (-w + cut, -d), (w - cut, -d), (w, -d + cut), (w, d - cut),
            (w - cut, d), (-w + cut, d), (-w, d - cut), (-w, -d + cut),
        ]
        verts = [xyz((a, i * h / 2, b)) for i in (-1, 1) for a, b in cross]
        faces = [tuple(range(8)), tuple(reversed(range(8, 16)))]
        faces += [(i, 8 + i, 8 + (i + 1) % 8, (i + 1) % 8) for i in range(8)]
        mesh = bpy.data.meshes.new('Chapa recortada')
        mesh.from_pydata(verts, [], faces)
        return self.sculpt(group, mesh, center, mat, min(bevel, h * .23, cut * .4), yaw=yaw)

    def ring_collar(self, group, center, outer_r, inner_r, height, mat, segments=28):
        """Hollow machined ring collar (never a solid flat pancake disk)."""
        bm = bmesh.new()
        verts = []
        for y_sign in (-1, 1):
            z_co = y_sign * height / 2
            for r in (inner_r, outer_r):
                for s in range(segments):
                    a = 2 * pi * s / segments
                    verts.append(bm.verts.new((r * cos(a), r * sin(a), z_co)))
        bm.verts.ensure_lookup_table()
        n = segments
        for s in range(n):
            ns = (s + 1) % n
            # Bottom face (0..n-1 inner, n..2n-1 outer)
            bm.faces.new((verts[s], verts[ns], verts[n + ns], verts[n + s]))
            # Top face (2n..3n-1 inner, 3n..4n-1 outer)
            bm.faces.new((verts[3 * n + s], verts[3 * n + ns], verts[2 * n + ns], verts[2 * n + s]))
            # Outer wall
            bm.faces.new((verts[n + s], verts[n + ns], verts[3 * n + ns], verts[3 * n + s]))
            # Inner wall
            bm.faces.new((verts[2 * n + s], verts[2 * n + ns], verts[ns], verts[s]))
        bm.normal_update()
        mesh = bpy.data.meshes.new('Anillo hueco')
        bm.to_mesh(mesh)
        bm.free()
        obj = self.sculpt(group, mesh, center, mat, bevel=min(.006, height * .25), segments=1)
        for face in obj.data.polygons:
            face.use_smooth = True
        return obj

    def rod(self, group, a, b, radius, mat, sides=8, upper=None):
        start, end = Vector(xyz(a)), Vector(xyz(b))
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=sides,
            radius1=radius, radius2=radius if upper is None else upper,
            depth=(end - start).length,
        )
        mesh = bpy.data.meshes.new('Soporte torneado')
        bm.to_mesh(mesh)
        bm.free()
        obj = self.sculpt(group, mesh, (0, 0, 0), mat)
        obj.location = (start + end) / 2
        obj.rotation_euler = (end - start).to_track_quat('Z', 'Y').to_euler()
        for face in obj.data.polygons:
            face.use_smooth = len(face.vertices) == 4
        return obj

    def cable(self, group, points, radius, mat):
        curve = bpy.data.curves.new('Cable', 'CURVE')
        curve.dimensions = '3D'
        curve.resolution_u = 4
        curve.bevel_depth = radius
        curve.bevel_resolution = 1
        spline = curve.splines.new('BEZIER')
        spline.bezier_points.add(len(points) - 1)
        for point, coords in zip(spline.bezier_points, points):
            point.co = xyz(coords)
            point.handle_left_type = point.handle_right_type = 'AUTO'
        obj = bpy.data.objects.new('Cable', curve)
        bpy.context.collection.objects.link(obj)
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(obj, do_unlink=True)
        return self.sculpt(group, mesh, (0, 0, 0), mat)

    def _load_template(self, file):
        if file in self._templates:
            return self._templates[file]
        before = set(bpy.data.objects)
        bpy.ops.wm.obj_import(filepath=str(self.kit / file), forward_axis='NEGATIVE_Z', up_axis='Y')
        objs = [obj for obj in bpy.data.objects if obj not in before and obj.type == 'MESH']
        select(objs)
        if len(objs) > 1:
            bpy.ops.object.join()
        obj = bpy.context.object
        bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
        self._templates[file] = obj
        return obj

    def place_kit(self, group, file, coords, size, yaw, mat):
        tpl = self._load_template(file)
        obj = tpl.copy()
        obj.data = tpl.data.copy()
        bpy.context.collection.objects.link(obj)
        select([obj])
        obj.rotation_euler = (0, 0, 0)
        obj.dimensions = (size[0], size[2], size[1])
        obj.location = xyz(coords)
        obj.rotation_euler.z = yaw
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        return self.register(group, obj, mat)

    def finalize_templates(self):
        for tpl in self._templates.values():
            mesh = tpl.data
            bpy.data.objects.remove(tpl, do_unlink=True)
            if mesh and mesh.users == 0:
                bpy.data.meshes.remove(mesh)
        self._templates.clear()

    def build_floor(self):
        """
        Polished dark graphite floor joints across the room, visible technical corridors
        with conduits, cable trays and cooling pipes linking console, racks, local room,
        compute core, holographic analysis table, mutation chamber, and curved data wall.
        """
        g = 'suelo'
        x, z = CORE

        # 1. Whole-room architectural expansion joint grid (fine brushed-silver & dark-graphite seams)
        for jx in (-9.6, -7.2, -4.8, -2.4, 0.0, 2.4, 4.8, 7.2):
            self.box(g, (jx, .0018, -.40), (.014, .002, 11.4), self.enamel, 0)
        for jz in (-4.6, -2.4, -.2, 2.0, 4.2):
            self.box(g, (-1.2, .0018, jz), (18.6, .002, .014), self.enamel, 0)

        # 2. Contoured console under-plinth hugging the console footprint (flush y=0.003)
        self.panel(g, (x, .002, z), (6.06, .006, 1.92), .24, self.floor, .002)
        self.panel(g, (x, .005, z), (5.88, .004, 1.74), .22, self.graphite, .001)
        for side in (-1, 1):
            self.box(g, (x, .006, z + side * .87), (5.42, .003, .016), self.silver_edge, .001)
            self.box(g, (x + side * 2.93, .006, z), (.016, .003, 1.32), self.silver_edge, .001)

        # Zone 1 · Director command desk floor pad & Orchestration Tactical Meeting floor ring
        dx_dir, dz_dir = DIRECTOR_ANCHOR
        self.panel(g, (dx_dir, .002, dz_dir), (2.36, .006, 1.48), .20, self.floor, .002)
        self.box(g, (dx_dir, .006, dz_dir + .72), (1.96, .003, .014), self.silver_edge, .001)
        self.box(g, (dx_dir - 1.16, .006, dz_dir), (.014, .003, 1.08), self.silver_edge, .001)

        mx_meet, mz_meet = MEETING_ANCHOR
        self.panel(g, (mx_meet, .005, mz_meet), (2.86, .008, 2.38), .52, self.graphite, .003)
        self.ring_collar(g, (mx_meet, .011, mz_meet), 1.08, 1.02, .008, self.silver_edge, 28)

        # 3. Visible Technical Corridors with raised silver kerbs, perforated cable grates & twin floor cooling pipes
        def technical_corridor(cx, cz, length, width, along_x=False, grates=8):
            w = length if along_x else width
            d = width if along_x else length
            self.box(g, (cx, .004, cz), (w, .007, d), self.graphite, .002)
            for s in (-1, 1):
                if along_x:
                    self.box(g, (cx, .010, cz + s * (width / 2 - .015)), (length, .012, .022), self.silver_edge, .002)
                    self.rod(g, (cx - length / 2, .020, cz + s * (width / 2 + .04)), (cx + length / 2, .020, cz + s * (width / 2 + .04)), .015, self.coolant_housing if s == 1 else self.nickel, 8)
                else:
                    self.box(g, (cx + s * (width / 2 - .015), .010, cz), (.022, .012, length), self.silver_edge, .002)
                    self.rod(g, (cx + s * (width / 2 + .04), .020, cz - length / 2), (cx + s * (width / 2 + .04), .020, cz + length / 2), .015, self.coolant_housing if s == 1 else self.nickel, 8)
            step = length / max(1, grates)
            for i in range(grates):
                pos = -length / 2 + step * (i + .5)
                gx = cx + pos if along_x else cx
                gz = cz if along_x else cz + pos
                gw = step * .68 if along_x else width - .09
                gd = width - .09 if along_x else step * .68
                self.box(g, (gx, .008, gz), (gw, .004, gd), self.steel, .001)

        # Corridor A: Central Console -> Holographic Analysis Table -> Supercomputer Core -> GPU Racks
        technical_corridor(-2.75, -2.55, 3.80, .42, along_x=False, grates=10)
        # Corridor B: Supercomputer Core (-2.35, -4.35) <-> GPU Racks (-5.96, -4.55)
        technical_corridor(-4.15, -4.45, 3.40, .40, along_x=True, grates=9)
        # Corridor C: West Technical Spine linking Racks (-4.50) -> West Benches -> Local Room (1.55) -> Mutation Chamber (4.25)
        technical_corridor(-7.75, -.25, 8.20, .44, along_x=False, grates=18)
        # Corridor D: Local Room (-7.75, 1.35) <-> Central Console South Spine (-3.45, 1.35)
        technical_corridor(-5.60, 1.35, 4.10, .38, along_x=True, grates=10)
        # Corridor E: Central Console (2.45, -0.55) <-> Zone 1 Orchestration & Curved Video Wall (5.35, -2.55)
        technical_corridor(3.70, -1.25, 2.90, .42, along_x=True, grates=7)
        technical_corridor(5.35, -.55, 2.95, .40, along_x=False, grates=7)
        # Corridor F: Zone 1 Orchestration Meeting Area (4.55, 0.88) -> East Balcony Sliding Glass Door (9.2, -1.18)
        technical_corridor(7.45, -1.18, 3.20, .42, along_x=True, grates=8)

        # 4. Equipment Plinths (GPU Racks, Local Room, Supercomputer Core, Analysis Table, Curved Data Wall)
        self.panel(g, (-5.96, .024, RACK_Z), (3.76, .048, 1.32), .12, self.graphite, .008)
        self.panel(g, (-5.96, .050, RACK_Z), (3.66, .010, 1.22), .10, self.steel, .004)
        self.box(g, (-5.96, .054, RACK_Z + .60), (3.52, .006, .018), self.silver_edge, .001)

        lx, lz = LOCAL_ANCHOR
        self.panel(g, (lx, .022, lz), (2.68, .044, 1.16), .10, self.graphite, .006)
        self.panel(g, (lx, .046, lz), (2.58, .008, 1.06), .08, self.steel, .003)
        self.box(g, (lx, .050, lz + .52), (2.46, .006, .018), self.silver_edge, .001)

        # Supercomputer Core octagonal floor plinth (-2.35, 0, -4.15)
        scx, scz = SUPERCOMPUTE_ANCHOR
        self.panel(g, (scx, .024, scz), (1.92, .048, 1.84), .38, self.graphite, .008)
        self.panel(g, (scx, .050, scz), (1.78, .010, 1.70), .34, self.steel, .004)
        self.ring_collar(g, (scx, .056, scz), .82, .76, .012, self.silver_edge, 24)

        # Holographic Analysis Table floor pad (-3.15, 0, -2.05)
        atx, atz = ANALYSIS_TABLE_ANCHOR
        self.panel(g, (atx, .012, atz), (1.84, .024, 1.54), .26, self.graphite, .005)
        self.ring_collar(g, (atx, .026, atz), .68, .63, .008, self.silver_edge, 24)

        # Curved Data-Visualisation Wall Room platform (4.85, 0, -2.25)
        dwx, dwz = DATA_WALL_ANCHOR
        self.panel(g, (dwx, .018, dwz - .35), (4.55, .036, 3.25), .45, self.graphite, .006)
        self.panel(g, (dwx, .038, dwz - .35), (4.38, .008, 3.08), .42, self.floor, .003)
        self.box(g, (dwx, .042, dwz + 1.18), (3.85, .008, .020), self.silver_edge, .002)

    def build_console(self):
        """
        Graphite-black & metallic-silver CAOS console with smoked glass and central Data-Core column.
        """
        g = 'consola'
        x, z = CORE
        self.panel(g, (x, DESK - .044, z), (5.78, .088, 1.60), .215, self.steel, .014)
        self.panel(g, (x, DESK - .106, z), (5.62, .085, 1.51), .185, self.graphite, .011)
        self.panel(g, (x, .302, z), (5.25, .410, .77), .16, self.graphite, .025)
        self.panel(g, (x, .064, z), (5.37, .090, 1.08), .15, self.rubber, .010)

        for side in (-1, 1):
            self.box(g, (x, DESK - .004, z + side * .792), (5.36, .012, .016), self.silver_edge, .002)
            self.box(g, (x, DESK - .086, z + side * .754), (5.24, .009, .014), self.nickel, .001)
            self.box(g, (x + side * 2.882, DESK - .004, z), (.016, .012, 1.18), self.silver_edge, .002)

        for px in (-2.74, -.47, 1.90):
            for side in (-1, 1):
                s = z + side * .63
                self.panel(g, (px, .127, s), (.44, .165, .33), .046, self.steel, .007)
                self.rod(g, (px, .10, s), (px + .09, .570, z + side * .46), .041, self.nickel, 6, upper=.030)
        for side in (-1, 1):
            for k in range(5):
                px = -2.56 + k * 1.08
                q = z + side * .405
                self.panel(g, (px, .328, q), (.91, .275, .039), .014, self.enamel, .013)
                self.box(g, (px, .335, q + side * .027), (.76, .174, .016), self.rubber, .006)
                for row in range(5):
                    yy = .274 + row * .026
                    self.box(g, (px, yy, q + side * .037), (.68, .010, .014), self.steel, .001)
                for dx in (-.387, .387):
                    self.rod(g, (px + dx, .386, q + side * .026), (px + dx, .386, q + side * .047), .011, self.silver_edge, 8)
            self.box(g, (x, .576, z + side * .742), (5.44, .022, .021), self.rubber, .004)
            for delta in (-1.94, -.40, 1.36):
                self.box(g, (x + delta, .577, z + side * .755), (.42, .014, .008), self.silver_edge, .001)

        # Zone 1 · Director's Command Desk at DIRECTOR_ANCHOR (3.65, 2.75) presiding over Orchestration & Meeting
        dx_d, dz_d = DIRECTOR_ANCHOR
        self.panel(g, (dx_d, DESK - .055, dz_d), (1.96, .11, 1.02), .20, self.steel, .015)
        self.panel(g, (dx_d, .505, dz_d), (1.80, .22, .84), .14, self.graphite, .024)
        self.box(g, (dx_d, DESK - .003, dz_d + .498), (1.58, .012, .016), self.silver_edge, .002)
        self.box(g, (dx_d, DESK - .003, dz_d - .498), (1.58, .012, .016), self.silver_edge, .002)
        self.box(g, (dx_d - .965, DESK - .003, dz_d), (.016, .012, .64), self.silver_edge, .002)
        self.box(g, (dx_d + .965, DESK - .003, dz_d), (.016, .012, .64), self.silver_edge, .002)
        # Side return wing for delivery tray & briefing tablet
        self.panel(g, (dx_d + .86, DESK - .061, dz_d - .42), (1.16, .09, .68), .12, self.steel, .012)
        self.panel(g, (dx_d + .86, .414, dz_d - .42), (.98, .36, .46), .09, self.enamel, .023)
        for dx in (-.72, .68):
            self.rod(g, (dx_d + dx, .044, dz_d - .03), (dx_d + dx * .87, .46, dz_d), .065, self.graphite, 8, upper=.046)
            self.box(g, (dx_d + dx, .026, dz_d - .02), (.32, .05, .66), self.nickel, .014)

        # Zone 1 · Tactical Meeting & Orchestration Briefing Table at MEETING_ANCHOR (4.55, 0.88)
        mx_m, mz_m = MEETING_ANCHOR
        self.rod(g, (mx_m, .04, mz_m), (mx_m, .66, mz_m), .28, self.graphite, 16, upper=.22)
        self.ring_collar(g, (mx_m, .06, mz_m), .42, .26, .045, self.steel, 24)
        self.panel(g, (mx_m, .70, mz_m), (1.36, .065, 1.18), .28, self.steel, .010)
        self.ring_collar(g, (mx_m, .742, mz_m), .46, .38, .020, self.silver_edge, 28)
        self.ring_collar(g, (mx_m, .752, mz_m), .38, .32, .014, self.champagne, 28)
        self.panel('cristal', (mx_m, .756, mz_m), (.72, .014, .72), .16, self.glass, .003)

        # Central Data-Core Column & Holographic Projector Housing
        self.panel(g, (x, .744, z), (1.12, .14, .82), .12, self.graphite, .016)
        self.panel(g, (x, .812, z), (.96, .036, .68), .10, self.steel, .008)
        self.box(g, (x, .832, z + .335), (.78, .012, .016), self.silver_edge, .002)
        self.box(g, (x, .832, z - .335), (.78, .012, .016), self.silver_edge, .002)
        self.place_kit(g, 'machine_generator.obj', (x, .84, z), (.54, .24, .54), 0, self.steel)

        self.rod(g, (x, .808, z), (x, .896, z), .345, self.graphite, 24, upper=.302)
        self.rod(g, (x, .894, z), (x, .935, z), .282, self.silver_edge, 24, upper=.268)
        self.rod(g, (x, .935, z), (x, .954, z), .232, self.champagne, 24, upper=.218)
        self.rod(g, (x, .954, z), (x, .966, z), .198, self.lens, 24, upper=.190)

        for angle in range(0, 360, 30):
            a = angle * pi / 180
            dx, dz = .335 * cos(a), .335 * sin(a)
            self.box(g, (x + dx, .875, z + dz), (.018, .095, .052), self.nickel, .003, yaw=-a)
        for angle in (45, 135, 225, 315):
            a = angle * pi / 180
            dx, dz = .285 * cos(a), .285 * sin(a)
            self.rod(g, (x + dx, .84, z + dz), (x + dx * .92, 1.24, z + dz * .92), .016, self.silver_edge, 8, upper=.012)
            self.rod(g, (x + dx * .92, 1.22, z + dz * .92), (x + dx * .76, 1.28, z + dz * .76), .014, self.champagne, 8)

        # Overhead Data-Core Ceiling Receiver Hub
        self.ring_collar(g, (x, 4.08, z), .44, .32, .08, self.graphite, 24)
        self.ring_collar(g, (x, 4.01, z), .34, .26, .04, self.silver_edge, 24)
        self.ring_collar(g, (x, 3.96, z), .25, .19, .03, self.champagne, 24)

        self.panel('cristal', (x, .968, z), (.428, .016, .416), .052, self.glass, .004)
        for side in (-1, 1):
            self.panel('cristal', (x + side * 1.79, DESK + .008, z), (.82, .014, .30), .035, self.glass, .004)

    def build_station(self, x, z, side, lead):
        g = 'asientos'
        c = z + side * (.66 if lead else .975)
        self.rod(g, (x, .046, c), (x, .352, c), .038, self.nickel, 12)
        self.rod(g, (x, .111, c), (x, .299, c), .052, self.graphite, 12, upper=.040)
        for n in range(5):
            a = n * 2 * pi / 5 + .22
            dx, dz = .29 * cos(a), .29 * sin(a)
            self.rod(g, (x, .087, c), (x + dx, .041, c + dz), .025, self.steel, 6, upper=.016)
            self.rod(g, (x + dx - .020, .036, c + dz), (x + dx + .020, .036, c + dz), .031, self.rubber, 9)
        self.panel(g, (x, .372, c), (.56, .082, .51), .106, self.graphite, .018)
        self.panel(g, (x, .422, c - side * .022), (.51, .072, .48), .079, self.fabric, .023)
        self.panel(g, (x, .704, c + side * .250), (.494, .43, .064), .030, self.graphite, .021)
        self.panel(g, (x, .707, c + side * .211), (.414, .363, .036), .015, self.fabric, .014)
        self.box(g, (x, .922, c + side * .246), (.34, .012, .018), self.silver_edge, .002)
        self.box(g, (x, .675, c + side * .185), (.271, .060, .037), self.fabric, .013)
        for dx in (-.285, .285):
            self.rod(g, (x + dx * .85, .392, c + side * .10), (x + dx, .548, c + side * .038), .015, self.nickel, 8)
            self.panel(g, (x + dx, .554, c + side * .015), (.073, .037, .242), .028, self.rubber, .007)

        g = 'equipo'
        mx = x + (-.28 if side == -1 else .23)
        mz = z + side * (-.20 if lead else .22)
        self.panel(g, (mx, DESK + .012, mz - side * .025), (.28, .024, .175), .026, self.steel, .006)
        self.rod(g, (mx, DESK + .026, mz), (mx, DESK + .139, mz - side * .024), .025, self.silver_edge, 8)
        self.box(g, (mx, DESK + .199, mz - side * .014), (.515, .285, .052), self.graphite, .018)
        self.box(g, (mx, DESK + .199, mz + side * .013), (.484, .256, .020), self.steel, .008)
        self.box(g, (mx, DESK + .340, mz - side * .002), (.490, .008, .026), self.silver_edge, .001)
        self.box(g, (mx, DESK + .196, mz + side * .024), (.444, .234, .006), self.rubber, .006)
        for i in range(7):
            self.box(g, (mx - .16 + i * .050, DESK + .232, mz - side * .044), (.026, .045, .010), self.rubber, .001)
        for dx in (-.185, .185):
            self.rod(g, (mx + dx, DESK + .105, mz - side * .047), (mx + dx, DESK + .105, mz - side * .051), .010, self.silver_edge, 8)
        kz = z + side * (.32 if lead else .655)
        self.panel(g, (x, DESK + .010, kz), (.414, .020, .158), .016, self.graphite, .006)
        for j in range(4):
            for i in range(12):
                self.box(
                    g, (x - .178 + i * .032, DESK + .025, kz - .052 + j * .032), (.026, .009, .021),
                    self.rubber if i in (0, 11) else self.enamel, .002,
                )
        self.cable(
            g, [
                (mx, DESK + .101, mz - side * .053), (mx + .076, DESK + .046, mz - side * .12),
                (x + .51, DESK + .012, z + side * .054), (x + .65, DESK + .002, z + side * .10),
            ], .008, self.rubber,
        )
        pad_x = x + .58
        pad_z = z + side * (.10 if lead else .38)
        self.place_kit(
            g, 'table-display-small.obj', (pad_x, DESK + .045, pad_z), (.22, .09, .18),
            0 if side == 1 else pi, self.steel,
        )
        self.box(g, (pad_x, DESK + .092, pad_z), (.18, .006, .12), self.silver_edge, .001)

    def build_gpu_racks(self):
        g = 'tecnologia'
        for rx in RACK_XS:
            self.box(g, (rx, 1.34, RACK_Z - .04), (.96, 2.58, .92), self.graphite, .016)
            self.place_kit(g, 'container-tall.obj', (rx, 1.28, RACK_Z - .02), (.84, 2.32, .82), 0, self.steel)
            self.place_kit(g, 'machine_generatorLarge.obj', (rx, 2.38, RACK_Z - .14), (.76, .38, .62), 0, self.enamel)

            for dx in (-.455, .455):
                self.box(g, (rx + dx, 1.34, RACK_Z + .42), (.042, 2.56, .048), self.silver_edge, .006)
                self.box(g, (rx + dx, 1.34, RACK_Z - .48), (.038, 2.56, .042), self.nickel, .005)
            self.box(g, (rx, 2.63, RACK_Z + .02), (.98, .036, .98), self.silver_edge, .006)
            self.box(g, (rx, 2.48, RACK_Z + .44), (.88, .024, .042), self.nickel, .004)
            self.box(g, (rx, .16, RACK_Z + .44), (.88, .032, .052), self.silver_edge, .005)

            for b in range(8):
                by = .36 + b * .245
                self.panel(g, (rx, by, RACK_Z + .48), (.74, .185, .065), .016, self.steel, .006)
                self.box(g, (rx, by, RACK_Z + .515), (.50, .125, .016), self.rubber, .003)
                for hside in (-1, 1):
                    self.box(g, (rx + hside * .31, by, RACK_Z + .522), (.032, .14, .022), self.silver_edge, .003)
                for fin in (-1, 0, 1):
                    self.box(g, (rx + fin * .12, by + .045, RACK_Z + .522), (.08, .010, .014), self.nickel, .001)

            for my in (.23, 2.25):
                self.panel(g, (rx, my, RACK_Z + .58), (.76, .065, .14), .018, self.coolant_housing, .006)
                self.box(g, (rx, my, RACK_Z + .652), (.68, .018, .016), self.silver_edge, .002)
                for dx in (-.294, .294):
                    self.place_kit(g, 'pipe-ring.obj', (rx + dx, my, RACK_Z + .625), (.135, .055, .135), 0, self.silver_edge)
            for cy in (.74, 1.24, 1.74):
                for dx in (-.294, .294):
                    self.place_kit(g, 'pipe-ring.obj', (rx + dx, cy, RACK_Z + .625), (.125, .032, .125), 0, self.nickel)

            for dx in (-.28, .28):
                self.place_kit(g, 'pipe-bend.obj', (rx + dx, 2.74, RACK_Z + .24), (.18, .22, .22), 0, self.silver_edge)
                self.place_kit(g, 'pipe.obj', (rx + dx, 2.76, RACK_Z - .12), (.12, .12, .52), 0, self.coolant_housing)

            self.panel('cristal', (rx, 1.32, RACK_Z + .555), (.52, 1.96, .014), .024, self.glass, .003)

        self.rod(g, (-7.55, 2.82, RACK_Z + .15), (-1.85, 2.82, RACK_Z + .15), .048, self.silver_edge, 12)
        self.rod(g, (-7.55, 2.72, RACK_Z - .25), (-1.85, 2.72, RACK_Z - .25), .042, self.coolant_housing, 12)
        for rx in RACK_XS:
            self.place_kit(g, 'pipe_ring.obj', (rx, 2.82, RACK_Z + .15), (.15, .15, .08), pi / 2, self.nickel)

    def build_local_room(self):
        g = 'tecnologia'
        lx, lz = LOCAL_ANCHOR
        tower_xs = (lx - .74, lx, lx + .74)

        for tx in tower_xs:
            tz = lz - .05
            self.box(g, (tx, .56, tz), (.56, 1.02, .54), self.graphite, .014)
            self.place_kit(g, 'computer-system.obj', (tx, .55, tz - .02), (.54, .98, .50), 0, self.steel)
            for dx in (-.272, .272):
                self.box(g, (tx + dx, .56, tz + .255), (.026, 1.00, .032), self.silver_edge, .004)
                self.box(g, (tx + dx, .56, tz - .255), (.024, 1.00, .028), self.nickel, .004)
            self.panel(g, (tx, 1.08, tz), (.58, .032, .56), .03, self.silver_edge, .005)
            self.panel(g, (tx, .07, tz), (.58, .036, .56), .03, self.steel, .005)

            self.place_kit(g, 'machine_wireless.obj', (tx, 1.20, tz - .08), (.42, .22, .36), 0, self.enamel)
            for dx in (-.16, .16):
                self.rod(g, (tx + dx, 1.09, tz + .12), (tx + dx, 1.32, tz - .18), .020, self.silver_edge, 8)
                self.place_kit(g, 'pipe-ring.obj', (tx + dx, 1.12, tz + .10), (.075, .028, .075), 0, self.nickel)

            self.box(g, (tx, .54, tz + .265), (.46, .74, .016), self.rubber, .003)
            for side in (-1, 1):
                self.box(g, (tx + side * .235, .54, tz + .272), (.014, .74, .014), self.nickel, .002)

        self.box(g, (lx, 1.32, lz - .36), (2.28, .07, .12), self.coolant_housing, .008)
        self.box(g, (lx, 1.36, lz - .36), (2.30, .014, .13), self.silver_edge, .002)
        self.rod(g, (lx - 1.18, 1.32, lz - .30), (lx + 1.18, 1.32, lz - .30), .026, self.silver_edge, 10)
        for tx in tower_xs:
            self.rod(g, (tx, .12, lz - .36), (tx, 1.30, lz - .36), .028, self.steel, 8)

        for dx in (-1.26, 1.26):
            self.box(g, (lx + dx, .36, lz + .49), (.038, .64, .038), self.silver_edge, .004)
            self.box(g, (lx + dx, .36, lz - .49), (.038, .64, .038), self.nickel, .004)
            self.panel('cristal', (lx + dx, .35, lz), (.014, .56, .94), .02, self.glass, .002)
        self.box(g, (lx, .67, lz + .49), (2.54, .024, .036), self.silver_edge, .004)
        self.panel('cristal', (lx, .35, lz + .49), (2.46, .56, .014), .02, self.glass, .002)

    def build_compute_core_and_analysis(self):
        """
        New Piece #1: Compute Core / Supercomputer Tower at (-2.35, 0, -4.15).
        New Piece #2: Holographic Analysis Table with Scanner at (-3.15, 0, -2.05).
        """
        g = 'tecnologia'
        scx, scz = SUPERCOMPUTE_ANCHOR

        # 1. Compute Core / Supercomputer Tower (octagonal quantum/tensor supercomputer monolith)
        self.place_kit(g, 'machine_generatorLarge.obj', (scx, .42, scz), (1.36, .72, 1.36), 0, self.graphite)
        self.place_kit(g, 'machine_generator.obj', (scx, 2.38, scz), (1.24, .52, 1.24), pi / 4, self.steel)
        # 4 radial compute blade towers arranged around the central cryogenic core
        for angle in (45, 135, 225, 315):
            a = angle * pi / 180
            dx, dz = .48 * cos(a), .48 * sin(a)
            self.place_kit(g, 'container-tall.obj', (scx + dx, 1.38, scz + dz), (.48, 2.36, .48), -a, self.graphite)
            self.box(g, (scx + dx * 1.32, 1.38, scz + dz * 1.32), (.042, 2.42, .052), self.silver_edge, .005, yaw=-a)

        # 6 concentric silver & dark-graphite cooling collars wrapping the supercomputer tower
        for ry in (.22, .68, 1.14, 1.60, 2.06, 2.52):
            self.ring_collar(g, (scx, ry, scz), .78, .64, .048, self.silver_edge if ry in (.22, 1.60, 2.52) else self.steel, 24)
        # Top cryogenic manifold pipes linking the Supercomputer Tower to the North Racks header
        for dx in (-.26, .26):
            self.place_kit(g, 'pipe-bend.obj', (scx + dx, 2.74, scz - .18), (.20, .24, .24), 0, self.silver_edge)
            self.rod(g, (scx + dx, 2.78, scz - .22), (scx + dx, 2.78, RACK_Z + .15), .036, self.coolant_housing, 10)
        # Smoked glass viewports around the supercomputer core
        for angle in (0, 90, 180, 270):
            a = angle * pi / 180
            self.panel('cristal', (scx + .66 * cos(a), 1.38, scz + .66 * sin(a)), (.38, 1.85, .016), .02, self.glass, .002, yaw=-a)

        # 2. Holographic Analysis Table with Scanner at (-3.15, 0, -2.05)
        atx, atz = ANALYSIS_TABLE_ANCHOR
        self.place_kit(g, 'table-display.obj', (atx, .42, atz), (1.36, .78, 1.08), 0, self.graphite)
        self.place_kit(g, 'table-display-planet.obj', (atx, .52, atz), (1.14, .82, .96), 0, self.steel)
        self.panel(g, (atx, .81, atz), (1.42, .048, 1.12), .26, self.steel, .008)
        self.ring_collar(g, (atx, .845, atz), .48, .38, .028, self.silver_edge, 28)
        self.ring_collar(g, (atx, .858, atz), .38, .31, .020, self.champagne, 28)
        self.rod(g, (atx, .83, atz), (atx, .85, atz), .31, self.lens, 24)
        self.panel('cristal', (atx, .865, atz), (.68, .014, .68), .14, self.glass, .003)

        # 4 articulated optical scanner arms around the holographic emitter table
        for angle in (35, 145, 215, 325):
            a = angle * pi / 180
            dx, dz = .52 * cos(a), .52 * sin(a)
            self.rod(g, (atx + dx, .84, atz + dz), (atx + dx * .76, 1.18, atz + dz * .76), .018, self.silver_edge, 8, upper=.012)
            self.place_kit(g, 'pipe-ring.obj', (atx + dx * .76, 1.18, atz + dz * .76), (.08, .03, .08), -a, self.champagne)
        # Flanking side diagnostic terminals on the analysis table
        for side in (-1, 1):
            self.place_kit(g, 'computer.obj', (atx + side * .56, .88, atz + .22), (.26, .18, .22), side * .35, self.nickel)

    def build_curved_data_wall_room(self):
        """
        New Piece #3: Curved Data-Visualisation Wall Room (Video Wall Curvo) at (4.85, 0, -2.25).
        Fills the east/north-east zone with a 5-bay curved panoramic command wall and observation console.
        """
        g = 'tecnologia'
        cx, cz = DATA_WALL_ANCHOR
        radius = 2.35
        # 5 curved architectural wall segments forming a panoramic 100° arc
        angles_deg = (-44, -22, 0, 22, 44)
        for deg in angles_deg:
            a = deg * pi / 180
            wx = cx + radius * sin(a)
            wz = (cz + .45) - radius * cos(a)
            yaw = -a
            self.panel(g, (wx, 1.38, wz), (.98, 2.48, .16), .04, self.graphite, .010, yaw=yaw)
            self.place_kit(g, 'display-wall-wide.obj', (wx, 1.48, wz), (.94, 1.82, .18), yaw, self.steel)
            self.box(g, (wx, 2.63, wz), (1.02, .036, .20), self.silver_edge, .005, yaw=yaw)
            self.box(g, (wx, .14, wz), (1.02, .052, .22), self.silver_edge, .005, yaw=yaw)

        # Vertical brushed-silver mullions recessed flush with the curved wall bays (never clipping the panoramic screens!)
        for deg in (-55, -33, -11, 11, 33, 55):
            a = deg * pi / 180
            mx = cx + (radius - .01) * sin(a)
            mz = (cz + .45) - (radius - .01) * cos(a)
            self.box(g, (mx, 1.38, mz), (.038, 2.52, .14), self.silver_edge, .004, yaw=-a)

        # Curved tactical observation console facing the panoramic data wall
        self.panel(g, (cx, .38, cz - .05), (2.28, .68, .74), .18, self.graphite, .012)
        self.panel(g, (cx, .74, cz - .05), (2.42, .052, .84), .20, self.steel, .008)
        self.box(g, (cx, .768, cz + .36), (2.06, .012, .018), self.silver_edge, .002)
        self.box(g, (cx, .768, cz - .46), (2.06, .012, .018), self.silver_edge, .002)
        self.place_kit(g, 'computer-wide.obj', (cx, .84, cz - .08), (.68, .24, .34), pi, self.nickel)
        for dx in (-.74, .74):
            self.place_kit(g, 'table-display-small.obj', (cx + dx, .80, cz - .04), (.32, .12, .24), pi, self.steel)
            self.place_kit(g, 'laptop.obj', (cx + dx * .65, .78, cz + .14), (.26, .16, .22), pi + dx * .25, self.nickel)

        # Low smoked-glass & brushed-silver side wing partitions framing the Data Wall Room
        for side in (-1, 1):
            wx = cx + side * 2.18
            wz = cz - .15
            self.box(g, (wx, .54, wz), (.042, 1.02, 1.65), self.graphite, .004)
            self.panel('cristal', (wx, .54, wz), (.016, .92, 1.56), .03, self.glass, .002)

    def build_benches_archive_and_plumbing(self):
        """
        Rebuilt Glass & Ring Mutation Chamber structure, West Scanner & Oscilloscope Benches,
        Trace Archive, 4 Data Columns, 4 Technical Planters, and Overhead Cable Trays & Cooling Pipes.
        """
        g = 'tecnologia'
        sx, sz = SCOPE_ANCHOR

        # 1. Primary Oscilloscope & Telemetry Workbench at (-8.60, 0, 0.43)
        self.place_kit(g, 'table-inset.obj', (sx, .32, sz - .04), (1.64, .64, .72), 0, self.graphite)
        self.panel(g, (sx, .65, sz - .02), (1.68, .038, .74), .06, self.steel, .006)
        self.box(g, (sx, .672, sz + .345), (1.58, .010, .016), self.silver_edge, .002)
        for dx in (-.76, .76):
            self.box(g, (sx + dx, 1.04, sz - .26), (.036, .78, .042), self.silver_edge, .004)
        self.box(g, (sx, 1.42, sz - .20), (1.58, .042, .22), self.graphite, .006)
        self.box(g, (sx, 1.444, sz - .09), (1.58, .012, .016), self.silver_edge, .002)
        self.place_kit(g, 'laptop.obj', (sx - .64, .68, sz + .12), (.26, .18, .22), .28, self.nickel)
        self.place_kit(g, 'table-display-small.obj', (sx + .64, .70, sz + .12), (.24, .12, .20), -.24, self.steel)

        # 2. Secondary Hardware Scanner & Cryo-Diagnostic Bench at (-8.60, 0, -2.10) filling the west gap!
        bx2, bz2 = WEST_BENCH_2
        self.place_kit(g, 'table-inset.obj', (bx2, .32, bz2), (1.64, .64, .72), 0, self.graphite)
        self.panel(g, (bx2, .65, bz2), (1.68, .038, .74), .06, self.steel, .006)
        self.box(g, (bx2, .672, bz2 + .345), (1.58, .010, .016), self.silver_edge, .002)
        self.place_kit(g, 'desk_computer.obj', (bx2 - .38, .82, bz2 - .04), (.58, .34, .38), 0, self.steel)
        self.place_kit(g, 'machine_barrel.obj', (bx2 + .42, .86, bz2 - .06), (.42, .42, .42), 0, self.coolant_housing)
        self.place_kit(g, 'satelliteDish_detailed.obj', (bx2 + .02, .88, bz2 + .08), (.36, .34, .32), .45, self.silver_edge)

        # 3. Trace Archive High-Density Optical Bay at (-9.00, 0, -4.90)
        ax, az = ARCHIVE_ANCHOR
        self.place_kit(g, 'display-wall-wide.obj', (ax, 2.28, az - .36), (1.64, .28, .44), 0, self.steel)
        for dx in (-.80, .80):
            self.box(g, (ax + dx, 1.12, az - .34), (.048, 2.24, .46), self.silver_edge, .006)
        self.box(g, (ax, 2.24, az - .12), (1.64, .028, .032), self.silver_edge, .004)
        self.panel(g, (ax + .05, .03, az + .24), (.68, .05, .44), .05, self.nickel, .005)

        # 4. Rebuilt Mutation Chamber Structural Rings at (-9.70, 0, 4.25) — NO giant solid grey disks!
        mx, mz = MUTATION_ANCHOR
        # Compact stepped hollow base ring collar & top crown collar (radius 0.72m around (mx, y, mz))
        self.ring_collar(g, (mx, .045, mz), .76, .56, .08, self.graphite, 28)
        self.ring_collar(g, (mx, .095, mz), .72, .58, .032, self.silver_edge, 28)
        self.ring_collar(g, (mx, 2.38, mz), .72, .58, .042, self.silver_edge, 28)
        self.ring_collar(g, (mx, 2.43, mz), .76, .60, .055, self.graphite, 28)
        # 3 intermediate silver containment rings & 4 slim vertical brushed-silver exterior struts
        for ry in (.66, 1.24, 1.82):
            self.ring_collar(g, (mx, ry, mz), .70, .64, .024, self.nickel, 28)
        for angle in (45, 135, 225, 315):
            a = angle * pi / 180
            dx, dz = .71 * cos(a), .71 * sin(a)
            self.rod(g, (mx + dx, .08, mz + dz), (mx + dx, 2.40, mz + dz), .020, self.silver_edge, 8)
        self.place_kit(g, 'machine_wirelessCable.obj', (mx, 2.54, mz), (.56, .22, .56), 0, self.steel)

        # 5. Four Sleek Rectangular Data & Telemetry Pillars + Two Low Corridor Scanner Terminals
        data_columns = (
            (-4.05, -4.45),
            (0.95, -4.45),
            (-6.55, -1.65),
            (2.25, -3.85),
        )
        for dcx, dcz in data_columns:
            self.panel(g, (dcx, .03, dcz), (.58, .06, .52), .08, self.graphite, .005)
            self.box(g, (dcx, .86, dcz), (.46, 1.62, .40), self.graphite, .012)
            self.place_kit(g, 'computer-system.obj', (dcx, .84, dcz), (.44, 1.56, .38), 0, self.steel)
            self.place_kit(g, 'machine_wireless.obj', (dcx, 1.76, dcz), (.38, .20, .34), 0, self.enamel)
            for side in (-1, 1):
                self.box(g, (dcx + side * .23, .86, dcz + .19), (.022, 1.62, .024), self.silver_edge, .003)
                self.box(g, (dcx + side * .23, .86, dcz - .19), (.022, 1.62, .024), self.nickel, .003)
            self.box(g, (dcx, 1.68, dcz), (.48, .024, .42), self.silver_edge, .004)

        # Low-profile waist-high corridor diagnostic terminals (never block foreground sightlines!)
        for tcx, tcz, tyaw in ((-5.85, .85, .35), (-4.35, 1.55, .15)):
            self.place_kit(g, 'table-display-small.obj', (tcx, .42, tcz), (.68, .82, .52), tyaw, self.graphite)
            self.panel(g, (tcx, .84, tcz), (.72, .032, .56), .08, self.steel, .005, yaw=tyaw)
            self.place_kit(g, 'computer.obj', (tcx, .95, tcz), (.34, .22, .28), tyaw, self.silver_edge)

        # 6. Overhead Cable Trays & Dual Liquid-Cooling Plumbing Network linking ALL zones
        # West spine overhead cable tray + twin coolant pipes (x = -9.45, y = 2.76, z = -5.00..4.25)
        self.box(g, (-9.45, 2.72, -.35), (.26, .032, 9.40), self.graphite, .004)
        for side in (-1, 1):
            self.box(g, (-9.45 + side * .125, 2.74, -.35), (.016, .042, 9.40), self.silver_edge, .002)
        self.rod(g, (-9.36, 2.82, -5.00), (-9.36, 2.82, 4.25), .034, self.silver_edge, 10)
        self.rod(g, (-9.52, 2.82, -5.00), (-9.52, 2.82, 4.25), .030, self.coolant_housing, 10)
        for pz in (-4.80, -3.20, -1.60, .00, 1.50, 3.00):
            self.place_kit(g, 'pipe_ring.obj', (-9.44, 2.80, pz), (.28, .12, .08), 0, self.nickel)

        # North-East overhead cable tray & coolant bridge linking Racks -> Supercomputer Core -> Curved Data Wall
        self.box(g, (-.60, 2.72, RACK_Z + .15), (13.9, .032, .24), self.graphite, .004)
        self.rod(g, (-9.45, 2.82, RACK_Z + .15), (5.35, 2.82, RACK_Z + .15), .038, self.silver_edge, 10)
        self.rod(g, (-9.45, 2.74, RACK_Z - .15), (5.35, 2.74, RACK_Z - .15), .034, self.coolant_housing, 10)
        for px in (-8.2, -3.5, -1.2, 1.2, 3.8):
            self.place_kit(g, 'pipe_ring.obj', (px, 2.78, RACK_Z + .02), (.14, .14, .28), pi / 2, self.nickel)

        # Central overhead umbilical linking Supercomputer Core (-2.35, -4.35) -> Analysis Table -> Central Data-Core (-0.45, -0.55)
        self.rod(g, (-2.35, 2.78, -4.35), (-.45, 3.96, -.55), .030, self.silver_edge, 10)
        self.rod(g, (-2.25, 2.72, -4.35), (-.35, 3.92, -.55), .026, self.coolant_housing, 10)

        # Vertical coolant/cable drop columns from West Spine down to West Benches & Local Room
        for dz in (WEST_BENCH_2[1], sz - .22, LOCAL_ANCHOR[1] - .36):
            self.rod(g, (-9.45, .10, dz), (-9.45, 2.76, dz), .032, self.silver_edge, 10)
            self.rod(g, (-9.55, .10, dz), (-9.55, 2.76, dz), .028, self.coolant_housing, 10)
            for ry in (.65, 1.45, 2.25):
                self.place_kit(g, 'pipe-ring.obj', (-9.50, ry, dz), (.16, .04, .12), 0, self.nickel)

    def build_balcony(self):
        """
        Zone 4 · Exterior Balcony Rest & Decompression Lounge (x = 9.50..14.20, z = -3.60..3.80).
        Baked with dark architectural decking, lounge sofa, armchairs, smoked-glass coffee table with cups,
        ONE small warm champagne table lamp (#EBD3BB), real CC0 Nature Kit botanical planters, and stainless railing posts.
        """
        g = 'balcon'
        # 1. Architectural basalt/composite decking planks with brushed-silver drainage trims
        self.box(g, (11.85, -.018, .10), (4.66, .036, 7.36), self.floor, .006)
        for i in range(15):
            pz = -3.35 + i * .49
            self.box(g, (11.85, .003, pz), (4.54, .006, .016), self.graphite, 0)
        # Perimeter brushed-silver gutter & recessed step border
        self.box(g, (9.62, .006, .10), (.075, .012, 7.26), self.silver_edge, .002)
        self.box(g, (14.10, .006, .10), (.075, .012, 7.26), self.silver_edge, .002)
        self.box(g, (11.85, .006, -3.52), (4.52, .012, .075), self.silver_edge, .002)
        self.box(g, (11.85, .006, 3.72), (4.52, .012, .075), self.silver_edge, .002)

        # Subtle outdoor woven rug framing the lounge conversation area
        self.place_kit(g, 'rugRounded.obj', (11.88, .012, -.55), (2.95, .022, 3.70), 0, self.graphite)

        # 2. Lounge Seating (moved out from interior so lab stays 100% technical!)
        # Main Charcoal Lounge Sofa at (11.35, 0, -2.25) facing South (+Z) toward coffee table & camera
        self.place_kit(g, 'loungeSofa.obj', (11.35, .40, -2.25), (1.76, .80, .86), .18, self.fabric)
        self.box(g, (11.35, .05, -2.25), (1.62, .06, .74), self.graphite, .01, yaw=.18)
        # Relaxing Lounge Armchair at (11.15, 0, 1.15) facing NE (-Z, +X) toward coffee table & sofa
        self.place_kit(g, 'loungeChairRelax.obj', (11.15, .40, 1.15), (.96, .80, .92), pi - .52, self.fabric)
        # Second Accent Armchair at (12.95, 0, 0.85) facing NW (-Z, -X) toward coffee table & sofa
        self.place_kit(g, 'loungeChair.obj', (12.95, .39, .85), (.88, .78, .86), pi + .65, self.steel)

        # 3. Smoked-Glass Coffee Table with Coffee Cups & ONE Warm Champagne Table Lamp (#EBD3BB)
        tx, tz = 11.95, -.58
        self.place_kit(g, 'tableCoffeeGlass.obj', (tx, .22, tz), (1.06, .44, .74), .08, self.graphite)
        self.panel('cristal', (tx, .448, tz), (.98, .018, .66), .06, self.glass, .004, yaw=.08)
        self.box(g, (tx, .432, tz), (1.00, .014, .68), self.silver_edge, .003, yaw=.08)
        # Brushed-silver espresso tray + two ceramic coffee cups
        self.panel(g, (tx - .16, .464, tz + .08), (.34, .014, .24), .04, self.silver_edge, .003, yaw=.12)
        for cx_off, cz_off in ((-.22, .06), (-.09, .12)):
            self.rod(g, (tx + cx_off, .472, tz + cz_off), (tx + cx_off, .542, tz + cz_off), .036, self.ceramic, 12, upper=.042)
            self.ring_collar(g, (tx + cx_off, .474, tz + cz_off), .058, .034, .008, self.nickel, 16)
        # Small warm champagne table lamp (the ONLY warm light on the balcony!)
        lx_lamp, lz_lamp = 12.18, -.78
        self.place_kit(g, 'lampRoundTable.obj', (lx_lamp, .62, lz_lamp), (.24, .36, .24), 0, self.champagne)
        self.rod(g, (lx_lamp, .46, lz_lamp), (lx_lamp, .64, lz_lamp), .022, self.silver_edge, 10)
        self.ring_collar(g, (lx_lamp, .72, lz_lamp), .118, .092, .14, self.champagne, 20)

        # 4. Realistic CC0 Botanical Planters (Kenney Nature Kit palms, detailed bushes & tall grasses — NO polygonal blobs!)
        balcony_planters = (
            (13.52, -2.92, .74, .44, 'tree_palmDetailedShort.obj', (1.12, 1.48, 1.12), .4),
            (13.62, 3.16, .68, .42, 'tree_palmDetailedShort.obj', (.84, 1.04, .84), 1.9),
            (10.38, 3.16, .92, .42, 'plant_bushDetailed.obj', (.84, .64, .70), .3),
            (10.38, -3.02, .92, .42, 'plant_bushLarge.obj', (.84, .64, .70), 1.2),
        )
        for px, pz, pw, ph, plant_obj, psize, pyaw in balcony_planters:
            self.panel(g, (px, ph / 2, pz), (pw, ph, .58), .06, self.graphite, .010)
            self.box(g, (px, ph + .012, pz), (pw + .04, .024, .62), self.silver_edge, .004)
            self.box(g, (px, ph - .015, pz), (pw - .08, .03, .48), self.rubber, .002)
            self.place_kit(g, plant_obj, (px, ph + psize[1] * .44, pz), psize, pyaw, self.foliage)
            # Layered ornamental grass fronds at the base of each planter for lush botanical volume
            self.place_kit(g, 'grass_leafsLarge.obj', (px + .06, ph + .22, pz - .05), (.56, .48, .52), pyaw + .8, self.foliage)

        # 5. Architectural Stainless-Steel Glass Railing Clamp Posts & Top Handrail (paired with reflective glass in NightRoom.ts)
        # North edge (z = -3.60) & South edge (z = 3.80)
        for rz in (-3.60, 3.80):
            self.box(g, (11.85, 1.06, rz), (4.72, .042, .058), self.silver_edge, .006)
            self.box(g, (11.85, .045, rz), (4.72, .072, .062), self.graphite, .004)
            for px in (9.65, 11.15, 12.68, 14.18):
                self.box(g, (px, .54, rz), (.044, 1.04, .052), self.silver_edge, .004)
        # East panoramic edge (x = 14.20)
        self.box(g, (14.20, 1.06, .10), (.058, .042, 7.46), self.silver_edge, .006)
        self.box(g, (14.20, .045, .10), (.062, .072, 7.46), self.graphite, .004)
        for pz in (-3.58, -1.74, .10, 1.94, 3.78):
            self.box(g, (14.20, .54, pz), (.052, 1.04, .044), self.silver_edge, .004)

    def finish(self):
        self.build_floor()
        self.build_console()
        for seat in SEATS:
            self.build_station(*seat)
        self.build_gpu_racks()
        self.build_local_room()
        self.build_compute_core_and_analysis()
        self.build_curved_data_wall_room()
        self.build_benches_archive_and_plumbing()
        self.build_balcony()

        # Desk accessories from Kenney CC0 packs (ZERO polygonal plants inside the lab!)
        dx_d, dz_d = DIRECTOR_ANCHOR
        for file, coords, size, yaw, mat in (
            ('computerMouse.obj', (dx_d - .30, .702, dz_d + .305), (.072, .051, .098), pi, self.graphite),
            ('speakerSmall.obj', (dx_d + .72, .766, dz_d - .38), (.125, .183, .111), .12, self.enamel),
            ('speakerSmall.obj', (2.24, .759, -.46), (.128, .170, .118), pi, self.graphite),
            ('books.obj', (-2.99, .710, -.825), (.255, .071, .163), .21, self.enamel),
            ('computer-wide.obj', (dx_d + .78, .745, dz_d - .42), (.56, .22, .32), -.35, self.steel),
        ):
            self.place_kit('equipo', file, coords, size, yaw, mat)

        self.finalize_templates()
        return self.parts
