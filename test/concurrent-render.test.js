import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { attachPage, findChrome, launchChrome } from '../src/chrome.js';
import { probeVideo } from '../src/ffmpeg.js';
import { withRenderLock } from '../src/render.js';
import { startServer } from '../src/server.js';

const dir = mkdtempSync(join(tmpdir(), 'motlab-concurrent-'));
const cache = join(dir, 'cache');
process.env.MOTLAB_CACHE_DIR = cache;
after(() => rmSync(dir, { recursive: true, force: true }));

const RUNTIME = readFileSync(new URL('../src/page/runtime.js', import.meta.url), 'utf8');
const BIN = fileURLToPath(new URL('../bin/motlab.js', import.meta.url));
const EDITOR = new URL('../src/editor.js', import.meta.url).href;

function within(promise, ms, message) {
  const { promise: deadline, reject } = Promise.withResolvers();
  const timer = setTimeout(() => reject(new Error(typeof message === 'function' ? message() : message)), ms);
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

test('withRenderLock serializes concurrent renders, honours abort while waiting, and reclaims a dead PID lock', async () => {
  const order = [], logs = [];
  let releaseFirst;
  const firstEntered = Promise.withResolvers();
  const first = withRenderLock(async () => {
    order.push('first-start');
    firstEntered.resolve();
    await new Promise(r => { releaseFirst = r; });
    order.push('first-end');
    return 'one';
  });
  await firstEntered.promise;

  // A caller whose signal aborts while waiting leaves the queue immediately without releasing the first lock.
  const ctrl = new AbortController();
  const cancelled = withRenderLock(async () => { order.push('cancelled'); }, { signal: ctrl.signal, log: m => logs.push(m) });
  await sleep(60);
  ctrl.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });

  // A second caller waits until the first finishes, then runs.
  const second = withRenderLock(async () => { order.push('second-start'); return 'two'; }, { log: m => logs.push(m) });
  await sleep(60);
  assert.deepEqual(order, ['first-start']);
  releaseFirst();
  assert.deepEqual(await Promise.all([first, second]), ['one', 'two']);
  assert.deepEqual(order, ['first-start', 'first-end', 'second-start']);
  assert.ok(logs.some(l => l.includes('Waiting for another render')), logs.join('\n'));

  // A lock left behind by a dead PID is reclaimed immediately.
  writeFileSync(join(cache, 'render.lock'), JSON.stringify({ pid: 99999999, token: 'dead', at: Date.now() }));
  const reclaimed = await within(withRenderLock(async () => 'ok'), 3000, 'stale lock was not reclaimed');
  assert.equal(reclaimed, 'ok');
});

test('attachPage rejects pending evaluate calls when a tab closes or detaches while Chrome stays alive', async () => {
  const chrome = await launchChrome({ chromePath: findChrome() });
  try {
    const page = await attachPage(chrome, { create: true });
    const checked = assert.rejects(within(page.evaluate('new Promise(() => {})'), 5000, 'evaluate hung after tab closed'), /Chrome page (closed|detached)/);
    await sleep(100);
    await page.close();
    await checked;

    // Also when CDP detaches the target directly (as happens when a tab crashes or is closed externally).
    const before = new Set((await chrome.send('Target.getTargets')).targetInfos.map(t => t.targetId));
    const page2 = await attachPage(chrome, { create: true });
    const after = (await chrome.send('Target.getTargets')).targetInfos.find(t => t.type === 'page' && !before.has(t.targetId));
    assert.ok(after, 'expected a new page target');
    const checked2 = assert.rejects(within(page2.evaluate('new Promise(() => {})'), 5000, 'evaluate hung after target detached'), /Chrome page detached/);
    await sleep(100);
    await chrome.send('Target.closeTarget', { targetId: after.targetId });
    await checked2;
  } finally { await chrome.close(); }
});

test('runtime fails instead of hanging forever when VideoEncoder stalls on dequeue or flush', async () => {
  const html = `<!doctype html><canvas id="c" width="64" height="64"></canvas><script>
    const ctx = document.getElementById('c').getContext('2d');
    window.TOTAL = 0.5; window.ready = Promise.resolve(true);
    window.renderAt = () => { ctx.fillStyle = '#30e2a8'; ctx.fillRect(0, 0, 64, 64); };
  </script>`;
  writeFileSync(join(dir, 'stall.html'), html);
  const server = await startServer({ root: dir });
  const chrome = await launchChrome({ chromePath: findChrome() });
  const sink = await server.createSink(join(dir, 'stall.h264'));
  try {
    const page = await attachPage(chrome, { create: true });
    await page.navigate(`${server.origin}/stall.html`);
    await page.evaluate('Promise.resolve(window.ready).then(() => true)');
    await page.evaluate(RUNTIME);

    // 1. Stalled dequeue: encodeQueueSize stays > 2 and dequeue never fires.
    await page.evaluate(`(() => {
      window.VideoEncoder = class extends EventTarget {
        static async isConfigSupported() { return { supported: true }; }
        constructor() { super(); this.encodeQueueSize = 0; }
        configure() {}
        encode() { this.encodeQueueSize = 3; }
        flush() { return Promise.resolve(); }
        close() {}
      };
    })()`);
    const baseOpts = { start: 0, end: 5, fps: 10, scale: 1, codec: 'h264', codecString: 'avc1.64001f', hw: true, rc: 'quantizer', qp: 18, mux: 'raw', base: server.base, sink: sink.id, keyInterval: 20, stallMs: 150 };
    await assert.rejects(
      within(page.evaluate(`window.__motlab.encodeRange(${JSON.stringify(baseOpts)})`), 5000, 'encodeRange hung on stalled dequeue'),
      /video encoder stalled/,
    );
    const probeRes = await within(
      page.evaluate(`window.__motlab.probeEncoder(${JSON.stringify({ codec: 'h264', hw: true, width: 64, height: 64, fps: 10, frames: 6, bitrate: 1e6, qp: 18, codecString: 'avc1.64001f', rc: 'quantizer', stallMs: 150 })})`),
      5000,
      'probeEncoder hung on stalled dequeue',
    );
    assert.equal(probeRes.supported, false);
    assert.match(probeRes.error, /video encoder stalled/);

    // 2. Stalled flush: frames queue and drain, then flush() never resolves.
    await page.evaluate(`(() => {
      window.VideoEncoder = class extends EventTarget {
        static async isConfigSupported() { return { supported: true }; }
        constructor() { super(); this.encodeQueueSize = 0; }
        configure() {}
        encode() {}
        flush() { return new Promise(() => {}); }
        close() {}
      };
    })()`);
    await assert.rejects(
      within(page.evaluate(`window.__motlab.encodeRange(${JSON.stringify(baseOpts)})`), 5000, 'encodeRange hung on stalled flush'),
      /video encoder flush stalled/,
    );
    await page.close();
  } finally {
    await sink.close();
    await chrome.close();
    await server.close();
  }
});

