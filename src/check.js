// motlab check: plays a scene page, or every scene of a project, frame by frame and says when things move: where
// nothing moves, moves at an even speed or that stop dead, the picture jumping, and text too small or too short to
// read. Stills show what is on screen; this shows how it moves, for the agent to look at before the user plays it.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findChrome, launchChrome } from './chrome.js';
import { frameCount } from './codecs.js';
import { transitionOverlap } from './page/transitions.js';
import { projectPaths, projectScenes } from './project.js';
import { closePage, locate, openPage } from './render.js';
import { startServer } from './server.js';

// What counts, in what a viewer sees: seconds, and pixels of a 1920x1080 frame.
export const RULES = {
  still: 1,              // seconds with nothing moving before it is worth a look
  moving: 0.0005,        // share of the picture that changes within 0.1 s, for anything to count as moving
  textPx: 26,            // smallest text, its font size at 1080p
  wordsPerSecond: 4,     // reading it once, plus half a second to find it
};
const SCALE = 0.5;       // the frames are only measured, so they are drawn at half size

// Runs in the page, so it can use nothing from this file. Draws every frame (at most 30 a second) and records how much
// of a copy at most 256 pixels wide changed, and where each text and picture the page draws on its canvas is.
async function measure({ fps, step, sceneStart }) {
  Object.defineProperty(window, 'SCENE_START', { get: () => sceneStart, configurable: true });
  const cv = document.getElementById('c'), W = cv.width, H = cv.height, C = CanvasRenderingContext2D.prototype;
  const orig = { fillText: C.fillText, strokeText: C.strokeText, drawImage: C.drawImage }, halves = [];
  // The frame is shrunk to half, again and again: each pixel then averages four, so a thin line is not skipped (one
  // smaller step samples a few pixels and can miss it, and 'high' smoothing gave a still page a moment of motion).
  for (let w = W, h = H; Math.max(w, h) > 256;) halves.push(Object.assign(document.createElement('canvas'), { width: w = Math.max(1, Math.round(w / 2)), height: h = Math.max(1, Math.round(h / 2)) }));
  const grid = halves.at(-1) || Object.assign(document.createElement('canvas'), { width: W, height: H }), gw = grid.width, gh = grid.height, g = grid.getContext('2d');
  const shrink = () => {
    let from = cv;
    for (const c of halves.length ? halves : [grid]) { const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); orig.drawImage.call(x, from, 0, 0, c.width, c.height); from = c; }
  };
  let calls = null;
  const note = (ctx, kind, key, x, y, w, h, size) => {
    const m = ctx.getTransform(), xs = [], ys = [];
    for (const [a, b] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) { xs.push(m.a * a + m.c * b + m.e); ys.push(m.b * a + m.d * b + m.f); }
    calls.push({ kind, key, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), alpha: ctx.globalAlpha, px: size * Math.hypot(m.c, m.d) });
  };
  const text = name => function (t, x, y, ...rest) {
    if (calls && this.canvas === cv && String(t).trim()) {
      const M = this.measureText(t), size = parseFloat(/([\d.]+)px/.exec(this.font)?.[1]) || 0, ax = { center: -0.5, right: -1, end: -1 }[this.textAlign] || 0;
      note(this, 'text', String(t), x + M.width * ax, y - M.actualBoundingBoxAscent, M.width, M.actualBoundingBoxAscent + M.actualBoundingBoxDescent, size);
    }
    return orig[name].call(this, t, x, y, ...rest);
  };
  C.fillText = text('fillText'); C.strokeText = text('strokeText');
  C.drawImage = function (im, ...rest) {
    if (calls && this.canvas === cv) {
      const [x, y, w = im.width, h = im.height] = rest.length >= 8 ? rest.slice(4) : rest;
      if (w * h > 0) note(this, 'image', `${String(im.src || im.constructor.name).slice(-60)} ${im.width}x${im.height}`, x, y, w, h, 0);
    }
    return orig.drawImage.call(this, im, ...rest);
  };
  const n = Math.round(Number(window.TOTAL) * fps), back = Math.max(1, Math.round(0.1 * fps / step)), frames = [], tracks = new Map(), past = [];
  const changed = (px, q) => {   // mean change per pixel (0 to 255), and the share of pixels that changed by more than 4
    let sum = 0, count = 0;
    for (let i = 0; i < px.length; i += 4) {
      const d = Math.max(Math.abs(px[i] - q[i]), Math.abs(px[i + 1] - q[i + 1]), Math.abs(px[i + 2] - q[i + 2]));
      sum += d; if (d > 4) count++;
    }
    return [sum / (gw * gh), count / (gw * gh)];
  };
  try {
    for (let f = 0; f < n; f += step) {
      calls = [];
      await window.renderAt(f / fps);
      const drawn = calls; calls = null;
      shrink();
      const px = g.getImageData(0, 0, gw, gh).data;
      // e and a: since the frame before; m: since 0.1 s ago, so a slow move counts too
      const [e, a] = past.length ? changed(px, past.at(-1)) : [0, 0], [, m] = past.length ? changed(px, past[Math.max(0, past.length - back)]) : [0, 0];
      frames.push({ e, a, m });
      past.push(px); if (past.length > back) past.shift();
      const seen = new Map();
      for (const c of drawn) {
        const id = `${c.kind}|${c.key}`, nth = (seen.get(id) || 0) + 1;
        seen.set(id, nth);
        let t = tracks.get(`${id}|${nth}`);
        if (!t) { if (tracks.size >= 800) continue; tracks.set(`${id}|${nth}`, t = { kind: c.kind, key: c.key, f: [], x: [], y: [], s: [], on: [], px: [] }); }
        t.f.push(frames.length - 1); t.x.push((c.x0 + c.x1) / 2 / W); t.y.push((c.y0 + c.y1) / 2 / H); t.s.push(Math.hypot(c.x1 - c.x0, c.y1 - c.y0));
        t.on.push(c.alpha > 0.25 && c.x1 > 0 && c.y1 > 0 && c.x0 < W && c.y0 < H); t.px.push(c.px);   // seen: a dimmed line can still be read
      }
    }
  } finally { Object.assign(C, orig); }
  return JSON.stringify({ W, H, fps: fps / step, frames, tracks: [...tracks.values()].filter(t => t.f.length > 1) });
}

