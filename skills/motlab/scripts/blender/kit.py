"""Helpers for rendering a product or cinematic 3D shot with Blender and Cycles, with no window open.

A scene script puts this folder on sys.path, imports kit, builds its objects and calls kit.render():

    blender -b -P scene.py -- <out dir> <width> <samples> [flat] [times...]

Frame f (from 1) shows the scene at (f - 1) / fps seconds and is saved as <out dir>/<f:04d>.png with a transparent
background. Frames that already exist are skipped, so running the same command again after a crash carries on.
Given times (in seconds), only the frames nearest those times are rendered, for quick checks.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Quaternion, Vector


# Shot sizes: target subjectHeight / frameHeightAtSubjectPlane (shared with scripts/camera3d.js).
SHOT_SIZES = {
    'EWS': 0.15,
    'WS': 0.55,
    'FS': 0.80,
    'MS': 1.35,
    'MCU': 2.10,
    'CU': 3.20,
    'ECU': 5.50,
}

# Named camera angles in degrees (Z-up, front = -Y, +azimuth orbits right, +elevation looks down).
ANGLE_PRESETS = {
    'front': (0.0, 0.0, 0.0),
    'three-quarter': (32.0, 14.0, 0.0),
    'low-hero': (24.0, -16.0, 0.0),
    'worms-eye': (12.0, -42.0, 0.0),
    'high-angle': (30.0, 34.0, 0.0),
    'overhead': (0.0, 86.0, 0.0),
    'profile': (90.0, 4.0, 0.0),
    'dutch': (24.0, 4.0, -12.0),
    'ots': (152.0, 5.0, 0.0),
}

# Measured PBR material presets matching scripts/lookdev3d.js (base colours given in sRGB hex, converted to linear).
PBR_PRESETS = {
    'polished-metal': {'base': '#d8dde6', 'metal': 1.0, 'rough': 0.12, 'rough_var': 0.05, 'bump': 0.03, 'pattern': 'noise'},
    'brushed-metal': {'base': '#cfd5df', 'metal': 1.0, 'rough': 0.34, 'aniso': 0.85, 'rough_var': 0.10, 'bump': 0.08, 'pattern': 'brushed'},
    'anodized-alu': {'base': '#8f98a6', 'metal': 1.0, 'rough': 0.28, 'aniso': 0.25, 'rough_var': 0.07, 'bump': 0.05, 'pattern': 'fine'},
    'gold': {'base': '#f5cf72', 'metal': 1.0, 'rough': 0.22, 'rough_var': 0.06, 'bump': 0.03, 'pattern': 'noise'},
    'copper': {'base': '#e28d6b', 'metal': 1.0, 'rough': 0.28, 'rough_var': 0.08, 'bump': 0.04, 'pattern': 'noise'},
    'brass': {'base': '#d8b468', 'metal': 1.0, 'rough': 0.26, 'rough_var': 0.08, 'bump': 0.05, 'pattern': 'brushed'},
    'painted-metal': {'base': '#3b5bfd', 'metal': 0.0, 'rough': 0.38, 'coat': 0.85, 'coat_rough': 0.08, 'rough_var': 0.08, 'bump': 0.03, 'pattern': 'noise'},
    'glossy-plastic': {'base': '#e4e8f0', 'metal': 0.0, 'rough': 0.26, 'coat': 0.25, 'coat_rough': 0.18, 'ior': 1.5, 'rough_var': 0.06, 'bump': 0.02, 'pattern': 'noise'},
    'matte-plastic': {'base': '#363b47', 'metal': 0.0, 'rough': 0.66, 'ior': 1.5, 'rough_var': 0.09, 'bump': 0.06, 'pattern': 'fine'},
    'matte-rubber': {'base': '#24272e', 'metal': 0.0, 'rough': 0.86, 'ior': 1.48, 'rough_var': 0.08, 'bump': 0.12, 'pattern': 'fine'},
    'ceramic-glaze': {'base': '#ebe6dc', 'metal': 0.0, 'rough': 0.24, 'coat': 0.75, 'coat_rough': 0.08, 'rough_var': 0.06, 'bump': 0.04, 'pattern': 'noise'},
    'clear-glass': {'base': '#ffffff', 'metal': 0.0, 'rough': 0.04, 'transmission': 1.0, 'ior': 1.5, 'rough_var': 0.0, 'bump': 0.0, 'pattern': None},
    'frosted-glass': {'base': '#eef4f8', 'metal': 0.0, 'rough': 0.45, 'transmission': 0.90, 'ior': 1.5, 'rough_var': 0.06, 'bump': 0.06, 'pattern': 'fine'},
    'wood-raw': {'base': '#9c714c', 'metal': 0.0, 'rough': 0.72, 'rough_var': 0.14, 'bump': 0.14, 'pattern': 'wood'},
    'wood-varnish': {'base': '#7d4f2c', 'metal': 0.0, 'rough': 0.38, 'coat': 0.70, 'coat_rough': 0.12, 'rough_var': 0.10, 'bump': 0.09, 'pattern': 'wood'},
    'concrete-stone': {'base': '#8d9094', 'metal': 0.0, 'rough': 0.84, 'rough_var': 0.14, 'bump': 0.18, 'pattern': 'noise'},
    'fabric-matte': {'base': '#4c5b75', 'metal': 0.0, 'rough': 0.86, 'sheen': 0.65, 'sheen_rough': 0.80, 'rough_var': 0.10, 'bump': 0.14, 'pattern': 'fine'},
    'velvet': {'base': '#6b1d3a', 'metal': 0.0, 'rough': 0.72, 'sheen': 1.0, 'sheen_rough': 0.65, 'rough_var': 0.08, 'bump': 0.10, 'pattern': 'fine'},
    'silk': {'base': '#d8c2a6', 'metal': 0.0, 'rough': 0.32, 'sheen': 0.85, 'sheen_rough': 0.25, 'aniso': 0.45, 'rough_var': 0.06, 'bump': 0.06, 'pattern': 'brushed'},
    'clay': {'base': '#c48668', 'metal': 0.0, 'rough': 0.88, 'specular': 0.25, 'rough_var': 0.10, 'bump': 0.10, 'pattern': 'noise'},
    'puffy-soft': {'base': '#f3c6d3', 'metal': 0.0, 'rough': 0.42, 'sheen': 0.55, 'sheen_rough': 0.60, 'coat': 0.20, 'coat_rough': 0.45, 'rough_var': 0.06, 'bump': 0.03, 'pattern': 'noise'},
    'skin-stylized': {'base': '#d9a384', 'metal': 0.0, 'rough': 0.50, 'sss': 0.25, 'sss_scale': 0.015, 'rough_var': 0.08, 'bump': 0.04, 'pattern': 'fine'},
}


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _parse_color(color):
    """Accept linear RGB tuple (r, g, b) or sRGB hex '#rrggbb' and return linear (r, g, b)."""
    if isinstance(color, str):
        h = color.lstrip('#')
        if len(h) == 3:
            h = ''.join(ch * 2 for ch in h)
        srgb = tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
        return tuple(_srgb_to_linear(c) for c in srgb)
    return tuple(float(c) for c in color[:3])


def _ensure_nodes(datablock):
    if hasattr(datablock, 'use_nodes') and not datablock.use_nodes:
        datablock.use_nodes = True
    return datablock.node_tree


def kelvin_to_rgb(kelvin):
    """Convert colour temperature (1000 K – 40000 K) to linear RGB tuple (r, g, b) for Blender lights."""
    temp = max(1000.0, min(40000.0, float(kelvin))) / 100.0
    if temp <= 66.0:
        r = 255.0
        g = max(0.0, min(255.0, 99.4708025861 * math.log(temp) - 161.1195681661))
        b = 0.0 if temp <= 19.0 else max(0.0, min(255.0, 138.5177312231 * math.log(temp - 10.0) - 305.0447927307))
    else:
        r = max(0.0, min(255.0, 329.698727446 * ((temp - 60.0) ** -0.1332047592)))
        g = max(0.0, min(255.0, 288.1221695283 * ((temp - 60.0) ** -0.0755148492)))
        b = 255.0
    return tuple(_srgb_to_linear(v / 255.0) for v in (r, g, b))


def _spherical_dir(azimuth_deg, elevation_deg):
    """Unit direction vector in Blender Z-up space (azimuth 0 = -Y front, + orbits right +X; +elevation = +Z up)."""
    az = math.radians(azimuth_deg)
    el = math.radians(max(-89.2, min(89.2, elevation_deg)))
    ce = math.cos(el)
    return Vector((math.sin(az) * ce, -math.cos(az) * ce, math.sin(el)))


def args():
    """The arguments after `--`: (out dir, width, samples, flat, times)."""
    rest = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    flat = 'flat' in rest
    rest = [a for a in rest if a != 'flat']
    if len(rest) < 3:
        sys.exit('usage: blender -b -P scene.py -- <out dir> <width> <samples> [flat] [times...]')
    return os.path.abspath(rest[0]), int(rest[1]), int(rest[2]), flat, [float(a) for a in rest[3:]]


def fresh():
    """An empty scene, with no default cube, light or camera."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def _link(obj, parent=None, collection=None):
    target_col = collection or bpy.context.scene.collection
    target_col.objects.link(obj)
    obj.parent = parent
    obj.rotation_mode = 'QUATERNION'
    return obj


