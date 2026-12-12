import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkMotion } from './check.js';
import { depthMaps } from './depth.js';
import { matteClip } from './matte.js';
import { checkSounds, tally } from './sfx.js';
import { doctor } from './doctor.js';
import { describe, historyOn, listCheckpoints, restoreCheckpoint, saveCheckpoint, setHistoryOn } from './history.js';
import { startEditor } from './editor.js';
import { projectPaths, renderProject, renderProjectStills } from './project.js';
import { dumpEvents, renderStills, renderVideo } from './render.js';
import { uninstall } from './uninstall.js';
import { PKG, update } from './update.js';
import { openInViewer, restartViewer, startViewer, stopViewer, workInViewer } from './viewer.js';

const USAGE = `motlab: render a canvas page (canvas #c, renderAt(t), TOTAL, ready, EVENTS) with headless Chrome and WebCodecs.

  motlab render <project> [out.mp4] [--scale 2] [--only 3] [--fresh] [--parallel 3] [--qp 22] [--codec hevc]
                                                     all scenes and audio in project.json, as one MP4. Scenes that did
                                                     not change since the last render are reused
  motlab new    <folder>                             a new project in <folder>, a copy of the sample project to start from
  motlab start                                       the viewer in the background at http://127.0.0.1:4173, for every
                                                     project; the menu lists the projects in this folder.
                                                     --domain viewer.example.com serves it behind a reverse proxy,
                                                     with the login password in MOTLAB_VIEWER_PASSWORD
  motlab edit   [project]                            open a project in the viewer (starting it if needed) and print its
                                                     address. [project] is a folder with project.json, or a project
                                                     file in it (video/storyboard.json). Clicks go to selection.json
  motlab stop | restart                              end the viewer, or start it again from the same folder
  motlab working <project> [text] [--note 3,5] [--scene 2]
                                                     show in the open viewer what the agent is working on, until
                                                     motlab working <project> --done (or 10 minutes without a change).
                                                     Both keep a checkpoint of the project first
  motlab history <project>                           the project's checkpoints, newest first, with what changed in each
  motlab history <project> on | off                  keep them by themselves or not (on unless turned off)
  motlab history <project> restore <id> [--file f]   put this version of the project (or one file) back as it was; a checkpoint of
                                                     how it is now is kept first, so it can be undone
  motlab stills <page.html> <outDir> <t1> <t2> ...  [--scale 1] [--format png|jpg]
  motlab stills <project> <outDir> <t1> <t2> ...     frames of the whole video at those times, with transitions and overlays
  motlab video  <page.html> <out.mp4> [--fps 24] [--scale 2] [--audio file] [--encoder auto|hw|sw] [--workers N]
  motlab events <page.html> <out.json>
  motlab check  <page.html|project>                  how each scene moves, frame by frame: where nothing moves, moves at an
                                                     even speed or that stop dead, jumps, text too small or too short to read
  motlab depth  <image> [<image> ...] [--cpu]        a depth map of each photo or frame, nearer lighter, as
                                                     <name>.depth.png next to it, for depth_layers.py. The model
                                                     (Depth Anything V2 Small, about 70 MB) is downloaded on the first
                                                     run. --cpu runs it without the GPU
  motlab matte  <clip> --click x,y [--click x,y] [--exclude x,y] [--box x1,y1,x2,y2] [--points name] [--not name]
                [--at seconds] [--range from,to] [--name matte] [--cpu]
                                                     which pixels are an object in every frame of a clip, from clicks on
                                                     it at --at, as <clip>.<name>.matte.webm next to it and an entry in
                                                     <clip>.track.json, for drawing animation behind it. The model
                                                     (SAM 2.1 tiny, about 80 MB) is downloaded on the first run
  motlab sfx    <sound|folder> ... --want "a coin dropped on a table" [--want ...] [--not "keys jingling"] [--json out.json] [--cpu]
                                                     checks that each sound is the one asked for: scores it against the
                                                     --want lines and against sounds it could be mistaken for, and says
                                                     match, unsure or no, best first. The model (LAION CLAP) is downloaded
                                                     on the first run: about 310 MB with WebGPU (fp16), 160 MB with --cpu
  motlab audio-check <sound|folder|project> [--film] [--set] [--loop] [--context balanced|music-led|voice-led|sfx-only|ui-demo]
                                                     measures ITU-R BS.1770 LUFS, 4x true peak, signal integrity,
                                                     restraint density, 10-band octave readout and HTML audition sheet
  motlab styles [families|browse|search|show|pick|compose|stats] [...]
                                                     browse, search, auto-pick and combine ready-made animation styles
                                                     from skills/motlab-styles/ (4,800+ permissive open-source styles)
  motlab help                                        this list (also motlab --help or -h)
  motlab version                                     the installed version (also motlab --version or -v)
  motlab doctor                                      check Node, Chrome, ffmpeg, the skill's Python packages and earshot
  motlab setup  [--skill claude|agents|antigravity|hermes|...] [--skill-dir <dir>] [--link] [--update] [--dry-run]
                                                     copy the skills to agent folders (after npm install -g; default
                                                     Claude Code), and add the command when npm's folder is not on
                                                     PATH. --update copies them again where they went before
  motlab update [--dry-run]                          the newest motlab from GitHub, its npm packages, and the skills
                                                     copied again to every agent folder they were installed in (for an
                                                     npm install it says which version is out and how to get it)
  motlab uninstall [--dry-run] [--yes]               remove the skills, ~/.motlab, the cache folder and a clone's
                                                     command (it lists them and asks first; the clone folder or the npm
                                                     package is left)

  --fps       frames per second (default 24)
  --scale     passed to the page as ?scale=; 2 turns a 1920x1080 page into 4K (default 2 for video, 1 for stills)
  --audio     audio file to mux in (AAC 320k, or 16-bit PCM for prores4444); cut to the video length
  --encoder   auto = fastest encoder with constant quality in the saved probe for this machine and size,
              hw = fastest hardware encoder, sw = software (fastest at 1080p, but its quality has a ceiling)
  --codec     auto | h264 | hevc | prores4444 (default auto; prores4444 writes a .mov with alpha and PCM audio)
  --workers   split the frames over N Chrome processes and join the parts with ffmpeg concat (default 1)
  --qp        constant QP for encoders that support it (default 18 for H.264, 20 for HEVC; lower = better, larger)
  --bitrate   use variable bitrate at this many Mbit/s instead of constant QP
  --mux       auto | mediabunny | raw (auto tries Mediabunny, then raw bitstream + ffmpeg -c copy)
  --reprobe   time the encoders again instead of using the saved probe
  --only      re-render these scenes (1-based, comma separated) although they did not change (render only)
  --fresh     re-render every scene instead of reusing the ones that did not change (render only)
  --parallel  render this many scenes and transitions at once, each in its own tab (render only; default 3, or
              fewer with under 12 CPU threads or 3 GB of free memory)
  --root      folder to serve (default: the nearest folder above the page with a project.json, else the page's folder)
  --chrome    path to Chrome, Edge, Brave or Chromium (default: autodetect, or the CHROME environment variable)

Chrome runs with --enable-gpu --force_high_performance_gpu --enable-unsafe-swiftshader (set MOTLAB_GPU=default to leave out --force_high_performance_gpu), plus --no-sandbox when running as root (--gpu is deprecated: older commands that pass it
keep working with a warning, until 2.0). Needs ffmpeg and ffprobe on PATH.

Engine folder: ${fileURLToPath(new URL('..', import.meta.url))}  (README.md, example/, src/page/footage.js)`;

