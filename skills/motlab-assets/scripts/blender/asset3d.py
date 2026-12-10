# Blender helpers for a 3D asset: UVs, baked PBR + procedural metallic + ORM packed textures, export to GLB + FBX + OBJ,
# a re-import check and a studio turntable.
# Your build.py puts this folder and the motlab skill's scripts/blender folder (kit.py, mesh_from_sdf.py) on sys.path, builds
# the objects with kit.py, then calls these. Run it with no window: blender -b -P build.py -- <out dir>
# Check exported files in a clean Blender: blender -b --factory-startup -P asset3d.py -- check model.glb model.fbx model.obj
import bpy, os, sys, math
import numpy as np
from mathutils import Vector

def meshes(objs=None): return [o for o in (objs or bpy.context.scene.objects) if o.type == 'MESH']

def select(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

def apply_modifiers(o):   # bake and UVs work on the final shape
    select([o])
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

def unwrap(o, margin=0.02):   # Smart UV Project when the mesh has no UVs. Hand-made seams are better for characters
    if o.data.uv_layers: return
    select([o]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin); bpy.ops.object.mode_set(mode='OBJECT')

def _node_by_type(nt, ntype):
    return next((n for n in nt.nodes if n.type == ntype), None)

def _image_node(mat, img):
    n = mat.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img; mat.node_tree.nodes.active = n; return n

def _bake_metallic_pass(o, img):
    """Bake procedural or scalar Metallic sockets via a temporary Emission pass, restoring original node links."""
    saved = []
    for mat in o.data.materials:
        if not mat or not mat.node_tree: continue
        nt = mat.node_tree
        bsdf = _node_by_type(nt, 'BSDF_PRINCIPLED')
        out = _node_by_type(nt, 'OUTPUT_MATERIAL')
        if not bsdf or not out or 'Metallic' not in bsdf.inputs: continue
        surf_in = out.inputs['Surface']
        prev_from = surf_in.links[0].from_socket if surf_in.is_linked else None
        emit = nt.nodes.new('ShaderNodeEmission')
        m_in = bsdf.inputs['Metallic']
        if m_in.is_linked:
            nt.links.new(m_in.links[0].from_socket, emit.inputs['Color'])
        else:
            v = float(m_in.default_value)
            emit.inputs['Color'].default_value = (v, v, v, 1.0)
        nt.links.new(emit.outputs['Emission'], surf_in)
        tmp_img = _image_node(mat, img)
        saved.append((nt, emit, tmp_img, surf_in, prev_from))
    try:
        select([o])
        bpy.ops.object.bake(type='EMIT', use_clear=True, margin=8)
    finally:
        for nt, emit, tmp_img, surf_in, prev_from in saved:
            for l in list(surf_in.links): nt.links.remove(l)
            if prev_from is not None: nt.links.new(prev_from, surf_in)
            nt.nodes.remove(emit)
            nt.nodes.remove(tmp_img)

def _pack_orm_image(name, out, size, files):
    """Pack AO (R), Roughness (G), Metallic (B) into a single Non-Color glTF ORM PNG."""
    def load_chan(key, default_val):
        if key not in files: return np.full((size, size), default_val, dtype=np.float32)
        im = bpy.data.images.load(files[key], check_existing=False)
        px = np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)[:, :, 0]
        bpy.data.images.remove(im)
        return px
    ao = load_chan('ao', 1.0)
    rough = load_chan('roughness', 0.5)
    metal = load_chan('metallic', 0.0)
    orm = np.ones((size, size, 4), dtype=np.float32)
    orm[:, :, 0] = ao
    orm[:, :, 1] = rough
    orm[:, :, 2] = metal
    img = bpy.data.images.new(f'{name}_orm', size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(orm.ravel())
    p = os.path.join(out, f'{name}_orm.png')
    img.filepath_raw = p; img.file_format = 'PNG'; img.save()
    print('PACKED ORM', p, flush=True)
    return p

def _gltf_occlusion_group():
    """Create or reuse the standard 'glTF Material Output' node group recognized by Blender's glTF exporter for AO."""
    g = bpy.data.node_groups.get('glTF Material Output')
    if g is None:
        g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        g.interface.new_socket(name='Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    return g

def bake(o, out, size=2048, maps=('basecolor', 'roughness', 'normal'), samples=16, pack_orm=False):
    # Bakes the object's materials into PNG maps <name>_<map>.png in `out`, then gives the object one new material that
    # uses them, so every exporter carries the look. Supports procedural 'metallic' baking and optional glTF ORM packing
    # (R=AO, G=Roughness, B=Metallic) when pack_orm=True.
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples
    apply_modifiers(o); unwrap(o); os.makedirs(out, exist_ok=True); name = o.name; files = {}
    map_list = list(maps)
    if pack_orm:
        for req in ('ao', 'roughness', 'metallic'):
            if req not in map_list: map_list.append(req)
    kinds = {'basecolor': ('DIFFUSE', {'COLOR'}, 'sRGB'), 'roughness': ('ROUGHNESS', set(), 'Non-Color'),
             'normal': ('NORMAL', set(), 'Non-Color'), 'ao': ('AO', set(), 'Non-Color'),
             'emission': ('EMIT', set(), 'sRGB')}
    for m in map_list:
        if m == 'metallic':
            img = bpy.data.images.new(f'{name}_metallic', size, size, alpha=False, float_buffer=False)
            img.colorspace_settings.name = 'Non-Color'
            sc.render.bake.margin = 8
            _bake_metallic_pass(o, img)
            p = os.path.join(out, f'{name}_metallic.png'); img.filepath_raw = p; img.file_format = 'PNG'; img.save(); files[m] = p
            print('BAKED', p, flush=True)
            continue
        kind, passes, space = kinds[m]
        img = bpy.data.images.new(f'{name}_{m}', size, size, alpha=False, float_buffer=False); img.colorspace_settings.name = space
        tmp = [(mat, _image_node(mat, img)) for mat in o.data.materials if mat and mat.node_tree]
        select([o]); sc.render.bake.margin = 8
        bpy.ops.object.bake(type=kind, pass_filter=passes, use_clear=True, margin=8)
        p = os.path.join(out, f'{name}_{m}.png'); img.filepath_raw = p; img.file_format = 'PNG'; img.save(); files[m] = p
        for mat, n in tmp: mat.node_tree.nodes.remove(n)
        print('BAKED', p, flush=True)

    if pack_orm:
        files['orm'] = _pack_orm_image(name, out, size, files)

    mat = bpy.data.materials.new(f'{name}_baked')
    if hasattr(mat, 'use_nodes') and not mat.use_nodes: mat.use_nodes = True
    nt = mat.node_tree; P = _node_by_type(nt, 'BSDF_PRINCIPLED')
    def tex(path, space):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path); n.image.colorspace_settings.name = space; return n
    if 'basecolor' in files: nt.links.new(tex(files['basecolor'], 'sRGB').outputs['Color'], P.inputs['Base Color'])
    if 'orm' in files:
        orm_n = tex(files['orm'], 'Non-Color')
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(orm_n.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], P.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], P.inputs['Metallic'])
        gltf_out = nt.nodes.new('ShaderNodeGroup'); gltf_out.node_tree = _gltf_occlusion_group()
        nt.links.new(sep.outputs['Red'], gltf_out.inputs['Occlusion'])
    else:
        if 'roughness' in files: nt.links.new(tex(files['roughness'], 'Non-Color').outputs['Color'], P.inputs['Roughness'])
        if 'metallic' in files:
            nt.links.new(tex(files['metallic'], 'Non-Color').outputs['Color'], P.inputs['Metallic'])
        else:
            metal = []
            for mt in o.data.materials:
                if mt and mt.node_tree:
                    b = _node_by_type(mt.node_tree, 'BSDF_PRINCIPLED')
                    if b and 'Metallic' in b.inputs: metal.append(b.inputs['Metallic'].default_value)
            P.inputs['Metallic'].default_value = max(metal) if metal else 0.0
    if 'normal' in files:
        nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tex(files['normal'], 'Non-Color').outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], P.inputs['Normal'])
    if 'emission' in files and 'Emission Color' in P.inputs:
        nt.links.new(tex(files['emission'], 'sRGB').outputs['Color'], P.inputs['Emission Color'])
        if 'Emission Strength' in P.inputs: P.inputs['Emission Strength'].default_value = 1.0
    o.data.materials.clear(); o.data.materials.append(mat)
    return files

