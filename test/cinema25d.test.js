// Pure-Node unit tests for 2D/2.5D multiplane optics, gl3d bridge, lighting rigs and tactile grain (lookdev2d.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameBox, orbit, toGl3dView } from '../skills/motlab/scripts/camera3d.js';
import {
  LIGHTING_2D_PRESETS,
  cardTransform25d,
  clonerEchoLayout,
  createMultiplane,
  drawSpotlightSweep,
  generateGrainField,
  gl3dFog,
  gl3dLightingRig,
  lineWeight,
  multiplaneDollyZoom,
  multiplaneScale,
  planeBlurPx,
  planeHaze,
} from '../skills/motlab/scripts/lookdev2d.js';

const approx = (actual, expected, tol = 1e-4, msg = '') =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: expected ${expected} ± ${tol}, got ${actual}`);

test('lookdev2d optical multiplane: scale(z), exact 2D dolly-zoom lock, DoF blur, haze and lineWeight', () => {
  // Exact 2D Multiplane Dolly-Zoom keeps hero plane z=0 locked while receding z>0 shrinks dramatically
  const s0 = multiplaneDollyZoom(0, { zoomFrom: 1.0, zoomTo: 2.4, holdScale: 1.0, from: 0, to: 4 });
  const sMid = multiplaneDollyZoom(2, { zoomFrom: 1.0, zoomTo: 2.4, holdScale: 1.0, from: 0, to: 4 });
  const sEnd = multiplaneDollyZoom(4, { zoomFrom: 1.0, zoomTo: 2.4, holdScale: 1.0, from: 0, to: 4 });

  approx(multiplaneScale(s0, 0), 1.0, 1e-6, 'hero z=0 start');
  approx(multiplaneScale(sMid, 0), 1.0, 1e-6, 'hero z=0 mid');
  approx(multiplaneScale(sEnd, 0), 1.0, 1e-6, 'hero z=0 end');

  const bg0 = multiplaneScale(s0, 1.5);
  const bgEnd = multiplaneScale(sEnd, 1.5);
  assert.ok(bgEnd < bg0 * 0.65, `far background plane should shrink during dolly-in zoom-out (${bg0} -> ${bgEnd})`);

  // createMultiplane keyframe interpolation & screen projection
  const cam = createMultiplane({
    width: 1920, height: 1080,
    keys: [[0, { x: 960, y: 540, zoom: 1, lens: 1 }], [2, { x: 1200, y: 540, zoom: 2, lens: 1 }]],
  });
  const [sxHero] = cam.project([1200, 540], 2, 0);
  const [sxFar] = cam.project([1200, 540], 2, 2.0);
  approx(sxHero, 960, 1e-4, 'camera target projects to screen centre on hero plane');
  approx(sxFar, 960, 1e-4, 'target on optical axis stays centred across depth planes');
  assert.ok(cam.scaleAt(2, -0.25) > cam.scaleAt(2, 0), 'foreground z<0 scales larger than hero');
  assert.ok(cam.scaleAt(2, 0) > cam.scaleAt(2, 1.5), 'background z>0 scales smaller than hero');

  // Line-weight S^0.35 compensation: close-ups keep subtle stroke weight gain (between base and base/S)
  const w2 = lineWeight(4, 2);
  assert.ok(w2 < 4 && w2 > 2, `lineWeight(4, 2) = ${w2}`);

  // Thin-lens plane DoF blur is zero at focus plane and monotonic with distance
  assert.equal(planeBlurPx(0, 0), 0);
  assert.ok(planeBlurPx(1.5, 0) > planeBlurPx(0.4, 0));
  assert.ok(planeBlurPx(-0.4, 0) > 0, 'near foreground blurs');

  // Aerial perspective haze ramps from 0 to maxHaze
  assert.equal(planeHaze(0).haze, 0);
  assert.ok(planeHaze(2.0).haze > 0.25);
});

test('lookdev2d 2.5D card tilt, off-centre cloner echo, spotlight sweep and tactile grain', () => {
  const towardKey = cardTransform25d({ rotYDeg: 25, elevation: 18, keyAzDeg: 45 });
  const awayKey = cardTransform25d({ rotYDeg: -45, elevation: 18, keyAzDeg: 45 });
  assert.ok(towardKey.brightness > awayKey.brightness, 'turning card toward key light brightens it');
  assert.ok(towardKey.shadowBlur > 20);

  // Cloner depth echo fans out with alpha gradient then collapses cleanly with hero bounce
  const mid = clonerEchoLayout(7, 1.2, { from: 0, collapseAt: 2.2, collapseDur: 0.35 });
  assert.equal(mid.length, 8);
  assert.equal(mid[mid.length - 1].isHero, true, 'sorted back-to-front with hero last');
  assert.ok(mid[0].z < mid[3].z && mid[3].z < 0, 'receding clones step back along -Z');
  assert.ok(mid[0].alpha < mid[5].alpha, 'farther clones fade toward minAlpha');
  const postLand = clonerEchoLayout(7, 2.7, { from: 0, collapseAt: 2.2, collapseDur: 0.35 });
  assert.ok(postLand[postLand.length - 1].scale > 1.0, 'hero lands with subtle bounce > 1.0');

  // Spotlight sweep settles toward centre before iris-opening
  const sEarly = drawSpotlightSweep(null, 1920, 1080, 0.5, { from: 0, sweepEnd: 3.6, irisEnd: 4.4 });
  const sDone = drawSpotlightSweep(null, 1920, 1080, 4.4, { from: 0, sweepEnd: 3.6, irisEnd: 4.4 });
  assert.ok(sDone.rx > sEarly.rx * 2, 'iris expands after sweep settles');
  approx(sDone.cx, 960, 1, 'settled spotlight centres horizontally');

  // Deterministic tactile grain generators
  for (const kind of ['paper-grain', 'cardstock', 'brushed-metal', 'frosted-noise', 'halftone-dots', 'film-grain']) {
    const a = generateGrainField(kind, { size: 32, seed: 11 });
    const b = generateGrainField(kind, { size: 32, seed: 11 });
    assert.deepEqual(a, b, `${kind} grain must be deterministic`);
    assert.ok(Math.max(...a) - Math.min(...a) > 0.2, `${kind} grain has visible texture range`);
  }
});

test('camera3d.toGl3dView and gl3dLightingRig bridge all 7 lighting presets cleanly', () => {
  assert.equal(Object.keys(LIGHTING_2D_PRESETS).length, 7);
  for (const name of Object.keys(LIGHTING_2D_PRESETS)) {
    const rig = gl3dLightingRig(name);
    const len = Math.hypot(...rig.keyDir);
    approx(len, 1.0, 1e-5, `${name} keyDir unit normalized`);
    assert.equal(rig.keyColor.length, 3);
    assert.equal(rig.rimColor.length, 3);
    const fog = gl3dFog(name);
    assert.equal(fog.color.length, 3);
  }

  const box = { min: [-300, -400, -40], max: [300, 400, 40] };
  const base = frameBox(box, { shot: 'FS', mm: 50, angle: 'dutch', aspect: 16 / 9 });
  const pose = orbit(0.5, base, { azFrom: 20, azTo: -20, from: 0, to: 1 });
  const view = toGl3dView(pose, { aperture: 0.4, floorY: -420, lighting: gl3dLightingRig('deakins-single-key') });
  assert.equal(view.fov, pose.vfov);
  assert.equal(view.roll, pose.roll);
  assert.equal(view.floorY, -420);
  assert.ok(view.focus > 500);
  assert.ok(view.lighting.rimStrength > 0);
});
