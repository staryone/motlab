// Cinematic lighting rigs, Kelvin colour math, procedural PBR textures and scene audits for three.js r186 in motlab.
// Pure ESM, zero npm dependencies. Pure math & presets run directly in Node tests without WebGL;
// Three.js helpers accept the THREE namespace as their first argument so browser import maps work cleanly.

const DEG = Math.PI / 180;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = v => clamp(v, 0, 1);

// Tanner Helland blackbody approximation (1000 K – 40000 K) -> sRGB [r, g, b] in 0..1.
export function kelvinToRGB(kelvin) {
  const temp = clamp(kelvin, 1000, 40000) / 100;
  let r, g, b;
  if (temp <= 66) {
    r = 255;
    g = clamp(99.4708025861 * Math.log(temp) - 161.1195681661, 0, 255);
    b = temp <= 19 ? 0 : clamp(138.5177312231 * Math.log(temp - 10) - 305.0447927307, 0, 255);
  } else {
    r = clamp(329.698727446 * Math.pow(temp - 60, -0.1332047592), 0, 255);
    g = clamp(288.1221695283 * Math.pow(temp - 60, -0.0755148492), 0, 255);
    b = 255;
  }
  return [r / 255, g / 255, b / 255];
}

export function kelvinToHex(kelvin) {
  const [r, g, b] = kelvinToRGB(kelvin);
  const h = v => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

// Three.js MeshPhysicalMaterial sheen darkens diffuse base energy by (1 - 0.157 * sheen * max(sheenColor)).
export function compensateSheenBase(rgb, sheen = 1, sheenColorRgb = [1, 1, 1]) {
  const maxSheen = Math.max(sheenColorRgb[0] || 0, sheenColorRgb[1] || 0, sheenColorRgb[2] || 0);
  const factor = Math.max(0.25, 1 - 0.157 * clamp01(sheen) * clamp01(maxSheen));
  return rgb.map(c => clamp01(c / factor));
}

// Three.js clamps clearcoatRoughness internally to >= 0.0525.
export function clampClearcoatRoughness(v) {
  return Math.max(0.0525, clamp01(v));
}

// Physical inverse-square scaling for PointLight / SpotLight when uniformly rescaling a scene by s.
export function rescalePunctualLight(intensity, distance, scale) {
  return { intensity: intensity * scale * scale, distance: distance * scale };
}

// Seven named lighting rigs shared conceptually with Blender kit.light_rig().
export const LIGHTING_PRESETS = Object.freeze({
  'studio-3pt': Object.freeze({
    background: '#0d1016',
    toneMapping: 'ACESFilmic',
    exposure: 1.0,
    envIntensity: 0.55,
    fog: null,
    lights: [
      { role: 'key', type: 'directional', azimuth: 45, elevation: 35, distMult: 5.5, kelvin: 5600, intensity: 2.6, castShadow: true },
      { role: 'fill', type: 'directional', azimuth: -50, elevation: 15, distMult: 5.5, kelvin: 6500, intensity: 0.85, castShadow: false },
      { role: 'rim', type: 'directional', azimuth: 160, elevation: 40, distMult: 5.5, kelvin: 5200, intensity: 2.1, castShadow: false },
      { role: 'ambient', type: 'hemisphere', skyColor: '#dbe7ff', groundColor: '#1b1d24', intensity: 0.25 },
    ],
  }),
  'reflective-strip': Object.freeze({
    background: '#08090c',
    toneMapping: 'ACESFilmic',
    exposure: 1.05,
    envIntensity: 0.22,
    fog: null,
    lights: [
      { role: 'key', type: 'rect', azimuth: 55, elevation: 18, distMult: 2.6, kelvin: 5800, intensity: 6.5, width: 0.65, height: 3.4 },
      { role: 'fill', type: 'rect', azimuth: -62, elevation: 12, distMult: 3.0, kelvin: 6600, intensity: 1.8, width: 0.45, height: 2.8 },
      { role: 'rim', type: 'rect', azimuth: 175, elevation: 68, distMult: 2.8, kelvin: 5500, intensity: 4.2, width: 2.6, height: 0.55 },
      { role: 'shadowKey', type: 'directional', azimuth: 50, elevation: 42, distMult: 5.5, kelvin: 5800, intensity: 0.9, castShadow: true },
    ],
  }),
  'deakins-single-key': Object.freeze({
    background: '#07090d',
    toneMapping: 'AgX',
    exposure: 1.0,
    envIntensity: 0.12,
    fog: { color: '#090c12', density: 0.035 },
    lights: [
      { role: 'key', type: 'directional', azimuth: 65, elevation: 28, distMult: 5.5, kelvin: 3200, intensity: 3.4, castShadow: true },
      { role: 'rim', type: 'directional', azimuth: -145, elevation: 22, distMult: 5.5, kelvin: 7800, intensity: 1.15, castShadow: false },
      { role: 'ambient', type: 'hemisphere', skyColor: '#24344d', groundColor: '#090a0e', intensity: 0.18 },
    ],
  }),
  'golden-backlight': Object.freeze({
    background: '#161117',
    toneMapping: 'ACESFilmic',
    exposure: 1.05,
    envIntensity: 0.35,
    fog: { color: '#24181a', density: 0.025 },
    lights: [
      { role: 'key', type: 'directional', azimuth: 145, elevation: 14, distMult: 6.0, kelvin: 3800, intensity: 3.6, castShadow: true },
      { role: 'fill', type: 'directional', azimuth: -25, elevation: 10, distMult: 5.0, kelvin: 3600, intensity: 1.0, castShadow: false },
      { role: 'ambient', type: 'hemisphere', skyColor: '#f5b880', groundColor: '#1d1624', intensity: 0.35 },
    ],
  }),
  'neon-wet-noir': Object.freeze({
    background: '#05060b',
    toneMapping: 'ACESFilmic',
    exposure: 1.1,
    envIntensity: 0.14,
    fog: { color: '#070812', density: 0.045 },
    lights: [
      { role: 'key', type: 'directional', azimuth: 60, elevation: 26, distMult: 5.0, color: '#ff3d9a', intensity: 3.0, castShadow: true },
      { role: 'fill', type: 'directional', azimuth: -65, elevation: 18, distMult: 5.0, color: '#22d3ee', intensity: 2.0, castShadow: false },
      { role: 'rim', type: 'directional', azimuth: 170, elevation: 38, distMult: 5.5, color: '#a8d5ff', intensity: 1.8, castShadow: false },
    ],
  }),
  'overcast-soft': Object.freeze({
    background: '#d9dfe7',
    toneMapping: 'Neutral',
    exposure: 1.0,
    envIntensity: 0.85,
    fog: null,
    lights: [
      { role: 'key', type: 'directional', azimuth: 20, elevation: 62, distMult: 6.0, kelvin: 6500, intensity: 1.65, castShadow: true },
      { role: 'fill', type: 'hemisphere', skyColor: '#eef3fa', groundColor: '#8d939c', intensity: 0.95 },
      { role: 'rim', type: 'directional', azimuth: -155, elevation: 30, distMult: 5.5, kelvin: 6800, intensity: 0.55, castShadow: false },
    ],
  }),
  'cel-anime-rim': Object.freeze({
    background: '#17213a',
    toneMapping: 'Neutral',
    exposure: 1.02,
    envIntensity: 0.32,
    fog: null,
    lights: [
      { role: 'key', type: 'directional', azimuth: 38, elevation: 50, distMult: 5.5, kelvin: 5500, intensity: 2.8, castShadow: true },
      { role: 'fill', type: 'hemisphere', skyColor: '#7ea2ff', groundColor: '#30244a', intensity: 0.65 },
      { role: 'rim', type: 'directional', azimuth: -150, elevation: 26, distMult: 5.5, color: '#fff3d6', intensity: 2.4, castShadow: false },
    ],
  }),
});

// Measured PBR starting priors (binary metalness: 0 dielectric, 1 conductor; never default #808080).
export const PBR_PRESETS = Object.freeze({
  'polished-metal': Object.freeze({ color: '#d8dde6', metalness: 1.0, roughness: 0.12, envMapIntensity: 1.2, texture: 'micro-roughness', roughVar: 0.05, normalScale: 0.06 }),
  'brushed-metal': Object.freeze({ color: '#cfd5df', metalness: 1.0, roughness: 0.34, anisotropy: 0.85, texture: 'brushed-metal', roughVar: 0.10, normalScale: 0.18 }),
  'anodized-alu': Object.freeze({ color: '#8f98a6', metalness: 1.0, roughness: 0.28, anisotropy: 0.25, texture: 'noise-bump', roughVar: 0.07, normalScale: 0.09 }),
  gold: Object.freeze({ color: '#f5cf72', metalness: 1.0, roughness: 0.22, texture: 'micro-roughness', roughVar: 0.06, normalScale: 0.06 }),
  copper: Object.freeze({ color: '#e28d6b', metalness: 1.0, roughness: 0.28, texture: 'micro-roughness', roughVar: 0.08, normalScale: 0.08 }),
  brass: Object.freeze({ color: '#d8b468', metalness: 1.0, roughness: 0.26, texture: 'brushed-metal', roughVar: 0.08, normalScale: 0.10 }),
  'painted-metal': Object.freeze({ color: '#3b5bfd', metalness: 0.0, roughness: 0.38, clearcoat: 0.85, clearcoatRoughness: 0.08, texture: 'micro-roughness', roughVar: 0.08, normalScale: 0.05 }),
  'glossy-plastic': Object.freeze({ color: '#e4e8f0', metalness: 0.0, roughness: 0.26, clearcoat: 0.25, clearcoatRoughness: 0.18, ior: 1.5, texture: 'micro-roughness', roughVar: 0.06, normalScale: 0.04 }),
  'matte-plastic': Object.freeze({ color: '#363b47', metalness: 0.0, roughness: 0.66, ior: 1.5, texture: 'noise-bump', roughVar: 0.09, normalScale: 0.10 }),
  'matte-rubber': Object.freeze({ color: '#24272e', metalness: 0.0, roughness: 0.86, ior: 1.48, texture: 'noise-bump', roughVar: 0.08, normalScale: 0.20 }),
  'ceramic-glaze': Object.freeze({ color: '#ebe6dc', metalness: 0.0, roughness: 0.24, clearcoat: 0.75, clearcoatRoughness: 0.08, texture: 'micro-roughness', roughVar: 0.06, normalScale: 0.07 }),
  'clear-glass': Object.freeze({ color: '#ffffff', metalness: 0.0, roughness: 0.05, transmission: 1.0, ior: 1.5, thickness: 0.4, opacity: 1.0, transparent: false, texture: null, roughVar: 0, normalScale: 0 }),
  'frosted-glass': Object.freeze({ color: '#eef4f8', metalness: 0.0, roughness: 0.48, transmission: 0.88, ior: 1.5, thickness: 0.5, opacity: 1.0, transparent: false, texture: 'noise-bump', roughVar: 0.06, normalScale: 0.12 }),
  'wood-raw': Object.freeze({ color: '#9c714c', metalness: 0.0, roughness: 0.72, texture: 'wood-grain', roughVar: 0.14, normalScale: 0.24 }),
  'wood-varnish': Object.freeze({ color: '#7d4f2c', metalness: 0.0, roughness: 0.38, clearcoat: 0.70, clearcoatRoughness: 0.12, texture: 'wood-grain', roughVar: 0.10, normalScale: 0.16 }),
  'concrete-stone': Object.freeze({ color: '#8d9094', metalness: 0.0, roughness: 0.84, texture: 'concrete-mottle', roughVar: 0.14, normalScale: 0.30 }),
  'fabric-matte': Object.freeze({ color: '#4c5b75', metalness: 0.0, roughness: 0.86, sheen: 0.65, sheenRoughness: 0.80, sheenColor: '#a6b6d0', texture: 'fabric-weave', roughVar: 0.10, normalScale: 0.28 }),
  velvet: Object.freeze({ color: '#6b1d3a', metalness: 0.0, roughness: 0.72, sheen: 1.0, sheenRoughness: 0.65, sheenColor: '#d97b9c', texture: 'fabric-weave', roughVar: 0.08, normalScale: 0.18 }),
  silk: Object.freeze({ color: '#d8c2a6', metalness: 0.0, roughness: 0.32, sheen: 0.85, sheenRoughness: 0.25, sheenColor: '#fff0db', anisotropy: 0.45, texture: 'fabric-weave', roughVar: 0.06, normalScale: 0.12 }),
  clay: Object.freeze({ color: '#c48668', metalness: 0.0, roughness: 0.88, specularIntensity: 0.25, texture: 'concrete-mottle', roughVar: 0.10, normalScale: 0.18 }),
  'puffy-soft': Object.freeze({ color: '#f3c6d3', metalness: 0.0, roughness: 0.42, sheen: 0.55, sheenRoughness: 0.60, sheenColor: '#ffffff', clearcoat: 0.20, clearcoatRoughness: 0.45, texture: 'micro-roughness', roughVar: 0.06, normalScale: 0.05 }),
  'skin-stylized': Object.freeze({ color: '#d9a384', metalness: 0.0, roughness: 0.50, clearcoat: 0.14, clearcoatRoughness: 0.38, texture: 'noise-bump', roughVar: 0.08, normalScale: 0.08 }),
});

function sphericalPos(target, azimuthDeg, elevationDeg, dist) {
  const az = azimuthDeg * DEG;
  const el = clamp(elevationDeg, -89, 89) * DEG;
  const ce = Math.cos(el);
  return [
    target[0] + Math.sin(az) * ce * dist,
    target[1] + Math.sin(el) * dist,
    target[2] + Math.cos(az) * ce * dist,
  ];
}

function resolveToneMapping(THREE, name) {
  if (name === 'AgX' && THREE.AgXToneMapping !== undefined) return THREE.AgXToneMapping;
  if (name === 'Neutral' && THREE.NeutralToneMapping !== undefined) return THREE.NeutralToneMapping;
  if (name === 'ACESFilmic' && THREE.ACESFilmicToneMapping !== undefined) return THREE.ACESFilmicToneMapping;
  return THREE.ACESFilmicToneMapping;
}

// Configure shadows, tone mapping, environment and a motivated lighting rig for Three.js r186.
export function setupLightingRig(THREE, scene, renderer, preset = 'studio-3pt', opts = {}) {
  const spec = LIGHTING_PRESETS[preset] || LIGHTING_PRESETS['studio-3pt'];
  const target = opts.target || [0, 0.8, 0];
  const radius = Math.max(0.2, opts.radius ?? 1.2);
  const shadowSize = opts.shadowMapSize ?? 2048;
  const intensityScale = opts.intensityScale ?? 1.0;

  if (renderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = resolveToneMapping(THREE, opts.toneMapping || spec.toneMapping);
    renderer.toneMappingExposure = opts.exposure ?? spec.exposure ?? 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  if (opts.background !== false) {
    scene.background = new THREE.Color(opts.background ?? spec.background);
  }
  if (spec.fog && opts.fog !== false) {
    scene.fog = new THREE.FogExp2(opts.fogColor ?? spec.fog.color, opts.fogDensity ?? spec.fog.density);
  } else if (opts.fog === false) {
    scene.fog = null;
  }

  let pmrem = null;
  let envRT = null;
  if (opts.RoomEnvironment && renderer && opts.environment !== false) {
    pmrem = new THREE.PMREMGenerator(renderer);
    const room = new opts.RoomEnvironment();
    envRT = pmrem.fromScene(room, 0.04);
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) scene.environmentIntensity = opts.envIntensity ?? spec.envIntensity ?? 0.5;
    if (typeof room.dispose === 'function') room.dispose();
    pmrem.dispose();
  }

  if (opts.RectAreaLightUniformsLib && typeof opts.RectAreaLightUniformsLib.init === 'function') {
    opts.RectAreaLightUniformsLib.init();
  }

  const group = new THREE.Group();
  group.name = `motlab-rig-${preset}`;
  const lights = {};

  for (const l of spec.lights) {
    const color = l.color || (l.kelvin ? kelvinToHex(l.kelvin) : '#ffffff');
    const dist = radius * (l.distMult ?? 5.0);
    let obj = null;

    if (l.type === 'hemisphere') {
      obj = new THREE.HemisphereLight(l.skyColor || '#ffffff', l.groundColor || '#222222', (l.intensity ?? 0.3) * intensityScale);
    } else if (l.type === 'rect' && THREE.RectAreaLight) {
      const w = (l.width ?? 1.0) * radius;
      const h = (l.height ?? 2.0) * radius;
      obj = new THREE.RectAreaLight(color, (l.intensity ?? 4.0) * intensityScale, w, h);
      const p = sphericalPos(target, l.azimuth ?? 45, l.elevation ?? 25, dist);
      obj.position.set(p[0], p[1], p[2]);
      obj.lookAt(target[0], target[1], target[2]);
    } else {
      obj = new THREE.DirectionalLight(color, (l.intensity ?? 2.0) * intensityScale);
      const p = sphericalPos(target, l.azimuth ?? 45, l.elevation ?? 35, dist);
      obj.position.set(p[0], p[1], p[2]);
      obj.target.position.set(target[0], target[1], target[2]);
      group.add(obj.target);

      if (l.castShadow) {
        const half = radius * (opts.shadowSpan ?? 1.65);
        obj.castShadow = true;
        obj.shadow.mapSize.set(shadowSize, shadowSize);
        obj.shadow.camera.left = -half;
        obj.shadow.camera.right = half;
        obj.shadow.camera.top = half;
        obj.shadow.camera.bottom = -half;
        obj.shadow.camera.near = Math.max(0.1, dist - radius * 3.2);
        obj.shadow.camera.far = dist + radius * 3.6;
        obj.shadow.bias = opts.shadowBias ?? -0.0002;
        obj.shadow.normalBias = opts.shadowNormalBias ?? 0.02;
        obj.shadow.radius = opts.shadowRadius ?? 4;
      }
    }

    if (obj) {
      obj.name = `rig-${l.role}`;
      group.add(obj);
      lights[l.role] = obj;
    }
  }

  scene.add(group);
  return {
    preset,
    group,
    lights,
    dispose() {
      scene.remove(group);
      if (envRT && typeof envRT.dispose === 'function') envRT.dispose();
    },
  };
}

// Deterministic periodic 2D hash & smooth value noise for seamless tileable procedural PBR maps.
function hash2(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileNoise2(u, v, px, py, seed) {
  const x = u * px;
  const y = v * py;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % px) + px) % px;
  const x1 = (x0 + 1) % px;
  const y0 = ((iy % py) + py) % py;
  const y1 = (y0 + 1) % py;
  const n00 = hash2(x0, y0, seed);
  const n10 = hash2(x1, y0, seed);
  const n01 = hash2(x0, y1, seed);
  const n11 = hash2(x1, y1, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileFbm(u, v, px, py, seed, octaves = 3) {
  let sum = 0, amp = 0.55, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += tileNoise2(u, v, px << o, py << o, seed + o * 53) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

// Generate tileable height field (0..1) deterministically in pure JS (testable in Node and browser).
export function generateHeightField(kind = 'micro-roughness', { size = 128, seed = 1 } = {}) {
  const data = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let h = 0.5;
      if (kind === 'brushed-metal') {
        h = tileFbm(u, v, 2, 48, seed, 3) * 0.75 + tileNoise2(u, v, 4, 96, seed + 19) * 0.25;
      } else if (kind === 'fabric-weave') {
        const freq = 24;
        const wx = Math.sin(u * Math.PI * 2 * freq);
        const wy = Math.sin(v * Math.PI * 2 * freq);
        const checker = Math.sin(u * Math.PI * freq) * Math.sin(v * Math.PI * freq) >= 0 ? 1 : -1;
        const weave = 0.5 + 0.3 * (checker > 0 ? wx : wy) + 0.12 * (checker > 0 ? wy : wx);
        h = clamp01(weave + (tileNoise2(u, v, 32, 32, seed) - 0.5) * 0.14);
      } else if (kind === 'wood-grain') {
        const warp = tileFbm(u, v, 3, 12, seed, 3) * 0.25;
        const ring = Math.sin((u * 8 + warp * 5) * Math.PI * 2) * 0.5 + 0.5;
        const pores = tileNoise2(u, v, 16, 64, seed + 7);
        h = clamp01(ring * 0.72 + pores * 0.28);
      } else if (kind === 'concrete-mottle') {
        const base = tileFbm(u, v, 6, 6, seed, 4);
        const pit = tileNoise2(u, v, 48, 48, seed + 31);
        h = clamp01(base * 0.82 - (pit > 0.88 ? 0.22 : 0) + pit * 0.18);
      } else if (kind === 'wet-asphalt') {
        const agg = tileFbm(u, v, 24, 24, seed, 3);
        const puddle = tileFbm(u, v, 4, 4, seed + 77, 2);
        h = puddle < 0.42 ? 0.15 : clamp01(0.45 + agg * 0.55);
      } else if (kind === 'noise-bump') {
        h = tileFbm(u, v, 16, 16, seed, 3);
      } else {
        // micro-roughness: low-frequency smudge + high-frequency micro grain
        h = tileFbm(u, v, 4, 4, seed, 2) * 0.65 + tileNoise2(u, v, 24, 24, seed + 13) * 0.35;
      }
      data[y * size + x] = clamp01(h);
    }
  }
  return data;
}

function makeCanvas(size) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(size, size);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  }
  return null;
}