const oneOf = (name, v, list) => { if (v !== undefined && !list.includes(v)) throw new Error(`--${name} must be one of: ${list.join(', ')}`); return v; };
const numbers = (name, what) => v => {
  if (v === undefined) return undefined;
  return v.split(',').map(s => {
    const n = Number(s.trim());
    if (!Number.isInteger(n) || n < 1) throw new Error(`--${name}: "${s.trim()}" is not a ${what} number`);
    return n;
  });
};
const only = numbers('only', 'scene');
const num = (name, v, { min = 0, int = false } = {}) => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || (int && !Number.isInteger(n))) throw new Error(`--${name}: "${v}" is not a valid value`);
  return n;
};

// motlab new <folder>: a copy of the sample project, without what a render or the viewer left in it.
const LEFT_OUT = new Set(['out', 'selection', 'selection.json', 'selection.png', '.motlab']);
function newProject(folder) {
  if (!folder) throw new Error('new needs a folder for the project, such as: motlab new my-video');
  const to = resolve(folder), from = fileURLToPath(new URL('../example', import.meta.url));
  if (existsSync(to) && readdirSync(to).length) throw new Error(`${to} is not empty. Pick a new folder for the project`);
  cpSync(from, to, { recursive: true, filter: f => !LEFT_OUT.has(relative(from, f).split(sep)[0]) });
  console.log(`New project in ${to}: three scenes, music and three sound effects to start from.\nOpen it in the viewer: motlab edit ${JSON.stringify(folder)}`);
  return 0;
}

