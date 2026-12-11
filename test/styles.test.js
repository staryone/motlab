import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { composeStyles, findStyleById, loadAllStyles, loadFamilyStyles, loadIndex, pickForBrief, searchStyles } from '../skills/motlab-styles/scripts/styles.mjs';

const bin = fileURLToPath(new URL('../bin/motlab.js', import.meta.url));
const skillRoot = fileURLToPath(new URL('../skills/motlab-styles/', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [bin, 'styles', ...args], { encoding: 'utf8' });

const ALLOWED_LICENSES = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'CC0-1.0', 'Unlicense', 'Zlib']);
const ALLOWED_SLOTS = new Set(['full', 'surface', 'structure', 'motion', 'type', 'fx', 'finish']);

test('motlab-styles catalog has 3000+ unique permissive styles with valid guides and templates', () => {
  const idx = loadIndex();
  assert.equal(idx.families.length, 13);
  assert.ok(idx.totalStyles >= 3000, `expected >= 3000 styles, got ${idx.totalStyles}`);

  const ids = new Set();
  let sum = 0;
  for (const fam of idx.families) {
    const items = loadFamilyStyles(fam.id);
    assert.equal(items.length, fam.count, `${fam.id} count mismatch`);
    assert.ok(existsSync(join(skillRoot, fam.guide)), `missing guide ${fam.guide}`);
    assert.ok(existsSync(join(skillRoot, fam.template)), `missing template ${fam.template}`);
    sum += items.length;
    for (const s of items) {
      assert.ok(!ids.has(s.id), `duplicate style id: ${s.id}`);
      ids.add(s.id);
      assert.ok(ALLOWED_SLOTS.has(s.slot), `bad slot ${s.slot} on ${s.id}`);
      assert.ok(ALLOWED_LICENSES.has(s.source.license), `non-permissive licence ${s.source.license} on ${s.id}`);
      assert.ok(existsSync(join(skillRoot, s.guide)), `missing style guide ${s.guide} for ${s.id}`);
      assert.ok(existsSync(join(skillRoot, s.template)), `missing style template ${s.template} for ${s.id}`);
    }
  }
  assert.equal(sum, idx.totalStyles);
  assert.equal(loadAllStyles().length, idx.totalStyles);
  // Original 3 flagship styles stay intact under their exact ids
  for (const core of ['ad-morph', 'pixel-art', 'kinetic-reel']) assert.ok(findStyleById(core), `missing ${core}`);
});

test('searchStyles matches English and Indonesian queries cleanly', () => {
  const en = searchStyles('risograph print paper', { limit: 5 });
  assert.ok(en.some(s => s.id === 'risograph-spot-overprint'), en.map(s => s.id).join(', '));

  const flat = searchStyles('crosswarp', { family: '03', limit: 5 });
  assert.ok(flat.some(s => s.id === 'glt-cross-warp'), flat.map(s => s.id).join(', '));

  const id = searchStyles('iklan vertikal kertas sketsa', { limit: 8 });
  assert.ok(id.length > 0, 'Indonesian query returned matches');
  assert.ok(id.some(s => /paper|riso|sketch|reel|ad-morph/.test(s.id)), id.map(s => s.id).join(', '));

  const id3d = searchStyles('kamera low angle pencahayaan dramatis brushed metal', { family: '13', limit: 10 });
  assert.ok(id3d.some(s => s.id.startsWith('cam3d-') || s.id.startsWith('light3d-') || s.id.startsWith('pbr-')), id3d.map(s => s.id).join(', '));

  const blenderStyles = searchStyles('cycles product studio', { engine: 'blender', limit: 10 });
  assert.ok(blenderStyles.length > 0 && blenderStyles.every(s => s.engine === 'blender'), blenderStyles.map(s => s.id).join(', '));
});

