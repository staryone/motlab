// Launches headless Chrome on the real GPU and talks to it over the DevTools protocol (no dependency: Node's WebSocket).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

// Default executable paths for Chromium-based browsers, in preference order:
// Google Chrome, Chromium, Microsoft Edge, then Brave. Other Chromium builds work via --chrome or CHROME.
export function chromeCandidates(platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const local = (env.LOCALAPPDATA || (env === process.env ? join(homedir(), 'AppData', 'Local') : '')).replaceAll('\\', '/').replace(/\/+$/, '');
    const user = rel => (local ? `${local}/${rel}` : null);
    return [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      user('Google/Chrome/Application/chrome.exe'),
      user('Chromium/Application/chrome.exe'),
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      user('Microsoft/Edge/Application/msedge.exe'),
      'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
      'C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe',
      user('BraveSoftware/Brave-Browser/Application/brave.exe'),
    ].filter(Boolean);
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ];
  }
  return [
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable',
    '/usr/bin/brave-browser', '/usr/bin/brave',
  ];
}

// Playwright downloads Chrome for Testing into chromium-<revision> folders in its own cache (or PLAYWRIGHT_BROWSERS_PATH),
// so a machine set up for Playwright has a Chrome without a system install. Folder and file names are the ones in
// Playwright's registry (packages/playwright-core/src/server/registry/index.ts). Its chromium_headless_shell folders are
// left out: that is the old headless mode, and motlab runs --headless=new.
const PLAYWRIGHT_EXE = {
  'linux-x64': ['chrome-linux64', 'chrome'],
  'linux-arm64': ['chrome-linux-arm64', 'chrome'],
  'darwin-x64': ['chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
  'darwin-arm64': ['chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
  'win32-x64': ['chrome-win64', 'chrome.exe'],
};

function playwrightDir() {
  const env = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (env === '0') return null;   // the browsers sit inside one project's node_modules
  if (env) return env;
  const home = homedir();
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'ms-playwright');
  if (process.platform === 'darwin') return join(home, 'Library', 'Caches', 'ms-playwright');
  return join(process.env.XDG_CACHE_HOME || join(home, '.cache'), 'ms-playwright');
}

// The newest Playwright Chromium in dir that has its executable, or null.
export function playwrightChrome(dir = playwrightDir(), platform = `${process.platform}-${process.arch}`) {
  const exe = PLAYWRIGHT_EXE[platform];
  if (!dir || !exe) return null;
  let names; try { names = readdirSync(dir); } catch { return null; }
  return names.map(n => /^chromium-(\d+)$/.exec(n)).filter(Boolean).sort((a, b) => b[1] - a[1])
    .map(m => join(dir, m[0], ...exe)).find(p => existsSync(p)) ?? null;
}

export function findChrome(explicit, { env = process.env, platform = process.platform, exists = existsSync, playwright = () => playwrightChrome() } = {}) {
  const path = explicit || env.CHROME || chromeCandidates(platform, env).find(p => exists(p)) || playwright();
  if (!path || !exists(path)) throw new Error("No Chromium-based browser found (looked for Chrome, Chromium, Edge, Brave and Playwright's Chromium). Pass --chrome <path> or set CHROME=/path/to/browser");
  return path;
}

// --force_high_performance_gpu matters on dual-GPU laptops: without it headless Chrome draws on the integrated GPU.
// --enable-unsafe-swiftshader lets WebGL fall back to software on a machine without a usable GPU (a Linux CI runner
// has no WebGL2 otherwise); with a GPU it changes nothing. It is "unsafe" for browsing untrusted sites, and motlab
// only opens the user's own pages.
export const GPU_FLAGS = ['--enable-gpu', '--force_high_performance_gpu', '--enable-unsafe-swiftshader', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])];

// MOTLAB_GPU=default leaves out --force_high_performance_gpu so Chrome stays on its default (integrated) GPU.
// Useful on dual-GPU laptops whose discrete GPU has no hardware video encoder.
export function gpuFlags(env = process.env) {
  return env.MOTLAB_GPU?.toLowerCase() === 'default'
    ? GPU_FLAGS.filter(f => f !== '--force_high_performance_gpu')
    : GPU_FLAGS;
}