test('concurrent CLI motlab render and browser viewer Export on the same project queue cleanly without colliding or hanging', { timeout: 120000 }, async () => {
  const proj = join(dir, 'both');
  const mkScene = (name, color) => writeFileSync(join(proj, name), `<!doctype html><canvas id="c" width="320" height="180"></canvas><script>
    const c = document.getElementById('c').getContext('2d'); window.TOTAL = 0.5; window.ready = Promise.resolve(true);
    window.renderAt = () => { c.fillStyle = '${color}'; c.fillRect(0, 0, 320, 180); };</script>`);
  mkdirSync(proj, { recursive: true });
  mkScene('a.html', '#30e2a8');
  mkScene('b.html', '#f5d04e');
  writeFileSync(join(proj, 'project.json'), JSON.stringify({ fps: 20, scenes: ['a.html', 'b.html'] }));

  const reservation = createServer();
  await new Promise(r => reservation.listen(0, '127.0.0.1', r));
  const port = reservation.address().port;
  await new Promise(r => reservation.close(r));

  const childEnv = { ...process.env, MOTLAB_CACHE_DIR: cache };
  const viewer = spawn(process.execPath, ['--input-type=module', '-e',
    `import { startEditor } from ${JSON.stringify(EDITOR)}; startEditor(${JSON.stringify(proj)}, ${port}); process.on('disconnect', () => process.exit());`],
  { env: childEnv, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  let vLogs = '';
  viewer.stderr.on('data', d => { vLogs += d; });
  try {
    await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error(vLogs || 'viewer did not start')), 15000);
      viewer.stdout.on('data', d => { vLogs += d; if (vLogs.includes('Editor:')) { clearTimeout(t); ok(); } });
    });

    const cliOut = join(proj, 'out', 'cli.mp4');
    let cliLog = '';
    const cli = spawn(process.execPath, [BIN, 'render', proj, cliOut, '--scale', '1'], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    cli.stdout.on('data', d => { cliLog += d; });
    cli.stderr.on('data', d => { cliLog += d; });
    const cliDone = new Promise(r => cli.on('close', code => r(code)));

    const slug = basename(proj).toLowerCase();
    const browserRes = await fetch(`http://127.0.0.1:${port}/p/${slug}/export`, {
      method: 'POST',
      body: JSON.stringify({ project: 'project.json', scale: 1, tag: '1080p', parallel: 2 }),
    });
    assert.equal(browserRes.status, 200);
    const [cliCode, browserLog] = await Promise.all([cliDone, browserRes.text()]);

    assert.equal(cliCode, 0, `CLI failed:\n${cliLog}`);
    assert.match(browserLog.trim().split('\n').at(-1), /^DONE out\/both-1080p\.mp4 \d+$/, `Browser export failed:\n${browserLog}`);
    assert.ok(cliLog.includes('Waiting for another render') || browserLog.includes('Waiting for another render'),
      `expected one render to wait on the lock.\nCLI:\n${cliLog}\nBrowser:\n${browserLog}`);

    const [vCli, vBrowser] = await Promise.all([probeVideo(cliOut), probeVideo(join(proj, 'out', 'both-1080p.mp4'))]);
    assert.equal(vCli.frames, 20);
    assert.equal(vBrowser.frames, 20);

    // Cancelling a viewer export that is waiting on an external lock finishes immediately without disturbing the holder.
    const lockWait = withRenderLock(async () => {
      const waiting = fetch(`http://127.0.0.1:${port}/p/${slug}/export`, {
        method: 'POST',
        body: JSON.stringify({ project: 'project.json', scale: 1, tag: 'cancelwait', parallel: 1 }),
      });
      const res = await waiting;
      assert.equal(res.status, 200);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let chunk = '';
      while (!chunk.includes('Waiting for another render')) {
        const { done, value } = await within(reader.read(), 10000, 'viewer did not report waiting on render lock');
        if (done) break;
        chunk += value;
      }
      assert.equal((await fetch(`http://127.0.0.1:${port}/export/cancel`, { method: 'POST' })).status, 204);
      for (;;) {
        const { done, value } = await within(reader.read(), 10000, 'cancelled waiting export did not end');
        if (done) break;
        chunk += value;
      }
      assert.match(chunk, /CANCELLED/);
    });
    await lockWait;
  } finally {
    if (viewer.connected) viewer.disconnect();
    await new Promise(r => viewer.exitCode !== null || viewer.signalCode !== null ? r() : viewer.once('exit', r));
  }
});