test('composeStyles combines slots and resolves pixel-art vs blur conflicts', () => {
  const res = composeStyles(['pixel-art', 'kinetic-reel', 'crt-electron-beam-phosphor', 'pixi-advanced-bloom']);
  assert.equal(res.stack.full, 'pixel-art');
  assert.deepEqual(res.stack.finish, ['crt-electron-beam-phosphor', 'pixi-advanced-bloom']);
  assert.equal(res.resolvedParams.motionBlur, false);
  assert.equal(res.resolvedParams.imageSmoothing, false);
  assert.equal(res.resolvedParams.gridDivisor, 6);
  assert.ok(res.resolutions.some(r => /Hard pixel\/ASCII surface wins/i.test(r)), res.resolutions.join('; '));

  const morphClash = composeStyles(['ad-morph', 'glt-crosswarp']);
  assert.ok(morphClash.resolutions.some(r => /No-cut morph/i.test(r)), morphClash.resolutions.join('; '));

  const rigMix = composeStyles(['pbr-brushed-metal-anisotropic', 'cam3d-low-angle-hero-push', 'light3d-reflective-strip-luxury']);
  assert.equal(rigMix.stack.surface, 'pbr-brushed-metal-anisotropic');
  assert.equal(rigMix.stack.motion, 'cam3d-low-angle-hero-push');
  assert.deepEqual(rigMix.stack.finish, ['light3d-reflective-strip-luxury']);
  assert.equal(rigMix.resolutions.length, 0);

  const rigClash = composeStyles(['light3d-deakins-single-key', 'light3d-overcast-catalog-soft']);
  assert.ok(rigClash.resolutions.some(r => /Competing 3D lighting rigs/i.test(r)), rigClash.resolutions.join('; '));
  assert.deepEqual(rigClash.stack.finish, ['light3d-deakins-single-key']);
});

test('pickForBrief auto-picks and combines a coherent stack with orientation detection', () => {
  const reel = pickForBrief('cyberpunk coding tutorial reel with glitch CRT and code diff');
  assert.equal(reel.orientation, '9:16');
  assert.equal(reel.canvas, '1080x1920');
  const ids = reel.recommended.styles.map(s => s.id);
  assert.ok(ids.includes('kinetic-reel'), ids.join(', '));
  assert.ok(ids.includes('shiki-code-magic-move'), ids.join(', '));
  assert.ok(reel.alternatives.length > 0);

  const math = pickForBrief('video edukasi matematika ala 3blue1brown');
  assert.equal(math.orientation, '16:9');
  assert.ok(math.recommended.styles.some(s => s.id === 'manim-3b1b-explainer'));

  const cinema3d = pickForBrief('iklan produk 3d brushed metal low angle pencahayaan dramatis');
  const cIds = cinema3d.recommended.styles.map(s => s.id);
  assert.ok(cIds.includes('pbr-brushed-metal-anisotropic'), cIds.join(', '));
  assert.ok(cIds.includes('cam3d-low-angle-hero-push'), cIds.join(', '));
  assert.equal(cinema3d.recommended.resolvedParams.angle, 'low-hero');

  const cinema25d = pickForBrief('animasi 2.5d parallax kartu lighting dramatis');
  const ids25 = cinema25d.recommended.styles.map(s => s.id);
  assert.ok(ids25.some(id => id.startsWith('cam25d-') || id.startsWith('light2d-') || id.startsWith('tex2d-')), ids25.join(', '));
});

test('motlab styles CLI shortcut works for families, search, show, compose, pick and stats', () => {
  for (const args of [
    ['--help'],
    ['families', '--json'],
    ['stats', '--json'],
    ['browse', '05', '--limit', '5', '--json'],
    ['search', 'pixel', '--limit', '5', '--json'],
    ['show', 'ad-morph', '--json'],
    ['compose', 'risograph-spot-overprint', 'kinetic-reel', '--json'],
    ['pick', 'minimal product launch ad', '--json'],
  ]) {
    const r = run(...args);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    if (args.includes('--json')) assert.doesNotThrow(() => JSON.parse(r.stdout), args.join(' '));
  }
  assert.equal(run('nope').status, 1);
});
