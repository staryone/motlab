// Pure-Node unit tests for 3D cinematography (camera3d.js) and PBR/lighting lookdev (lookdev3d.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ANGLE_PRESETS,
  SHOT_SIZES,
  addHandheld,
  applyPose,
  check30DegRule,
  checkPanSpeed,
  crane,
  depthOfField,
  dolly,
  dollyZoom,
  frameBox,
  handheld,
  lensToHFov,
  lensToVFov,
  orbit,
  panSpeedLimit,
  setLens,
  sideOfAxis,
  trapezoid,
  truck,
} from '../skills/motlab/scripts/camera3d.js';
import {
  LIGHTING_PRESETS,
  PBR_PRESETS,
  auditScene3D,
  clampClearcoatRoughness,
  compensateSheenBase,
  generateHeightField,
  kelvinToHex,
  kelvinToRGB,
  rescalePunctualLight,
} from '../skills/motlab/scripts/lookdev3d.js';

const approx = (actual, expected, tol = 0.05, msg = '') =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: expected ${expected} ± ${tol}, got ${actual}`);

test('camera3d optics: lensToVFov, lensToHFov and depthOfField match full-frame optical physics', () => {
  // 50 mm on 36x24 mm full-frame at 16:9 (extraction 36 x 20.25 mm)
  approx(lensToHFov(50, 16 / 9, 'ff'), 39.60, 0.05, '50mm FF hFOV');
  approx(lensToVFov(50, 16 / 9, 'ff'), 22.89, 0.05, '50mm FF 16:9 vFOV');
  // 50 mm on 3:2 native full-frame (extraction 36 x 24 mm)
  approx(lensToVFov(50, 3 / 2, 'ff'), 26.99, 0.05, '50mm FF 3:2 vFOV');
  // 85 mm on 16:9 full-frame
  approx(lensToHFov(85, 16 / 9, 'ff'), 23.91, 0.05, '85mm FF hFOV');
  approx(lensToVFov(85, 16 / 9, 'ff'), 13.59, 0.05, '85mm FF 16:9 vFOV');
  // 35 mm on 16:9 full-frame
  approx(lensToHFov(35, 16 / 9, 'ff'), 54.43, 0.05, '35mm FF hFOV');

  // Thin-lens DoF: 50mm f/2.8 at 3.0 m on FF (CoC 0.029 mm)
  const dof = depthOfField(50, 2.8, 3.0, 'ff');
  approx(dof.hyperfocalM, 30.84, 0.05, 'hyperfocal');
  approx(dof.nearM, 2.74, 0.02, 'near focus');
  approx(dof.farM, 3.32, 0.02, 'far focus');
  assert.ok(dof.farM > 3.0 && dof.nearM < 3.0);

  // setLens updates camera fov + aspect and calls updateProjectionMatrix
  let updated = false;
  const mockCam = { fov: 50, aspect: 1, updateProjectionMatrix() { updated = true; } };
  const vfov = setLens(mockCam, 85, 16 / 9);
  approx(mockCam.fov, vfov, 1e-6);
  assert.equal(updated, true);
});

test('camera3d framing: shot sizes order monotonically and angle presets produce expected geometry', () => {
  const box = { min: [-0.5, 0, -0.3], max: [0.5, 1.6, 0.3] };
  const order = ['EWS', 'WS', 'FS', 'MS', 'MCU', 'CU', 'ECU'];
  const dists = order.map(shot => frameBox(box, { shot, mm: 85, angle: 'three-quarter' }).distance);
  for (let i = 1; i < dists.length; i++) {
    assert.ok(dists[i] < dists[i - 1], `${order[i]} (${dists[i]}) should be closer than ${order[i - 1]} (${dists[i - 1]})`);
  }

  const low = frameBox(box, { shot: 'FS', mm: 50, angle: 'low-hero' });
  const lowClamped = frameBox(box, { shot: 'FS', mm: 85, angle: 'low-hero', minEyeY: 0.12 });
  const high = frameBox(box, { shot: 'FS', mm: 50, angle: 'high-angle' });
  const over = frameBox(box, { shot: 'WS', mm: 50, angle: 'overhead' });
  assert.ok(low.eye[1] < low.target[1], 'low-hero camera sits below target');
  assert.ok(lowClamped.eye[1] >= 0.12 - 1e-6 && lowClamped.eye[1] < lowClamped.target[1], 'minEyeY keeps low-hero above floor');
  assert.ok(high.eye[1] > high.target[1], 'high-angle camera sits above target');
  assert.ok(over.eye[1] > high.eye[1], 'overhead sits higher than high-angle');
  assert.ok(Math.abs(ANGLE_PRESETS.dutch.roll) >= 8, 'dutch angle applies intentional roll');
  assert.equal(Object.keys(SHOT_SIZES).length, 7);
});

test('camera3d moves: trapezoid easing, dollyZoom invariant, pan speed limit, continuity and determinism', () => {
  // Trapezoid symmetry & exact endpoints
  assert.equal(trapezoid(0), 0);
  assert.equal(trapezoid(1), 1);
  approx(trapezoid(0.5), 0.5, 1e-6, 'trapezoid midpoint');

  // Dolly-zoom preserves apparent subject height across 28mm -> 85mm
  const subjectH = 1.6;
  const pStart = dollyZoom(0, [0, 0.8, 0], subjectH, { mmFrom: 28, mmTo: 85, from: 0, to: 4, shot: 'FS' });
  const pMid = dollyZoom(2, [0, 0.8, 0], subjectH, { mmFrom: 28, mmTo: 85, from: 0, to: 4, shot: 'FS' });
  const pEnd = dollyZoom(4, [0, 0.8, 0], subjectH, { mmFrom: 28, mmTo: 85, from: 0, to: 4, shot: 'FS' });
  const frameH = p => 2 * p.distance * Math.tan((p.vfov * Math.PI) / 360);
  approx(frameH(pStart), frameH(pMid), 1e-4, 'dolly-zoom mid frame height');
  approx(frameH(pStart), frameH(pEnd), 1e-4, 'dolly-zoom end frame height');
  assert.ok(pEnd.distance > pStart.distance * 2.5, '85mm sits much farther back than 28mm');

  // RED 7-second pan speed check catches fast pans and passes gentle orbits
  const box = { min: [-0.5, 0, -0.5], max: [0.5, 1.6, 0.5] };
  const base = frameBox(box, { shot: 'FS', mm: 85, angle: 'three-quarter' });
  approx(panSpeedLimit(85, 16 / 9), 23.91 / 7, 0.05, '85mm pan ceiling');

  const slowAudit = checkPanSpeed(t => orbit(t, base, { azFrom: 25, azTo: 15, from: 0, to: 6 }), { from: 0, to: 6, fps: 30, mm: 85 });
  assert.equal(slowAudit.ok, true, `slow orbit should pass (${slowAudit.maxDegPerSec.toFixed(2)} vs ${slowAudit.limitDegPerSec.toFixed(2)})`);

  const fastAudit = checkPanSpeed(t => orbit(t, base, { azFrom: -60, azTo: 60, from: 0, to: 2 }), { from: 0, to: 2, fps: 30, mm: 85 });
  assert.equal(fastAudit.ok, false, 'rapid 120 deg / 2s orbit on 85mm should flag pan ceiling');

  // Continuity: 30-degree rule & 180-degree line of action
  const shotA = frameBox(box, { shot: 'FS', mm: 50, azimuth: 20, elevation: 10 });
  const shotTooClose = frameBox(box, { shot: 'FS', mm: 50, azimuth: 30, elevation: 10 });
  const shotValidAngle = frameBox(box, { shot: 'FS', mm: 50, azimuth: 65, elevation: 10 });
  const shotValidJump = frameBox(box, { shot: 'CU', mm: 85, azimuth: 25, elevation: 10 });
  assert.equal(check30DegRule(shotA, shotTooClose).ok, false);
  assert.equal(check30DegRule(shotA, shotValidAngle).ok, true);
  assert.equal(check30DegRule(shotA, shotValidJump).ok, true);

  assert.equal(sideOfAxis([0, 1, 3], [-1, 0, 0], [1, 0, 0]), 1);
  assert.equal(sideOfAxis([0.5, 1, 4], [-1, 0, 0], [1, 0, 0]), 1);
  assert.equal(sideOfAxis([0, 1, -3], [-1, 0, 0], [1, 0, 0]), -1);

  // Deterministic handheld & dolly/crane/truck/applyPose
  const h1 = handheld(2.35, { seed: 42 });
  const h2 = handheld(0.5, { seed: 42 });
  const h1Again = handheld(2.35, { seed: 42 });
  assert.deepEqual(h1, h1Again);
  assert.notDeepEqual(h1, h2);

  const pDolly = dolly(0.5, shotA, shotValidAngle, { from: 0, to: 1 });
  const pCrane = crane(1, base, { dyFrom: 0, dyTo: 1.5, from: 0, to: 1 });
  const pTruck = truck(1, base, { dxFrom: 0, dxTo: 1.0, from: 0, to: 1 });
  assert.ok(pCrane.eye[1] > base.eye[1] + 1.4);
  assert.notDeepEqual(pTruck.eye, base.eye);
  const pWithHh = addHandheld(pDolly, h1);
  let zRot = 0;
  const mockCam = {
    fov: 30, aspect: 16 / 9,
    position: { set() {} }, up: { set() {} },
    lookAt() {}, updateProjectionMatrix() {},
    rotateZ(r) { zRot = r; },
  };
  applyPose(mockCam, { ...pWithHh, roll: -12 });
  assert.ok(Math.abs(zRot - (-12 * Math.PI) / 180) < 1e-6);
});

test('lookdev3d: Kelvin colour, PBR safeguards, presets, height fields and scene audit', () => {
  // Kelvin colour temperature ordering
  const candle = kelvinToRGB(1900);
  const daylight = kelvinToRGB(5600);
  const moonlight = kelvinToRGB(8500);
  assert.ok(candle[0] > candle[1] && candle[1] > candle[2], `1900K warm: ${candle}`);
  assert.ok(Math.abs(daylight[0] - daylight[2]) < 0.15, `5600K near-neutral: ${daylight}`);
  assert.ok(moonlight[2] > moonlight[0], `8500K cool blue: ${moonlight}`);
  assert.match(kelvinToHex(3200), /^#[0-9a-f]{6}$/);

  // Sheen base compensation & clearcoatRoughness clamp & punctual light inverse-square rescale
  const comp = compensateSheenBase([0.5, 0.2, 0.1], 1.0, [1, 1, 1]);
  approx(comp[0], 0.5 / (1 - 0.157), 1e-4, 'sheen base compensation');
  assert.equal(clampClearcoatRoughness(0.0), 0.0525);
  assert.equal(clampClearcoatRoughness(0.25), 0.25);
  const rescaled = rescalePunctualLight(10, 5, 2);
  assert.deepEqual(rescaled, { intensity: 40, distance: 10 });

  // Presets completeness & binary metalness rule
  assert.equal(Object.keys(LIGHTING_PRESETS).length, 7);
  assert.ok(Object.keys(PBR_PRESETS).length >= 20);
  for (const [name, p] of Object.entries(PBR_PRESETS)) {
    assert.ok(p.metalness === 0 || p.metalness === 1, `${name} must have binary metalness (got ${p.metalness})`);
    assert.ok(p.roughness >= 0.04 && p.roughness <= 0.98, `${name} roughness out of physical range`);
    if (p.sheen > 0) assert.ok(p.sheenColor && p.sheenColor !== '#000000', `${name} sheen needs non-black sheenColor`);
  }

  // Deterministic tileable height field generators
  for (const kind of ['micro-roughness', 'brushed-metal', 'noise-bump', 'fabric-weave', 'wood-grain', 'concrete-mottle', 'wet-asphalt']) {
    const a = generateHeightField(kind, { size: 32, seed: 5 });
    const b = generateHeightField(kind, { size: 32, seed: 5 });
    assert.deepEqual(a, b, `${kind} height field must be deterministic`);
    const min = Math.min(...a), max = Math.max(...a);
    assert.ok(max - min > 0.1, `${kind} height field should have visible surface variation (${min}..${max})`);
  }

  // auditScene3D catches broken colour spaces, invalid sheen and mid-metalness, passes clean scene
  const badScene = {
    environment: null,
    traverse(fn) {
      fn({
        isMesh: true, name: 'hero', castShadow: false, receiveShadow: true,
        material: {
          map: { colorSpace: '' },
          normalMap: { colorSpace: 'srgb' },
          sheen: 0.8, sheenColor: { r: 0, g: 0, b: 0 },
          metalness: 0.5,
        },
      });
    },
  };
  const badAudit = auditScene3D(badScene, { shadowMap: { enabled: false }, toneMapping: 0 });
  assert.equal(badAudit.ok, false);
  assert.equal(badAudit.colorMapsNotSRGB, 1);
  assert.equal(badAudit.dataMapsTaggedSRGB, 1);
  assert.equal(badAudit.invalidSheen, 1);
  assert.equal(badAudit.midMetalnessWithoutMap, 1);

  const goodScene = {
    environment: {},
    traverse(fn) {
      fn({ isLight: true });
      fn({
        isMesh: true, name: 'hero', castShadow: true, receiveShadow: true,
        material: {
          map: { colorSpace: 'srgb' },
          normalMap: { colorSpace: '' },
          roughnessMap: { colorSpace: '' },
          sheen: 0.7, sheenColor: { r: 0.9, g: 0.9, b: 1 },
          metalness: 0.0,
        },
      });
    },
  };
  const goodAudit = auditScene3D(goodScene, { shadowMap: { enabled: true }, toneMapping: 4 });
  assert.equal(goodAudit.ok, true, goodAudit.issues.join('; '));
});
