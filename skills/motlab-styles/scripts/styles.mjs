#!/usr/bin/env node
// Search, browse, auto-pick and compose motlab-styles (4,950+ permissive open-source animation styles).
// Zero external dependencies; runs standalone (`node styles.mjs ...`) and through `motlab styles ...`.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = resolve(HERE, '..');
const CATALOG_DIR = join(SKILL_ROOT, 'catalog');

const USAGE = `motlab styles: browse, search, auto-pick and combine ready-made animation styles.

  motlab styles families [--json]                                  list all 13 style families and counts
  motlab styles browse <family> [--slot s] [--engine e] [--limit 30] [--page 1] [--json]
                                                                   browse styles inside one family (id, number or keyword)
  motlab styles search <query> [--family f] [--slot s] [--engine e] [--limit 12] [--json]
                                                                   search across all catalogued styles (EN & ID keywords)
  motlab styles show <id> [id2 ...] [--json]                       full numeric rules, template, guide and source credit
  motlab styles pick <brief> [--orient 16:9|9:16|1:1] [--json]     auto-pick & combine the best style stack for a video brief
  motlab styles compose <id1> <id2> [...] [--json]                 combine multiple styles with automatic conflict resolution
  motlab styles stats [--json]                                     counts by family, slot, engine and verified licence

Slots: full, surface, structure, motion, type, fx, finish`;