def empty(name, parent=None):
    """A null object to group and move other objects."""
    return _link(bpy.data.objects.new(name, None), parent)


def mat(name, base, rough=0.3, coat=0.0, metal=0.0, sss=0.0):
    """A Principled BSDF material. base is linear RGB in 0..1 (or sRGB hex '#rrggbb')."""
    m = bpy.data.materials.new(name)
    nt = _ensure_nodes(m)
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    rgb = _parse_color(base)
    values = {'Base Color': (*rgb, 1.0), 'Roughness': rough, 'Metallic': metal,
              'Coat Weight': coat, 'Subsurface Weight': sss}
    for socket, value in values.items():
        if socket in bsdf.inputs:
            bsdf.inputs[socket].default_value = value
    return m


def pbr_mat(name, preset='painted-metal', base=None, rough_var=None, bump=None, edge_wear=0.0, scale=12.0, **overrides):
    """Physically grounded Principled BSDF material with procedural roughness breakup and subtle micro-bump."""
    spec = dict(PBR_PRESETS.get(preset, PBR_PRESETS['painted-metal']))
    spec.update(overrides)
    m = bpy.data.materials.new(name)
    nt = _ensure_nodes(m)
    nodes, links = nt.nodes, nt.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')

    rgb = _parse_color(base if base is not None else spec['base'])
    rough = float(spec.get('rough', 0.4))
    rv = float(spec.get('rough_var', 0.10) if rough_var is None else rough_var)
    bp = float(spec.get('bump', 0.05) if bump is None else bump)
    pattern = spec.get('pattern', 'noise')

    socket_map = {
        'Base Color': (*rgb, 1.0),
        'Metallic': float(spec.get('metal', 0.0)),
        'Roughness': rough,
        'IOR': float(spec.get('ior', 1.45)),
        'Coat Weight': float(spec.get('coat', 0.0)),
        'Coat Roughness': float(spec.get('coat_rough', 0.10)),
        'Transmission Weight': float(spec.get('transmission', 0.0)),
        'Sheen Weight': float(spec.get('sheen', 0.0)),
        'Sheen Roughness': float(spec.get('sheen_rough', 0.6)),
        'Anisotropic': float(spec.get('aniso', 0.0)),
        'Subsurface Weight': float(spec.get('sss', 0.0)),
        'Subsurface Scale': float(spec.get('sss_scale', 0.015)),
        'Specular IOR Level': float(spec.get('specular', 0.5)),
    }
    for socket, val in socket_map.items():
        if socket in bsdf.inputs:
            bsdf.inputs[socket].default_value = val

    if pattern and (rv > 0.0 or bp > 0.0):
        tex_coord = nodes.new('ShaderNodeTexCoord')
        mapping = nodes.new('ShaderNodeMapping')
        if pattern == 'brushed':
            mapping.inputs['Scale'].default_value = (scale * 0.25, scale * 4.5, scale * 4.5)
        elif pattern == 'wood':
            mapping.inputs['Scale'].default_value = (scale * 1.2, scale * 0.25, scale * 0.25)
        elif pattern == 'fine':
            mapping.inputs['Scale'].default_value = (scale * 2.8, scale * 2.8, scale * 2.8)
        else:
            mapping.inputs['Scale'].default_value = (scale, scale, scale)
        links.new(tex_coord.outputs['Object'], mapping.inputs['Vector'])

        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 4.0 if pattern == 'noise' else 6.0
        noise.inputs['Detail'].default_value = 6.0
        noise.inputs['Roughness'].default_value = 0.62
        links.new(mapping.outputs['Vector'], noise.inputs['Vector'])

        if rv > 0.0 and 'Roughness' in bsdf.inputs:
            mr = nodes.new('ShaderNodeMapRange')
            mr.clamp = True
            mr.inputs['From Min'].default_value = 0.25
            mr.inputs['From Max'].default_value = 0.75
            mr.inputs['To Min'].default_value = max(0.03, rough - rv)
            mr.inputs['To Max'].default_value = min(0.98, rough + rv)
            links.new(noise.outputs['Fac'], mr.inputs['Value'])
            links.new(mr.outputs['Result'], bsdf.inputs['Roughness'])

        if bp > 0.0 and 'Normal' in bsdf.inputs:
            bump_node = nodes.new('ShaderNodeBump')
            bump_node.inputs['Strength'].default_value = bp
            bump_node.inputs['Distance'].default_value = 0.004
            links.new(noise.outputs['Fac'], bump_node.inputs['Height'])
            links.new(bump_node.outputs['Normal'], bsdf.inputs['Normal'])

    if edge_wear > 0.0 and 'Base Color' in bsdf.inputs:
        geom = nodes.new('ShaderNodeNewGeometry')
        wear_ramp = nodes.new('ShaderNodeMapRange')
        wear_ramp.clamp = True
        wear_ramp.inputs['From Min'].default_value = 0.51
        wear_ramp.inputs['From Max'].default_value = 0.62
        wear_ramp.inputs['To Min'].default_value = 0.0
        wear_ramp.inputs['To Max'].default_value = min(1.0, float(edge_wear))
        links.new(geom.outputs['Pointiness'], wear_ramp.inputs['Value'])

        mix_col = nodes.new('ShaderNodeMix')
        mix_col.data_type = 'RGBA'
        mix_col.inputs['A'].default_value = (*rgb, 1.0)
        wear_rgb = tuple(min(1.0, c * 1.4 + 0.12) for c in rgb)
        mix_col.inputs['B'].default_value = (*wear_rgb, 1.0)
        links.new(wear_ramp.outputs['Result'], mix_col.inputs['Factor'])
        links.new(mix_col.outputs['Result'], bsdf.inputs['Base Color'])

    return m


