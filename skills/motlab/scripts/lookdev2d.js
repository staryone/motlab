// 2D & 2.5D cinematography, optical multiplane parallax, motivated lighting and tactile surface helpers for motlab.
// Pure ESM, zero dependencies. Math, optical multiplane, cloner layouts, presets and grain generators run in Node tests;
// Canvas 2D draw primitives work directly in scene pages and pair with gl3d.js & camera3d.js.
import { kelvinToRGB } from './lookdev3d.js';

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = v => clamp(v, 0, 1);
const lerp = (a, b, k) => a + (b - a) * k;
const prog = (t, from, to) => (to === from ? (t >= to ? 1 : 0) : clamp01((t - from) / (to - from)));

const EASINGS = {
  linear: k => clamp01(k),
  inOutCubic: k => { const u = clamp01(k); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; },
  outCubic: k => 1 - Math.pow(1 - clamp01(k), 3),
  inCubic: k => { const u = clamp01(k); return u * u * u; },
  outExpo: k => { const u = clamp01(k); return u >= 1 ? 1 : 1 - Math.pow(2, -10 * u); },
  inOutSine: k => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(k)),
  trapezoid: (k, ramp = 0.22) => {
    const u = clamp01(k);
    const r = clamp(ramp, 0.001, 0.499);
    const v = 1 / (1 - r);
    if (u < r) return (0.5 * v * u * u) / r;
    if (u <= 1 - r) return 0.5 * v * r + v * (u - r);
    const tail = 1 - u;
    return 1 - (0.5 * v * tail * tail) / r;
  },
};

const getEase = e => (typeof e === 'function' ? e : (EASINGS[e] || EASINGS.inOutCubic));

function hexToRgb01(hex) {
  if (Array.isArray(hex)) return [hex[0] || 0, hex[1] || 0, hex[2] || 0];
  const h = String(hex || '#ffffff').replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}

function rgbaStr(rgb, a) {
  return `rgba(${Math.round(clamp01(rgb[0]) * 255)}, ${Math.round(clamp01(rgb[1]) * 255)}, ${Math.round(clamp01(rgb[2]) * 255)}, ${clamp01(a).toFixed(4)})`;
}

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

// ---- 1. Optical Multiplane 2.5D Camera (Disney multiplane / true D = 1/zoom parallax) ----

// Scale of a depth plane z relative to the hero plane (z = 0). Positive z recedes; negative z crosses near the lens.
export function multiplaneScale(state, z = 0) {
  const D = 1 / Math.max(0.02, state.zoom ?? 1);
  const lens = state.lens ?? 1;
  return lens / Math.max(0.05, D + z);
}

// Close-range ink/stroke weight compensation: dividing by S^0.35 lets close-ups gain subtle weight without bloating.
export function lineWeight(basePx, heroScale = 1) {
  return basePx / Math.pow(Math.max(0.05, heroScale), 0.35);
}

// Thin-lens Depth of Field blur radius (px at 1080p) for depth plane z relative to focusZ.
export function planeBlurPx(z, focusZ = 0, { maxBlur = 12, aperture = 1.0, cameraDist = 1.0 } = {}) {
  const d = Math.max(0.05, cameraDist + z);
  const f = Math.max(0.05, cameraDist + focusZ);
  return Math.min(maxBlur, maxBlur * aperture * Math.abs(1 - f / d));
}

// Aerial perspective haze & desaturation factors for receding depth planes (z > startZ).
export function planeHaze(z, { startZ = 0.3, farZ = 2.5, maxHaze = 0.38, maxDesat = 0.32 } = {}) {
  const k = clamp01((z - startZ) / Math.max(1e-4, farZ - startZ));
  return { haze: k * maxHaze, desat: k * maxDesat };
}