const sec = s => `${+s.toFixed(1)} s`;
const quote = s => `"${s.length > 28 ? s.slice(0, 27) + '…' : s}"`;

// What the measured frames of one scene say: { seconds, moving (share of the time), marks (one character per slice
// of time, _ where nothing moves), slice (its length in seconds), notes: [{ t, text }] in time order }.
export function judge({ W, H, fps, frames, tracks }, rules = RULES) {
  const n = frames.length, at = i => i / fps, notes = [], few = (list, max) => list.slice(0, max);
  const moving = frames.map((x, i) => i > 0 && x.m >= rules.moving);

  // stretches where nothing moves
  for (let i = 1; i < n;) {
    if (moving[i]) { i++; continue; }
    let j = i;
    while (j < n && !moving[j]) j++;
    if (at(j - i) >= rules.still) notes.push({ t: at(i), text: j === n ? `nothing moves for the last ${sec(at(j - i))}` : `nothing moves for ${sec(at(j - i))}, until ${sec(at(j))}` });
    i = j;
  }

  // the picture jumps: most of it changes in one frame, between calm frames (a cut, or something popping in or out)
  const jumps = [];
  for (let i = 1; i < n; i++) {
    const x = frames[i], calm = Math.max(0.4, frames[i - 1].e, frames[i + 1]?.e ?? 0);
    if (x.a > 0.12 && x.e > 6 && x.e > 5 * calm) jumps.push({ t: at(i), text: 'the picture jumps: most of it changes in one frame' });
  }
  notes.push(...few(jumps, 3));

  // moves of the texts and pictures the page draws: at an even speed, or stopping while still fast
  const px1920 = 1920 / Math.max(W, H), even = [], dead = [];   // { f, what }
  for (const t of tracks) {
    // each run of frames in a row where it can be seen, at the same size: a picture cropped differently, or drawn whole
    // once a reveal is over, jumps in place without moving, and a move nobody sees (faded out, off the canvas) is none
    const same = i => !t.s || Math.abs(t.s[i] - t.s[i - 1]) <= 0.2 * Math.max(t.s[i], t.s[i - 1]), seen = i => !t.on || t.on[i];
    for (let a = 0; a < t.f.length;) {
      if (!seen(a)) { a++; continue; }
      let b = a + 1;
      while (b < t.f.length && t.f[b] === t.f[b - 1] + 1 && same(b) && seen(b)) b++;
      const v = [];   // speed into each frame of the run, in px a second of a 1920 frame
      for (let i = a + 1; i < b; i++) v.push(Math.hypot((t.x[i] - t.x[i - 1]) * W, (t.y[i] - t.y[i - 1]) * H) * px1920 * fps);
      for (let i = 0; i < v.length;) {
        if (v[i] < 36) { i++; continue; }
        let j = i;
        while (j < v.length && v[j] >= 36) j++;
        const seg = v.slice(i, j), dist = seg.reduce((s, x) => s + x, 0) / fps, mean = seg.reduce((s, x) => s + x, 0) / seg.length;
        const sd = Math.sqrt(seg.reduce((s, x) => s + (x - mean) ** 2, 0) / seg.length), stops = j < v.length;   // it stops while the scene still draws it
        if (seg.length >= 5 && dist > 40 && stops) {
          const what = t.kind === 'text' ? quote(t.key) : 'a picture';
          if (sd / mean < 0.06) even.push({ f: t.f[a + i], what });
          else if (seg.at(-1) > Math.max(180, 0.45 * Math.max(...seg))) dead.push({ f: t.f[a + j], what });
        }
        i = j;
      }
      a = b;
    }
  }
  // things that start or stop on the same frame move together (a camera, a panel and what is on it): one line for them
  const said = [['moves at an even speed and stops: no easing', 'move together at an even speed and stop: no easing', 'more moves at an even speed'],
    ['stops dead, still fast on its last frame', 'stop dead together, still fast on their last frame', 'more moments where things stop dead']];
  for (const [list, [one, many, more]] of [[even, said[0]], [dead, said[1]]]) {
    const groups = [...Map.groupBy(list, m => m.f)].sort((a, b) => a[0] - b[0]);
    for (const [f, g] of groups.slice(0, 3)) notes.push({ t: at(f), text: g.length > 1 ? `${g[0].what} and ${g.length - 1} more ${many}` : `${g[0].what} ${one}` });
    if (groups.length > 3) notes.push({ t: at(groups[3][0]), text: `${groups.length - 3} ${more}` });
  }

  // text: its size at 1080p, and how long it is fully on screen
  const K = 1080 / Math.min(W, H), texts = new Map();
  for (const t of tracks) {
    if (t.kind !== 'text') continue;
    const shown = t.f.filter((_, i) => t.on[i]);
    if (!shown.length) continue;
    const x = texts.get(t.key) || { key: t.key, f0: Infinity, f1: -1, px: 0 };
    x.f0 = Math.min(x.f0, shown[0]); x.f1 = Math.max(x.f1, shown.at(-1)); x.px = Math.max(x.px, ...t.px.filter((_, i) => t.on[i]));
    texts.set(t.key, x);
  }
  // A text that another follows at once, being typed out, wrapped again or counted (a timer, a beat number), is
  // read as the one that follows. Text on screen from the first frame or to the last may go on in the next scene.
  const all = [...texts.values()], digits = s => s.replace(/\d+/g, '#');
  const followed = x => all.some(y => y !== x && Math.abs(y.f0 - x.f1 - 1) <= 2 && (y.key.startsWith(x.key) || x.key.startsWith(y.key) || digits(x.key) === digits(y.key)));
  const small = all.filter(x => x.px > 0 && x.px * K < rules.textPx && x.key.trim().length > 2 && !all.some(y => y !== x && y.key.startsWith(x.key) && y.px * K < rules.textPx));
  if (small.length) {
    const least = small.reduce((a, b) => b.px < a.px ? b : a), size = x => `${Math.round(x.px * K)} px`;
    notes.push({ t: at(Math.min(...small.map(x => x.f0))), text: small.length > 1 ? `${small.length} texts are under ${rules.textPx} px at 1080p, the smallest ${quote(least.key)} at ${size(least)}`
      : `${quote(least.key)} is ${size(least)} at 1080p, under ${rules.textPx} px` });
  }
  const words = x => x.key.trim().split(/\s+/).length, reading = x => words(x) / rules.wordsPerSecond + 0.5;
  const quick = all.filter(x => words(x) >= 3 && x.f0 > 0 && x.f1 < n - 1 && !followed(x) && at(x.f1 - x.f0 + 1) < reading(x));
  notes.push(...few(quick.map(x => ({ t: at(x.f0), text: `${quote(x.key)} is on screen for ${sec(at(x.f1 - x.f0 + 1))}; reading its ${words(x)} words once takes about ${sec(reading(x))}` })), 3));
  if (quick.length > 3) notes.push({ t: at(quick[3].f0), text: `${quick.length - 3} more texts go before they can be read` });

  // one mark per slice of time: _ where nothing moves, then more as more of the picture changes
  const slice = Math.max(0.25, Math.ceil(at(n) / 60 / 0.25) * 0.25), per = Math.max(1, Math.round(slice * fps)), levels = [0.002, 0.01, 0.03, 0.08, 0.15, 0.3, 0.5];
  let marks = '';
  for (let i = 0; i < n; i += per) {
    const part = frames.slice(i, i + per), still = moving.slice(i, i + per).every(m => !m), share = part.reduce((s, x) => s + x.a, 0) / part.length;
    marks += still ? '_' : '.:-=+*#'[Math.max(0, levels.findLastIndex(l => share >= l))];
  }
  return { seconds: at(n), moving: n > 1 ? moving.filter(Boolean).length / (n - 1) : 0, marks, slice, notes: notes.sort((a, b) => a.t - b.t) };
}