// Build seamless procedural roughnessMap + OpenGL (+Y) normalMap (and optional sRGB albedo modulation) for Three.js.
export function proceduralTextureSet(THREE, kind = 'micro-roughness', opts = {}) {
  const size = opts.size ?? 256;
  const seed = opts.seed ?? 1;
  const repeat = opts.repeat ?? [2, 2];
  const baseRoughness = opts.baseRoughness ?? 0.5;
  const roughVar = opts.roughVar ?? 0.12;
  const strength = opts.strength ?? 1.8;
  const maxAnisotropy = opts.maxAnisotropy ?? 8;

  const rCanvas = makeCanvas(size);
  const nCanvas = makeCanvas(size);
  if (!rCanvas || !nCanvas) return null;

  const h = generateHeightField(kind, { size, seed });
  const rCtx = rCanvas.getContext('2d');
  const nCtx = nCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);
  const nImg = nCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const idx = y * size + x;
      const p4 = idx * 4;

      // Roughness map (linear NoColorSpace; shader multiplies roughness * roughnessMap.g, so store around 1.0 when caller keeps material.roughness = 1, OR encode direct value).
      // Encoding direct roughness value in [0..1] lets material.roughness = 1.0 read exact physical roughness cleanly.
      let rVal = clamp(baseRoughness + (h[idx] - 0.5) * 2 * roughVar, 0.04, 0.98);
      if (kind === 'wet-asphalt' && h[idx] < 0.2) rVal = 0.12;
      const rByte = Math.round(rVal * 255);
      rImg.data[p4] = rByte;
      rImg.data[p4 + 1] = rByte;
      rImg.data[p4 + 2] = rByte;
      rImg.data[p4 + 3] = 255;

      // OpenGL tangent normal (+Y up when CanvasTexture flipY = true):
      // nx = (H(x-1) - H(x+1)) / 2, ny = (H(y+1) - H(y-1)) / 2
      const dx = (h[y * size + xm] - h[y * size + xp]) * strength;
      const dy = (h[yp * size + x] - h[ym * size + x]) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      nImg.data[p4] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[p4 + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[p4 + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      nImg.data[p4 + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const setupTex = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  const roughnessMap = setupTex(rCanvas, false);
  const normalMap = setupTex(nCanvas, false);

  return {
    roughnessMap,
    normalMap,
    dispose() {
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

// Create a physically-grounded MeshPhysicalMaterial from a measured preset with optional procedural micro-detail.
export function pbrMaterial(THREE, preset = 'painted-metal', overrides = {}) {
  const base = PBR_PRESETS[preset] || PBR_PRESETS['painted-metal'];
  const params = {
    color: overrides.color ?? base.color,
    metalness: overrides.metalness ?? base.metalness,
    roughness: overrides.roughness ?? base.roughness,
  };

  if (overrides.ior ?? base.ior) params.ior = overrides.ior ?? base.ior;
  if (overrides.envMapIntensity ?? base.envMapIntensity) params.envMapIntensity = overrides.envMapIntensity ?? base.envMapIntensity;
  if (overrides.specularIntensity ?? base.specularIntensity) params.specularIntensity = overrides.specularIntensity ?? base.specularIntensity;
  if (overrides.anisotropy ?? base.anisotropy) params.anisotropy = overrides.anisotropy ?? base.anisotropy;

  const clearcoat = overrides.clearcoat ?? base.clearcoat ?? 0;
  if (clearcoat > 0) {
    params.clearcoat = clearcoat;
    params.clearcoatRoughness = clampClearcoatRoughness(overrides.clearcoatRoughness ?? base.clearcoatRoughness ?? 0.1);
  }

  const transmission = overrides.transmission ?? base.transmission ?? 0;
  if (transmission > 0) {
    params.transmission = transmission;
    params.thickness = overrides.thickness ?? base.thickness ?? 0.4;
    params.opacity = 1.0;
    params.transparent = false;
  }

  const sheen = overrides.sheen ?? base.sheen ?? 0;
  if (sheen > 0) {
    const sheenColor = new THREE.Color(overrides.sheenColor ?? base.sheenColor ?? '#ffffff');
    params.sheen = sheen;
    params.sheenRoughness = overrides.sheenRoughness ?? base.sheenRoughness ?? 0.7;
    params.sheenColor = sheenColor;
    if (overrides.compensateSheen !== false) {
      const c = new THREE.Color(params.color);
      const comp = compensateSheenBase([c.r, c.g, c.b], sheen, [sheenColor.r, sheenColor.g, sheenColor.b]);
      params.color = new THREE.Color(comp[0], comp[1], comp[2]);
    }
  }

  const useDetail = overrides.detail ?? (base.texture != null);
  let textures = null;
  if (useDetail && (overrides.texture ?? base.texture)) {
    textures = proceduralTextureSet(THREE, overrides.texture ?? base.texture, {
      size: overrides.textureSize ?? 256,
      seed: overrides.seed ?? 1,
      repeat: overrides.repeat ?? [2, 2],
      baseRoughness: params.roughness,
      roughVar: overrides.roughVar ?? base.roughVar ?? 0.10,
      strength: overrides.normalStrength ?? 1.8,
      maxAnisotropy: overrides.maxAnisotropy ?? 8,
    });
    if (textures) {
      params.roughness = 1.0; // exact roughness values are baked directly into roughnessMap
      params.roughnessMap = textures.roughnessMap;
      params.normalMap = textures.normalMap;
      const ns = overrides.normalScale ?? base.normalScale ?? 0.12;
      params.normalScale = new THREE.Vector2(ns, ns);
    }
  }

  const mat = new THREE.MeshPhysicalMaterial(params);
  mat.userData.motlabPreset = preset;
  if (textures) mat.userData.motlabTextures = textures;
  return mat;
}

// Inspect a Three.js scene and renderer for common 3D lookdev/PBR/shadow traps.
export function auditScene3D(scene, renderer) {
  const issues = [];
  let lights = 0;
  let shadowCasters = 0;
  let shadowReceivers = 0;
  let colorMapsNotSRGB = 0;
  let dataMapsTaggedSRGB = 0;
  let invalidSheen = 0;
  let midMetalnessWithoutMap = 0;

  const isSRGB = tex => tex && (tex.colorSpace === 'srgb' || tex.colorSpace === 'srgb-linear');

  if (scene && typeof scene.traverse === 'function') {
    scene.traverse(o => {
      if (o.isLight) lights++;
      if (o.isMesh) {
        if (o.castShadow) shadowCasters++;
        if (o.receiveShadow) shadowReceivers++;
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        for (const m of mats) {
          if (!m) continue;
          for (const k of ['map', 'emissiveMap', 'sheenColorMap']) {
            if (m[k] && m[k].colorSpace !== 'srgb') {
              colorMapsNotSRGB++;
              issues.push(`${o.name || 'mesh'}.${k} should use SRGBColorSpace (got "${m[k].colorSpace}")`);
            }
          }
          for (const k of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'displacementMap']) {
            if (m[k] && isSRGB(m[k])) {
              dataMapsTaggedSRGB++;
              issues.push(`${o.name || 'mesh'}.${k} must use NoColorSpace, not "${m[k].colorSpace}"`);
            }
          }
          if (m.sheen > 0 && m.sheenColor && m.sheenColor.r === 0 && m.sheenColor.g === 0 && m.sheenColor.b === 0) {
            invalidSheen++;
            issues.push(`${o.name || 'mesh'} sets sheen=${m.sheen} with black sheenColor (no visible effect)`);
          }
          if (typeof m.metalness === 'number' && m.metalness > 0.15 && m.metalness < 0.85 && !m.metalnessMap) {
            midMetalnessWithoutMap++;
            issues.push(`${o.name || 'mesh'} has intermediate metalness=${m.metalness.toFixed(2)} without a metalnessMap`);
          }
        }
      }
    });
  }

  const hasEnvironment = Boolean(scene?.environment);
  const shadowMapEnabled = Boolean(renderer?.shadowMap?.enabled);
  const toneMapping = renderer?.toneMapping ?? 0;

  if (lights === 0 && !hasEnvironment) issues.push('Scene has neither lights nor an environment map');
  if (renderer && !shadowMapEnabled) issues.push('renderer.shadowMap.enabled is false');
  if (renderer && toneMapping === 0) issues.push('renderer.toneMapping is NoToneMapping');
  if (shadowMapEnabled && shadowCasters === 0) issues.push('No mesh has castShadow=true');

  return {
    ok: issues.length === 0,
    lights,
    hasEnvironment,
    shadowMapEnabled,
    shadowCasters,
    shadowReceivers,
    toneMapping,
    colorMapsNotSRGB,
    dataMapsTaggedSRGB,
    invalidSheen,
    midMetalnessWithoutMap,
    issues,
  };
}