// Exact 2D Multiplane Dolly-Zoom (Vertigo): hero plane z=0 stays locked at holdScale while background planes warp.
export function multiplaneDollyZoom(t, opts = {}) {
  const x = opts.x ?? 960;
  const y = opts.y ?? 540;
  const zoomFrom = Math.max(0.05, opts.zoomFrom ?? 1);
  const zoomTo = Math.max(0.05, opts.zoomTo ?? 2.4);
  const holdScale = opts.holdScale ?? 1;
  const roll = opts.roll ?? 0;
  const ease = getEase(opts.ease ?? 'inOutCubic');
  const k = ease(prog(t, opts.from ?? 0, opts.to ?? 4));
  const zoom = Math.pow(2, lerp(Math.log2(zoomFrom), Math.log2(zoomTo), k));
  const lens = holdScale / zoom;
  return { x, y, zoom, lens, roll };
}

// Build a deterministic optical multiplane camera from keyframes or a pure path(t) function.
export function createMultiplane({ width = 1920, height = 1080, keys = null, path = null } = {}) {
  const W = width, H = height;
  let parsed = null;
  if (!path) {
    const rawKeys = keys && keys.length ? keys : [[0, {}]];
    let prev = { x: W / 2, y: H / 2, zoom: 1, lens: 1, roll: 0 };
    parsed = rawKeys.map(([t, v = {}, easeName]) => {
      prev = { ...prev, ...v };
      return { t, ...prev, ease: getEase(easeName ?? 'inOutCubic') };
    });
  }

  function at(t) {
    if (path) {
      const s = path(t);
      return { x: s.x ?? W / 2, y: s.y ?? H / 2, zoom: s.zoom ?? 1, lens: s.lens ?? 1, roll: s.roll ?? 0 };
    }
    if (t <= parsed[0].t) return { ...parsed[0] };
    const last = parsed[parsed.length - 1];
    if (t >= last.t) return { ...last };
    let i = 0;
    while (i < parsed.length - 2 && t >= parsed[i + 1].t) i++;
    const a = parsed[i], b = parsed[i + 1];
    const span = b.t - a.t;
    const k = span <= 1e-6 ? 1 : b.ease(clamp01((t - a.t) / span));
    return {
      x: lerp(a.x, b.x, k),
      y: lerp(a.y, b.y, k),
      zoom: Math.pow(2, lerp(Math.log2(a.zoom), Math.log2(b.zoom), k)),
      lens: Math.pow(2, lerp(Math.log2(a.lens), Math.log2(b.lens), k)),
      roll: lerp(a.roll, b.roll, k),
    };
  }

  function project(point, t, z = 0) {
    const s = at(t);
    const sc = multiplaneScale(s, z);
    const dx = (point[0] - s.x) * sc;
    const dy = (point[1] - s.y) * sc;
    const a = -s.roll * DEG;
    const ca = Math.cos(a), sa = Math.sin(a);
    return [W / 2 + dx * ca - dy * sa, H / 2 + dx * sa + dy * ca, sc];
  }

  function applyPlane(ctx, t, z = 0, { scale = 1 } = {}) {
    const s = at(t);
    const sc = multiplaneScale(s, z);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.translate(W / 2, H / 2);
    if (s.roll) ctx.rotate(-s.roll * DEG);
    ctx.scale(sc, sc);
    ctx.translate(-s.x, -s.y);
    return { state: s, planeScale: sc, heroScale: multiplaneScale(s, 0) };
  }

  return { at, scaleAt: (t, z = 0) => multiplaneScale(at(t), z), project, applyPlane };
}

// ---- 2. 2.5D Card Tilt & Off-Centre Cloner Depth Echo ----