// Checks a scene page, or every scene of a project (a folder with project.json, or a .json file of one). Returns
// [{ file, seconds, moving, marks, slice, notes } or { file, error }] and logs the report.
export async function checkMotion(target, { chrome: chromePath, log = console.log } = {}) {
  let root, fps = 30, list;
  if (/\.html?$/i.test(target)) {
    root = locate({ page: target }).root;
    if (existsSync(join(root, 'project.json'))) fps = Number(JSON.parse(readFileSync(join(root, 'project.json'), 'utf8')).fps) || 30;
    list = [{ page: target }];
  } else {
    const paths = projectPaths(target), p = JSON.parse(readFileSync(paths.file, 'utf8'));
    root = paths.root; fps = p.fps;
    list = projectScenes(p, root).map(s => ({ page: join(root, s.file), file: s.file, transition: s.transition }));
  }
  const step = Math.max(1, Math.round(fps / 30)), server = await startServer({ root }), chrome = await launchChrome({ chromePath: findChrome(chromePath) }), out = [];
  try {
    let end = 0;   // the video's frames so far, for each scene's SCENE_START
    for (const s of list) {
      const file = s.file || locate({ page: s.page }).url.split('/').map(decodeURIComponent).join('/');
      let page;
      try {
        page = await openPage({ server, browser: chrome, url: locate({ page: s.page, root }).url, scale: SCALE });
        const info = await page.evaluate('window.__motlab.info()');
        if (!(info.total > 0)) throw new Error('window.TOTAL must be a positive number of seconds');
        const start = Math.max(0, end - transitionOverlap(s.transition));
        end = start + frameCount(info.total, fps);
        out.push({ file, ...judge(JSON.parse(await page.evaluate(`(${measure})(${JSON.stringify({ fps, step, sceneStart: start / fps })})`))) });
      } catch (e) { out.push({ file, error: String(e.message).split('\n')[0] }); }
      finally { if (page) await closePage(page); }
    }
  } finally { await chrome.close(); await server.close(); }

  for (const r of out) {
    if (r.error) { log(`${r.file}  could not be checked: ${r.error}`); continue; }
    log(`${r.file}  ${sec(r.seconds)}, something moves ${Math.round(r.moving * 100)}% of the time`);
    log(`  |${r.marks}|  one mark per ${r.slice} s, _ where nothing moves`);
    for (const x of r.notes) log(`  ${sec(x.t).padStart(7)}  ${x.text}`);
    if (!r.notes.length) log('  nothing to look at');
  }
  log('Times are seconds into each scene. Look at each moment in stills or in the viewer, and fix it unless it is meant, such as a hold on the last frame or a steady scroll.');
  return out;
}
