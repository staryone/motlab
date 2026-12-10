// End-to-end Blender Cycles lookdev & PBR ORM bake test for skills/motlab/scripts/blender/kit.py
// and skills/motlab-assets/scripts/blender/asset3d.py. Skips gracefully where Blender is not installed (CI).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const kitDir = fileURLToPath(new URL('../skills/motlab/scripts/blender', import.meta.url));
const assetDir = fileURLToPath(new URL('../skills/motlab-assets/scripts/blender', import.meta.url));
const found = (spawnSync(process.platform === 'win32' ? 'where' : 'which', ['blender'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0] || '').trim();
const windows = 'C:\\Program Files\\Blender Foundation';
const installed = process.platform === 'win32' && existsSync(windows)
  ? spawnSync('cmd', ['/c', 'dir', '/b', '/s', `${windows}\\blender.exe`], { encoding: 'utf8' }).stdout.split(/\r?\n/).find(Boolean) : '';
const blender = process.env.BLENDER || found || installed;

const dir = mkdtempSync(join(tmpdir(), 'motlab-blender-lookdev-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function pixelRange(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=32:18:flags=area,format=gray', '-frames:v', '1', '-f', 'rawvideo', '-']);
  assert.equal(r.status, 0, String(r.stderr));
  return [Math.min(...r.stdout), Math.max(...r.stdout)];
}

