// Chrome's launch flags: --no-sandbox is added when, and only when, motlab
// runs as root, because Chrome refuses to start as root without it. And
// findChrome checks Chrome, Chromium, Edge, Brave and Playwright's Chromium in order.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { GPU_FLAGS, SANDBOX_FLAGS, chromeCandidates, findChrome, gpuFlags, playwrightChrome } from '../src/chrome.js';

test('--no-sandbox is passed exactly when running as root', () => {
  const root = typeof process.getuid === 'function' && process.getuid() === 0;
  assert.deepEqual(SANDBOX_FLAGS, root ? ['--no-sandbox'] : []);
});

test('MOTLAB_GPU=default leaves out --force_high_performance_gpu and keeps the other GPU flags', () => {
  assert.deepEqual(gpuFlags({}), GPU_FLAGS);
  assert.ok(gpuFlags({}).includes('--force_high_performance_gpu'));
  for (const value of ['default', 'DEFAULT']) {
    const flags = gpuFlags({ MOTLAB_GPU: value });
    assert.ok(!flags.includes('--force_high_performance_gpu'));
    assert.ok(flags.includes('--enable-gpu'));
    assert.ok(flags.includes('--enable-unsafe-swiftshader'));
  }
});

test("Playwright's newest Chromium is found, by revision number, and only where its executable is", () => {
  const dir = mkdtempSync(join(tmpdir(), 'motlab-pw-'));
  try {
    const exe = (folder, ...rest) => { const p = join(dir, folder, ...rest); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, ''); return p; };
    exe('chromium-999', 'chrome-linux64', 'chrome');
    const newest = exe('chromium-1248', 'chrome-linux64', 'chrome');
    mkdirSync(join(dir, 'chromium-1300'));                                    // an unfinished download: no executable
    exe('chromium_headless_shell-1400', 'chrome-headless-shell-linux64', 'chrome-headless-shell');
    assert.equal(playwrightChrome(dir, 'linux-x64'), newest);                 // 1248 beats 999 as a number, not as text
    assert.equal(playwrightChrome(dir, 'win32-x64'), null);                   // the Linux build is not used on Windows
    const win = exe('chromium-1248', 'chrome-win64', 'chrome.exe');
    assert.equal(playwrightChrome(dir, 'win32-x64'), win);
    assert.equal(playwrightChrome(join(dir, 'missing'), 'linux-x64'), null);
    assert.equal(playwrightChrome(dir, 'freebsd-x64'), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('findChrome checks Chrome, Chromium, Edge, Brave, then Playwright on each OS, and respects explicit overrides', () => {
  const from = (present, opts = {}) => {
    const set = new Set(present);
    return findChrome(opts.explicit, { env: opts.env || {}, platform: opts.platform || 'win32', exists: p => set.has(p), playwright: () => opts.pw ?? null });
  };

  // Windows: Edge is found when Chrome is absent; Chrome still wins over Edge; per-user LOCALAPPDATA paths work
  const winEnv = { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local\\' };
  const chromeSys = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const chromeUser = 'C:/Users/me/AppData/Local/Google/Chrome/Application/chrome.exe';
  const chromiumUser = 'C:/Users/me/AppData/Local/Chromium/Application/chrome.exe';
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const brave = 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
  const pw = 'C:/Users/me/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe';
  assert.equal(from([chromeSys, edge, brave, pw], { env: winEnv, pw }), chromeSys);
  assert.equal(from([chromeUser, edge, brave], { env: winEnv }), chromeUser);
  assert.equal(from([chromiumUser, edge], { env: winEnv }), chromiumUser);
  assert.equal(from([edge, brave, pw], { env: winEnv, pw }), edge);
  assert.equal(from([brave, pw], { env: winEnv, pw }), brave);
  assert.equal(from([pw], { env: winEnv, pw }), pw);

  // macOS and Linux: Edge and Brave are found after Chrome and Chromium
  assert.equal(from(['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'], { platform: 'darwin' }),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  assert.equal(from(['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'], { platform: 'darwin' }),
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser');
  assert.equal(from(['/usr/bin/microsoft-edge', '/usr/bin/brave-browser'], { platform: 'linux' }), '/usr/bin/microsoft-edge');
  assert.equal(from(['/usr/bin/brave-browser'], { platform: 'linux' }), '/usr/bin/brave-browser');
  assert.ok(chromeCandidates('linux').includes('/usr/bin/google-chrome-stable'));

  // Explicit --chrome and CHROME take precedence and fail instead of falling back when missing
  assert.equal(from(['/custom/browser', chromeSys], { explicit: '/custom/browser', env: { CHROME: edge } }), '/custom/browser');
  assert.equal(from([edge, chromeSys], { env: { CHROME: edge } }), edge);
  assert.throws(() => from([edge], { explicit: '/missing/browser' }), /No Chromium-based browser found/);
  assert.throws(() => from([edge], { env: { CHROME: '/missing/browser' } }), /No Chromium-based browser found/);
  assert.throws(() => from([], { platform: 'linux' }), /No Chromium-based browser found/);
});
