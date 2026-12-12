// motlab check: what judge() says about measured frames, and a real check of a project in Chrome.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { checkMotion, judge } from '../src/check.js';

const dir = mkdtempSync(join(tmpdir(), 'motlab-check-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const fps = 30, still = { e: 0, a: 0, m: 0 }, busy = { e: 2, a: 0.05, m: 0.05 };
const scene = (frames, tracks = []) => judge({ W: 960, H: 540, fps, frames, tracks });
const texts = r => r.notes.map(x => x.text);
// a text or picture drawn in each of the frames, at x = path(frame) (0 to 1 across the frame), alpha 1, size px
const track = (key, frames, path, { kind = 'text', px = 40, size = () => 0.1 } = {}) =>
  ({ kind, key, f: frames, x: frames.map(path), y: frames.map(() => 0.5), s: frames.map(size), on: frames.map(() => true), px: frames.map(() => px) });
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

test('a stretch where nothing moves, and the marks over time', () => {
  const r = scene([still, ...Array(29).fill(busy), ...Array(45).fill(still), ...Array(15).fill(busy)]);
  assert.deepEqual(r.notes, [{ t: 1, text: 'nothing moves for 1.5 s, until 2.5 s' }]);
  assert.equal(r.marks, '----_____---');   // a mark per 0.25 s (8 frames), _ where every frame is still
  assert.equal(r.slice, 0.25);
  assert.equal(Math.round(r.moving * 100), 49);
  assert.deepEqual(texts(scene([still, ...Array(29).fill(busy), ...Array(40).fill(still)])), ['nothing moves for the last 1.3 s']);
  assert.deepEqual(scene([still, ...Array(29).fill(busy), ...Array(20).fill(still), ...Array(20).fill(busy)]).notes, [], 'under a second is fine');
});

test('the picture jumping between calm frames', () => {
  const calm = { e: 0.1, a: 0.001, m: 0.001 }, frames = Array.from({ length: 30 }, () => calm);
  frames[10] = { e: 40, a: 0.6, m: 0.6 };
  assert.deepEqual(scene(frames).notes, [{ t: 10 / 30, text: 'the picture jumps: most of it changes in one frame' }]);
  const fast = Array.from({ length: 30 }, () => ({ e: 30, a: 0.5, m: 0.5 }));   // a fast move all along is not a jump
  assert.deepEqual(scene(fast).notes, []);
});

test('moves at an even speed, eased, and stopping dead', () => {
  const frames = Array(30).fill(busy), all = range(0, 30), move = ease => f => 0.1 + 0.5 * ease(Math.min(1, f / 15));
  assert.deepEqual(texts(scene(frames, [track('Box', all, move(p => p))])), ['"Box" moves at an even speed and stops: no easing']);
  assert.deepEqual(texts(scene(frames, [track('Box', all, move(p => 1 - (1 - p) ** 3))])), [], 'eased out');
  assert.deepEqual(texts(scene(frames, [track('Box', all, move(p => p ** 3))])), ['"Box" stops dead, still fast on its last frame']);
  assert.deepEqual(texts(scene(frames, [track('Box', all, f => 0.1 + 0.02 * f)])), [], 'it keeps moving to the end of the scene');
  // things that stop on the same frame stop together: a panel and what is on it
  const panel = ['A', 'B', 'C'].map(k => track(k, all, move(p => p ** 3)));
  assert.deepEqual(texts(scene(frames, panel)), ['"A" and 2 more stop dead together, still fast on their last frame']);
  assert.deepEqual(texts(scene(frames, [track('pic.png 64x64', all, move(p => p ** 3), { kind: 'image', px: 0 })])), ['a picture stops dead, still fast on its last frame']);
  // a move nobody sees, drawn faded out or off the canvas, is none
  const hidden = track('Box', all, move(p => p ** 3));
  hidden.on = hidden.on.map(() => false);
  assert.deepEqual(texts(scene(frames, [hidden])), []);
  // a picture revealed through a widening crop, then drawn whole: its box jumps in size, and that is not a stop
  const reveal = track('logo.png 900x300', all, f => f < 15 ? 0.1 + 0.02 * f : 0.5, { kind: 'image', px: 0, size: f => f < 15 ? 0.05 + 0.02 * f : 0.6 });
  assert.deepEqual(texts(scene(frames, [reveal])), []);
});

test('text too small, or gone before it can be read', () => {
  const frames = Array(90).fill(busy);
  // K = 1080 / 540: 10 px on this 960x540 canvas is 20 px at 1080p
  assert.deepEqual(texts(scene(frames, [track('terms apply', range(0, 90), () => 0.5, { px: 10 })])), ['"terms apply" is 20 px at 1080p, under 26 px']);
  assert.deepEqual(texts(scene(frames, ['a', 'b', 'c'].map((k, i) => track(`label ${k}`, range(0, 90), () => i / 3, { px: 8 + i })))),
    ['3 texts are under 26 px at 1080p, the smallest "label a" at 16 px']);
  assert.deepEqual(texts(scene(frames, [track('Order ahead in seconds', range(10, 25), () => 0.5)])),
    ['"Order ahead in seconds" is on screen for 0.5 s; reading its 4 words once takes about 1.5 s']);
  assert.deepEqual(texts(scene(frames, [track('Order ahead in seconds', range(10, 60), () => 0.5)])), [], 'long enough');
  assert.deepEqual(texts(scene(frames, [track('Order ahead in seconds', range(0, 15), () => 0.5)])), [], 'on screen from the first frame: it may come from the scene before');
  // a counter and a text typed out are read as the one that follows them
  const beats = [1, 2, 3, 4].map(b => track(`Beat ${b} of 4`, range(b * 15, b === 4 ? 90 : b * 15 + 15), () => 0.5));
  assert.deepEqual(texts(scene(frames, beats)), []);
  const typed = ['Order ahead', 'Order ahead in', 'Order ahead in seconds'].map((k, i) => track(k, range(10 + i * 5, i === 2 ? 90 : 15 + i * 5), () => 0.5));
  assert.deepEqual(texts(scene(frames, typed)), []);
});

test('check plays each scene of a project, with its SCENE_START, and a page alone', { timeout: 120000 }, async () => {
  const proj = join(dir, 'proj');
  mkdirSync(proj, { recursive: true });
  // 640x360 pages: a 6 px font is 18 px at 1080p
  const page = (total, draw) => `<!doctype html><canvas id="c"></canvas><script>
    const s = +new URLSearchParams(location.search).get('scale') || 1, c = document.getElementById('c'); c.width = 640 * s; c.height = 360 * s;
    const ctx = c.getContext('2d'); window.TOTAL = ${total}; window.ready = Promise.resolve();
    window.renderAt = t => { ctx.setTransform(s, 0, 0, s, 0, 0); ctx.fillStyle = '#123'; ctx.fillRect(0, 0, 640, 360); ctx.fillStyle = '#fff'; ${draw} };
  </script>`;
  // a word that slides in at an even speed for a second, then the scene holds for two
  writeFileSync(join(proj, 'a.html'), page(3, `ctx.font = '40px sans-serif'; ctx.fillText('Hello', 20 + 280 * Math.min(1, t), 180); ctx.font = '6px sans-serif'; ctx.fillText('fine print', 20, 340);`));
  // something moves all the time; the page writes where it starts in the video, small
  writeFileSync(join(proj, 'b.html'), page(1, `ctx.fillRect(20 + 200 * t, 100, 60, 60); ctx.font = '6px sans-serif'; ctx.fillText('start ' + window.SCENE_START.toFixed(1), 20, 340);`));
  writeFileSync(join(proj, 'project.json'), JSON.stringify({ fps: 30, scenes: ['a.html', 'b.html'] }));

  const log = [], r = await checkMotion(proj, { log: m => log.push(m) });
  assert.deepEqual(r.map(x => x.file), ['a.html', 'b.html']);
  assert.equal(r[0].seconds, 3);
  assert.deepEqual(texts(r[0]).filter(x => !/nothing moves/.test(x)), ['"Hello" moves at an even speed and stops: no easing', '"fine print" is 18 px at 1080p, under 26 px']);
  const hold = r[0].notes.find(x => /nothing moves/.test(x.text));
  assert.match(hold.text, /^nothing moves for the last 1\.\d s$/);
  assert.ok(hold.t > 1 && hold.t < 1.2, `the hold starts after the move, at ${hold.t}`);
  assert.deepEqual(texts(r[1]), ['"start 3.0" is 18 px at 1080p, under 26 px'], 'scene 2 starts at 3 s');
  assert.match(log.join('\n'), /^a\.html {2}3 s, something moves \d+% of the time\n {2}\|[^|]+\| {2}one mark per 0\.25 s/);

  // a thin line that shakes 8 times a second keeps the scene moving; a page that never changes does not move
  // (on a 1920x1080 page, which the check draws at 960x540 and shrinks to 240x135: a line shrunk in one step was missed)
  writeFileSync(join(proj, 'boil.html'), page(2, `ctx.scale(1 / 3, 1 / 3); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.5; ctx.beginPath(); const j = 2 * (Math.floor(t * 8) % 2); ctx.moveTo(300, 300 + j); ctx.lineTo(1600, 300 + j); ctx.lineTo(1600, 800 - j); ctx.lineTo(300, 800 - j); ctx.closePath(); ctx.stroke();`).replace('c.width = 640 * s; c.height = 360 * s', 'c.width = 1920 * s; c.height = 1080 * s').replace('ctx.setTransform(s, 0, 0, s, 0, 0)', 'ctx.setTransform(3 * s, 0, 0, 3 * s, 0, 0)'));
  writeFileSync(join(proj, 'still.html'), page(2, `ctx.fillRect(100, 100, 200, 100);`));
  const [boil] = await checkMotion(join(proj, 'boil.html'), { log: () => {} }), [held] = await checkMotion(join(proj, 'still.html'), { log: () => {} });
  assert.ok(boil.moving > 0.6, `the line shakes all the time: ${boil.moving}`);   // 8 poses a second: one frame in four is the same as 0.1 s before
  assert.deepEqual(boil.notes, []);
  assert.deepEqual(texts(held), ['nothing moves for the last 2 s']);
  assert.match(held.marks, /^_+$/);

  const alone = await checkMotion(join(proj, 'b.html'), { log: () => {} });
  assert.deepEqual(texts(alone[0]), ['"start 0.0" is 18 px at 1080p, under 26 px'], 'a page alone starts at 0');
  writeFileSync(join(proj, 'c.html'), '<!doctype html><canvas id="c"></canvas><script>window.ready = Promise.resolve(); window.renderAt = () => {};</script>');
  const broken = await checkMotion(join(proj, 'c.html'), { log: () => {} });
  assert.match(broken[0].error, /TOTAL must be a positive number/);
});