// Lightweight EN + ID creative synonym expansion for natural briefs
const SYNONYMS = {
  iklan: ['ad', 'promo', 'brand', 'launch', 'morph'],
  produk: ['product', 'promo', 'saas', 'ui', 'showcase'],
  promosi: ['promo', 'ad', 'launch', 'brand'],
  vertikal: ['vertical', '9:16', 'reel', 'shorts', 'portrait'],
  potret: ['portrait', '9:16', 'vertical', 'reel'],
  reels: ['reel', '9:16', 'vertical', 'shorts', 'kinetic'],
  tiktok: ['reel', '9:16', 'vertical', 'shorts', 'captions'],
  edukasi: ['explainer', 'education', 'diagram', 'whiteboard', 'manim'],
  penjelasan: ['explainer', 'diagram', 'vox', 'whiteboard'],
  matematika: ['math', 'manim', '3b1b', 'equation', 'geometry'],
  grafik: ['chart', 'dataviz', 'bar', 'diagram', 'infographic'],
  kertas: ['paper', 'papercut', 'papercraft', 'collage', 'risograph'],
  sketsa: ['sketch', 'excalidraw', 'rough', 'hand-drawn', 'whiteboard'],
  gambar: ['hand-drawn', 'illustration', 'sketch', 'painterly'],
  tangan: ['hand-drawn', 'handwriting', 'sketch', 'whiteboard'],
  komik: ['comic', 'manga', 'diary', 'halftone', 'anime'],
  anime: ['anime', 'cel', 'toon', 'sakura', 'japanese'],
  cat: ['watercolor', 'oil', 'painterly', 'brush'],
  tinta: ['ink', 'shuimo', 'calligraphy', 'risograph'],
  jadul: ['retro', 'crt', 'vhs', 'win98', 'pixel', '8-bit'],
  lawas: ['retro', 'crt', 'vhs', 'analog', 'old-film'],
  piksel: ['pixel', 'pixel-art', '8-bit', 'sprite', 'dither'],
  kode: ['code', 'shiki', 'terminal', 'vhs', 'developer', 'syntax'],
  coding: ['code', 'shiki', 'terminal', 'vhs', 'developer', 'syntax'],
  koding: ['code', 'shiki', 'terminal', 'vhs', 'developer', 'syntax'],
  musik: ['music', 'audio', 'beat', 'waveform', 'spectrum', 'milkdrop'],
  lagu: ['music', 'audio', 'lyric', 'waveform', 'spectrum'],
  suara: ['audio', 'voice', 'siriwave', 'waveform', 'podcast'],
  kaca: ['glass', 'liquid-glass', 'refraction', 'aero'],
  logam: ['metal', 'liquid-metal', 'chrome', 'mercury'],
  api: ['fire', 'ember', 'sparks', 'vfx', 'particles'],
  air: ['water', 'ripple', 'fluid', 'liquid', 'wave'],
  tulisan: ['text', 'type', 'typography', 'kinetic', 'handwriting'],
  teks: ['text', 'type', 'typography', 'kinetic', 'captions'],
  transisi: ['transition', 'gl-transition', 'wipe', 'morph', 'warp'],
  partikel: ['particles', 'confetti', 'fireworks', 'dust', 'swarm'],
  cyberpunk: ['cyberpunk', 'neon', 'glitch', 'crt', 'matrix', 'hud', 'terminal'],
  futuristik: ['futuristic', 'hud', 'sci-fi', 'hologram', 'cyberpunk', 'neon'],
  minimalis: ['minimal', 'editorial', 'swiss', 'calm', 'clean'],
  mewah: ['luxury', 'editorial', 'codrops', 'gold', 'serif', 'calm'],
  halus: ['smooth', 'calm', 'editorial', 'fluid', 'glide'],
  cepat: ['snappy', 'punch', 'fast', 'reel', 'spring'],
  peta: ['map', 'globe', 'city', 'cartography', 'geospatial'],
  bumi: ['globe', 'earth', 'world', '3d'],
  selebrasi: ['confetti', 'fireworks', 'celebration', 'burst'],
  cetak: ['print', 'risograph', 'halftone', 'editorial', 'mono'],
  brutalis: ['neobrutalism', 'brutalism', 'bold', 'hard-shadow'],
  kamera: ['camera', 'angle', 'lens', 'orbit', 'dolly', 'cinematography', '3d'],
  sudut: ['angle', 'camera', 'three-quarter', 'cinematography'],
  angle: ['angle', 'camera', 'three-quarter', 'cinematography'],
  overhead: ['overhead', 'top-down', 'flatlay', 'knolling'],
  lensa: ['lens', '85mm', '50mm', '35mm', '24mm', '135mm', 'macro', 'telephoto'],
  pencahayaan: ['lighting', 'lighting-rig', 'studio', 'key', 'rim', 'deakins', 'cinematic'],
  cahaya: ['lighting', 'lighting-rig', 'studio', 'rim', 'backlight', 'volumetric'],
  lighting: ['lighting', 'lighting-rig', 'studio', 'deakins', 'rim', 'reflective'],
  bayangan: ['shadow', 'low-key', 'chiaroscuro', 'dramatic', 'lighting'],
  tekstur: ['texture', 'pbr', 'material', 'brushed', 'wood', 'concrete', 'fabric'],
  texture: ['texture', 'pbr', 'material', 'roughness', 'normal', 'micro'],
  material: ['material', 'pbr', 'texture', 'metal', 'glass', 'ceramic', 'fabric'],
  pbr: ['pbr', 'material', 'texture', 'metal', 'roughness', 'lookdev'],
  blender: ['blender', 'cycles', 'photoreal', 'agx', 'lookdev', '3d'],
  sinematik: ['cinematic', 'deakins', 'lighting', 'camera', 'dolly', 'dramatic'],
  cinematic: ['cinematic', 'deakins', 'lighting', 'camera', 'dolly', 'dramatic'],
  dramatis: ['dramatic', 'deakins', 'chiaroscuro', 'low-key', 'single-key', 'low-angle'],
  realistis: ['photoreal', 'pbr', 'cycles', 'blender', 'studio', 'material'],
  studio: ['studio', '3-point', 'reflective', 'softbox', 'product', 'lighting'],
  keramik: ['ceramic', 'porcelain', 'glaze', 'pbr'],
  kayu: ['wood', 'timber', 'grain', 'varnish', 'pbr'],
  beton: ['concrete', 'stone', 'weathered', 'pbr'],
  '2.5d': ['2.5d', 'gl3d', 'multiplane', 'parallax', 'cards', 'depth'],
  '25d': ['2.5d', 'gl3d', 'multiplane', 'parallax', 'cards', 'depth'],
  parallax: ['parallax', 'multiplane', '2.5d', 'depth', 'layers'],
  paralaks: ['parallax', 'multiplane', '2.5d', 'depth', 'layers'],
  kartu: ['card', 'cards', 'gl3d', '2.5d', 'bevel', 'ui'],
  sorot: ['spotlight', 'sweep', 'shafts', 'lighting', 'dramatic'],
  kilau: ['sheen', 'sweep', 'bevel', 'foil', 'brushed'],
  '9:16': ['9:16', 'vertical', 'reel', 'shorts', 'portrait'],
  '16:9': ['16:9', 'landscape', 'widescreen'],
  '1:1': ['1:1', 'square'],
};