// Pure math for simulating a 3D card turn on a 2D canvas with coupled key-light brightness and grounded shadow shift.
export function cardTransform25d({ rotYDeg = 0, rotXDeg = 0, elevation = 0, scale = 1, keyAzDeg = 40 } = {}) {
  const ry = rotYDeg * DEG;
  const rx = rotXDeg * DEG;
  const keyAz = keyAzDeg * DEG;
  const nx = Math.sin(ry) * Math.cos(rx);
  const ny = -Math.sin(rx);
  const nz = Math.cos(ry) * Math.cos(rx);
  const lx = Math.sin(keyAz) * 0.78;
  const ly = -0.35;
  const lz = Math.cos(keyAz) * 0.78;
  const ndl = clamp(nx * lx + ny * ly + nz * lz, -1, 1);
  const brightness = clamp(0.74 + (ndl * 0.5 + 0.5) * 0.42, 0.55, 1.25);
  return {
    scaleX: Math.cos(ry) * scale,
    scaleY: Math.cos(rx) * scale,
    skewY: Math.sin(ry) * 0.22 * scale,
    skewX: -Math.sin(rx) * 0.16 * scale,
    shadowOffsetX: -Math.sin(keyAz) * (10 + elevation * 0.85) - Math.sin(ry) * 14,
    shadowOffsetY: 10 + elevation * 1.15 + Math.sin(rx) * 10,
    shadowBlur: 18 + elevation * 1.4,
    brightness,
  };
}

// Off-centre vanishing-point 2.5D cloner echo layout (back-to-front sorted) for "one = many" scale beats.
export function clonerEchoLayout(count, t, opts = {}) {
  const n = Math.max(1, count | 0);
  const from = opts.from ?? 0;
  const staggerSec = opts.staggerSec ?? 0.075;
  const fanDur = opts.fanDur ?? 0.36;
  const collapseAt = opts.collapseAt ?? (from + n * staggerSec + 1.15);
  const collapseDur = opts.collapseDur ?? 0.34;
  const vanishX = opts.vanishX ?? -62;
  const vanishY = opts.vanishY ?? -14;
  const stepZ = opts.stepZ ?? -240;
  const minAlpha = opts.minAlpha ?? 0.28;

  const collapseK = EASINGS.inCubic(prog(t, collapseAt, collapseAt + collapseDur));
  const landAge = t - (collapseAt + collapseDur);
  const heroBounce = landAge > 0 && landAge < 0.45
    ? 1 + 0.06 * Math.sin((landAge / 0.45) * Math.PI) * Math.exp(-landAge * 4.5)
    : 1;

  const items = [];
  for (let idx = n; idx >= 0; idx--) {
    const isHero = idx === 0;
    const rawFan = isHero ? 1 : EASINGS.outCubic(prog(t, from + (idx - 1) * staggerSec, from + (idx - 1) * staggerSec + fanDur));
    const spread = isHero ? 0 : rawFan * (1 - collapseK);
    const frac = n > 0 ? idx / n : 0;
    const alpha = isHero ? 1 : lerp(0.86, minAlpha, frac) * (spread > 0.005 ? 1 : 0);
    items.push({
      index: idx,
      isHero,
      z: stepZ * idx * spread,
      dx: vanishX * idx * spread,
      dy: vanishY * idx * spread,
      scale: isHero ? heroBounce : 1 - 0.065 * idx * spread,
      alpha,
      blurPx: isHero ? 0 : 1.8 * frac * spread,
    });
  }
  return items;
}

// ---- 3. Seven Named 2D / 2.5D Lighting Rigs (parity with lookdev3d.js & kit.py) ----