// Chrome refuses to start as root without --no-sandbox ("Running as root without
// --no-sandbox is not supported"), which is how it runs in a container or on a
// VPS logged in as root. motlab only opens the user's own pages, so the sandbox
// buys nothing here; add the flag when root, and only then.
export const SANDBOX_FLAGS = typeof process.getuid === 'function' && process.getuid() === 0 ? ['--no-sandbox'] : [];

// What Chrome otherwise fills a profile with and a render has no use for: its own downloads, and the extensions it
// installs for programs on the machine.
const QUIET_FLAGS = ['--disable-extensions', '--disable-component-extensions-with-background-pages', '--disable-component-update', '--disable-background-networking', '--disable-default-apps', '--disable-sync'];

const live = new Set();
process.on('exit', () => { for (const c of live) c.killSync(); });

// profile: a folder Chrome keeps between runs (its cache, for a model it downloads once). Without it the profile is a
// new temporary folder, removed on close.
export async function launchChrome({ chromePath, extraArgs = [], profile: keep }) {
  const profile = keep || mkdtempSync(join(tmpdir(), 'motlab-chrome-'));
  const proc = spawn(chromePath, [
    '--headless=new', ...gpuFlags(), ...SANDBOX_FLAGS, ...QUIET_FLAGS,
    '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--window-size=1920,1080', ...extraArgs, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let ws = null, closed = false, hasGpu;
  const pending = new Map(), listeners = new Map();
  const rejectAll = msg => {
    closed = true;
    for (const p of pending.values()) p.no(new Error(msg));
    pending.clear();
  };
  const rejectSession = (sessionId, msg) => {
    for (const [id, p] of pending) {
      if (p.sessionId !== sessionId) continue;
      pending.delete(id);
      p.no(new Error(msg));
    }
  };
  const RM = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
  const kill = () => {
    try { ws?.close(); } catch {}
    rejectAll('Chrome connection closed');
    if (proc.exitCode === null && proc.signalCode === null) {
      try { proc.kill('SIGKILL'); } catch { try { proc.kill(); } catch {} }
    }
  };
  const killSync = () => { kill(); if (!keep) try { rmSync(profile, RM); } catch {} };

  try {
    const wsUrl = await new Promise((ok, no) => {
      let err = '';
      const timer = setTimeout(() => no(new Error('Chrome did not open a DevTools port within 30 s')), 30000);
      proc.stderr.on('data', d => {   // keep draining stderr for the whole run so the pipe never fills
        if (err.length < 20000) err += d;
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
        if (m) { clearTimeout(timer); ok(m[1]); }
      });
      proc.once('exit', code => { clearTimeout(timer); no(new Error(`Chrome exited early (code ${code}): ${err.slice(0, 400)}`)); });
      proc.once('error', e => { clearTimeout(timer); no(e); });
    });

    ws = new WebSocket(wsUrl);
    await new Promise((ok, no) => {
      const timer = setTimeout(() => no(new Error('Chrome DevTools WebSocket did not open within 15 s')), 15000);
      const done = fn => { clearTimeout(timer); proc.off('exit', onExit); fn(); };
      const onExit = code => done(() => no(new Error(`Chrome exited before DevTools connected (code ${code})`)));
      proc.once('exit', onExit);
      ws.onopen = () => done(ok);
      ws.onerror = () => done(() => no(new Error('could not connect to Chrome DevTools')));
      ws.onclose = () => done(() => no(new Error('Chrome DevTools closed while connecting')));
    });

    let nextId = 0;
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id !== undefined) {
        const p = pending.get(m.id); if (!p) return; pending.delete(m.id);
        if (m.error) p.no(new Error(`${p.method}: ${m.error.message}`)); else p.ok(m.result);
      } else {
        // In a reused Chrome process, a single tab crashing or detaching leaves the browser WebSocket open; reject
        // that session's pending CDP calls immediately instead of hanging forever.
        if (m.method === 'Target.detachedFromTarget' && m.params?.sessionId) rejectSession(m.params.sessionId, 'Chrome page detached');
        else if (m.method === 'Inspector.targetCrashed' && m.sessionId) rejectSession(m.sessionId, 'Chrome page crashed');
        for (const fn of listeners.get(m.method) || []) fn(m.params, m.sessionId);
      }
    };
    ws.onclose = () => rejectAll('Chrome connection closed');
    proc.once('exit', () => rejectAll('Chrome exited'));

    const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
      if (closed) return no(new Error('Chrome connection closed'));
      const id = ++nextId; pending.set(id, { ok, no, method, sessionId });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
    const on = (event, fn) => {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
      return () => { const a = listeners.get(event), i = a ? a.indexOf(fn) : -1; if (i >= 0) a.splice(i, 1); };
    };

    const chrome = {
      send, on, killSync, rejectSession,
      get closed() { return closed; },
      async close() {
        live.delete(chrome);
        if (proc.exitCode === null && proc.signalCode === null) {
          const gone = new Promise(r => proc.once('exit', r));
          try { await Promise.race([send('Browser.close'), new Promise(r => setTimeout(r, 2000))]); } catch {}
          await Promise.race([gone, new Promise(r => setTimeout(r, 3000))]);
        }
        kill();
        // not rmSync: clearing out a profile takes up to a second, and a render has ffmpeg to run meanwhile
        if (!keep) await rm(profile, RM).catch(() => {});
      },
      // Whether Chrome draws on a GPU. Without one it draws in software, all its tabs on one thread.
      onGpu: () => hasGpu ??= send('SystemInfo.getInfo').then(({ gpu }) => {
        const name = gpu.auxAttributes?.glRenderer;
        return !!name && !/swiftshader|llvmpipe|basic render/i.test(name);
      }),
    };
    live.add(chrome);
    chrome.version = (await Promise.race([
      send('Browser.getVersion'),
      new Promise((_, no) => setTimeout(() => no(new Error('Chrome did not answer Browser.getVersion within 15 s')), 15000)),
    ])).product;
    return chrome;
  } catch (e) { killSync(); throw e; }
}