def load_npz(path, material, parent=None, smooth=20):
    """A mesh written by mesh_from_sdf.nets(), shaded smooth, with a Smooth modifier of `smooth` iterations."""
    data = np.load(path)
    name = os.path.splitext(os.path.basename(path))[0]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(data['v'].astype(float).tolist(), [], data['f'].tolist())
    mesh.validate()
    mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    mesh.update()
    mesh.materials.append(material)
    obj = _link(bpy.data.objects.new(name, mesh), parent)
    if smooth:
        mod = obj.modifiers.new('smooth', 'SMOOTH')
        mod.factor = 0.6
        mod.iterations = smooth
    return obj


def load_model(path, parent=None):
    """Import a .glb, .gltf, .fbx or .obj file and return the objects it added."""
    before = set(bpy.data.objects)
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == '.fbx':
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=path)
    else:
        raise ValueError(f'cannot import {ext} files')
    added = [o for o in bpy.data.objects if o not in before]
    if parent is not None:
        for o in added:
            if o.parent is None:
                o.parent = parent
    return added


def _aim(obj, eye, target, roll=0.0):
    obj.location = eye
    obj.rotation_quaternion = (Vector(target) - Vector(eye)).to_track_quat('-Z', 'Y') @ Quaternion((0, 0, 1), roll)


