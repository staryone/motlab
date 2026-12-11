// Deterministic 3D cinematography helpers for three.js scenes in motlab.
// Pure ESM, zero dependencies. Works both in browser scenes (with Three.js) and in Node tests.
// Every move is a pure function of time t so arbitrary frame seeking and reverse-order stills match byte for byte.

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

export const SENSORS = Object.freeze({
  ff: Object.freeze({ width: 36, height: 24, coc: 0.029 }),
  s35: Object.freeze({ width: 24.89, height: 18.66, coc: 0.020 }),
  's35-169': Object.freeze({ width: 24.89, height: 14.0, coc: 0.020 }),
  alexa65: Object.freeze({ width: 54.12, height: 25.58, coc: 0.043 }),
  imax: Object.freeze({ width: 70.41, height: 52.63, coc: 0.058 }),
});

// Target subjectHeight / frameHeightAtSubjectPlane ratios.
export const SHOT_SIZES = Object.freeze({
  EWS: 0.15,
  WS: 0.55,
  FS: 0.80,
  MS: 1.35,
  MCU: 2.10,
  CU: 3.20,
  ECU: 5.50,
});

// Named camera angles in degrees: azimuth 0 = front (+Z), + orbits right; elevation + looks down, - looks up.
export const ANGLE_PRESETS = Object.freeze({
  front: Object.freeze({ azimuth: 0, elevation: 0, roll: 0 }),
  'three-quarter': Object.freeze({ azimuth: 32, elevation: 14, roll: 0 }),
  'low-hero': Object.freeze({ azimuth: 24, elevation: -16, roll: 0 }),
  'worms-eye': Object.freeze({ azimuth: 12, elevation: -42, roll: 0 }),
  'high-angle': Object.freeze({ azimuth: 30, elevation: 34, roll: 0 }),
  overhead: Object.freeze({ azimuth: 0, elevation: 86, roll: 0 }),
  profile: Object.freeze({ azimuth: 90, elevation: 4, roll: 0 }),
  dutch: Object.freeze({ azimuth: 24, elevation: 4, roll: -12 }),
  ots: Object.freeze({ azimuth: 152, elevation: 5, roll: 0 }),
});

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const clamp01 = v => clamp(v, 0, 1);
export const lerp = (a, b, k) => a + (b - a) * k;
export const prog = (t, from, to) => (to === from ? (t >= to ? 1 : 0) : clamp01((t - from) / (to - from)));

// Smooth C1 trapezoid velocity profile: quadratic ease-in, steady cruise, quadratic ease-out.
export function trapezoid(k, ramp = 0.22) {
  const u = clamp01(k);
  const r = clamp(ramp, 0.001, 0.499);
  const v = 1 / (1 - r);
  if (u < r) return (0.5 * v * u * u) / r;
  if (u <= 1 - r) return 0.5 * v * r + v * (u - r);
  const tail = 1 - u;
  return 1 - (0.5 * v * tail * tail) / r;
}

export const linear = k => clamp01(k);
export const smoothStep = k => { const u = clamp01(k); return u * u * (3 - 2 * u); };
export const inOutCubic = k => { const u = clamp01(k); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
export const outCubic = k => 1 - Math.pow(1 - clamp01(k), 3);
export const outExpo = k => { const u = clamp01(k); return u >= 1 ? 1 : 1 - Math.pow(2, -10 * u); };
export const inOutSine = k => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(k));

const EASINGS = {
  linear,
  trapezoid,
  smoothStep,
  inOutCubic,
  outCubic,
  outExpo,
  inOutSine,
};

function resolveEase(ease) {
  if (typeof ease === 'function') return ease;
  return EASINGS[ease] || trapezoid;
}

function toVec3(v) {
  if (Array.isArray(v)) return [v[0] || 0, v[1] || 0, v[2] || 0];
  return [v?.x || 0, v?.y || 0, v?.z || 0];
}