export const LIGHTING_2D_PRESETS = Object.freeze({
  'studio-3pt': Object.freeze({
    bgTop: '#161b26',
    bgHorizon: '#232a38',
    bgBottom: '#0d1016',
    keyAngleDeg: 45,
    keyKelvin: 5600,
    fillKelvin: 6500,
    rimKelvin: 5200,
    shadowColor: '#0a0e18',
    hazeColor: '#252d3e',
    vignetteAlpha: 0.32,
    gl3d: { keyDir: [0.62, 0.56, 0.55], keyColor: [0.88, 0.87, 0.85], fillColor: [0.26, 0.30, 0.36], rimColor: [0.95, 0.96, 1.0], rimStrength: 0.32, ambient: [0.16, 0.17, 0.20] },
  }),
  'reflective-strip': Object.freeze({
    bgTop: '#07090d',
    bgHorizon: '#12161f',
    bgBottom: '#050608',
    keyAngleDeg: 55,
    keyKelvin: 5800,
    fillKelvin: 6600,
    rimKelvin: 5500,
    shadowColor: '#04060a',
    hazeColor: '#12161f',
    vignetteAlpha: 0.48,
    gl3d: { keyDir: [0.78, 0.28, 0.56], keyColor: [0.96, 0.96, 0.98], fillColor: [0.14, 0.16, 0.21], rimColor: [1.0, 1.0, 1.0], rimStrength: 0.58, ambient: [0.10, 0.11, 0.14] },
  }),
  'deakins-single-key': Object.freeze({
    bgTop: '#080b12',
    bgHorizon: '#161b26',
    bgBottom: '#05070b',
    keyAngleDeg: 65,
    keyKelvin: 3200,
    fillKelvin: 7800,
    rimKelvin: 7800,
    shadowColor: '#0c1222',
    hazeColor: '#171f2e',
    vignetteAlpha: 0.56,
    gl3d: { keyDir: [0.84, 0.42, 0.34], keyColor: [1.08, 0.80, 0.54], fillColor: [0.10, 0.14, 0.24], rimColor: [0.62, 0.78, 1.0], rimStrength: 0.46, ambient: [0.08, 0.10, 0.15] },
  }),
  'golden-backlight': Object.freeze({
    bgTop: '#4f4668',
    bgHorizon: '#f8be74',
    bgBottom: '#2b2033',
    keyAngleDeg: 145,
    keyKelvin: 3800,
    fillKelvin: 3600,
    rimKelvin: 3600,
    shadowColor: '#3f355c', // measured violet-blue sunset shadow, never muddy brown
    hazeColor: '#e8aa72',
    vignetteAlpha: 0.30,
    gl3d: { keyDir: [-0.55, 0.26, 0.79], keyColor: [1.10, 0.78, 0.48], fillColor: [0.24, 0.20, 0.38], rimColor: [1.0, 0.80, 0.52], rimStrength: 0.62, ambient: [0.16, 0.13, 0.24] },
  }),
  'neon-wet-noir': Object.freeze({
    bgTop: '#070712',
    bgHorizon: '#141126',
    bgBottom: '#04050a',
    keyAngleDeg: 60,
    keyColor: '#ff3d9a',
    fillColor: '#22d3ee',
    rimColor: '#a8d5ff',
    shadowColor: '#0a081a',
    hazeColor: '#14122b',
    vignetteAlpha: 0.58,
    gl3d: { keyDir: [0.80, 0.38, 0.46], keyColor: [1.05, 0.34, 0.68], fillColor: [0.14, 0.74, 0.88], rimColor: [0.68, 0.88, 1.0], rimStrength: 0.58, ambient: [0.07, 0.08, 0.14] },
  }),
  'overcast-soft': Object.freeze({
    bgTop: '#cdd6e3',
    bgHorizon: '#e8edf4',
    bgBottom: '#d6dce6',
    keyAngleDeg: 20,
    keyKelvin: 6500,
    fillKelvin: 6800,
    rimKelvin: 6800,
    shadowColor: '#586274',
    hazeColor: '#dfe5ee',
    vignetteAlpha: 0.12,
    gl3d: { keyDir: [0.22, 0.86, 0.46], keyColor: [0.76, 0.78, 0.81], fillColor: [0.46, 0.48, 0.52], rimColor: [0.95, 0.97, 1.0], rimStrength: 0.14, ambient: [0.36, 0.37, 0.39] },
  }),
  'cel-anime-rim': Object.freeze({
    bgTop: '#247ae0',
    bgHorizon: '#b4d8f8',
    bgBottom: '#1c2444',
    keyAngleDeg: 38,
    keyKelvin: 5500,
    fillColor: '#6d78c4',
    rimColor: '#fff3d6',
    shadowColor: '#363262',
    hazeColor: '#9cc2ea',
    vignetteAlpha: 0.18,
    gl3d: { keyDir: [0.52, 0.74, 0.42], keyColor: [0.98, 0.96, 0.92], fillColor: [0.28, 0.25, 0.48], rimColor: [1.0, 0.95, 0.84], rimStrength: 0.55, ambient: [0.20, 0.19, 0.30] },
  }),
});