export async function main(argv) {
  // setup hands its options to install.js, which has its own (--skill, --skill-dir, --link, --update, --dry-run).
  if (argv[0] === 'setup') {
    const install = fileURLToPath(new URL('../install.js', import.meta.url));
    return spawnSync(process.execPath, [install, '--skills-only', ...argv.slice(1)], { stdio: 'inherit' }).status ?? 1;
  }
  // styles hands its subcommands and options to skills/motlab-styles/scripts/styles.mjs.
  if (argv[0] === 'styles') {
    const { runStylesCli } = await import('../skills/motlab-styles/scripts/styles.mjs');
    return runStylesCli(argv.slice(1));
  }
  if (argv[0] === 'audio-check') {
    const script = fileURLToPath(new URL('../skills/motlab/scripts/audio_check.py', import.meta.url));
    const pyBins = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
    for (const py of pyBins) {
      const r = spawnSync(py, [script, ...argv.slice(1)], { stdio: 'inherit' });
      if (!r.error) return r.status ?? 1;
    }
    throw new Error('audio-check requires Python 3 with numpy and scipy (check with motlab doctor)');
  }
  const { values: v, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
    fps: { type: 'string' }, scale: { type: 'string' }, audio: { type: 'string' }, encoder: { type: 'string' }, codec: { type: 'string' },
    workers: { type: 'string' }, bitrate: { type: 'string' }, qp: { type: 'string' }, mux: { type: 'string' }, root: { type: 'string' }, chrome: { type: 'string' },
    only: { type: 'string' }, fresh: { type: 'boolean' }, domain: { type: 'string' }, parallel: { type: 'string' }, note: { type: 'string' }, scene: { type: 'string' }, done: { type: 'boolean' },
    format: { type: 'string' }, file: { type: 'string' }, reprobe: { type: 'boolean' }, cpu: { type: 'boolean' }, at: { type: 'string' }, click: { type: 'string', multiple: true }, exclude: { type: 'string', multiple: true }, box: { type: 'string' }, points: { type: 'string' }, not: { type: 'string', multiple: true }, name: { type: 'string' }, range: { type: 'string' }, want: { type: 'string', multiple: true }, json: { type: 'string' }, 'dry-run': { type: 'boolean' }, yes: { type: 'boolean', short: 'y' }, foreground: { type: 'boolean' }, gpu: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'v' },
  } });
  const [mode, page, out, ...rest] = positionals;
  // deprecated (docs/stability.md): the GPU is used by default, so --gpu does nothing; it goes in 2.0
  if (v.gpu) console.warn('--gpu is deprecated and does nothing: motlab uses the GPU by default. Leave it out; it is removed in motlab 2.0.');
  if (v.help || mode === 'help' || !mode && !v.version) { console.log(USAGE); return v.help || mode ? 0 : 1; }   // motlab help, --help or -h
  if (v.version || mode === 'version') { console.log(PKG.version); return 0; }   // motlab version, --version or -v
  if (mode === 'doctor') return doctor();
  if (mode === 'update') return update({ dryRun: v['dry-run'] });
  if (mode === 'uninstall') return uninstall({ dryRun: v['dry-run'], yes: v.yes });
  // --foreground is the server itself (what start runs in the background); it runs until it is stopped.
  if (mode === 'start') return v.foreground ? (await startEditor(page, undefined, { domain: v.domain }) === 'joined' ? 0 : new Promise(() => {})) : (await startViewer({ domain: v.domain }), 0);
  if (mode === 'new') return newProject(page);
  if (mode === 'edit') { await openInViewer(page); return 0; }
  if (mode === 'stop') { await stopViewer(); return 0; }
  if (mode === 'restart') { await restartViewer(); return 0; }
  if (mode === 'working') {
    // a checkpoint before the agent's round and after it, for the viewer's history and motlab history
    if (page) await saveCheckpoint(projectPaths(page).root, { auto: true, why: { kind: v.done ? 'after' : 'before', project: basename(projectPaths(page).file), notes: numbers('note', 'note')(v.note) || [], scenes: numbers('scene', 'scene')(v.scene) || [], text: [out, ...rest].filter(Boolean).join(' ').slice(0, 200) } });
    await workInViewer(page, { notes: numbers('note', 'note')(v.note) || [], scenes: numbers('scene', 'scene')(v.scene) || [], text: [out, ...rest].filter(Boolean).join(' '), done: v.done });
    return 0;
  }
  if (mode === 'history') {
    if (!page) throw new Error('history needs a project folder or project file');
    const { root, file } = projectPaths(page), version = basename(file);   // the version a restore works on
    if (out === 'on' || out === 'off') {
      setHistoryOn(root, out === 'on');
      console.log(out === 'on' ? 'History on: motlab working keeps a checkpoint before and after each round.' : 'History off: no new checkpoints until it is turned on again. The ones kept stay.');
      return 0;
    }
    if (out === 'restore') {
      if (!rest[0]) throw new Error('history restore needs a checkpoint id (motlab history <project> lists them)');
      const { changed, before } = await restoreCheckpoint(root, rest[0], { file: v.file, version });
      console.log(changed.length ? `Restored ${changed.join(', ')} from ${rest[0]}.` : `Nothing to restore: ${v.file || version} is as it was at ${rest[0]}.`);
      if (before) console.log(`How it was just before is checkpoint ${before}: motlab history <project> restore ${before} undoes this.`);
      return 0;
    }
    if (out) throw new Error(`unknown history command "${out}" (on, off or restore)`);
    const list = await listCheckpoints(root, { version });
    if (!historyOn(root)) console.log('History is off for this folder: motlab history <project> on turns it on.');
    if (!list.length) console.log('No checkpoints yet. motlab working keeps one before and after each round of work.');
    for (const c of list) {
      const what = c.first ? `the first checkpoint, ${c.files} files` : c.changed.length > 8 ? `changed: ${c.changed.slice(0, 8).join(', ')} and ${c.changed.length - 8} more`
        : c.changed.length ? `changed: ${c.changed.join(', ')}` : 'nothing changed';
      console.log(`${c.id}  ${new Date(c.time).toLocaleString()}  ${describe(c)}\n    ${what}`);
    }
    return 0;
  }
  if (mode === 'depth') {
    const images = positionals.slice(1);
    if (!images.length) throw new Error('depth needs one or more images');
    const r = await depthMaps(images, { chromePath: v.chrome, cpu: v.cpu, log: m => console.log(m) });
    for (const m of r.maps) console.log(`${m.out}  ${m.width}x${m.height}, ${m.seconds.toFixed(1)} s`);
    console.log(`Depth Anything V2 Small on ${r.device === 'webgpu' ? 'the GPU (WebGPU)' : 'the CPU'}, ${r.dtype}.`);
    return 0;
  }
  if (mode === 'matte') {
    if (!page) throw new Error('matte needs a video file');
    const xy = (flag, s, n = 2) => { const v = String(s).split(',').map(Number); if (v.length !== n || v.some(x => !Number.isFinite(x))) throw new Error(`--${flag} takes ${n} numbers separated by commas, got "${s}"`); return v; };
    const r = await matteClip(page, { at: num('at', v.at, { min: 0 }) ?? 0, clicks: (v.click || []).map(s => xy('click', s)), exclude: (v.exclude || []).map(s => xy('exclude', s)),
      box: v.box && xy('box', v.box, 4), points: v.points, not: v.not?.at(-1), range: v.range && xy('range', v.range), name: v.name, chromePath: v.chrome, cpu: v.cpu, log: m => console.log(m) });
    console.log(`${r.file}  ${r.frames} frames in ${r.seconds.toFixed(1)} s${r.weak ? `, ${r.weak} weak or empty` : ''}`);
    console.log(`SAM 2.1 tiny on ${r.device === 'webgpu' ? 'the GPU (WebGPU)' : 'the CPU'}, ${r.dtype}. Its entry is in ${r.track}.`);
    return 0;
  }
  if (mode === 'sfx') {
    const files = positionals.slice(1);
    if (!files.length) throw new Error('sfx needs one or more sound files or folders');
    const r = await checkSounds(files, { want: v.want || [], not: (v.not || []).flatMap(s => s.split(',')), chromePath: v.chrome, cpu: v.cpu, log: m => console.log(m) });
    const rel = f => relative(process.cwd(), f) || f;
    for (const s of r.sounds) {
      if (s.error || s.result === 'silent') { console.log(`${s.result.padEnd(6)}  ${rel(s.file)}${s.error ? `: ${s.error}` : ''}`); continue; }
      const like = s.result === 'match' ? '' : r.want.includes(s.label) ? ', closest to what was asked, but not by enough' : `, sounds most like "${s.label}"`;
      console.log(`${s.result.padEnd(6)}  ${s.score.toFixed(2)}  ${rel(s.file)}  ${s.seconds.toFixed(1)} s${like}`);
    }
    console.log(`${tally(r.sounds)}. Scored against: ${r.rivals.map(x => `"${x}"`).join(', ')}.`);
    console.log(`LAION CLAP on ${r.device === 'webgpu' ? 'the GPU (WebGPU)' : 'the CPU'}, ${r.dtype}. Listen to the matches before they go into the video.`);
    if (v.json) { writeFileSync(v.json, JSON.stringify({ want: r.want, rivals: r.rivals, sounds: r.sounds.map(s => ({ ...s, file: rel(s.file), score: +s.score.toFixed(4), probs: s.probs && Object.fromEntries(Object.entries(s.probs).map(([k, p]) => [k, +p.toFixed(4)])) })) }, null, 2) + '\n'); console.log(`scores -> ${v.json}`); }
    return 0;
  }
  if (mode === 'render') {
    if (!page) throw new Error('render needs a project folder or project file');
    await renderProject({ dir: page, out, scale: num('scale', v.scale, { min: 0.01 }), only: only(v.only), fresh: v.fresh, parallel: num('parallel', v.parallel, { min: 1, int: true }),
      qp: num('qp', v.qp, { min: 0, int: true }), codec: oneOf('codec', v.codec, ['auto', 'h264', 'hevc', 'prores4444']) });
    return 0;
  }
  if (mode === 'check') {
    if (!page) throw new Error('check needs a scene page or a project folder');
    if (out) throw new Error(`unexpected arguments: ${[out, ...rest].join(' ')}`);
    await checkMotion(page, { chrome: v.chrome });
    return 0;
  }
  if (!['stills', 'video', 'events'].includes(mode)) throw new Error(`unknown mode "${mode}" (render, new, start, edit, stop, restart, working, history, stills, video, events, check, depth, matte, sfx, doctor, setup, update, uninstall, help or version)`);
  if (!page || !out) throw new Error(`${mode} needs a page and an output path`);
  const common = { page, root: v.root, chrome: v.chrome };

  if (mode === 'events') { await dumpEvents({ ...common, out }); return 0; }
  if (mode === 'stills') {
    const times = rest.map(t => num('time', t));
    if (!times.length) throw new Error('stills needs at least one time in seconds');
    if (!/\.html?$/i.test(page)) {   // a project folder or file: times of the video, with transitions and overlays
      await renderProjectStills({ dir: page, outDir: out, times, scale: num('scale', v.scale, { min: 0.01 }), format: oneOf('format', v.format, ['png', 'jpg']) });
      return 0;
    }
    await renderStills({ ...common, outDir: out, times, scale: num('scale', v.scale, { min: 0.01 }), format: oneOf('format', v.format, ['png', 'jpg']) });
    return 0;
  }
  if (rest.length) throw new Error(`unexpected arguments: ${rest.join(' ')}`);
  const bitrate = num('bitrate', v.bitrate, { min: 0.1 });
  await renderVideo({ ...common, out, audio: v.audio, fps: num('fps', v.fps, { min: 1 }), scale: num('scale', v.scale, { min: 0.01 }),
    workers: num('workers', v.workers, { min: 1, int: true }), bitrate: bitrate && bitrate * 1e6, qp: num('qp', v.qp, { min: 0, int: true }), reprobe: v.reprobe,
    encoder: oneOf('encoder', v.encoder, ['auto', 'hw', 'sw']), codec: oneOf('codec', v.codec, ['auto', 'h264', 'hevc', 'prores4444']), mux: oneOf('mux', v.mux, ['auto', 'mediabunny', 'raw']) });
  return 0;
}