def area_light(name, loc, size=(2.0, 2.0), power=250.0, target=(0, 0, 0), color=(1.0, 1.0, 1.0),
               shape='RECTANGLE', collection=None):
    """Create and aim an AREA light with physical size, energy and linear RGB colour."""
    light = bpy.data.lights.new(name, 'AREA')
    light.shape = shape
    if isinstance(size, (tuple, list)):
        light.size = float(size[0])
        if shape == 'RECTANGLE':
            light.size_y = float(size[1])
    else:
        light.size = float(size)
    light.energy = float(power)
    light.color = _parse_color(color)
    obj = _link(bpy.data.objects.new(name, light), collection=collection)
    _aim(obj, loc, target)
    return obj


def key_light(loc, size=(7, 9), power=4200, target=(0, 0, 0)):
    """One large, soft rectangular area light aimed at target. A single source is what makes the shot look lit."""
    return area_light('key', loc, size=size, power=power, target=target, color=(1.0, 1.0, 1.0))


def light_rig(preset='studio-3pt', target=(0, 0, 0), radius=1.0, key_az=None, key_el=None,
              power_scale=1.0, collection=None):
    """Build one of 7 named cinematic lighting rigs around `target` scaled physically to `radius`."""
    tgt = Vector(target)
    r = max(0.1, float(radius))
    ps = float(power_scale) * (r * r)
    lights = {}

    def add_area(role, az, el, dist_m, size_xy, energy_base, kelvin=None, color=None):
        pos = tgt + _spherical_dir(az, el) * (r * dist_m)
        col = _parse_color(color) if color is not None else kelvin_to_rgb(kelvin or 5600)
        lights[role] = area_light(
            f'{preset}_{role}', tuple(pos),
            size=(size_xy[0] * r, size_xy[1] * r),
            power=energy_base * ps,
            target=tuple(tgt),
            color=col,
            collection=collection,
        )

    if preset == 'reflective-strip':
        add_area('key', key_az if key_az is not None else 55, key_el if key_el is not None else 18, 3.2, (0.7, 3.6), 420, kelvin=5800)
        add_area('fill', -62, 12, 3.6, (0.5, 3.0), 110, kelvin=6600)
        add_area('rim', 175, 68, 3.2, (3.0, 0.6), 280, kelvin=5500)
    elif preset == 'deakins-single-key':
        add_area('key', key_az if key_az is not None else 65, key_el if key_el is not None else 28, 4.0, (2.2, 2.8), 680, kelvin=3200)
        add_area('rim', -145, 22, 4.2, (1.8, 2.2), 180, kelvin=7800)
    elif preset == 'golden-backlight':
        add_area('key', key_az if key_az is not None else 145, key_el if key_el is not None else 14, 4.8, (2.0, 2.0), 920, kelvin=3800)
        add_area('fill', -25, 10, 4.2, (3.2, 2.4), 210, kelvin=3600)
    elif preset == 'neon-wet-noir':
        add_area('key', key_az if key_az is not None else 60, key_el if key_el is not None else 26, 3.8, (1.6, 2.8), 640, color='#ff3d9a')
        add_area('fill', -65, 18, 4.0, (1.8, 2.6), 420, color='#22d3ee')
        add_area('rim', 170, 38, 4.2, (2.2, 1.4), 380, color='#a8d5ff')
    elif preset == 'overcast-soft':
        add_area('key', key_az if key_az is not None else 20, key_el if key_el is not None else 65, 4.5, (5.5, 5.5), 520, kelvin=6500)
        add_area('fill', -45, 25, 4.5, (4.5, 4.0), 310, kelvin=6800)
        add_area('rim', -155, 30, 4.5, (3.5, 2.5), 180, kelvin=6800)
    elif preset == 'cel-anime-rim':
        add_area('key', key_az if key_az is not None else 38, key_el if key_el is not None else 50, 4.5, (1.4, 1.4), 760, kelvin=5500)
        add_area('fill', -50, 18, 4.5, (3.5, 3.0), 190, color='#7ea2ff')
        add_area('rim', -150, 26, 4.0, (1.2, 2.4), 540, color='#fff3d6')
    else:  # studio-3pt default
        add_area('key', key_az if key_az is not None else 45, key_el if key_el is not None else 35, 4.2, (2.8, 3.4), 600, kelvin=5600)
        add_area('fill', -50, 15, 4.5, (3.4, 2.8), 200, kelvin=6500)
        add_area('rim', 160, 40, 4.2, (2.2, 1.8), 460, kelvin=5200)

    return lights