// Return a gl3d.js-ready `view.lighting` object matching one of the 7 named rigs.
export function gl3dLightingRig(preset = 'studio-3pt', overrides = {}) {
  const p = LIGHTING_2D_PRESETS[preset] || LIGHTING_2D_PRESETS['studio-3pt'];
  const g = p.gl3d;
  return {
    keyDir: norm3(overrides.keyDir || g.keyDir),
    keyColor: overrides.keyColor || [...g.keyColor],
    fillColor: overrides.fillColor || [...g.fillColor],
    rimColor: overrides.rimColor || [...g.rimColor],
    rimStrength: overrides.rimStrength ?? g.rimStrength,
    ambient: overrides.ambient || [...g.ambient],
  };
}

// Return a gl3d.js-ready `view.fog` object matched to the preset's horizon haze colour.
export function gl3dFog(preset = 'studio-3pt', { near = 2000, far = 6000 } = {}) {
  const p = LIGHTING_2D_PRESETS[preset] || LIGHTING_2D_PRESETS['studio-3pt'];
  return { near, far, color: hexToRgb01(p.hazeColor) };
}

// ---- 4. Motivated 2D Lighting, Shadow & Atmosphere Draw Primitives ----

// Non-muddy sky / backdrop vertical gradient (calibrated luminous horizon -> saturated zenith).
export function drawSkyGradient(ctx, W, H, presetOrOpts = 'studio-3pt') {
  const p = typeof presetOrOpts === 'string' ? (LIGHTING_2D_PRESETS[presetOrOpts] || LIGHTING_2D_PRESETS['studio-3pt']) : presetOrOpts;
  const horizonStop = p.horizonStop ?? 0.62;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, p.bgTop || '#161b26');
  grad.addColorStop(clamp(horizonStop, 0.15, 0.92), p.bgHorizon || '#232a38');
  grad.addColorStop(1, p.bgBottom || '#0d1016');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
}