test('Blender kit.py lookdev rigs, lens framing, pbr_mat and asset3d.py metallic+ORM bake work end to end', {
  skip: !blender && 'Blender is not installed',
  timeout: 300000,
}, () => {
  const scriptPath = join(dir, 'run_lookdev.py');
  writeFileSync(scriptPath, `
import json, math, os, sys
sys.path[:0] = [sys.argv[sys.argv.index('--') + 1], sys.argv[sys.argv.index('--') + 2]]
out = sys.argv[sys.argv.index('--') + 3]
import bpy, numpy as np, kit, asset3d as A

# 1. Verify kit.py lookdev: Khronos PBR Neutral, pbr_mat, light_rig, light linking, frame_bounds, set_lens, dolly_zoom, handheld
kit.fresh()
sc = kit.setup(320, 4, 24, world=0.02, view='Khronos PBR Neutral')
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, location=(0, 0, 0.5))
hero = bpy.context.active_object
hero.name = 'hero_metal'
bpy.ops.object.shade_smooth()
mat_metal = kit.pbr_mat('hero_brushed', 'brushed-metal', base='#cfd5df', edge_wear=0.3)
hero.data.materials.append(mat_metal)

bpy.ops.mesh.primitive_cube_add(size=0.45, location=(0.85, 0.2, 0.225))
prop = bpy.context.active_object
prop.name = 'prop_paint'
prop.data.materials.append(kit.pbr_mat('prop_coat', 'painted-metal', base='#3b5bfd'))

bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0))
floor = bpy.context.active_object
floor.name = 'floor'
floor.data.materials.append(kit.pbr_mat('floor_mat', 'matte-plastic', base='#222630', rough_var=0.08))

lights = kit.light_rig('deakins-single-key', target=(0.3, 0, 0.4), radius=1.2)
kit.link_light(lights['rim'], receivers=[hero, prop])
cam = kit.camera()
frame = kit.frame_bounds(cam, [hero, prop], shot='FS', angle='low-hero', mm=50, min_eye_z=0.12)
kit.set_lens(cam, mm=50, fstop=4.0, focus_target=hero)
sc.render.film_transparent = False
sc.render.filepath = os.path.join(out, 'render_deakins.png')
bpy.ops.render.render(write_still=True)

# Verify orbit_pose, dolly_zoom_pose, handheld_offset, sky_world, volumetric_haze
e_orb, t_orb = kit.orbit_pose(0.5, frame, az_from=20, az_to=50, start=0, end=1)
e_dz, t_dz, mm_dz = kit.dolly_zoom_pose(0.5, cam, frame['center'], 1.0, mm_from=28, mm_to=85, start=0, end=1)
hh_pos, hh_roll = kit.handheld_offset(1.25, seed=7)
kit.sky_world(elevation_deg=15, rotation_deg=30, strength=0.4)
kit.volumetric_haze(density=0.01, anisotropy=0.6)

# 2. Verify asset3d.py procedural metallic bake + pack_orm=True + GLB export + turntable with rig
tex_dir = os.path.join(out, 'textures')
baked = A.bake(hero, tex_dir, size=256, maps=('basecolor', 'roughness', 'normal'), samples=4, pack_orm=True)
assert 'orm' in baked and os.path.isfile(baked['orm']), 'ORM map missing'
assert 'metallic' in baked and os.path.isfile(baked['metallic']), 'Metallic map missing'

orm_img = bpy.data.images.load(baked['orm'], check_existing=False)
orm_px = np.array(orm_img.pixels[:], dtype=np.float32).reshape(256, 256, 4)
orm_means = [float(orm_px[:, :, c].mean()) for c in range(3)]
bpy.data.images.remove(orm_img)

exported = A.export([hero], out, 'hero_metal', formats=('glb',))
glb_path = exported[0]
views = A.turntable([hero], os.path.join(out, 'turntable'), views=2, width=256, samples=4, lens=85, rig='studio-3pt', view='Khronos PBR Neutral')

summary = {
    'view_transform': sc.view_settings.view_transform,
    'lights': sorted(lights.keys()),
    'frame_mm': frame['mm'],
    'frame_distance': frame['distance'],
    'dolly_zoom_mm': mm_dz,
    'hh_pos': list(hh_pos),
    'orm_means': orm_means,
    'glb_bytes': os.path.getsize(glb_path),
    'views': views,
}
with open(os.path.join(out, 'summary.json'), 'w') as fh:
    json.dump(summary, fh)
`);

  const run = spawnSync(blender, ['-b', '--factory-startup', '-P', scriptPath, '--', kitDir, assetDir, dir], { encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.stdout.slice(-2000)}\n${run.stderr.slice(-2000)}`);

  const summary = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
  assert.deepEqual(summary.lights, ['key', 'rim']);
  assert.equal(summary.frame_mm, 50);
  assert.ok(summary.frame_distance > 1.0);
  assert.ok(summary.dolly_zoom_mm > 40 && summary.dolly_zoom_mm < 60, `unexpected mid dollyZoom mm: ${summary.dolly_zoom_mm}`);
  // ORM channels: R=AO (>0.3), G=Roughness (~0.25..0.55), B=Metallic (brushed-metal = ~1.0, >0.7!)
  assert.ok(summary.orm_means[0] > 0.3, `AO channel too dark: ${summary.orm_means}`);
  assert.ok(summary.orm_means[1] > 0.1 && summary.orm_means[1] < 0.8, `Roughness channel unexpected: ${summary.orm_means}`);
  assert.ok(summary.orm_means[2] > 0.7, `Metallic channel for brushed-metal should be high: ${summary.orm_means}`);
  assert.ok(summary.glb_bytes > 5000, `GLB unexpectedly tiny: ${summary.glb_bytes}`);

  const [lo, hi] = pixelRange(join(dir, 'render_deakins.png'));
  assert.ok(hi - lo > 25, `Deakins render came out flat (${lo}..${hi})`);
  const [tlo, thi] = pixelRange(summary.views[0]);
  assert.ok(thi - tlo > 25, `Turntable studio-3pt view came out flat (${tlo}..${thi})`);

  // Verify GLB round-trips cleanly via asset3d.py check
  const chk = spawnSync(blender, ['-b', '--factory-startup', '-P', join(assetDir, 'asset3d.py'), '--', 'check', join(dir, 'hero_metal.glb')], { encoding: 'utf8' });
  assert.equal(chk.status, 0, chk.stderr);
  assert.match(chk.stdout, /CHECK hero_metal\.glb: 1 meshes, \d+ vertices, 1 materials, [2-9]\d* images/);
});