def hdri_world(path, strength=1.0, rotation_z_deg=0.0):
    """Load an equirectangular HDR/EXR environment map onto the active scene world."""
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new('world')
    nt = _ensure_nodes(scene.world)
    nodes, links = nt.nodes, nt.links
    nodes.clear()
    tc = nodes.new('ShaderNodeTexCoord')
    mp = nodes.new('ShaderNodeMapping')
    mp.inputs['Rotation'].default_value = (0.0, 0.0, math.radians(rotation_z_deg))
    env = nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(os.path.abspath(path), check_existing=True)
    bg = nodes.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = float(strength)
    out = nodes.new('ShaderNodeOutputWorld')
    links.new(tc.outputs['Generated'], mp.inputs['Vector'])
    links.new(mp.outputs['Vector'], env.inputs['Vector'])
    links.new(env.outputs['Color'], bg.inputs['Color'])
    links.new(bg.outputs['Background'], out.inputs['Surface'])
    return scene.world


def sky_world(elevation_deg=15.0, rotation_deg=0.0, strength=0.6):
    """Configure a physical sky texture world (Blender 5.x MULTIPLE_SCATTERING with 4.x NISHITA fallback)."""
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new('world')
    nt = _ensure_nodes(scene.world)
    nodes, links = nt.nodes, nt.links
    nodes.clear()
    sky = nodes.new('ShaderNodeTexSky')
    for mode in ('MULTIPLE_SCATTERING', 'NISHITA', 'PREETHAM'):
        try:
            sky.sky_type = mode
            break
        except TypeError:
            pass
    if hasattr(sky, 'sun_elevation'):
        sky.sun_elevation = math.radians(elevation_deg)
    if hasattr(sky, 'sun_rotation'):
        sky.sun_rotation = math.radians(rotation_deg)
    bg = nodes.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = float(strength)
    out = nodes.new('ShaderNodeOutputWorld')
    links.new(sky.outputs['Color'], bg.inputs['Color'])
    links.new(bg.outputs['Background'], out.inputs['Surface'])
    return scene.world


def volumetric_haze(density=0.02, anisotropy=0.6, color=(0.85, 0.90, 1.0)):
    """Attach subtle Volume Scatter haze to the scene world for cinematic light shafts in Cycles."""
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new('world')
    nt = _ensure_nodes(scene.world)
    nodes, links = nt.nodes, nt.links
    out = next((n for n in nodes if n.type == 'OUTPUT_WORLD'), None) or nodes.new('ShaderNodeOutputWorld')
    vol = nodes.new('ShaderNodeVolumeScatter')
    vol.inputs['Color'].default_value = (*_parse_color(color), 1.0)
    vol.inputs['Density'].default_value = float(density)
    vol.inputs['Anisotropy'].default_value = float(anisotropy)
    links.new(vol.outputs['Volume'], out.inputs['Volume'])
    return vol


def link_light(light_obj, receivers=None, blockers=None):
    """Restrict a light to specific receiver or blocker objects using Blender 4.0+/5.x light linking."""
    if not hasattr(light_obj, 'light_linking'):
        return None
    if receivers is not None:
        col = bpy.data.collections.new(f'{light_obj.name}_receivers')
        for obj in receivers:
            col.objects.link(obj)
        light_obj.light_linking.receiver_collection = col
    if blockers is not None:
        bcol = bpy.data.collections.new(f'{light_obj.name}_blockers')
        for obj in blockers:
            bcol.objects.link(obj)
        light_obj.light_linking.blocker_collection = bcol
    return light_obj.light_linking