const CORE_BOOST_IDS = new Set([
  'ad-morph', 'pixel-art', 'kinetic-reel', 'manim-3b1b-explainer', 'motion-canvas-tech-explainer',
  'excalidraw-whiteboard-sketch', 'vox-editorial-explainer', 'risograph-spot-overprint',
  'mono-ink-halftone-editorial', 'popup-papercraft-hinge', 'cut-paper-parallax-reel',
  'halftone-paper-collage-broll', 'whiteboard-ink-to-color-stream', 'blueprint-pen-plotter',
  'zdog-flat-round-3d', 'isometric-anatomy-cutaway', 'anime-cel-toon-3d', 'sakura-crossing-anime-3d',
  'win98-retro-desktop', 'nes-8bit-retro-ui', 'mac-system7-monochrome', 'vhs-clean-cli-terminal',
  'matrix-digital-code-rain', 'crt-electron-beam-phosphor', 'ps1-psx-affine-jitter', 'bayer-ordered-dither-4x4',
  'liquid-glass-refraction', 'liquid-metal-chrome-mercury', 'webgl-navier-fluid-neon', 'canvas-confetti-celebration',
  'neobrutalism-bold-blocks', 'shiki-code-magic-move', 'codehike-spotlight-walkthrough', 'tegaki-fluid-handwriting',
  'number-flow-spring-odometer', 'cobe-glowing-dot-globe', 'vizzu-chart-morph-story', 'echarts-bar-chart-race',
  'datav-scifi-hud-command', 'siriwave-multi-curve-voice', 'wavesurfer-bar-waveform', 'cava-vertical-spectrum-eq',
  'film-grain-16mm-organic', 'glitch-rgb-slice-hit', 'spring-snappy-ui', 'spring-molasses-luxury',
  'spring-wobbly-playful', 'anti-slop-cinematic-polish', 'codrops-blur-to-sharp-type', 'codrops-lcd-type-shuffle',
  'rough-annot-highlight', 'rough-annot-underline', 'brush-watercolor-bleed', 'gen-swiss-poster-typo',
  'gen-bauhaus-grid-blocks', 'three-glass-transmission-studio', 'three-matte-clay-minimal',
  'cam3d-three-quarter-hero-85mm', 'cam3d-low-angle-hero-push', 'cam3d-product-orbit-85mm',
  'cam3d-dolly-zoom-vertigo', 'cam3d-overhead-flatlay-crane', 'cam3d-macro-detail-slider-105mm',
  'light3d-studio-3pt-clean', 'light3d-reflective-strip-luxury', 'light3d-deakins-single-key',
  'light3d-golden-backlight-rim', 'light3d-neon-wet-noir', 'light3d-overcast-catalog-soft',
  'pbr-brushed-metal-anisotropic', 'pbr-painted-metal-carcoat', 'pbr-ceramic-clearcoat-glaze',
  'pbr-frosted-glass-etched', 'pbr-velvet-deep-sheen', 'pbr-matte-clay-microbump',
  'blender-cycles-product-studio', 'blender-cycles-reflective-strip', 'blender-cycles-deakins-noir',
  'blender-pbr-neutral-turntable',
  'cam25d-multiplane-parallax-slider', 'cam25d-multiplane-dolly-zoom-vertigo', 'cam25d-gl3d-card-orbit-85mm',
  'cam25d-gl3d-low-hero-cards', 'cam25d-cloner-depth-echo',
  'light2d-spotlight-pendulum-sweep', 'light2d-sheen-sweep-crown', 'light2d-deakins-window-shafts',
  'light2d-golden-violet-shadows', 'light2d-studio-3pt-gl3d-cards',
  'tex2d-tactile-paper-cardstock', 'tex2d-brushed-foil-card', 'tex2d-frosted-glass-panel',
]);

let _indexCache = null;
const _famCache = new Map();

export function loadIndex() {
  if (!_indexCache) _indexCache = JSON.parse(readFileSync(join(CATALOG_DIR, 'index.json'), 'utf8'));
  return _indexCache;
}

export function resolveFamily(ref) {
  if (!ref) return null;
  const idx = loadIndex();
  const q = ref.toLowerCase().trim();
  return idx.families.find(f =>
    f.id === q ||
    f.id.startsWith(`${q.padStart(2, '0')}-`) ||
    f.id.includes(q) ||
    f.name.toLowerCase().includes(q)
  ) || null;
}

export function loadFamilyStyles(familyId) {
  if (!_famCache.has(familyId)) {
    const f = loadIndex().families.find(x => x.id === familyId);
    if (!f) return [];
    _famCache.set(familyId, JSON.parse(readFileSync(join(CATALOG_DIR, f.file), 'utf8')));
  }
  return _famCache.get(familyId);
}

export function loadAllStyles() {
  const idx = loadIndex();
  const out = [];
  for (const f of idx.families) out.push(...loadFamilyStyles(f.id));
  return out;
}

export function findStyleById(id) {
  const target = id.toLowerCase().trim();
  const flat = target.replace(/-/g, '');
  const all = loadAllStyles();
  return all.find(s => s.id === target)
    || all.find(s => s.id.replace(/-/g, '') === flat)
    || all.find(s => s.id.endsWith(`-${target}`))
    || null;
}