// Grounded dual-tier contact shadow: tight dark contact core + soft tinted drop blob offset away from key light.
export function drawContactShadow(ctx, x, y, rx, ry, opts = {}) {
  const color = hexToRgb01(opts.color || '#101426');
  const alpha = opts.alpha ?? 0.42;
  const offsetX = opts.offsetX ?? -18;
  const offsetY = opts.offsetY ?? 4;
  ctx.save();
  // Soft directional drop blob
  ctx.translate(x + offsetX, y + offsetY);
  ctx.scale(1, Math.max(0.05, ry / Math.max(1, rx)));
  const g1 = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx * 1.25);
  g1.addColorStop(0, rgbaStr(color, alpha * 0.65));
  g1.addColorStop(0.65, rgbaStr(color, alpha * 0.25));
  g1.addColorStop(1, rgbaStr(color, 0));
  ctx.fillStyle = g1;
  ctx.beginPath();
  ctx.arc(0, 0, rx * 1.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Tight dark contact core directly beneath object base
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, Math.max(0.05, (ry * 0.42) / Math.max(1, rx * 0.72)));
  const g2 = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * 0.72);
  g2.addColorStop(0, rgbaStr(color, Math.min(0.88, alpha * 1.45)));
  g2.addColorStop(1, rgbaStr(color, 0));
  ctx.fillStyle = g2;
  ctx.beginPath();
  ctx.arc(0, 0, rx * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Motivated diagonal window/sun gobo light shafts (screen blend, soft feathered edges, subtle deterministic drift).
export function drawLightShafts(ctx, W, H, t = 0, opts = {}) {
  const count = opts.count ?? 3;
  const angle = (opts.angleDeg ?? 32) * DEG;
  const rgb = opts.color ? hexToRgb01(opts.color) : kelvinToRGB(opts.kelvin ?? 3800);
  const alpha = opts.alpha ?? 0.14;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < count; i++) {
    const frac = (i + 0.5) / count;
    const sway = Math.sin(t * 0.45 + i * 2.1) * W * 0.012;
    const x0 = W * (0.14 + frac * 0.64) + sway;
    const beamRx = W * (0.095 + (i % 2) * 0.045);
    const beamRy = Math.hypot(W, H) * 0.82;
    ctx.save();
    ctx.translate(x0, -H * 0.05);
    ctx.rotate(angle);
    ctx.scale(1, beamRy / Math.max(1, beamRx));
    // Stretched radial gradient gives velvety feathered edges both laterally and along beam length.
    const grad = ctx.createRadialGradient(0, beamRx * 0.35, beamRx * 0.05, 0, beamRx * 0.45, beamRx);
    grad.addColorStop(0, rgbaStr(rgb, alpha * 1.15));
    grad.addColorStop(0.45, rgbaStr(rgb, alpha * 0.48));
    grad.addColorStop(1, rgbaStr(rgb, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, beamRx * 0.45, beamRx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// Compute and optionally paint a damped-pendulum elliptical spotlight sweep + iris reveal (video-shotcraft technique).
export function drawSpotlightSweep(ctx, W, H, t, opts = {}) {
  const from = opts.from ?? 0;
  const sweepEnd = opts.sweepEnd ?? 3.6;
  const irisEnd = opts.irisEnd ?? 4.3;
  const radius = opts.radius ?? Math.min(W, H) * 0.34;
  const rgb = opts.color ? hexToRgb01(opts.color) : kelvinToRGB(opts.kelvin ?? 3400);
  const kSweep = prog(t, from, sweepEnd);
  const kIris = EASINGS.outCubic(prog(t, sweepEnd, irisEnd));
  const env = Math.pow(1 - kSweep, 1.45);
  const theta = -Math.PI / 2 + kSweep * Math.PI * 2 * 2.25;
  const cx = W * 0.5 + W * 0.31 * Math.sin(theta) * env;
  const cy = H * 0.5 + H * 0.04 * (1 - Math.abs(Math.sin(theta))) * env;
  const rx = lerp(radius, Math.hypot(W, H) * 0.72, kIris);
  const ry = lerp(radius * 0.78, Math.hypot(W, H) * 0.72, kIris);

  if (ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.translate(cx, cy);
    ctx.scale(1, ry / Math.max(1, rx));
    const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
    const peak = lerp(opts.alpha ?? 0.34, 0.12, kIris);
    g.addColorStop(0, rgbaStr(rgb, peak));
    g.addColorStop(0.45, rgbaStr(rgb, peak * 0.42));
    g.addColorStop(1, rgbaStr(rgb, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return { cx, cy, rx, ry, iris: kIris };
}

// Single-pass 115 deg dual-layer physical sheen sweep clipped strictly inside a rounded rectangle (cap <= 2 per video).
export function drawSheenSweep(ctx, x, y, w, h, radius, k, opts = {}) {
  const u = clamp01(k);
  if (u <= 0.001 || u >= 0.999) return;
  const rgb = opts.color ? hexToRgb01(opts.color) : kelvinToRGB(opts.kelvin ?? 4800);
  const angle = ((opts.angleDeg ?? 115) - 90) * DEG;
  const strength = opts.strength ?? 1.0;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  const span = Math.hypot(w, h) * 1.45;
  const travel = lerp(-span * 0.65, span * 0.65, u);
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(angle);
  const bandW = Math.max(w, h) * 0.55;
  const g = ctx.createLinearGradient(travel - bandW, 0, travel + bandW, 0);
  g.addColorStop(0, rgbaStr(rgb, 0));
  g.addColorStop(0.28, rgbaStr(rgb, 0.14 * strength));
  g.addColorStop(0.48, rgbaStr(rgb, 0.50 * strength));
  g.addColorStop(0.52, rgbaStr(rgb, 0.50 * strength));
  g.addColorStop(0.72, rgbaStr(rgb, 0.14 * strength));
  g.addColorStop(1, rgbaStr(rgb, 0));
  ctx.fillStyle = g;
  ctx.fillRect(travel - bandW, -span, bandW * 2, span * 2);
  ctx.restore();
}

// Emissive-only soft radial bloom halo (reserve strictly for real light sources: lamps, neon, sun, LEDs).
export function drawEmissiveGlow(ctx, x, y, radius, color = '#ffd996', opts = {}) {
  const rgb = hexToRgb01(color);
  const alpha = opts.alpha ?? 0.52;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(x, y, radius * 0.05, x, y, radius);
  g.addColorStop(0, rgbaStr(rgb, alpha));
  g.addColorStop(0.25, rgbaStr(rgb, alpha * 0.58));
  g.addColorStop(0.6, rgbaStr(rgb, alpha * 0.18));
  g.addColorStop(1, rgbaStr(rgb, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Directional atmospheric lighting wash + calibrated vignette matching a 2D lighting preset.
export function drawAtmosphere(ctx, W, H, presetOrOpts = 'studio-3pt', opts = {}) {
  const p = typeof presetOrOpts === 'string' ? (LIGHTING_2D_PRESETS[presetOrOpts] || LIGHTING_2D_PRESETS['studio-3pt']) : presetOrOpts;
  const vigAlpha = opts.vignetteAlpha ?? p.vignetteAlpha ?? 0.35;
  const keyRgb = p.keyColor ? hexToRgb01(p.keyColor) : kelvinToRGB(p.keyKelvin ?? 5600);
  const keyAngle = (p.keyAngleDeg ?? 45) * DEG;

  ctx.save();
  // Subtle motivated directional key bloom from off-frame light direction
  ctx.globalCompositeOperation = 'screen';
  const kx = W * (0.5 + Math.sin(keyAngle) * 0.45);
  const ky = H * (0.35 - Math.cos(keyAngle) * 0.25);
  const kr = Math.hypot(W, H) * 0.65;
  const kg = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr);
  kg.addColorStop(0, rgbaStr(keyRgb, opts.washAlpha ?? 0.10));
  kg.addColorStop(1, rgbaStr(keyRgb, 0));
  ctx.fillStyle = kg;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Calibrated edge vignette tinted toward the scene's shadow colour (not muddy grey)
  if (vigAlpha > 0.005) {
    const sc = hexToRgb01(p.shadowColor || '#080b12');
    ctx.save();
    const vg = ctx.createRadialGradient(W * 0.5, H * 0.48, Math.min(W, H) * 0.32, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.62);
    vg.addColorStop(0, rgbaStr(sc, 0));
    vg.addColorStop(1, rgbaStr(sc, vigAlpha));
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

// ---- 5. Deterministic Tactile 2D Surface Textures & Bevel Cards ----

function hash2(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

// Pure JS deterministic tileable tactile texture field (0..1) — testable in Node and zero Math.random().
export function generateGrainField(kind = 'paper-grain', { size = 128, seed = 1 } = {}) {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0.5;
      if (kind === 'brushed-metal') {
        const streak = hash2((x >> 4) & 31, y, seed) * 0.72 + hash2((x >> 2) & 63, y, seed + 17) * 0.28;
        v = streak;
      } else if (kind === 'halftone-dots') {
        const cell = 8;
        const dx = ((x % cell) - cell * 0.5) / (cell * 0.5);
        const dy = ((y % cell) - cell * 0.5) / (cell * 0.5);
        v = Math.hypot(dx, dy) < 0.52 ? 0.15 : 0.88;
      } else if (kind === 'cardstock') {
        const fine = hash2(x, y, seed);
        const fiber = hash2(x >> 2, y >> 1, seed + 31);
        v = fine * 0.45 + fiber * 0.55;
      } else if (kind === 'frosted-noise') {
        v = hash2(x, y, seed) * 0.6 + hash2(x >> 1, y >> 1, seed + 11) * 0.4;
      } else if (kind === 'film-grain') {
        v = (hash2(x, y, seed) + hash2(x + 7, y + 13, seed + 29)) * 0.5;
      } else {
        // paper-grain
        v = hash2(x, y, seed) * 0.35 + hash2(x >> 1, y >> 1, seed + 7) * 0.35 + hash2(x >> 2, y >> 2, seed + 23) * 0.30;
      }
      out[y * size + x] = clamp01(v);
    }
  }
  return out;
}

const _texCache = new Map();

// Build & cache a deterministic offscreen tileable texture canvas for Canvas 2D surfaces.
export function createSurfaceTexture(kind = 'paper-grain', { size = 128, seed = 1, contrast = 1.0 } = {}) {
  const key = `${kind}:${size}:${seed}:${contrast}`;
  if (_texCache.has(key)) return _texCache.get(key);
  let canvas = null;
  if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(size, size);
  else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
  }
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const field = generateGrainField(kind, { size, seed });
  for (let i = 0; i < field.length; i++) {
    const val = Math.round(clamp01(0.5 + (field[i] - 0.5) * contrast) * 255);
    const p = i * 4;
    img.data[p] = val;
    img.data[p + 1] = val;
    img.data[p + 2] = val;
    img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  _texCache.set(key, canvas);
  return canvas;
}

// Overlay a deterministic tileable surface texture onto the current canvas region/clip.
export function applySurfaceTexture(ctx, x, y, w, h, kind = 'paper-grain', { alpha = 0.08, seed = 1, blend = 'overlay', size = 128 } = {}) {
  const tile = createSurfaceTexture(kind, { size, seed });
  if (!tile) return;
  ctx.save();
  ctx.globalAlpha = clamp01(alpha);
  ctx.globalCompositeOperation = blend;
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

// Draw a physical bevelled 2.5D card with subtle tactile grain, directional top rim specular, dark underside lip and optional sheen.
export function drawBevelCard(ctx, x, y, w, h, radius = 24, opts = {}) {
  const fill = opts.fill || '#141822';
  const fillBottom = opts.fillBottom || '#0d1018';
  const grain = opts.grain ?? 'brushed-metal';
  const grainAlpha = opts.grainAlpha ?? 0.06;
  const rimTop = opts.rimTop || 'rgba(255, 255, 255, 0.24)';
  const rimBottom = opts.rimBottom || 'rgba(0, 0, 0, 0.55)';

  ctx.save();
  if (opts.shadow !== false) {
    ctx.shadowColor = opts.shadowColor || 'rgba(4, 7, 15, 0.55)';
    ctx.shadowBlur = opts.shadowBlur ?? 48;
    ctx.shadowOffsetX = opts.shadowOffsetX ?? 0;
    ctx.shadowOffsetY = opts.shadowOffsetY ?? 22;
  }
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, fill);
  grad.addColorStop(1, fillBottom);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Tactile grain clipped inside card
  if (grain) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();
    applySurfaceTexture(ctx, x, y, w, h, grain, { alpha: grainAlpha, seed: opts.seed ?? 1 });
    ctx.restore();
  }

  // Optional single-pass sheen sweep
  if (opts.sheenK != null && opts.sheenK > 0 && opts.sheenK < 1) {
    drawSheenSweep(ctx, x, y, w, h, radius, opts.sheenK, opts.sheenOpts || {});
  }

  // Directional bevel hairline stroke (bright lit top edge -> dark shadowed bottom edge)
  ctx.save();
  const edge = ctx.createLinearGradient(x, y, x, y + h);
  edge.addColorStop(0, rimTop);
  edge.addColorStop(0.45, 'rgba(255, 255, 255, 0.06)');
  edge.addColorStop(1, rimBottom);
  ctx.beginPath();
  ctx.roundRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5, Math.max(0, radius - 0.75));
  ctx.lineWidth = opts.borderWidth ?? 1.5;
  ctx.strokeStyle = edge;
  ctx.stroke();
  ctx.restore();
}
