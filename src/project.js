// A project is a folder of scene pages plus a project.json:
//   { "fps": 30, "scenes": ["scenes/01.html", ...], "audio": [{ "file": "audio/music.wav", "start": 0, "volume": 0.8 }] }
// Scenes play back to back in list order. A scene may be { "file": ..., "transition": { "type": "crosswarp",
// "duration": 0.6, "ease": "inOutCubic", "params": {} } }: the previous scene turns into it over that time, so the two
// overlap and the video is that much shorter. Audio files are mixed at their start time (seconds) and volume (1 = as is).
// An audio entry may also be a video file (its sound is used), with optional "from" (seconds into the file) and "duration".
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { freemem, availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { findChrome, gpuFlags, launchChrome } from './chrome.js';
import { frameCount } from './codecs.js';
import { audioArgs, finalize, probeVideo, run } from './ffmpeg.js';
import { parseOverlays, placeOverlays } from './page/overlays.js';
import { findTransition, isTransitionFile, layerFrames, parseTransition, transitionHead, transitionOverlap, transitionProgress, transitionTail } from './page/transitions.js';
import { cacheDir } from './probe.js';
import { readPageInfo, renderShot, renderVideo, withRenderLock } from './render.js';
import { startServer } from './server.js';

// How many parts render at once without --parallel: 3, fewer on a smaller machine. On the test laptop (16 threads)
// projects of 7 and 8 scenes got faster up to 3 at once and hardly faster at 4, and 3 Chrome processes rendering 4K
// used about 2.5 GB together, so each part gets 4 threads and 1 GB of free memory.
export const defaultParallel = () => Math.max(1, Math.min(3, Math.floor(availableParallelism() / 4), Math.floor(freemem() / 1e9)));

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// The scenes as { file, transition }, each transition with its length in frames (n): its duration on the frame grid,
// at least 1. The viewer applies the same rule. root: the project folder, where a transition's .glsl file or layer
// module is checked. A layer transition ({ layer, duration }) is drawn over a hard cut instead of mixing two scenes.
export function projectScenes(p, root) {
  return p.scenes.map((s, i) => {
    const scene = typeof s === 'string' ? { file: s } : { ...s };
    if (!scene.file) throw new Error(`scene ${i + 1} has no "file"`);
    if (root && !existsSync(join(root, scene.file))) throw new Error(`scene ${i + 1} (${scene.file}) does not exist`);
    const tr = scene.transition;
    if (tr && i === 0) throw new Error(`scene 1 (${scene.file}) has a transition, but there is no scene before it`);
    if (tr) {
      scene.transition = { ease: 'inOutCubic', params: {}, ...tr, n: Math.max(1, Math.round((Number(tr.duration) || 0) * p.fps)) };
      try {
        if (tr.layer !== undefined) {
          if (tr.type !== undefined) throw new Error('a transition has "type" (a shader that mixes the two scenes) or "layer" (a module drawn over the cut), not both');
          if (!/\.m?js$/i.test(String(tr.layer))) throw new Error(`the layer ${tr.layer} must be a .js module that exports draw(ctx, p, W, H)`);
          if (root && !existsSync(join(root, tr.layer))) throw new Error(`the layer file ${tr.layer} does not exist`);
        }
        else if (!isTransitionFile(tr.type)) scene.transition.type = findTransition(tr.type).name;
        else if (root) {   // its uniforms are read here; a GLSL mistake shows when Chrome compiles it, before the first frame
          if (!existsSync(join(root, tr.type))) throw new Error(`the transition file ${tr.type} does not exist`);
          parseTransition(readFileSync(join(root, tr.type), 'utf8'), tr.type);
        }
        transitionProgress(0, 1, scene.transition.ease);
      }
      catch (e) { throw new Error(`scene ${i + 1} (${scene.file}): ${e.message}`); }
    }
    return scene;
  });
}

// The query of __motlab/transition.html for the transition from scene i into the next, given scene i's length in frames.
// gap: how much later the next scene starts than this one, for the two pages' SCENE_START.
function transitionQuery(scenes, i, pageFrames, fps) {
  const next = scenes[i + 1].transition;
  return new URLSearchParams({ from: scenes[i].file, to: scenes[i + 1].file, offset: (pageFrames - transitionTail(next)) / fps, frames: next.n,
    gap: (pageFrames - transitionOverlap(next)) / fps, fps, ...(next.layer ? { layer: next.layer } : { type: next.type, ease: next.ease, params: JSON.stringify(next.params) }) });
}

// A project is named by its folder (which holds project.json) or by a .json file in it, such as storyboard.json.
// Paths inside the file are relative to that folder, and `name` is used for output files.
export function projectPaths(target) {
  const t = resolve(target), isFile = t.toLowerCase().endsWith('.json'), root = isFile ? dirname(t) : t;
  const file = isFile ? t : join(root, 'project.json'), stem = basename(file).replace(/\.json$/i, '');
  if (!existsSync(file)) throw new Error(`no project file at ${file}`);
  return { root, file, name: stem === 'project' ? basename(root) : `${basename(root)}-${stem.replace(/^project-/, '')}` };   // project-tiktok.json: <folder>-tiktok
}

// The headless Chromes of a project render. On a GPU it is one Chrome, with a tab for each part: a second one would
// list the machine's video encoders again (1.5 s on Windows) and compile the same shaders again. Without a GPU Chrome
// draws all its tabs on one thread, so there each part gets a Chrome of its own, which a later part uses again.
// keep: how long, in ms, a Chrome on a GPU stays open after a render for the next one, with memory to spare (idle it
// takes about 600 MB). The viewer gives its exports one pool.
export function chromePool({ keep = 0 } = {}) {
  const open = new Set(), idle = [], closing = [];
  let first = null, main = null, timer;   // the first Chrome, as a promise and once it is open
  const launch = async () => { const c = await launchChrome({ chromePath: findChrome() }); open.add(c); return c; };
  const drop = c => { if (open.delete(c)) closing.push(c.close()); if (c === main) first = main = null; };
  const close = () => { [...open].forEach(drop); first = main = null; idle.length = 0; return Promise.all(closing.splice(0)); };
  return {
    async take() {
      clearTimeout(timer);
      if (!first) return first = launch().then(c => main = c);
      const c = await first;
      if (c.closed) { drop(c); return this.take(); }   // it ended by itself since the last render
      return await c.onGpu() ? c : idle.pop() ?? launch();
    },
    async give(c) { if (open.has(c) && !await c.onGpu()) idle.push(c); },
    drop,   // closes a Chrome whose part was stopped
    close,
    async done() {   // after a render
      if (!keep || !main || freemem() < 4e9 || !await main.onGpu().catch(() => false)) return close();
      timer = setTimeout(close, keep).unref();
    },
  };
}

// What a cached part comes from besides the project's own files: motlab's version and the code it puts in the page,
// and the Chrome that drew it.
function engineStamp() {
  const h = createHash('sha256').update(VERSION), page = new URL('./page/', import.meta.url), chrome = findChrome(), { size, mtimeMs } = statSync(chrome);
  for (const f of readdirSync(page).filter(f => /\.(js|html)$/.test(f)).sort()) h.update(readFileSync(new URL(f, page)));
  return h.update([chrome, size, mtimeMs, ...gpuFlags()].join()).digest('hex');
}

// A render draws only the scenes and transitions that changed since the last one. The rest come from the cache of
// parts in ~/.cache/motlab/parts on macOS and Linux, %LOCALAPPDATA%\motlab\parts on Windows (or MOTLAB_CACHE_DIR),
// where a render leaves each part; a finished one removes the cached parts it did not use.
// The key of a part is its scene page, its settings and engineStamp(). A file the scene loads is not in the key:
// instead each part remembers the files its render asked for (see deps below), and a cached part is stale when one of
// those changed. Files fetched from a remote URL are never served here, so they are not tracked (docs/projects.md).
// fresh: draw every part again. only: the 1-based scenes to draw again although they did not change (for example [3],
// or [3, 5]), with the transitions touching them.
// qp and codec: the file size against quality (docs/rendering.md#file-size). They come from the options, else from
// "qp" and "codec" in project.json, so the viewer's Export uses them too, else the encoder's defaults.
// chromes: a chromePool() to use and leave open for the next render. signal: an AbortSignal that stops the render.
export async function renderProject({ dir, out, scale, only, fresh, parallel, qp, codec, chromes = chromePool(), log = console.log, signal }) {
  const { root, file, name } = projectPaths(dir);
  const p = JSON.parse(readFileSync(file, 'utf8'));
  qp ??= p.qp; codec ??= p.codec;
  if (qp !== undefined && !(Number.isInteger(qp) && qp >= 0 && qp <= 51)) throw new Error(`qp must be a whole number from 0 to 51, not ${JSON.stringify(qp)}`);
  if (codec !== undefined && !['auto', 'h264', 'hevc', 'prores4444'].includes(codec)) throw new Error(`codec must be auto, h264, hevc or prores4444, not ${JSON.stringify(codec)}`);
  const partExt = codec === 'prores4444' ? 'mov' : 'mp4';
  dir = root; out = resolve(out || join(dir, 'out', `${name}.${partExt}`));
  if (codec === 'prores4444' && !out.toLowerCase().endsWith('.mov')) throw new Error(`--codec prores4444 writes a .mov file, not ${out}`);
  const scenes = projectScenes(p, dir);
  if (only && only.some(n => !Number.isInteger(n) || n < 1 || n > scenes.length))
    throw new Error(`--only takes scene numbers from 1 to ${scenes.length}`);
  const overlays = parseOverlays(p.overlays, scenes.length);
  for (const o of overlays) if (!existsSync(join(dir, o.layer))) throw new Error(`the overlay file ${o.layer} does not exist`);
  signal?.throwIfAborted();
  return withRenderLock(async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'motlab-project-')), partial = `${out}.${process.pid}.${randomBytes(4).toString('hex')}.part`;
  // Each part gets a server of its own, so the files it served are that part's and no other part's: parts render
  // up to 3 at a time, and a shared server could not tell which part loaded what. renderVideo starts and closes
  // that server itself, so renderPart does not own one.
  let closingChromes = null;
  const ended = new AbortController();   // stops what still runs when the render has failed
  // The first part picks the encoder, and the rest are forced to the same one, so the parts can be joined without
  // re-encoding.
  let picked = null;
  const encoderPicked = Promise.withResolvers();
  const pick = ({ hw, codec }) => { picked ??= { hw, codec }; encoderPicked.resolve(); };
  const same = () => picked && { encoder: picked.hw ? 'hw' : 'sw', codec: picked.codec };
  const renderPart = async (opts, jobSignal) => {
    const chrome = await chromes.take(), onAbort = () => chromes.drop(chrome);
    jobSignal.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await renderVideo({ ...opts, ...same(), browser: chrome, signal: jobSignal, _locked: true, onEncoder: pick });
      await chromes.give(chrome);
      return res;
    } finally { jobSignal.removeEventListener('abort', onAbort); }
  };
  try {
    // One MP4 per scene.
    // A transition is a part of its own between the two scenes: their overlapping frames, mixed by
    // __motlab/transition.html, and left out of the scenes' own parts.
    const parts = [];
    const used = new Set();   // the cache keys this render used, for pruning the ones it did not
    const cacheRoot = join(cacheDir(), 'parts', createHash('sha256').update(file).digest('hex').slice(0, 16));
    const hash = f => createHash('sha256').update(readFileSync(join(dir, f))).digest('hex');
    const hashes = scenes.map(s => hash(s.file)), engine = engineStamp();
    // A file a part asked for, as its manifest stores it: its content hash, or for a file over 16 MB its size and
    // time instead, so a huge footage file is not read in to hash it. A file that is not there is missing, so a part
    // is stale when one it asked for in vain turns up.
    const depFingerprint = f => { try { const st = statSync(join(dir, f)); return st.size > 16 * 1024 * 1024 ? { file: f, size: st.size, mtimeMs: st.mtimeMs } : { file: f, hash: createHash('sha256').update(readFileSync(join(dir, f))).digest('hex') }; } catch { return { file: f, missing: true }; } };
    const depsChanged = m => (m.deps || []).some(d => { const now = depFingerprint(d.file); return ['hash', 'size', 'mtimeMs', 'missing'].some(x => now[x] !== d[x]); });
    const changeTime = f => { try { return statSync(join(dir, f)).mtimeMs; } catch { return null; } };
    const key = o => createHash('sha256').update(JSON.stringify(o)).digest('hex');
    // Each scene's SCENE_START: the lengths of the scenes before it, less the frames their transitions overlap, as the
    // viewer lays them out. A scene's length is known once its page has loaded or its cached part is found, and a scene
    // waits for the ones before it, which started first.
    const known = [], learned = new EventTarget();
    const learn = (i, frames) => { known[i] = frames; learned.dispatchEvent(new Event('frames')); };
    const framesOf = (i, signal) => known[i] !== undefined ? known[i] : new Promise((ok, no) => {
      // A part that got here after the render was stopped would wait forever: the abort event has already fired.
      if (signal.aborted) return no(signal.reason);
      const done = () => { learned.removeEventListener('frames', check); signal.removeEventListener('abort', abort); };
      const check = () => { if (known[i] !== undefined) { done(); ok(known[i]); } };
      const abort = () => { done(); no(signal.reason); };
      learned.addEventListener('frames', check); signal.addEventListener('abort', abort);
    });
    const startOf = async (i, signal) => {
      let frames = 0;
      for (let j = 0; j < i; j++) frames += await framesOf(j, signal) - transitionOverlap(scenes[j + 1].transition);
      return frames / p.fps;
    };
    const sceneKey = i => key({ kind: 'scene', file: scenes[i].file, hash: hashes[i], fps: p.fps, scale, qp, codec, engine,
      head: transitionHead(scenes[i].transition), tail: transitionTail(scenes[i + 1]?.transition) });

    // Overlays (src/page/overlays.js) are drawn into the parts they show in. Placing them takes every scene's length,
    // so a project with overlays reads those first: from the cached part when there is one, else from the page.
    let placed = [];
    if (overlays.length) {
      // One server for the pre-scan: it only reads lengths, so what it serves is thrown away with it.
      const server = await startServer({ root: dir });
      try {
        const waiting = scenes.map((_, i) => i), width = Math.max(1, parallel ?? defaultParallel());
        await Promise.all(Array.from({ length: Math.min(width, scenes.length) }, async () => {
          for (let i; (i = waiting.shift()) !== undefined;) {
            let m = null;
            try { m = JSON.parse(readFileSync(join(cacheRoot, sceneKey(i) + '.json'), 'utf8')); } catch {}
            // A cached length is trusted only when the files that part loaded have not changed: a shared
            // file can change TOTAL, so a stale length would place every overlay wrong. Check before learn.
            if (m?.pageFrames && !depsChanged(m)) { learn(i, m.pageFrames); continue; }
            const chrome = await chromes.take();
            const info = await readPageInfo({ page: join(dir, scenes[i].file), root: dir, server, browser: chrome, scale, signal });
            if (!(info.total > 0)) throw new Error(`${scenes[i].file}: window.TOTAL must be a positive number of seconds`);
            learn(i, frameCount(info.total, p.fps));
            await chromes.give(chrome);
          }
        }));
      } finally { await server.close(); }
      const none = new AbortController().signal, starts = [];
      for (let i = 0; i < scenes.length; i++) starts.push(await startOf(i, none));
      placed = placeOverlays(overlays, starts, scenes.map((_, i) => known[i] / p.fps)).map(o => ({ ...o, hash: hash(o.layer) }));
      log(`Overlays: ${placed.map(o => `${o.layer} ${o.start.toFixed(2)} to ${o.end.toFixed(2)} s`).join(', ')}`);
    }
    // The overlays that show between two times of the video, for the part there whose t = 0 is at videoAt, and what
    // the cached part keeps of them (sig), so that a change to one renders again only the parts it touches.
    const overlaysFor = (from, to, videoAt) => {
      const list = placed.filter(o => o.start < to - 1e-6 && o.end > from + 1e-6);
      if (!list.length) return {};
      return { overlays: list.map(({ layer, start, end, params }) => ({ layer, start, end, params })), videoAt,
        sig: key({ videoAt, list: list.map(o => [o.layer, o.hash, o.start, o.end, o.params]) }) };
    };
    // Why a cached part cannot be used although its scenes did not change, or ''. A file the part loaded
    // changing is checked first, before SCENE_START: a shared file can change a scene's length, so the
    // start a cached part read may be wrong too.
    const stale = async (i, m, sig, signal) => depsChanged(m) ? 'a file it loads changed'
      : m.startRead && Math.abs(await startOf(i, signal) - m.sceneStart) >= 1e-9 ? 'it reads SCENE_START, which moved'
      : (m.overlays ?? '') !== (sig ?? '') ? 'its overlays changed' : '';
    // A part is reused only when its cached file still probes as the manifest says, and its encoder and colour range
    // match the first part, because a stream copy join is only safe when codec, encoder and resolution match. A part
    // whose page read SCENE_START, or that has overlays, is reused only as it was; stale(manifest) says why not.
    const getPart = async (k, forced, label, log, render, fits, keep = {}) => {
      used.add(k);
      let suffix = '';
      if (!forced) {
        let m = null, why = '';
        try { m = JSON.parse(readFileSync(join(cacheRoot, k + '.json'), 'utf8')); } catch {}
        if (m?.key === k && existsSync(join(cacheRoot, `${k}.${partExt}`))) {
          const v = await probeVideo(join(cacheRoot, `${k}.${partExt}`)).catch(() => null);
          if (v && v.frames === m.frames && Math.abs(v.duration - m.duration) <= 0.5 / p.fps && v.width === m.width && v.height === m.height
              && (!picked || (m.hw === picked.hw && m.codec === picked.codec)) && (!parts[0] || m.fullRange === parts[0].fullRange) && !(why = await fits(m))) {
            log(`${label} (cached)`);
            pick(m);
            return { out: join(cacheRoot, `${k}.${partExt}`), width: m.width, height: m.height, duration: m.duration, frames: m.frames, pageFrames: m.pageFrames, fullRange: m.fullRange, codec: m.codec, hw: m.hw, startRead: m.startRead, sceneStart: m.sceneStart };
          }
        }
        suffix = why ? ` (${why}, so rendering it again)` : only ? ' (no cached part, rendering it)' : '';
      }
      log(label + suffix);
      const summary = await render();
      try {
        // The files this render asked for, fingerprinted now, so a later one can tell when one changed. One that
        // changed while the part rendered is stored as no file can be, as the part may hold what it was before.
        // A part that failed never gets here, so a partial list is never stored as complete.
        const deps = (summary.deps || []).map(([f, time]) => changeTime(f) === time ? depFingerprint(f) : { file: f, hash: 'changed while it rendered' });
        const manifest = join(cacheRoot, k + '.json'), tmpManifest = `${manifest}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
        mkdirSync(cacheRoot, { recursive: true });
        writeFileSync(tmpManifest, JSON.stringify({ key: k, codec: summary.codec, hw: summary.hw, fullRange: summary.fullRange,
          width: summary.width, height: summary.height, frames: summary.frames, pageFrames: summary.pageFrames, duration: summary.duration,
          ...(deps.length ? { deps } : {}),
          ...(summary.startRead ? { startRead: true, sceneStart: summary.sceneStart } : {}), ...keep }));
        try { renameSync(tmpManifest, manifest); } catch (e) { rmSync(tmpManifest, { force: true }); throw e; }
      } catch (e) { log(`(could not save the cached part: ${e.message})`); }
      return summary;
    };
    // The parts in order: each scene, and after it the transition into the next one. They render `parallel` at a time.
    // Scene 1 starts alone, until it has picked the encoder (and timed the encoders on a new machine); a transition
    // waits for the scene before it, which tells it where that scene ends.
    const jobs = scenes.flatMap((scene, i) => [{ kind: 'scene', i }, ...(scenes[i + 1]?.transition ? [{ kind: 'transition', i }] : [])]);
    // The sound is mixed and encoded while the pictures render, and kept in the cache like a part: encoding AAC takes
    // longer than joining the parts (2.3 s for 43 s of sound on the test laptop). The join cuts it to the video.
    const soundtrack = async signal => {
      const info = await Promise.all(p.audio.map(async a => JSON.parse(await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels:format=duration', '-of', 'json', join(dir, a.file)], signal))));
      // Sound far longer than the video, such as a whole podcast, waits until every scene's length is known instead.
      const long = p.audio.some((a, i) => (a.duration ?? info[i].format.duration - (a.from || 0)) > 300), last = scenes.length - 1;
      const cut = long ? await startOf(last, signal) + await framesOf(last, signal) / p.fps : undefined;
      const ext = partExt === 'mov' ? 'wav' : 'm4a', k = key({ kind: 'audio', audio: p.audio, files: p.audio.map(a => depFingerprint(a.file)), cut });
      const file = join(cacheRoot, `${k}.${ext}`), half = join(cacheRoot, `${k}.${process.pid}.half.${ext}`);
      used.add(k);
      if (existsSync(file) && !fresh) return file;
      mkdirSync(cacheRoot, { recursive: true });
      try {
        // A mono file goes to both channels at full level, as the viewer (WebAudio) plays it. ffmpeg's own up-mix to
        // stereo would put it 3 dB lower.
        const chains = p.audio.map((a, i) => `[${i}:a]${info[i].streams[0]?.channels === 1 ? 'pan=stereo|c0=c0|c1=c0,' : ''}adelay=${Math.round((a.start || 0) * 1000)}:all=1,volume=${a.volume ?? 1}[a${i}]`);
        await run('ffmpeg', ['-y', '-loglevel', 'error', ...p.audio.flatMap(a => [...(a.from ? ['-ss', String(a.from)] : []), ...(a.duration ? ['-t', String(a.duration)] : []), '-i', join(dir, a.file)]), '-filter_complex',
          `${chains.join(';')};${p.audio.map((_, i) => `[a${i}]`).join('')}amix=inputs=${p.audio.length}:normalize=0[mix]`,
          '-map', '[mix]', ...audioArgs(partExt === 'mov'), '-ar', '48000', '-ac', '2', ...(cut ? ['-t', cut.toFixed(6)] : []), half], signal);
        renameSync(half, file);
      } finally { rmSync(half, { force: true, maxRetries: 5, retryDelay: 100 }); }
      return file;
    };
    // a stream copy join of parts with different sizes makes an MP4 that changes resolution partway through
    const sameSize = (part, name) => {
      if (parts[0] && (part.width !== parts[0].width || part.height !== parts[0].height))
        throw Object.assign(new Error(`${name} is ${part.width}x${part.height} but ${scenes[0].file} is ${parts[0].width}x${parts[0].height}. All scenes in a project must have the same canvas size`), { final: true });
    };
    let progress = true;   // the frame counter on the terminal, off while parts render in parallel
    const renderJob = async (j, log, signal) => {
      const { i } = jobs[j], scene = scenes[i], into = scene.transition, next = scenes[i + 1]?.transition;
      signal.throwIfAborted();
      if (jobs[j].kind === 'scene') {
        const k = sceneKey(i), at = placed.length ? await startOf(i, signal) : 0;
        const { sig, ...over } = placed.length ? overlaysFor(at + transitionHead(into) / p.fps, at + (known[i] - transitionTail(next)) / p.fps, at) : {};
        const part = await getPart(k, fresh || !!only?.includes(i + 1), `\nScene ${i + 1}/${scenes.length}: ${scene.file}`, log, () => renderPart({ page: join(dir, scene.file), root: dir,
          out: join(cacheRoot, `${k}.${partExt}`), fps: p.fps, scale, qp, codec, log, progress, head: transitionHead(into), tail: transitionTail(next), ...over,
          sceneStart: frames => { learn(i, frames); return startOf(i, signal); } }, signal),
          async m => { const why = await stale(i, m, sig, signal); if (!why) learn(i, m.pageFrames); return why; }, sig ? { overlays: sig } : {});
        sameSize(part, scene.file);
        return part;
      }
      const from = parts[j - 1];
      const tk = key({ kind: 'transition', from: scene.file, to: scenes[i + 1].file, fromHash: hashes[i], toHash: hashes[i + 1],
        type: next.type, glsl: isTransitionFile(next.type) ? hash(next.type) : undefined, layer: next.layer, layerHash: next.layer ? hash(next.layer) : undefined, n: next.n, ease: next.ease, params: next.params, fps: p.fps, scale, qp, codec, engine });
      const query = transitionQuery(scenes, i, from.pageFrames, p.fps);
      const at = placed.length ? await startOf(i, signal) + (from.pageFrames - transitionTail(next)) / p.fps : 0;
      const { sig, ...over } = placed.length ? overlaysFor(at, at + next.n / p.fps, at) : {};
      return getPart(tk, fresh || !!only?.some(n => n === i + 1 || n === i + 2), `\nTransition ${i + 1} to ${i + 2}: ${next.layer ? `layer ${next.layer}` : next.type}, ${next.n} frames`, log,
        () => renderPart({ url: '__motlab/transition.html', query: String(query), root: dir, out: join(cacheRoot, `${tk}.${partExt}`),
          fps: p.fps, scale, qp, codec, log, progress, ...over, sceneStart: () => startOf(i, signal) }, signal), m => stale(i, m, sig, signal), sig ? { overlays: sig } : {});
    };
    // Runs the parts that have no result yet, `width` at a time. When one fails the others are stopped, and the parts
    // that finished are kept. A part's log is printed in one piece when it ends, so parallel logs do not interleave.
    const runAll = async width => {
      const ctrl = new AbortController(), stop = () => ctrl.abort(signal.reason);
      signal?.addEventListener('abort', stop);
      let free = width; const waiting = [];
      const slot = () => free > 0 ? (free--, Promise.resolve()) : new Promise(r => waiting.push(r));
      const release = () => waiting.length ? waiting.shift()() : free++;
      const promises = [];
      try {
        for (let j = 0; j < jobs.length; j++) {
          if (parts[j]) { promises.push(Promise.resolve(parts[j])); continue; }
          const before = jobs[j].kind === 'transition' ? promises[j - 1] : null;
          promises.push((async () => {
            if (before) await before;
            if (j && !picked) await Promise.race([encoderPicked.promise, promises[0]]);
            await slot();
            const lines = [], out = width > 1 ? l => lines.push(l) : log;
            try { return parts[j] = await renderJob(j, out, ctrl.signal); }
            catch (e) { if (!ctrl.signal.aborted) ctrl.abort(e); throw e; }
            finally { lines.forEach(l => log(l)); release(); }
          })());
        }
        const failed = (await Promise.allSettled(promises)).find(r => r.status === 'rejected');
        if (failed) throw ctrl.signal.reason ?? failed.reason;   // the first failure, not the ones it caused by stopping the rest
      } finally { signal?.removeEventListener('abort', stop); }
    };
    const width = Math.max(1, Math.min(parallel ?? defaultParallel(), jobs.length));
    if (width > 1) { progress = false; log(`\nRendering ${jobs.length} parts, ${width} at a time`); }
    const sound = p.audio?.length ? soundtrack(AbortSignal.any([ended.signal, ...(signal ? [signal] : [])])) : undefined;
    sound?.catch(() => {});   // it is awaited once the parts are done
    try { await runAll(width); }
    catch (e) {
      // Too many Chrome processes for the memory, or more hardware encoder sessions than the GPU allows, show up as a
      // failed part. The parts still missing are rendered one at a time; a part that fails then fails for real.
      if (width === 1 || e.final || signal?.aborted) throw e;
      log(`\nA part failed with ${width} at a time (${String(e?.message || e).split('\n')[0]}). Rendering the remaining parts one at a time.`);
      await chromes.close();
      progress = true; await runAll(1);
    }
    jobs.forEach((job, j) => { if (job.kind === 'scene') sameSize(parts[j], scenes[job.i].file); });
    // Start shutting down Chrome while ffmpeg joins the parts.
    closingChromes = chromes.done();
    const duration = parts.reduce((sum, s) => sum + s.duration, 0), audio = await sound;

    // Written beside the output first and renamed when complete, so a stopped or failed render leaves no half file.
    signal?.throwIfAborted();
    mkdirSync(dirname(out), { recursive: true });
    if (parts.some(s => s.fullRange !== parts[0].fullRange)) throw new Error('the scenes were encoded with different colour ranges');
    await finalize({ inputs: parts.map(s => s.out), codec: parts[0].codec, fps: p.fps, audio, copyAudio: true, out: partial, duration, tmp, signal, fullRange: parts[0].fullRange });
    renameSync(partial, out);
    // Parts from earlier edits that this render did not use would pile up: one scene edited three times leaves
    // three versions of its part. A finished render clears out the ones it did not use.
    let pruned = 0;
    try {
      const exts = ['mp4', 'mov', 'm4a', 'wav', 'json'];
      const stale = [...new Set(readdirSync(cacheRoot).map(f => f.match(/^([0-9a-f]{64})\.(\w+)$/)).filter(m => m && exts.includes(m[2])).map(m => m[1]))].filter(k => !used.has(k));
      for (const k of stale) { for (const x of exts) rmSync(join(cacheRoot, `${k}.${x}`), { force: true }); pruned++; }
    } catch {}
    if (pruned) log(`(removed ${pruned} unused cached part${pruned === 1 ? '' : 's'})`);
    log(`\nSAVED ${out} (${scenes.length} scenes${parts.length > scenes.length ? `, ${parts.length - scenes.length} transitions` : ''}, ${duration.toFixed(3)} s${audio ? `, ${p.audio.length} audio files` : ''})`);
  } finally {
    ended.abort();
    await (closingChromes ?? chromes.close());
    rmSync(partial, { force: true }); rmSync(tmp, { recursive: true, force: true });
  }
  }, { signal, log });
}

// Stills of a project at times of the video, as the render draws them there: the scene or the transition, with
// SCENE_START and the overlays. Files are named by time, as for a page.
export async function renderProjectStills({ dir, outDir, times, scale = 1, format = 'png', log = console.log }) {
  const { root, file } = projectPaths(dir), p = JSON.parse(readFileSync(file, 'utf8')), fps = p.fps;
  const scenes = projectScenes(p, root), overlays = parseOverlays(p.overlays, scenes.length);
  for (const o of overlays) if (!existsSync(join(root, o.layer))) throw new Error(`the overlay file ${o.layer} does not exist`);
  outDir = resolve(outDir); mkdirSync(outDir, { recursive: true });
  const server = await startServer({ root }), chrome = await launchChrome({ chromePath: findChrome() });
  try {
    const frames = [], first = [];   // each scene's length, and the frame of the video where it starts
    let end = 0;
    for (const [i, s] of scenes.entries()) {
      const info = await readPageInfo({ page: join(root, s.file), root, server, browser: chrome, scale });
      if (!(info.total > 0)) throw new Error(`${s.file}: window.TOTAL must be a positive number of seconds`);
      frames.push(frameCount(info.total, fps)); first.push(end - transitionOverlap(s.transition)); end = first[i] + frames[i];
    }
    const starts = first.map(f => f / fps), placed = placeOverlays(overlays, starts, frames.map(f => f / fps)), files = [], counts = new Map();
    for (const t of times) {
      if (!(t >= 0 && t < end / fps)) throw new Error(`${t} s is outside the video, which is ${(end / fps).toFixed(3)} s long`);
      const at = Math.floor(t * fps + 1e-6), i = first.findLastIndex(f => f <= at), f = at - first[i];
      const into = scenes[i].transition, out = scenes[i + 1]?.transition, cut = out?.layer ? frames[i] - layerFrames(out.n).before : Infinity;
      // the transition this frame is in, as [scene it comes from, frame k of the transition], or none
      const tr = into && !into.layer && f < into.n ? [i - 1, f] : into?.layer && f < layerFrames(into.n).after ? [i - 1, layerFrames(into.n).before + f]
        : f >= cut ? [i, f - cut] : null;
      const shot = tr
        ? { url: '__motlab/transition.html', query: String(transitionQuery(scenes, tr[0], frames[tr[0]], fps)), t: tr[1] / fps, sceneStart: starts[tr[0]],
            videoAt: starts[tr[0]] + (frames[tr[0]] - transitionTail(scenes[tr[0] + 1].transition)) / fps }
        : { page: join(root, scenes[i].file), t: f / fps, sceneStart: starts[i], videoAt: starts[i] };
      const name = t.toFixed(2), count = (counts.get(name) || 0) + 1;
      counts.set(name, count);
      const over = placed.filter(o => o.start < at / fps + 1e-6 && o.end > at / fps + 1e-6).map(({ layer, start, end, params }) => ({ layer, start, end, params }));
      files.push(await renderShot({ ...shot, root, server, browser: chrome, scale, format, overlays: over, out: join(outDir, `${name}${count > 1 ? `-${count}` : ''}.${format === 'jpg' ? 'jpg' : 'png'}`) }));
    }
    log(`stills -> ${outDir} (${files.length})`);
    return files;
  } finally { await chrome.close(); await server.close(); }
}