def camera():
    """A camera that becomes the scene's camera. Aim it with look_at() or frame_bounds()."""
    obj = _link(bpy.data.objects.new('cam', bpy.data.cameras.new('cam')))
    bpy.context.scene.camera = obj
    return obj


def set_lens(cam, mm=85.0, sensor_width=36.0, fstop=None, focus_target=None, focus_distance=None,
             clip_start=None, clip_end=None):
    """Set real focal length (mm), full-frame sensor width and optional thin-lens Depth of Field."""
    data = cam.data
    data.sensor_fit = 'HORIZONTAL'
    data.sensor_width = float(sensor_width)
    data.lens = float(mm)
    if clip_start is not None:
        data.clip_start = float(clip_start)
    if clip_end is not None:
        data.clip_end = float(clip_end)
    if fstop is not None:
        data.dof.use_dof = True
        data.dof.aperture_fstop = float(fstop)
        if focus_target is not None:
            data.dof.focus_object = focus_target
        elif focus_distance is not None:
            data.dof.focus_object = None
            data.dof.focus_distance = float(focus_distance)
    return data


def bounds(objs):
    """World-space axis-aligned bounding box (lo, hi, center, size) for one or more mesh objects."""
    meshes = [o for o in objs if o and o.type == 'MESH']
    if not meshes:
        zero = Vector((0.0, 0.0, 0.0))
        return zero, zero, zero, Vector((1.0, 1.0, 1.0))
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi, (lo + hi) * 0.5, hi - lo


def frame_bounds(cam, objs, shot='FS', mm=None, angle=None, azimuth=None, elevation=None, roll=None,
                 screen_offset=(0.0, 0.04), min_eye_z=None):
    """Frame `objs` cleanly by shot size (WS–ECU), focal length (mm) and named angle preset.
    Pass `min_eye_z` (e.g. 0.08) on scenes with an opaque floor at z=0 so low-angle shots skim above the floor."""
    lo, hi, center, size = bounds(objs)
    preset = ANGLE_PRESETS.get(angle) if angle else None
    az = float(azimuth if azimuth is not None else (preset[0] if preset else 32.0))
    el = float(elevation if elevation is not None else (preset[1] if preset else 14.0))
    rl = float(roll if roll is not None else (preset[2] if preset else 0.0))
    focal = float(mm if mm is not None else cam.data.lens)
    set_lens(cam, mm=focal)

    scene = bpy.context.scene
    aspect = scene.render.resolution_x / max(1.0, float(scene.render.resolution_y))
    sw = cam.data.sensor_width
    h_eff = sw / aspect if aspect >= 1.0 else sw
    vfov = 2.0 * math.atan(h_eff / (2.0 * focal))
    hfov = 2.0 * math.atan(sw / (2.0 * focal))

    ratio = SHOT_SIZES.get(shot, 0.80)
    h_obj = max(1e-4, size.z)
    w_span = max(1e-4, math.hypot(size.x, size.y))
    dv = (h_obj / ratio) / (2.0 * math.tan(vfov * 0.5))
    dh = (w_span / ratio) / (2.0 * math.tan(hfov * 0.5)) if ratio <= 1.0 else 0.0
    dist = max(dv, dh) + max(size.x, size.y) * 0.3

    direction = _spherical_dir(az, el)
    world_up = Vector((0.0, 1.0, 0.0)) if abs(direction.z) > 0.99 else Vector((0.0, 0.0, 1.0))
    right = world_up.cross(direction).normalized()
    cam_up = direction.cross(right).normalized()

    frame_h = 2.0 * dist * math.tan(vfov * 0.5)
    frame_w = frame_h * aspect
    target = center - right * (screen_offset[0] * frame_w) - cam_up * (screen_offset[1] * frame_h)
    eye = target + direction * dist
    if min_eye_z is not None and eye.z < float(min_eye_z):
        dz = float(min_eye_z) - target.z
        el = math.degrees(math.asin(max(-0.99, min(0.99, dz / max(1e-4, dist)))))
        eye = target + _spherical_dir(az, el) * dist
        eye.z = max(float(min_eye_z), eye.z)
    look_at(cam, tuple(eye), tuple(target), roll=math.radians(rl))

    return {
        'center': tuple(center),
        'size': tuple(size),
        'radius': size.length * 0.5,
        'target': tuple(target),
        'eye': tuple(eye),
        'distance': dist,
        'azimuth': az,
        'elevation': el,
        'roll': rl,
        'mm': focal,
        'shot': shot,
    }


def _trapezoid(k, ramp=0.22):
    u = max(0.0, min(1.0, float(k)))
    r = max(0.001, min(0.499, float(ramp)))
    v = 1.0 / (1.0 - r)
    if u < r:
        return 0.5 * v * u * u / r
    if u <= 1.0 - r:
        return 0.5 * v * r + v * (u - r)
    tail = 1.0 - u
    return 1.0 - 0.5 * v * tail * tail / r