function tokenize(query) {
  const raw = query.toLowerCase().replace(/[^a-z0-9:_-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const expanded = new Set();
  for (const tok of raw) {
    expanded.add(tok);
    if (SYNONYMS[tok]) for (const s of SYNONYMS[tok]) expanded.add(s);
    if (tok.length > 4 && tok.endsWith('s')) expanded.add(tok.slice(0, -1));
  }
  return { raw, expanded: [...expanded] };
}

export function searchStyles(query, { family = null, slot = null, engine = null, limit = 12 } = {}) {
  const famObj = family ? resolveFamily(family) : null;
  const pool = famObj ? loadFamilyStyles(famObj.id) : loadAllStyles();
  const { raw, expanded } = tokenize(query || '');
  const qNorm = (query || '').toLowerCase().trim();

  const scored = [];
  for (const s of pool) {
    if (slot && s.slot !== slot) continue;
    if (engine && s.engine !== engine) continue;
    let score = 0;
    const idLow = s.id.toLowerCase();
    const idFlat = idLow.replace(/-/g, '');
    const nameLow = s.name.toLowerCase();
    const sumLow = s.summary.toLowerCase();
    const tagSet = new Set(s.tags.map(t => t.toLowerCase()));
    const qFlat = qNorm.replace(/-/g, '');

    if (qNorm && (idLow === qNorm || idFlat === qFlat)) score += 120;
    else if (qNorm && (idLow.includes(qNorm) || (qFlat.length >= 4 && idFlat.includes(qFlat)))) score += 45;
    if (qNorm && nameLow.includes(qNorm)) score += 35;

    let rawHits = 0;
    for (const tok of raw) {
      const tokFlat = tok.replace(/-/g, '');
      let hit = false;
      if (idLow.includes(tok) || (tokFlat.length >= 4 && idFlat.includes(tokFlat))) { score += 18; hit = true; }
      if (nameLow.includes(tok)) { score += 14; hit = true; }
      if (tagSet.has(tok)) { score += 12; hit = true; }
      else if (sumLow.includes(tok)) { score += 5; hit = true; }
      if (hit) rawHits++;
    }
    for (const tok of expanded) {
      if (raw.includes(tok)) continue;
      if (idLow.includes(tok)) score += 10;
      else if (tagSet.has(tok)) score += 8;
      else if (nameLow.includes(tok)) score += 7;
      else if (sumLow.includes(tok)) score += 3;
    }
    if (score <= 0) continue;
    if (raw.length > 1 && rawHits >= Math.min(raw.length, 3)) score += 18;
    if (CORE_BOOST_IDS.has(s.id)) score += 14;
    scored.push({ style: s, score });
  }
  scored.sort((a, b) => b.score - a.score || a.style.id.localeCompare(b.style.id));
  return scored.slice(0, limit).map(x => ({ ...x.style, _score: x.score }));
}

// Conflict rules & Composable Style Stack merger
const HARD_PIXEL_RE = /(pixel|8bit|nes|ascii|1-bit|bayer)/i;
const SOFT_BLUR_RE = /(motion-blur|gaussian-blur|soft-glow|bloom|blur)/i;

export function composeStyles(ids) {
  const styles = [];
  const missing = [];
  for (const id of ids) {
    const s = findStyleById(id);
    if (s) styles.push(s);
    else missing.push(id);
  }
  if (missing.length) throw new Error(`Unknown style id(s): ${missing.join(', ')}. Run "motlab styles search <query>" to find valid ids.`);
  if (!styles.length) throw new Error('compose needs at least one style id.');

  const slots = { full: null, surface: null, structure: null, motion: null, type: null, fx: [], finish: [] };
  const warnings = [];
  const resolutions = [];

  for (const s of styles) {
    if (s.slot === 'full') {
      if (slots.full) warnings.push(`Multiple full styles ("${slots.full.id}" and "${s.id}"): keeping "${slots.full.id}" as base and layering "${s.id}" accents.`);
      else slots.full = s;
    } else if (s.slot === 'surface') {
      if (slots.surface) {
        warnings.push(`Competing surfaces ("${slots.surface.id}" vs "${s.id}"): keeping "${slots.surface.id}" as dominant surface; use "${s.id}" only for a separate scene.`);
      } else slots.surface = s;
    } else if (s.slot === 'structure') {
      if (slots.structure) warnings.push(`Multiple structure styles ("${slots.structure.id}" vs "${s.id}"): keeping "${slots.structure.id}" for shot pacing.`);
      else slots.structure = s;
    } else if (s.slot === 'motion') {
      if (slots.motion) warnings.push(`Multiple motion curves ("${slots.motion.id}" vs "${s.id}"): "${s.id}" overrides easing parameters.`);
      slots.motion = s;
    } else if (s.slot === 'type') {
      if (slots.type) warnings.push(`Multiple type styles ("${slots.type.id}" vs "${s.id}"): keeping "${slots.type.id}" for primary headlines.`);
      else slots.type = s;
    } else if (s.slot === 'fx') {
      slots.fx.push(s);
    } else if (s.slot === 'finish') {
      slots.finish.push(s);
    }
  }

  // Automatic technical conflict detection & resolution
  const activeAll = styles;
  const hasHardPixel = activeAll.some(s => HARD_PIXEL_RE.test(s.id) || (s.conflicts || []).includes('motion-blur'));
  const hasNoCutMorph = activeAll.some(s => s.id === 'ad-morph' || (s.conflicts || []).includes('shader-transition-cut'));
  const hasSteppedSurface = activeAll.some(s => (s.params?.poseFps || 0) > 0 && (s.params?.poseFps || 99) <= 12);

  if (hasHardPixel) {
    const blurOffenders = activeAll.filter(s => SOFT_BLUR_RE.test(s.id) || (s.conflicts || []).includes('hard-pixel-grid'));
    if (blurOffenders.length) {
      resolutions.push(`Hard pixel/ASCII surface wins over soft blur/glow (${blurOffenders.map(x => x.id).join(', ')}): disable motionBlur, Gaussian blur and anti-aliased text; keep pixels/glyphs crisp.`);
    }
  }
  if (hasNoCutMorph) {
    const transOffenders = slots.fx.filter(s => s.tags.includes('gl-transition') || s.id.startsWith('glt-'));
    if (transOffenders.length) {
      resolutions.push(`No-cut morph ("ad-morph") conflicts with shader cuts (${transOffenders.map(x => x.id).join(', ')}): drop shader transitions between morphing shots and keep shape carry-over.`);
    }
  }
  if (hasSteppedSurface && slots.motion) {
    resolutions.push(`Stepped handmade surface (${activeAll.find(s => s.params?.poseFps)?.params?.poseFps} pose steps/s) paired with "${slots.motion.id}": keep character/draw poses stepped while camera pans smoothly at 60 fps.`);
  }
  if (slots.finish.length > 2) {
    warnings.push(`${slots.finish.length} finish layers stacked (${slots.finish.map(x => x.id).join(', ')}): cap active post-FX overlays to at most 2 per scene to prevent visual clutter.`);
  }
  const lightRigs = activeAll.filter(s => (s.conflicts || []).includes('competing-lighting-rig') || (s.tags || []).includes('lighting-rig'));
  if (lightRigs.length > 1) {
    const kept = lightRigs[0];
    const dropped = lightRigs.slice(1);
    resolutions.push(`Competing 3D lighting rigs (${lightRigs.map(x => x.id).join(' vs ')}): keeping "${kept.id}" as active rig; use ${dropped.map(x => `"${x.id}"`).join(', ')} in a separate shot.`);
    slots.finish = slots.finish.filter(s => s.id === kept.id || !dropped.some(d => d.id === s.id));
  }
  if (slots.fx.length > 3) {
    warnings.push(`${slots.fx.length} FX layers stacked: keep at most 1 ambient backdrop + 1 transition + 1 payoff accent active at a time.`);
  }

  // Merge numeric params lowest-priority first so higher-precedence slots win:
  // finish -> fx -> type -> motion -> structure -> full -> surface
  const order = [...slots.finish, ...slots.fx, slots.type, slots.motion, slots.structure, slots.full, slots.surface].filter(Boolean);
  const mergedParams = {};
  for (const s of order) Object.assign(mergedParams, s.params || {});
  // Preserve slot-owned specialties where explicitly defined
  if (slots.structure?.params?.canvas) mergedParams.canvas = slots.structure.params.canvas;
  if (slots.structure?.params?.safeZone) mergedParams.safeZone = slots.structure.params.safeZone;
  if (slots.motion?.params?.ease) mergedParams.ease = slots.motion.params.ease;
  if (hasHardPixel) {
    mergedParams.motionBlur = false;
    mergedParams.imageSmoothing = false;
  }

  const primary = slots.surface || slots.full || slots.structure || styles[0];
  const guides = [...new Set(styles.map(s => s.guide))];
  const templates = [...new Set([primary.template, ...styles.map(s => s.template)])].slice(0, 3);
  const credits = [...new Map(styles.map(s => [s.source.repo, s.source])).values()];

  return {
    stack: {
      full: slots.full?.id || null,
      surface: slots.surface?.id || null,
      structure: slots.structure?.id || null,
      motion: slots.motion?.id || null,
      type: slots.type?.id || null,
      fx: slots.fx.map(x => x.id),
      finish: slots.finish.map(x => x.id),
    },
    styles: styles.map(s => ({ id: s.id, name: s.name, slot: s.slot, engine: s.engine, summary: s.summary, source: s.source })),
    resolvedParams: mergedParams,
    primaryTemplate: primary.template,
    templates,
    guides,
    resolutions,
    warnings,
    credits,
    precedence: 'User references & notes > surface > structure > motion / type > fx / finish',
  };
}

export function pickForBrief(brief, { orient = null } = {}) {
  const low = (brief || '').toLowerCase();
  const detectedOrient = orient || (
    /\b(9:16|vertical|vertikal|portrait|potret|reel|reels|shorts|tiktok)\b/.test(low) ? '9:16'
      : /\b(1:1|square|persegi)\b/.test(low) ? '1:1' : '16:9'
  );

  // Pull top candidates across the catalog
  const topAll = searchStyles(brief, { limit: 60 });
  const topScore = topAll[0]?._score || 0;
  const chosen = [];
  const chosenIds = new Set();
  const pickOne = (pred) => {
    const hit = topAll.find(s => !chosenIds.has(s.id) && pred(s));
    if (hit) { chosen.push(hit); chosenIds.add(hit.id); }
    return hit;
  };

  // 1. Primary visual look: pick a `full` style ONLY if it is genuinely near the top of the query (not a single-word 'reel' false match)
  const bestSurface = topAll.find(s => s.slot === 'surface');
  const bestFull = topAll.find(s => s.slot === 'full' && s._score >= Math.max(36, topScore * 0.72));
  if (bestSurface && (!bestFull || bestSurface._score >= bestFull._score - 4)) {
    chosen.push(bestSurface); chosenIds.add(bestSurface.id);
  }
  if (bestFull && !chosenIds.has(bestFull.id)) {
    // Do not pull in an unrelated surface-heavy full preset like cut-paper when a distinct surface already won
    const isMediumFull = /(pixel|paper|manim|vox)/i.test(bestFull.id);
    if (!chosen.some(c => c.slot === 'surface') || !isMediumFull) {
      chosen.push(bestFull); chosenIds.add(bestFull.id);
    }
  }

  // 2. Structure & pacing: honor 9:16 safe-zone reel framing when vertical, else pick top structure
  const isCamStyle = id => id.startsWith('cam3d-') || id.startsWith('cam25d-');
  const bestCam = topAll.find(s => isCamStyle(s.id) && s._score >= Math.max(26, topScore * 0.45));
  const hasFullStructure = chosen.some(c => c.slot === 'full' || c.slot === 'structure');
  if (detectedOrient === '9:16' && !chosenIds.has('kinetic-reel')) {
    const kr = findStyleById('kinetic-reel');
    if (kr) { chosen.push({ ...kr, slot: chosen.some(c => c.slot === 'full') ? 'structure' : 'full', _score: 40 }); chosenIds.add(kr.id); }
  } else if (!hasFullStructure) {
    pickOne(s => s.slot === 'structure' && s._score >= Math.max(24, topScore * 0.45) && (!isCamStyle(s.id) || s.id === bestCam?.id));
  }

  // 3. Secondary composable layers (only add when strongly matched to the brief — no random weak matches)
  const minSecondary = Math.max(26, topScore * 0.45);
  pickOne(s => s.slot === 'type' && s._score >= minSecondary && !/newsletter/i.test(s.id));
  pickOne(s => s.slot === 'motion' && s._score >= minSecondary && (!isCamStyle(s.id) || !chosen.some(c => isCamStyle(c.id))));
  pickOne(s => s.slot === 'fx' && s._score >= Math.max(30, topScore * 0.50) && !/promo-code|coupon|pricing/i.test(s.id));
  const finishHit = topAll.find(s =>
    s.slot === 'finish' &&
    !chosenIds.has(s.id) &&
    s._score >= minSecondary &&
    !(chosen.some(c => HARD_PIXEL_RE.test(c.id)) && SOFT_BLUR_RE.test(s.id))
  );
  if (finishHit) { chosen.push(finishHit); chosenIds.add(finishHit.id); }

  // Fallback if query was super generic
  if (!chosen.length) {
    const fallbackId = detectedOrient === '9:16' ? 'kinetic-reel' : 'ad-morph';
    chosen.push(findStyleById(fallbackId));
    chosenIds.add(fallbackId);
  }
  if (!chosen.some(s => s.slot === 'motion')) {
    const defMotion = findStyleById('anti-slop-cinematic-polish');
    if (defMotion && !chosenIds.has(defMotion.id)) { chosen.push(defMotion); chosenIds.add(defMotion.id); }
  }

  const composed = composeStyles(chosen.map(s => s.id));
  const alternatives = topAll
    .filter(s => !chosenIds.has(s.id) && (s.slot === 'full' || s.slot === 'surface' || s.slot === 'structure'))
    .slice(0, 4)
    .map(s => ({ id: s.id, name: s.name, slot: s.slot, family: s.family, summary: s.summary }));

  return {
    brief,
    orientation: detectedOrient,
    canvas: detectedOrient === '9:16' ? '1080x1920' : detectedOrient === '1:1' ? '1080x1080' : '1920x1080',
    recommended: composed,
    alternatives,
  };
}

function printStyleLine(s) {
  console.log(`  ${s.id.padEnd(36)} [${s.slot.padEnd(9)} | ${s.engine.padEnd(8)}]  ${s.name}  (${s.source.repo}, ${s.source.license})`);
  console.log(`      ${s.summary}`);
}

export function runStylesCli(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      family: { type: 'string', short: 'f' },
      slot: { type: 'string', short: 's' },
      engine: { type: 'string', short: 'e' },
      orient: { type: 'string' },
      limit: { type: 'string', short: 'n' },
      page: { type: 'string', short: 'p' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  const [cmd, ...args] = positionals;
  if (o.help || !cmd || cmd === 'help') { console.log(USAGE); return 0; }
  const limit = Math.max(1, Math.min(200, Number(o.limit || (cmd === 'browse' ? 30 : 12))));
  const page = Math.max(1, Number(o.page || 1));

  if (cmd === 'families' || cmd === 'list') {
    const idx = loadIndex();
    if (o.json) { console.log(JSON.stringify(idx.families, null, 2)); return 0; }
    console.log(`motlab-styles: ${idx.totalStyles.toLocaleString()} verified styles across ${idx.families.length} families (${idx.totalSourceRepos} permissive repos)\n`);
    for (const f of idx.families) {
      console.log(`  ${f.id.padEnd(32)} ${String(f.count).padStart(4)} styles  ${f.name}`);
      console.log(`      ${f.summary}`);
      console.log(`      examples: ${f.examples.slice(0, 5).join(', ')}`);
    }
    console.log(`\nNext: motlab styles browse <family> | motlab styles search "<vibe>" | motlab styles pick "<video brief>"`);
    return 0;
  }

  if (cmd === 'stats') {
    const idx = loadIndex();
    if (o.json) { console.log(JSON.stringify(idx, null, 2)); return 0; }
    console.log(`Total styles: ${idx.totalStyles.toLocaleString()} (from ${idx.totalSourceRepos} verified permissive repos)\n`);
    console.log('By slot:    ', Object.entries(idx.counts.bySlot).map(([k, v]) => `${k}=${v}`).join(', '));
    console.log('By engine:  ', Object.entries(idx.counts.byEngine).map(([k, v]) => `${k}=${v}`).join(', '));
    console.log('By licence: ', Object.entries(idx.counts.byLicense).map(([k, v]) => `${k}=${v}`).join(', '));
    return 0;
  }

  if (cmd === 'browse') {
    const fam = resolveFamily(args[0] || o.family);
    if (!fam) { console.error(`browse needs a family id or keyword (run "motlab styles families" to list them).`); return 1; }
    let list = loadFamilyStyles(fam.id);
    if (o.slot) list = list.filter(s => s.slot === o.slot);
    if (o.engine) list = list.filter(s => s.engine === o.engine);
    const start = (page - 1) * limit;
    const slice = list.slice(start, start + limit);
    if (o.json) { console.log(JSON.stringify({ family: fam.id, total: list.length, page, limit, items: slice }, null, 2)); return 0; }
    console.log(`${fam.name} (${fam.id}) — showing ${slice.length} of ${list.length} (page ${page}, guide: ${fam.guide}, template: ${fam.template})\n`);
    for (const s of slice) printStyleLine(s);
    if (start + slice.length < list.length) console.log(`\nMore: motlab styles browse ${fam.id} --page ${page + 1}`);
    return 0;
  }

  if (cmd === 'search') {
    const q = args.join(' ').trim();
    if (!q && !o.family && !o.slot && !o.engine) { console.error('search needs a query or filter (--family, --slot, --engine).'); return 1; }
    const hits = q ? searchStyles(q, { family: o.family, slot: o.slot, engine: o.engine, limit })
      : (o.family ? loadFamilyStyles(resolveFamily(o.family)?.id || '') : loadAllStyles())
          .filter(s => (!o.slot || s.slot === o.slot) && (!o.engine || s.engine === o.engine)).slice(0, limit);
    if (o.json) { console.log(JSON.stringify(hits, null, 2)); return 0; }
    if (!hits.length) { console.log(`No styles matched "${q}". Try broader terms or "motlab styles families".`); return 0; }
    console.log(`Top ${hits.length} styles for "${q || [o.family, o.slot, o.engine].filter(Boolean).join(' ')}":\n`);
    for (const s of hits) printStyleLine(s);
    return 0;
  }

  if (cmd === 'show') {
    if (!args.length) { console.error('show needs one or more style ids.'); return 1; }
    const found = [];
    for (const id of args) {
      const s = findStyleById(id);
      if (!s) { console.error(`Style "${id}" not found. Try: motlab styles search ${id}`); return 1; }
      found.push(s);
    }
    if (o.json) { console.log(JSON.stringify(found.length === 1 ? found[0] : found, null, 2)); return 0; }
    for (const s of found) {
      console.log(`# ${s.name} (${s.id})`);
      console.log(`  Family:   ${s.family}`);
      console.log(`  Slot:     ${s.slot} | Engine: ${s.engine}`);
      console.log(`  Summary:  ${s.summary}`);
      console.log(`  Params:   ${JSON.stringify(s.params)}`);
      console.log(`  Guide:    ${join(SKILL_ROOT, s.guide)}`);
      console.log(`  Template: ${join(SKILL_ROOT, s.template)}`);
      console.log(`  Source:   https://github.com/${s.source.repo} (${s.source.license})`);
      if (s.conflicts?.length) console.log(`  Avoid:    ${s.conflicts.join(', ')}`);
      console.log('');
    }
    return 0;
  }

  if (cmd === 'compose') {
    if (!args.length) { console.error('compose needs 1 or more style ids, e.g.: motlab styles compose risograph-spot-overprint kinetic-reel film-grain-16mm-organic'); return 1; }
    const res = composeStyles(args);
    if (o.json) { console.log(JSON.stringify(res, null, 2)); return 0; }
    console.log('=== Composed motlab Style Stack ===');
    console.log(`Precedence: ${res.precedence}\n`);
    for (const [k, v] of Object.entries(res.stack)) {
      if (!v || (Array.isArray(v) && !v.length)) continue;
      console.log(`  ${k.padEnd(10)}: ${Array.isArray(v) ? v.join(', ') : v}`);
    }
    console.log(`\nResolved params: ${JSON.stringify(res.resolvedParams)}`);
    console.log(`Primary template: ${join(SKILL_ROOT, res.primaryTemplate)}`);
    console.log(`Guides to read:   ${res.guides.map(g => join(SKILL_ROOT, g)).join(', ')}`);
    if (res.resolutions.length) {
      console.log('\nAuto-resolved conflicts:');
      for (const r of res.resolutions) console.log(`  - ${r}`);
    }
    if (res.warnings.length) {
      console.log('\nWarnings:');
      for (const w of res.warnings) console.log(`  ! ${w}`);
    }
    console.log(`\nCredits: ${res.credits.map(c => `${c.repo} (${c.license})`).join(', ')}`);
    return 0;
  }

  if (cmd === 'pick') {
    const brief = args.join(' ').trim();
    if (!brief) { console.error('pick needs a short video brief, e.g.: motlab styles pick "15s vertical cyberpunk coding reel"'); return 1; }
    const res = pickForBrief(brief, { orient: o.orient });
    if (o.json) { console.log(JSON.stringify(res, null, 2)); return 0; }
    console.log(`=== Auto-Picked Style Stack for: "${res.brief}" (${res.orientation}, ${res.canvas}) ===\n`);
    for (const s of res.recommended.styles) {
      console.log(`  [${s.slot.padEnd(9)}] ${s.id} — ${s.name} (${s.source.repo}, ${s.source.license})`);
      console.log(`              ${s.summary}`);
    }
    console.log(`\nPrimary template: ${join(SKILL_ROOT, res.recommended.primaryTemplate)}`);
    console.log(`Guides to read:   ${res.recommended.guides.map(g => join(SKILL_ROOT, g)).join(', ')}`);
    console.log(`Resolved params:  ${JSON.stringify(res.recommended.resolvedParams)}`);
    if (res.recommended.resolutions.length) {
      console.log('\nAuto-resolved conflicts:');
      for (const r of res.recommended.resolutions) console.log(`  - ${r}`);
    }
    if (res.alternatives.length) {
      console.log('\nAlternative directions you can swap in:');
      for (const a of res.alternatives) console.log(`  - ${a.id} [${a.slot}] (${a.family}): ${a.summary}`);
    }
    return 0;
  }

  console.error(`unknown styles command "${cmd}". Run "motlab styles --help" for commands.`);
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exit(runStylesCli(process.argv.slice(2))); }
  catch (err) { console.error(err.message); process.exit(1); }
}