// One page (tab) in a Chrome process: evaluate code in it and receive the messages the in-page runtime emits.
// With create: true, opens a fresh tab (leaving Chrome's initial blank tab alive) so a Chrome process can be reused across parts.
export async function attachPage(chrome, { create = false } = {}) {
  const targetId = create
    ? (await chrome.send('Target.createTarget', { url: 'about:blank' })).targetId
    : (await chrome.send('Target.getTargets')).targetInfos.find(t => t.type === 'page')?.targetId;
  if (!targetId) throw new Error('Chrome has no page target');
  let sessionId = null, detachedReason = null;
  let offExc = () => {}, offBind = () => {}, offDetach = () => {}, offCrash = () => {};
  const close = async () => {
    offExc(); offBind(); offDetach(); offCrash();
    detachedReason ??= 'Chrome page closed';
    if (sessionId) chrome.rejectSession?.(sessionId, detachedReason);
    if (create) await chrome.send('Target.closeTarget', { targetId }).catch(() => {});
  };
  try {
    ({ sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true }));
    offDetach = chrome.on('Target.detachedFromTarget', p => { if (p?.sessionId === sessionId) detachedReason ??= 'Chrome page detached'; });
    offCrash = chrome.on('Inspector.targetCrashed', (_, sid) => { if (sid === sessionId) detachedReason ??= 'Chrome page crashed'; });
    const send = (method, params) => detachedReason
      ? Promise.reject(new Error(detachedReason))
      : chrome.send(method, params, sessionId);

    const errors = [], emitHandlers = [];
    // A SyntaxError's description names no file, so the file and line are added from the exception details.
    const where = d => d.url ? ` (${decodeURIComponent(new URL(d.url).pathname)}:${d.lineNumber + 1}:${d.columnNumber + 1})` : '';
    offExc = chrome.on('Runtime.exceptionThrown', (p, sid) => {
      if (sid !== sessionId) return;
      const d = p.exceptionDetails, text = d.exception?.description || d.text, place = where(d);
      errors.push(place && !text.includes(place.slice(2, -1)) ? text + place : text);
    });
    offBind = chrome.on('Runtime.bindingCalled', (p, sid) => {
      if (sid !== sessionId || p.name !== '__motlabEmit') return;
      let msg; try { msg = JSON.parse(p.payload); } catch { return; }
      for (const fn of emitHandlers) fn(msg);
    });
    await send('Page.enable'); await send('Runtime.enable'); await send('Runtime.addBinding', { name: '__motlabEmit' });

    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'page error');
      return r.result.value;
    };
    return { send, evaluate, errors, onEmit: fn => emitHandlers.push(fn), navigate: url => send('Page.navigate', { url }), close };
  } catch (e) { await close(); throw e; }
}