def orbit_pose(t, frame_or_center, dist=None, az_from=None, az_to=None, el_from=None, el_to=None,
               dist_from=None, dist_to=None, start=0.0, end=1.0, elev=None):
    """Deterministic smooth camera orbit returning (eye, target) tuple for kit.look_at()."""
    if isinstance(frame_or_center, dict):
        tgt = Vector(frame_or_center['target'])
        d0 = float(dist_from if dist_from is not None else frame_or_center['distance'])
        d1 = float(dist_to if dist_to is not None else d0)
        a0 = float(az_from if az_from is not None else frame_or_center.get('azimuth', 0.0))
        a1 = float(az_to if az_to is not None else a0)
        e0 = float(el_from if el_from is not None else (elev if elev is not None else frame_or_center.get('elevation', 14.0)))
        e1 = float(el_to if el_to is not None else e0)
    else:
        tgt = Vector(frame_or_center)
        d0 = float(dist_from if dist_from is not None else (dist or 3.0))
        d1 = float(dist_to if dist_to is not None else d0)
        a0 = float(az_from if az_from is not None else 0.0)
        a1 = float(az_to if az_to is not None else a0)
        e0 = float(el_from if el_from is not None else (elev if elev is not None else 14.0))
        e1 = float(el_to if el_to is not None else e0)

    k = _trapezoid((t - start) / max(1e-6, end - start))
    az = a0 + (a1 - a0) * k
    el = e0 + (e1 - e0) * k
    d = math.exp(math.log(max(1e-3, d0)) + (math.log(max(1e-3, d1)) - math.log(max(1e-3, d0))) * k)
    eye = tgt + _spherical_dir(az, el) * d
    return tuple(eye), tuple(tgt)


def dolly_pose(t, p0, p1, start=0.0, end=1.0):
    """Deterministic smooth dolly interpolating two (eye, target) pairs or frame dicts."""
    k = _trapezoid((t - start) / max(1e-6, end - start))
    e0, t0 = (Vector(p0['eye']), Vector(p0['target'])) if isinstance(p0, dict) else (Vector(p0[0]), Vector(p0[1]))
    e1, t1 = (Vector(p1['eye']), Vector(p1['target'])) if isinstance(p1, dict) else (Vector(p1[0]), Vector(p1[1]))
    return tuple(e0.lerp(e1, k)), tuple(t0.lerp(t1, k))


def dolly_zoom_pose(t, cam, target, subject_h, mm_from=28.0, mm_to=85.0, start=0.0, end=1.0,
                    azimuth=0.0, elevation=6.0, shot_ratio=0.72):
    """Exact Vertigo dolly-zoom: changes focal length & distance together so apparent subject height stays fixed."""
    k = _trapezoid((t - start) / max(1e-6, end - start))
    mm = math.exp(math.log(mm_from) + (math.log(mm_to) - math.log(mm_from)) * k)
    set_lens(cam, mm=mm)
    scene = bpy.context.scene
    aspect = scene.render.resolution_x / max(1.0, float(scene.render.resolution_y))
    h_eff = cam.data.sensor_width / aspect if aspect >= 1.0 else cam.data.sensor_width
    vfov = 2.0 * math.atan(h_eff / (2.0 * mm))
    dist = (subject_h / shot_ratio) / (2.0 * math.tan(vfov * 0.5))
    tgt = Vector(target)
    eye = tgt + _spherical_dir(azimuth, elevation) * dist
    look_at(cam, tuple(eye), tuple(tgt))
    return tuple(eye), tuple(tgt), mm


def _hash1(n):
    x = ((n ^ 0x9E3779B9) * 0x85EBCA6B) & 0xFFFFFFFF
    x = ((x ^ (x >> 13)) * 0xC2B2AE35) & 0xFFFFFFFF
    return ((x ^ (x >> 16)) & 0xFFFFFFFF) / 4294967295.0


def _snoise(x, seed):
    i = math.floor(x)
    f = x - i
    u = f * f * (3.0 - 2.0 * f)
    a = _hash1(i + seed * 374761393) * 2.0 - 1.0
    b = _hash1(i + 1 + seed * 374761393) * 2.0 - 1.0
    return a + (b - a) * u


def handheld_offset(t, amount=0.015, rot_deg=0.35, speed=1.6, seed=0):
    """Deterministic subtle handheld offset ((dx, dy, dz), roll_rad) matching camera3d.handheld()."""
    u = t * speed
    def fbm(v, s):
        return _snoise(v, s) * 0.65 + _snoise(v * 2.13 + 17.3, s + 101) * 0.25 + _snoise(v * 4.37 + 41.9, s + 211) * 0.10
    pos = (
        fbm(u, seed + 1) * amount,
        fbm(u * 0.83 + 13.7, seed + 3) * amount * 0.5,
        fbm(u * 1.17 + 7.1, seed + 2) * amount,
    )
    roll = math.radians(fbm(u * 0.91 + 23.4, seed + 4) * rot_deg)
    return pos, roll