def export(objs, out, name, formats=('glb', 'fbx', 'obj')):
    # Writes <name>.glb and <name>.fbx with the textures inside, and <name>.obj + .mtl pointing at the texture files where they are. Modifiers are applied in the files.
    os.makedirs(out, exist_ok=True); objs = list(objs)
    for o in list(objs):   # take parents and children along, so empties that place the parts are kept
        objs += [c for c in o.children_recursive if c not in objs]
    select(objs); done = []
    if 'glb' in formats:
        p = os.path.join(out, name + '.glb'); bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', use_selection=True, export_apply=True); done.append(p)
    if 'fbx' in formats:
        p = os.path.join(out, name + '.fbx'); bpy.ops.export_scene.fbx(filepath=p, use_selection=True, apply_scale_options='FBX_SCALE_ALL', path_mode='COPY', embed_textures=True, use_mesh_modifiers=True); done.append(p)
    if 'obj' in formats:
        p = os.path.join(out, name + '.obj'); bpy.ops.wm.obj_export(filepath=p, export_selected_objects=True, export_materials=True, export_pbr_extensions=True, path_mode='RELATIVE', apply_modifiers=True); done.append(p)
    for p in done: print('EXPORTED', p, f'{os.path.getsize(p) / 1e6:.1f} MB', flush=True)
    return done