function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function len3(a) { return Math.hypot(a[0], a[1], a[2]); }
function norm3(a) { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function lerp3(a, b, k) { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }

function dirFromSpherical(azDeg, elDeg) {
  const az = azDeg * DEG;
  const el = clamp(elDeg, -89.2, 89.2) * DEG;
  const ce = Math.cos(el);
  return [Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce];
}

// Active extraction area (mm) for target aspect ratio on a cinema or full-frame sensor.
export function extractionArea(sensor = 'ff', aspect = 16 / 9) {
  const s = typeof sensor === 'string' ? (SENSORS[sensor] || SENSORS.ff) : sensor;
  const nativeAspect = s.width / s.height;
  if (aspect >= nativeAspect) return { width: s.width, height: s.width / aspect, coc: s.coc };
  return { width: s.height * aspect, height: s.height, coc: s.coc };
}

// Vertical FOV (degrees) suitable directly for THREE.PerspectiveCamera.fov.
export function lensToVFov(mm, aspect = 16 / 9, sensor = 'ff') {
  const { height } = extractionArea(sensor, aspect);
  return 2 * Math.atan(height / (2 * mm)) * RAD;
}

// Horizontal FOV (degrees) for a given focal length and aspect ratio.
export function lensToHFov(mm, aspect = 16 / 9, sensor = 'ff') {
  const { width } = extractionArea(sensor, aspect);
  return 2 * Math.atan(width / (2 * mm)) * RAD;
}

// Thin-lens Depth of Field in metres (subjectM in metres, mm in millimetres).
export function depthOfField(mm, fstop, subjectM, sensor = 'ff') {
  const sObj = typeof sensor === 'string' ? (SENSORS[sensor] || SENSORS.ff) : sensor;
  const s = Math.max(0.01, subjectM) * 1000;
  const H = (mm * mm) / (fstop * sObj.coc) + mm;
  const nearMm = (s * (H - mm)) / (H + s - 2 * mm);
  const farMm = s >= H ? Infinity : (s * (H - mm)) / (H - s);
  const nearM = nearMm / 1000;
  const farM = farMm === Infinity ? Infinity : farMm / 1000;
  return {
    hyperfocalM: H / 1000,
    nearM,
    farM,
    totalM: farM === Infinity ? Infinity : farM - nearM,
  };
}

// Configure a Three.js PerspectiveCamera from a real focal length (mm) without relying on filmGauge=35 defaults.
export function setLens(cam, mm, aspect = cam?.aspect || 16 / 9, sensor = 'ff') {
  const vfov = lensToVFov(mm, aspect, sensor);
  if (cam) {
    cam.fov = vfov;
    if (aspect) cam.aspect = aspect;
    if (typeof cam.updateProjectionMatrix === 'function') cam.updateProjectionMatrix();
  }
  return vfov;
}

function resolveBounds(boxOrBounds) {
  if (boxOrBounds?.min && boxOrBounds?.max) {
    const mn = toVec3(boxOrBounds.min);
    const mx = toVec3(boxOrBounds.max);
    return {
      center: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2],
      size: [Math.max(1e-4, mx[0] - mn[0]), Math.max(1e-4, mx[1] - mn[1]), Math.max(1e-4, mx[2] - mn[2])],
    };
  }
  if (boxOrBounds?.center && boxOrBounds?.size) {
    return { center: toVec3(boxOrBounds.center), size: toVec3(boxOrBounds.size) };
  }
  throw new TypeError('frameBox expects { min, max } (such as THREE.Box3) or { center, size }');
}