def look_at(cam, eye, target, roll=0.0):
    _aim(cam, eye, target, roll)


def _use_gpu(scene):
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for backend in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
        except Exception:
            continue
        found = [d for d in prefs.devices if d.type == backend]
        if found:
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = 'GPU'
            return backend
    scene.cycles.device = 'CPU'
    return 'CPU'


def setup(width, samples, fps, world=0.002, view='AgX', look=None, height=None):
    """Cycles on the GPU when there is one, a 16:9 frame `width` wide (or custom `height`), a transparent film,
    a near-black world, motion blur over half a frame, and `AgX` or `Khronos PBR Neutral` view transform."""
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('world')
    nt = _ensure_nodes(scene.world)
    background = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    background.inputs['Color'].default_value = (world, world, world, 1)

    scene.render.engine = 'CYCLES'
    print('Cycles device:', _use_gpu(scene), flush=True)
    c = scene.cycles
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.04
    c.use_denoising = True
    c.max_bounces = 4

    r = scene.render
    r.resolution_x = width
    r.resolution_y = height if height is not None else width * 9 // 16
    r.resolution_percentage = 100
    r.fps = fps
    r.film_transparent = True
    r.use_motion_blur = True
    r.motion_blur_shutter = 0.5
    r.use_persistent_data = True
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'

    for vt in (view, 'AgX', 'Standard'):
        try:
            scene.view_settings.view_transform = vt
            break
        except TypeError:
            pass

    if look is not None:
        try:
            scene.view_settings.look = look
        except TypeError:
            pass
    elif scene.view_settings.view_transform == 'AgX':
        for candidate in ('AgX - Medium High Contrast', 'Medium High Contrast'):
            try:
                scene.view_settings.look = candidate
                break
            except TypeError:
                pass
    else:
        try:
            scene.view_settings.look = 'None'
        except TypeError:
            pass
    return scene


def flat_mode(black_materials=()):
    """The silhouette look: every mesh flat white, except meshes whose first material is named in black_materials,
    which go flat black. Text objects are hidden. No shading, no denoising, no tone mapping."""
    def emission(name, level):
        m = bpy.data.materials.new(name)
        nt = _ensure_nodes(m)
        nodes = nt.nodes
        nodes.clear()
        glow = nodes.new('ShaderNodeEmission')
        glow.inputs['Color'].default_value = (level, level, level, 1)
        nt.links.new(glow.outputs[0], nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
        return m

    white, black = emission('flat white', 1.0), emission('flat black', 0.0)
    for obj in bpy.data.objects:
        if obj.type == 'FONT':
            obj.hide_render = True
        elif obj.type == 'MESH' and obj.data.materials:
            base = obj.data.materials[0].name.split('.')[0]
            obj.data.materials[0] = black if base in black_materials else white
    scene = bpy.context.scene
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.filter_width = 1.5
    scene.render.dither_intensity = 0


def keyframe(objects, frame):
    """Key location, rotation and scale. A quaternion that flipped sign since the last key is flipped back, so the
    rotation between keys takes the short way round."""
    for obj in objects:
        q = obj.rotation_quaternion.copy()
        last = obj.get('_last_q')
        if last is not None and Quaternion(last).dot(q) < 0:
            obj.rotation_quaternion = Quaternion((-q.w, -q.x, -q.y, -q.z))
        obj['_last_q'] = list(obj.rotation_quaternion)
        for path in ('location', 'rotation_quaternion', 'scale'):
            obj.keyframe_insert(path, frame=frame)


def render(setf, animated, end, fps, out, times=()):
    """Call setf(t) for every frame of `end` seconds, key the animated objects, then render the frames.

    setf poses the scene for time t. animated lists every object setf moves, the camera included.
    """
    scene = bpy.context.scene
    count = max(1, round(end * fps))
    prefs = bpy.context.preferences.edit
    old = prefs.keyframe_new_interpolation_type
    prefs.keyframe_new_interpolation_type = 'LINEAR'   # keys on every frame; straight lines between them
    for f in range(1, count + 2):                       # one extra key so the last frame has motion blur
        setf((f - 1) / fps)
        keyframe(animated, f)
    prefs.keyframe_new_interpolation_type = old
    scene.frame_start, scene.frame_end = 1, count

    wanted = sorted({min(count, max(1, round(t * fps) + 1)) for t in times}) if times else range(1, count + 1)
    os.makedirs(out, exist_ok=True)
    for f in wanted:
        path = os.path.join(out, f'{f:04d}.png')
        if os.path.isfile(path) and os.path.getsize(path):
            continue
        scene.frame_set(f)
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print('FRAME', f, flush=True)