def bounds(objs):
    pts = [o.matrix_world @ Vector(c) for o in meshes(objs) for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi

def turntable(objs, out, views=8, width=2048, samples=64, lens=70, elevation=12, light=(-1, -1, 1.1), world=0.04,
              rig=None, view='AgX'):
    # Renders `views` angles round the object, square, transparent PNG: <out>/view_00.png ...
    # When `rig` is None, uses the classic single turning key light; pass rig='studio-3pt' or 'reflective-strip'
    # to turn a multi-light rig with the camera, and view='Khronos PBR Neutral' for colour-accurate lookdev.
    import kit
    from mathutils import Matrix
    sc = kit.setup(width, samples, 24, world=world, view=view, height=width); sc.render.use_motion_blur = False
    lo, hi = bounds(objs); c = (lo + hi) / 2; r = (hi - lo).length / 2
    cam = kit.camera(); kit.set_lens(cam, mm=lens); d = r / math.tan(cam.data.angle / 2) * 1.08
    if rig:
        pivot = kit.empty('turntable_rig_pivot'); pivot.location = c
        rig_lights = kit.light_rig(rig, target=(0, 0, 0), radius=r)
        for lobj in rig_lights.values():
            lobj.parent = pivot
        key = None
    else:
        pivot = None
        key = kit.key_light(tuple(c + Vector(light).normalized() * r * 6), size=(r * 4, r * 5), power=900 * r * r, target=tuple(c))
    os.makedirs(out, exist_ok=True); files = []
    for i in range(views):
        a = 2 * math.pi * i / views - math.pi / 2; e = math.radians(elevation)
        kit.look_at(cam, tuple(c + Vector((d * math.cos(e) * math.cos(a), d * math.cos(e) * math.sin(a), d * math.sin(e)))), tuple(c))
        if pivot is not None:
            pivot.rotation_quaternion = Matrix.Rotation(a + math.pi / 2, 3, 'Z').to_quaternion()
        else:
            lp = c + Matrix.Rotation(a + math.pi / 2, 3, 'Z') @ Vector(light).normalized() * r * 6
            key.location = lp; key.rotation_quaternion = (c - lp).to_track_quat('-Z', 'Y')
        p = os.path.join(out, f'view_{i:02d}.png'); sc.render.filepath = p; bpy.ops.render.render(write_still=True); files.append(p); print('VIEW', p, flush=True)
    return files

def check(paths):   # imports each file into an empty scene and reports what came back
    for p in paths:
        bpy.ops.wm.read_factory_settings(use_empty=True); e = p.lower().rsplit('.', 1)[-1]
        if e in ('glb', 'gltf'): bpy.ops.import_scene.gltf(filepath=p)
        elif e == 'fbx': bpy.ops.import_scene.fbx(filepath=p)
        elif e == 'obj': bpy.ops.wm.obj_import(filepath=p)
        ms = meshes(); imgs = [i for i in bpy.data.images if i.type == 'IMAGE']
        verts = sum(len(o.data.vertices) for o in ms); mats = {m.name for o in ms for m in o.data.materials if m}
        lo, hi = bounds(ms) if ms else (Vector(), Vector())
        print(f'CHECK {os.path.basename(p)}: {len(ms)} meshes, {verts} vertices, {len(mats)} materials, {len(imgs)} images, size {tuple(round(v, 3) for v in (hi - lo))}', flush=True)

if __name__ == '__main__' and '--' in sys.argv:
    a = sys.argv[sys.argv.index('--') + 1:]
    if a and a[0] == 'check': check([os.path.abspath(p) for p in a[1:]])