// Frame a bounding box cleanly by shot size, focal length and named angle.
// screenOffset: [+x pushes subject right on screen, +y pushes subject up on screen] as fraction of frame size.
export function frameBox(boxOrBounds, opts = {}) {
  const { center, size } = resolveBounds(boxOrBounds);
  const preset = opts.angle ? (ANGLE_PRESETS[opts.angle] || ANGLE_PRESETS['three-quarter']) : null;
  const shot = opts.shot || 'FS';
  const ratio = opts.S ?? SHOT_SIZES[shot] ?? SHOT_SIZES.FS;
  const mm = opts.mm ?? 85;
  const aspect = opts.aspect ?? 16 / 9;
  const sensor = opts.sensor ?? 'ff';
  const azimuth = opts.azimuth ?? preset?.azimuth ?? 32;
  const elevation = clamp(opts.elevation ?? preset?.elevation ?? 14, -89.2, 89.2);
  const roll = opts.roll ?? preset?.roll ?? 0;
  const screenOffset = opts.screenOffset ?? [0, 0.04];
  const fitWidth = opts.fitWidth ?? (ratio <= 1.0);

  const vfov = lensToVFov(mm, aspect, sensor);
  const hfov = lensToHFov(mm, aspect, sensor);
  const tanV = Math.tan((vfov * DEG) / 2);
  const tanH = Math.tan((hfov * DEG) / 2);

  const dV = (size[1] / ratio) / (2 * tanV);
  const horizSpan = Math.hypot(size[0], size[2]);
  const dH = fitWidth ? (horizSpan / ratio) / (2 * tanH) : 0;
  const depthPad = Math.max(size[0], size[2]) * 0.3;
  const distance = Math.max(dV, dH) + depthPad;

  const dir = dirFromSpherical(azimuth, elevation);
  const worldUp = Math.abs(dir[1]) > 0.99 ? [0, 0, -1] : [0, 1, 0];
  const right = norm3(cross3(worldUp, dir));
  const camUp = norm3(cross3(dir, right));

  const frameH = 2 * distance * tanV;
  const frameW = frameH * aspect;
  // Moving the camera target opposite screenOffset places the subject at +screenOffset in the image.
  const shift = add3(scale3(right, -screenOffset[0] * frameW), scale3(camUp, -screenOffset[1] * frameH));
  const target = add3(center, shift);
  let eye = add3(target, scale3(dir, distance));
  let finalElev = elevation;
  if (opts.minEyeY != null && eye[1] < opts.minEyeY) {
    const dy = opts.minEyeY - target[1];
    const clampedSin = clamp(dy / Math.max(1e-4, distance), -0.99, 0.99);
    finalElev = Math.asin(clampedSin) * RAD;
    const clampedDir = dirFromSpherical(azimuth, finalElev);
    eye = add3(target, scale3(clampedDir, distance));
    eye[1] = Math.max(opts.minEyeY, eye[1]);
  }

  return {
    eye,
    target,
    up: [0, 1, 0],
    center,
    size,
    distance,
    mm,
    vfov,
    hfov,
    roll,
    azimuth,
    elevation: finalElev,
    aspect,
    sensor,
    shot,
  };
}

// Deterministic orbit around a base frame or target. Distance eases in log space for even visual speed.
export function orbit(t, baseFrame, opts = {}) {
  const from = opts.from ?? 0;
  const to = opts.to ?? 1;
  const ease = resolveEase(opts.ease ?? 'trapezoid');
  const k = ease(prog(t, from, to));

  const azFrom = opts.azFrom ?? baseFrame.azimuth ?? 0;
  const azTo = opts.azTo ?? azFrom;
  const elFrom = opts.elFrom ?? baseFrame.elevation ?? 12;
  const elTo = opts.elTo ?? elFrom;
  const dFrom = Math.max(1e-3, opts.distFrom ?? baseFrame.distance ?? len3(sub3(baseFrame.eye, baseFrame.target)));
  const dTo = Math.max(1e-3, opts.distTo ?? dFrom);
  const rollFrom = opts.rollFrom ?? baseFrame.roll ?? 0;
  const rollTo = opts.rollTo ?? rollFrom;
  const mmFrom = opts.mmFrom ?? baseFrame.mm ?? 85;
  const mmTo = opts.mmTo ?? mmFrom;

  const azimuth = lerp(azFrom, azTo, k);
  const elevation = clamp(lerp(elFrom, elTo, k), -89.2, 89.2);
  const distance = Math.exp(lerp(Math.log(dFrom), Math.log(dTo), k));
  const mm = Math.exp(lerp(Math.log(mmFrom), Math.log(mmTo), k));
  const roll = lerp(rollFrom, rollTo, k);
  const target = opts.target ? toVec3(opts.target) : toVec3(baseFrame.target);
  const aspect = opts.aspect ?? baseFrame.aspect ?? 16 / 9;
  const sensor = opts.sensor ?? baseFrame.sensor ?? 'ff';
  const dir = dirFromSpherical(azimuth, elevation);
  const eye = add3(target, scale3(dir, distance));

  return {
    eye,
    target,
    up: [0, 1, 0],
    distance,
    mm,
    vfov: lensToVFov(mm, aspect, sensor),
    hfov: lensToHFov(mm, aspect, sensor),
    roll,
    azimuth,
    elevation,
    aspect,
    sensor,
  };
}

// Smooth deterministic dolly between two poses (optionally keeping composed holds at start/end).
export function dolly(t, fromPose, toPose, opts = {}) {
  const from = (opts.from ?? 0) + (opts.holdIn ?? 0);
  const to = (opts.to ?? 1) - (opts.holdOut ?? 0);
  const ease = resolveEase(opts.ease ?? 'trapezoid');
  const k = ease(prog(t, from, Math.max(from + 1e-6, to)));

  const target = lerp3(toVec3(fromPose.target), toVec3(toPose.target), k);
  const eye = lerp3(toVec3(fromPose.eye), toVec3(toPose.eye), k);
  const mm0 = fromPose.mm ?? 85;
  const mm1 = toPose.mm ?? mm0;
  const mm = Math.exp(lerp(Math.log(mm0), Math.log(mm1), k));
  const roll = lerp(fromPose.roll ?? 0, toPose.roll ?? 0, k);
  const aspect = opts.aspect ?? fromPose.aspect ?? 16 / 9;
  const sensor = opts.sensor ?? fromPose.sensor ?? 'ff';

  return {
    eye,
    target,
    up: [0, 1, 0],
    distance: len3(sub3(eye, target)),
    mm,
    vfov: lensToVFov(mm, aspect, sensor),
    hfov: lensToHFov(mm, aspect, sensor),
    roll,
    aspect,
    sensor,
  };
}

// Vertical crane move relative to a base frame.
export function crane(t, baseFrame, opts = {}) {
  const ease = resolveEase(opts.ease ?? 'trapezoid');
  const k = ease(prog(t, opts.from ?? 0, opts.to ?? 1));
  const dy = lerp(opts.dyFrom ?? 0, opts.dyTo ?? 1, k);
  const aimAtTarget = opts.aimAtTarget ?? true;
  const eye = add3(toVec3(baseFrame.eye), [0, dy, 0]);
  const target = aimAtTarget ? toVec3(baseFrame.target) : add3(toVec3(baseFrame.target), [0, dy, 0]);
  return { ...baseFrame, eye, target, distance: len3(sub3(eye, target)) };
}

// Horizontal lateral truck move along the camera's right vector.
export function truck(t, baseFrame, opts = {}) {
  const ease = resolveEase(opts.ease ?? 'trapezoid');
  const k = ease(prog(t, opts.from ?? 0, opts.to ?? 1));
  const dx = lerp(opts.dxFrom ?? -0.5, opts.dxTo ?? 0.5, k);
  const aimAtTarget = opts.aimAtTarget ?? false;
  const baseEye = toVec3(baseFrame.eye);
  const baseTarget = toVec3(baseFrame.target);
  const forward = norm3(sub3(baseTarget, baseEye));
  const right = norm3(cross3(forward, [0, 1, 0]));
  const delta = scale3(right, dx);
  const eye = add3(baseEye, delta);
  const target = aimAtTarget ? baseTarget : add3(baseTarget, delta);
  return { ...baseFrame, eye, target, distance: len3(sub3(eye, target)) };
}

// Exact Vertigo / dolly-zoom: keeps apparent subject height constant while focal length & perspective warp.
// Supports both dollyZoom(t, target, subjectHeight, opts) and dollyZoom(t, cam, target, subjectHeight, opts).
export function dollyZoom(t, a, b, c, d) {
  let cam = null;
  let target;
  let subjectHeight;
  let opts;
  if (a && typeof a === 'object' && ('isCamera' in a || typeof a.lookAt === 'function')) {
    cam = a;
    target = toVec3(b);
    subjectHeight = c;
    opts = d || {};
  } else {
    target = toVec3(a);
    subjectHeight = b;
    opts = c || {};
  }

  const mmFrom = opts.mmFrom ?? 28;
  const mmTo = opts.mmTo ?? 85;
  const ratio = opts.S ?? SHOT_SIZES[opts.shot] ?? 0.72;
  const aspect = opts.aspect ?? cam?.aspect ?? 16 / 9;
  const sensor = opts.sensor ?? 'ff';
  const azimuth = opts.azimuth ?? 0;
  const elevation = opts.elevation ?? 6;
  const roll = opts.roll ?? 0;
  const ease = resolveEase(opts.ease ?? 'inOutCubic');
  const k = ease(prog(t, opts.from ?? 0, opts.to ?? 1));

  // Interpolate focal length in log space so background distortion rate feels smooth.
  const mm = Math.exp(lerp(Math.log(mmFrom), Math.log(mmTo), k));
  const vfov = lensToVFov(mm, aspect, sensor);
  const hfov = lensToHFov(mm, aspect, sensor);
  const distance = (subjectHeight / ratio) / (2 * Math.tan((vfov * DEG) / 2));
  const dir = dirFromSpherical(azimuth, elevation);
  const eye = add3(target, scale3(dir, distance));

  const pose = {
    eye,
    target,
    up: [0, 1, 0],
    distance,
    mm,
    vfov,
    hfov,
    roll,
    azimuth,
    elevation,
    aspect,
    sensor,
  };
  if (cam) applyPose(cam, pose, { aspect, sensor });
  return pose;
}

// Deterministic 1D smooth value noise (no Math.random, safe for arbitrary frame seeking).
function hash1(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

export function seededNoise(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = hash1(i + Math.imul(seed | 0, 374761393)) * 2 - 1;
  const b = hash1(i + 1 + Math.imul(seed | 0, 374761393)) * 2 - 1;
  return a + (b - a) * u;
}

function fbm1(x, seed) {
  return seededNoise(x, seed) * 0.65 + seededNoise(x * 2.13 + 17.3, seed + 101) * 0.25 + seededNoise(x * 4.37 + 41.9, seed + 211) * 0.10;
}

// Organic, subtle, deterministic handheld breathing & micro-drift.
export function handheld(t, { amount = 0.015, rotDeg = 0.35, speed = 1.6, seed = 0 } = {}) {
  const u = t * speed;
  return {
    offset: [
      fbm1(u, seed + 1) * amount,
      fbm1(u * 1.17 + 7.1, seed + 2) * amount,
      fbm1(u * 0.83 + 13.7, seed + 3) * amount * 0.5,
    ],
    rollDeg: fbm1(u * 0.91 + 23.4, seed + 4) * rotDeg,
    yawDeg: fbm1(u * 0.77 + 31.2, seed + 5) * rotDeg * 0.6,
    pitchDeg: fbm1(u * 1.05 + 47.8, seed + 6) * rotDeg * 0.6,
  };
}

export function addHandheld(pose, hh) {
  const eye = add3(toVec3(pose.eye), hh.offset);
  const target = add3(toVec3(pose.target), scale3(hh.offset, 0.35));
  return {
    ...pose,
    eye,
    target,
    roll: (pose.roll || 0) + (hh.rollDeg || 0),
  };
}

// Apply a pose returned by frameBox/orbit/dolly/crane/truck/dollyZoom to a Three.js PerspectiveCamera.
export function applyPose(cam, pose, opts = {}) {
  if (!cam || !pose) return;
  const aspect = opts.aspect ?? pose.aspect ?? cam.aspect ?? 16 / 9;
  const sensor = opts.sensor ?? pose.sensor ?? 'ff';
  if (pose.mm != null) {
    setLens(cam, pose.mm, aspect, sensor);
  } else if (pose.vfov != null) {
    cam.fov = pose.vfov;
    if (aspect) cam.aspect = aspect;
    if (typeof cam.updateProjectionMatrix === 'function') cam.updateProjectionMatrix();
  }
  const e = toVec3(pose.eye);
  const g = toVec3(pose.target);
  const up = pose.up ? toVec3(pose.up) : [0, 1, 0];
  cam.position.set(e[0], e[1], e[2]);
  if (cam.up && typeof cam.up.set === 'function') cam.up.set(up[0], up[1], up[2]);
  if (typeof cam.lookAt === 'function') cam.lookAt(g[0], g[1], g[2]);
  if (pose.roll && typeof cam.rotateZ === 'function') cam.rotateZ(pose.roll * DEG);
}

// RED 7-second rule steady pan speed ceiling (degrees/sec) at 24–30 fps to prevent judder/strobing.
export function panSpeedLimit(mm, aspect = 16 / 9, sensor = 'ff') {
  return lensToHFov(mm, aspect, sensor) / 7;
}

// Audit a deterministic poseFn(t) over [from, to] for excessive pan/tilt angular speed.
export function checkPanSpeed(poseFn, opts = {}) {
  const from = opts.from ?? 0;
  const to = opts.to ?? 6;
  const fps = opts.fps ?? 30;
  const dt = 1 / fps;
  const steps = Math.max(1, Math.round((to - from) * fps));

  let prevDir = null;
  let maxDegPerSec = 0;
  let worstTime = from;
  let worstLimit = Infinity;
  let worstRatio = 0;

  for (let i = 0; i <= steps; i++) {
    const t = Math.min(to, from + i * dt);
    const p = poseFn(t);
    const dir = norm3(sub3(toVec3(p.target), toVec3(p.eye)));
    const mm = p.mm ?? opts.mm ?? 50;
    const aspect = p.aspect ?? opts.aspect ?? 16 / 9;
    const sensor = p.sensor ?? opts.sensor ?? 'ff';
    const limit = panSpeedLimit(mm, aspect, sensor);

    if (prevDir) {
      const cosA = clamp(dot3(prevDir, dir), -1, 1);
      const degPerSec = (Math.acos(cosA) * RAD) / dt;
      const ratio = degPerSec / limit;
      if (degPerSec > maxDegPerSec) maxDegPerSec = degPerSec;
      if (ratio > worstRatio) {
        worstRatio = ratio;
        worstTime = t;
        worstLimit = limit;
      }
    }
    prevDir = dir;
  }

  return {
    maxDegPerSec,
    limitDegPerSec: Number.isFinite(worstLimit) ? worstLimit : panSpeedLimit(opts.mm ?? 50, opts.aspect ?? 16 / 9, opts.sensor ?? 'ff'),
    ok: worstRatio <= 1.0,
    worstTime,
  };
}

// Continuity helper: check 30-degree rule between two shots aimed at the same subject.
export function check30DegRule(poseA, poseB) {
  const vA = norm3(sub3(toVec3(poseA.eye), toVec3(poseA.target)));
  const vB = norm3(sub3(toVec3(poseB.eye), toVec3(poseB.target)));
  const angleDeg = Math.acos(clamp(dot3(vA, vB), -1, 1)) * RAD;
  const dA = len3(sub3(toVec3(poseA.eye), toVec3(poseA.target))) / Math.max(1, poseA.mm ?? 50);
  const dB = len3(sub3(toVec3(poseB.eye), toVec3(poseB.target))) / Math.max(1, poseB.mm ?? 50);
  const sizeJumpRatio = Math.max(dA / Math.max(1e-6, dB), dB / Math.max(1e-6, dA));
  return {
    angleDeg,
    sizeJumpRatio,
    ok: angleDeg >= 30 || sizeJumpRatio >= 1.8,
  };
}

// Continuity helper: check which side of the 180-degree line-of-action (pointA -> pointB) a camera sits on (+1, -1, 0).
export function sideOfAxis(camPos, pointA, pointB) {
  const c = toVec3(camPos);
  const a = toVec3(pointA);
  const b = toVec3(pointB);
  const crossY = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
  if (Math.abs(crossY) < 1e-6) return 0;
  return crossY > 0 ? 1 : -1;
}

// Convert any camera3d pose (frameBox/orbit/dolly/crane/truck/dollyZoom/addHandheld) into a gl3d.js 2.5D view object.
export function toGl3dView(pose, opts = {}) {
  const scale = opts.unitScale ?? 1;
  const eye = scale3(toVec3(pose.eye), scale);
  const target = scale3(toVec3(pose.target), scale);
  const up = pose.up ? toVec3(pose.up) : [0, 1, 0];
  const dist = len3(sub3(eye, target));
  const view = {
    eye,
    target,
    up,
    fov: pose.vfov ?? lensToVFov(pose.mm ?? 50, opts.aspect ?? pose.aspect ?? 16 / 9, opts.sensor ?? pose.sensor ?? 'ff'),
    roll: pose.roll ?? 0,
    focus: opts.focus ?? dist,
    aperture: opts.aperture ?? 0,
  };
  if (opts.fog !== undefined) view.fog = opts.fog;
  if (opts.floorY !== undefined) view.floorY = opts.floorY;
  if (opts.ground !== undefined) view.ground = opts.ground;
  if (opts.lighting !== undefined) view.lighting = opts.lighting;
  return view;
}
