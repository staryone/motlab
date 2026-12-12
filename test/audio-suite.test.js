import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { audioConnectorsCheck } from '../src/doctor.js';

const python = process.platform === 'win32' ? 'python' : 'python3';
const scripts = fileURLToPath(new URL('../skills/motlab/scripts/', import.meta.url));
const bin = fileURLToPath(new URL('../bin/motlab.js', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'motlab-audio-suite-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const py = (args, expectStatus = 0) => {
  const r = spawnSync(python, args, { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(r.status, expectStatus, `${args.join(' ')}\nSTDOUT:\n${r.stdout}\nSTDERR:\n${r.stderr}`);
  return r;
};

const pyCode = (code, ...args) => {
  const r = spawnSync(python, ['-c', code, scripts, ...args], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  return r.stdout;
};

test('audio_dsp: BS.1770 LUFS calibration, 4x FFT true-peak and Hamalainen zero-latency limiter', () => {
  const out = pyCode(`
import json, sys, numpy as np
sys.path.insert(0, sys.argv[1])
import audio_dsp as dsp

sr = dsp.RATE
t = np.arange(sr * 2) / sr
# 1 kHz stereo sine at -20 dBFS amplitude (~ -20.0 to -20.5 LUFS under BS.1770 K-weighting)
sine = 0.1 * np.sin(2 * np.pi * 1000.0 * t)
st = np.column_stack([sine, sine])
m = dsp.measure_loudness(st, sr=sr)
assert -20.9 <= m['integrated_lufs'] <= -19.8, m

# Quarter-sample sine wave whose samples sit 3.01 dB under its true inter-sample peak
k = np.arange(sr)
qsine = np.sin(2 * np.pi * 0.25 * k + np.pi / 4)
tp_raw = dsp.true_peak_dbtp(qsine)
assert abs(tp_raw - 0.0) < 0.25, tp_raw

lim = dsp.limit_true_peak(qsine * 1.5, sr=sr, ceiling_db=-1.0)
tp_lim = dsp.true_peak_dbtp(lim)
assert tp_lim <= -0.98, f'true peak exceeded ceiling: {tp_lim}'
assert len(lim) == len(qsine), 'limiter must introduce zero latency/length change'
print(json.dumps({'lufs': m['integrated_lufs'], 'tp_raw': round(tp_raw, 2), 'tp_lim': round(tp_lim, 2)}))
`);
  const parsed = JSON.parse(out.trim());
  assert.ok(parsed.tp_lim <= -0.98);
});

test('audio_check: detects planted CLIP, DC, CLICK, CUT_TAIL, MONO_LOSS, HAAS_ECHO, SEAM_SPECTRAL and COLD_OPEN', () => {
  const repPath = join(dir, 'qc_check.json');
  const out = pyCode(`
import json, os, sys, numpy as np
sys.path.insert(0, sys.argv[1])
import audio_dsp as dsp, audio_check as qc

tmp = sys.argv[2]
sr = dsp.RATE
t = np.arange(int(0.8 * sr)) / sr
base = np.sin(2 * np.pi * 440.0 * t) * np.exp(-t * 6.0) * 0.5
base[:100] *= np.linspace(0, 1, 100)
base[-200:] *= np.linspace(1, 0, 200)
base_st = np.column_stack([base, base])

def run_case(name, arr, **kw):
    p = os.path.join(tmp, f'{name}.wav')
    dsp.write_wav(p, arr, sr=sr, bits=24)
    r = qc.analyze_file(p, sr=sr, **kw)
    return [f['code'] for f in r['flags']]

f_clean = run_case('clean', base_st)
assert not any(c in f_clean for c in ('CLIP', 'DC', 'CLICK', 'CUT_TAIL', 'MONO_LOSS')), f_clean

clip_sig = base_st.copy()
clip_sig[1000:1012] = 1.0
assert 'CLIP' in run_case('clip', clip_sig)

dc_sig = base_st + 0.02
assert 'DC' in run_case('dc', dc_sig)

click_sig = base_st.copy()
click_sig[20000] += 0.6
assert 'CLICK' in run_case('click', click_sig)

cut_sig = np.column_stack([np.sin(2 * np.pi * 440.0 * t) * 0.5] * 2)
assert 'CUT_TAIL' in run_case('cut', cut_sig)

inv_sig = np.column_stack([base, -base])
assert 'MONO_LOSS' in run_case('inv', inv_sig)

haas = np.zeros((sr, 2))
burst = np.sin(2 * np.pi * 600.0 * np.arange(int(0.08 * sr)) / sr) * 0.5
haas[1000:1000 + len(burst), 0] = burst
delay = int(0.042 * sr)
haas[1000 + delay:1000 + delay + len(burst), 1] = burst
assert 'HAAS_ECHO' in run_case('haas', haas)

ramp_bad = base_st * np.linspace(1.0, 0.05, len(base_st))[:, None]
assert 'SEAM_SPECTRAL' in run_case('badloop', ramp_bad, loop=True)

cold = np.vstack([np.zeros((int(0.9 * sr), 2)), base_st, base_st])
assert 'COLD_OPEN' in run_case('cold', cold, film=True)
print('ok')
`, dir);
  assert.equal(out.trim(), 'ok');
  assert.ok(!existsSync(repPath));
});

test('synth_sfx + mix.py: multi-layer packs, variants, easing auto-peak, LUFS mastering & restraint warning', () => {
  const work = join(dir, 'pack_mix');
  const lib = join(work, 'sfx');
  mkdirSync(lib, { recursive: true });

  py([join(scripts, 'synth_sfx.py'), '--recipe', 'whoosh_big', '--pack', 'minimal', '--ease', 'ease-out', '--dur', '0.6', '--out', join(lib, 'whoosh.wav'), '--meta', join(lib, 'sounds.json')]);
  py([join(scripts, 'synth_sfx.py'), '--recipe', 'modal_wood', '--pack', 'warm', '--variants', '3', '--out', join(lib, 'wood')]);
  py([join(scripts, 'synth_sfx.py'), '--recipe', 'air_bed', '--dur', '2.5', '--out', join(lib, 'air_bed.wav')]);

  // Verify seamless air_bed loop & wood set pass audio_check without critical/major flags
  const chkLoop = py([join(scripts, 'audio_check.py'), join(lib, 'air_bed.wav'), '--loop', '--readout']);
  assert.match(chkLoop.stdout, /Summary: 1 file\(s\), 0 critical\/major flag\(s\)/);
  assert.match(chkLoop.stdout, /slice\s+32\s+63\s+125/);

  const audition = join(work, 'audition.html');
  const chkSet = py([join(scripts, 'audio_check.py'), lib, '--set', '--audition', audition]);
  assert.match(chkSet.stdout, /Summary: 5 file\(s\), 0 critical\/major flag\(s\)/);
  const htmlDoc = readFileSync(audition, 'utf8');
  assert.match(htmlDoc, /Loudness-matched/);
  assert.match(htmlDoc, /Mono fold-down/);

  // Mix with ease-out peak alignment + round-robin variants + -20 LUFS stem normalization
  const eventsPath = join(work, 'events.json');
  writeFileSync(eventsPath, JSON.stringify([
    { name: 'slide', t: 1.0, dur: 0.6, ease: 'ease-out', pan: -0.3, dist: 0.2 },
    { name: 'w1', t: 2.0 }, { name: 'w2', t: 2.3 }, { name: 'w3', t: 2.6 }, { name: 'w4', t: 2.9 },
  ]));
  const cuesPath = join(work, 'cues.json');
  writeFileSync(cuesPath, JSON.stringify([
    { event: 'slide', file: 'whoosh', role: 'whoosh' },
    { event: 'w1', files: ['wood_01', 'wood_02', 'wood_03'], role: 'tap' },
    { event: 'w2', files: ['wood_01', 'wood_02', 'wood_03'], role: 'tap' },
    { event: 'w3', files: ['wood_01', 'wood_02', 'wood_03'], role: 'tap' },
    { event: 'w4', files: ['wood_01', 'wood_02', 'wood_03'], role: 'tap' },
  ]));
  const mixOut = join(work, 'sfx.wav');
  const mx = py([join(scripts, 'mix.py'), cuesPath, mixOut, '--lib', lib, '--events', eventsPath, '--len', '4.0', '--context', 'music-led', '--lufs', '-20', '--tp', '-2.0']);
  // ease-out peak (1.0 + 0.25 * 0.6 = 1.150 s)
  assert.match(mx.stdout, /1\.150s\s+slide/);
  // round-robin cycled through all three wood variants
  assert.match(mx.stdout, /modal_wood_01\.wav/);
  assert.match(mx.stdout, /modal_wood_02\.wav/);
  assert.match(mx.stdout, /modal_wood_03\.wav/);
  // LUFS mastered to -20 and limited <= -2.0 dBTP
  assert.match(mx.stdout, /-20\.\d LUFS/);
  // Over-spotting restraint warning triggered by 5 prominent cues in 4 s under music-led
  assert.match(mx.stdout, /WARNING \[restraint\]/);
});

test('synth_music + beats sections + beats cut: composes seamless loop and cuts bars cleanly', () => {
  const mw = join(dir, 'music');
  mkdirSync(mw, { recursive: true });
  const loopWav = join(mw, 'pulse.wav');
  const loopBeats = join(mw, 'beats_loop.json');
  py([join(scripts, 'synth_music.py'), loopWav, '--preset', 'minimal-pulse', '--bpm', '120', '--bars', '4', '--loop', '--beats-out', loopBeats]);

  const bInfo = JSON.parse(readFileSync(loopBeats, 'utf8'));
  assert.equal(bInfo.beats.length, 16);
  assert.equal(bInfo.bars.length, 4);
  assert.ok(Array.isArray(bInfo.phrases) && bInfo.phrases.length === 1);
  assert.ok(Array.isArray(bInfo.sections) && bInfo.sections.length >= 1);

  const chkLoop = py([join(scripts, 'audio_check.py'), loopWav, '--loop']);
  assert.match(chkLoop.stdout, /8\.000s/);
  assert.match(chkLoop.stdout, /Summary: 1 file\(s\), 0 critical\/major flag\(s\)/);

  // Full 8-bar non-loop song cut from ~17s down cleanly at bar lines to 10.0s
  const songWav = join(mw, 'full.wav');
  const detectedBeats = join(mw, 'detected.json');
  const cutWav = join(mw, 'cut.wav');
  py([join(scripts, 'synth_music.py'), songWav, '--preset', 'warm-lofi', '--bpm', '100', '--bars', '8', '--key', 'A:min']);
  const br = py([join(scripts, 'beats.py'), songWav, detectedBeats]);
  assert.match(br.stdout, /sections:/);
  const cr = py([join(scripts, 'beats.py'), 'cut', songWav, detectedBeats, cutWav, '--target', '10.0']);
  assert.match(cr.stdout, /duration 10\.000s/);
  const chkCut = py([join(scripts, 'audio_check.py'), cutWav]);
  assert.match(chkCut.stdout, /Summary: 1 file\(s\), 0 critical\/major flag\(s\)/);
});

test('beats cut: exact length, the track\'s own ending, and every downbeat on the new beats.json', () => {
  const out = pyCode(`
import json, os, subprocess, sys, numpy as np
sys.path.insert(0, sys.argv[1])
import audio_dsp as dsp

tmp = sys.argv[2]
sr, beat = dsp.RATE, 0.5   # 120 BPM, 16 bars from 0 s, then a bell that rings for 1 s
t = np.arange(int(0.12 * sr)) / sr
kick = np.sin(2 * np.pi * 55 * t) * np.exp(-t * 30)
x = np.zeros(36 * sr)   # 3 s of silence after the ending, which the cut must not keep
for n in range(64):
    x[int(n * beat * sr):int(n * beat * sr) + len(t)] += kick * (0.8 if n % 4 == 0 else 0.4)
tb = np.arange(sr) / sr
x[32 * sr:33 * sr] += 0.5 * np.sin(2 * np.pi * 900 * tb) * np.exp(-tb * 3)
src, grid = os.path.join(tmp, 'bars.wav'), os.path.join(tmp, 'bars.json')
dsp.write_wav(src, np.column_stack([x, x]))
tool = os.path.join(sys.argv[1], 'beats.py')
subprocess.run([sys.executable, tool, src, grid, '--downbeat', '1'], check=True, capture_output=True)
first = json.load(open(grid))['bars'][0]
assert first < 0.03, f'the beat on the first sample was missed: bar 1 at {first}'

# 20 s cannot be made of whole 2 s bars: the rest comes off the intro
dst = os.path.join(tmp, 'bars-cut.wav')
r = subprocess.run([sys.executable, tool, 'cut', src, grid, dst, '--target', '20'], capture_output=True, text=True)
assert r.returncode == 0 and 'duration 20.000s' in r.stdout, r.stdout + r.stderr
y = dsp.read_audio(dst, stereo=True)[:, 0]
bars = json.load(open(os.path.join(tmp, 'bars-cut.beats.json')))['bars']
for b in bars[:-1]:   # each downbeat is a loud kick (the last one is the bell)
    a = max(0, int((b - 0.03) * sr))
    hit = a + np.flatnonzero(np.abs(y[a:a + int(0.06 * sr)]) > 0.2)
    assert len(hit) and abs(hit[0] / sr - b) < 0.008, (b, hit[:1] / sr)
tail = y[-int(0.8 * sr):]
assert np.sqrt(np.mean(tail ** 2)) > 0.01, 'the ending bell was cut off'
assert 'silence at the start' not in r.stdout, r.stdout

# a loop that never changes is one section, without a drop
flat = os.path.join(tmp, 'flat.wav')
bar = x[:int(4 * beat * sr)]
loop = np.tile(bar, 24) + np.random.default_rng(1).standard_normal(len(bar) * 24) * 0.0008
dsp.write_wav(flat, np.column_stack([loop, loop]))
subprocess.run([sys.executable, tool, flat, grid, '--downbeat', '1'], check=True, capture_output=True)
labels = [s['label'] for s in json.load(open(grid))['sections']]
assert labels == ['groove'], labels
print('ok')
`, dir);
  assert.equal(out.trim(), 'ok');
});

test('mix.py: no boost of a sparse stem, levels over the music, a full mix at -14 LUFS, an end sting kept whole', () => {
  const out = pyCode(`
import json, os, subprocess, sys, numpy as np
sys.path.insert(0, sys.argv[1])
import audio_dsp as dsp, synth_sfx, mix

tmp = os.path.join(sys.argv[2], 'levels')
lib = os.path.join(tmp, 'lib')
os.makedirs(lib, exist_ok=True)
for name in ('click', 'tap', 'sting'):
    wav, _ = synth_sfx.synthesize_recipe(name, seed=1)
    dsp.write_wav(os.path.join(lib, name + '.wav'), wav)
sr = dsp.RATE

def run(cues, *extra):
    cj, dst = os.path.join(tmp, 'cues.json'), os.path.join(tmp, 'out.wav')
    json.dump(cues, open(cj, 'w'))
    r = subprocess.run([sys.executable, mix.__file__, cj, dst, '--lib', lib, '--len', '10', *extra],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return dsp.read_audio(dst, stereo=True), r.stdout

peak = lambda y, t: dsp.amp_to_db(y[int(t * sr):int((t + 0.3) * sr)])

y, log = run([{'at': t, 'file': 'click', 'role': 'click'} for t in (1, 4, 7)], '--context', 'music-led', '--lufs', '-20')
assert '--lufs skipped' in log and abs(peak(y, 1) - -23) < 0.6, (log, peak(y, 1))

t = np.arange(10 * sr) / sr
pad = 0.02 * (np.sin(2 * np.pi * 220 * t) + 0.3 * np.sin(2 * np.pi * 1760 * t))
pad *= np.where(t < 5, 1.0, 2.0)   # 6 dB louder from 5 s
music = os.path.join(tmp, 'music.wav')
dsp.write_wav(music, np.column_stack([pad, pad]))
two = [{'at': 2.0, 'file': 'tap', 'role': 'tap'}, {'at': 7.0, 'file': 'tap', 'role': 'tap'}]
y, log = run(two, '--music', music)
assert abs((peak(y, 2.0) - peak(y, 7.0)) - -6) < 0.6, 'the cue does not follow the music'
bed = dsp.read_audio(music, stereo=True)
levels = mix.window_lufs(bed)
cue = y[int(1.95 * sr):int(2.2 * sr)]
over = mix.window_lufs(cue).max() - mix.bed_level(levels, 2.0)
assert mix.OVER_MUSIC['tap'] < 0 and abs(over - mix.OVER_MUSIC['tap']) < 1.0, over   # a tap sits under the music
assert 'under the music' in log and 'effects only' in log
y, log = run(two, '--music', music, '--context', 'launch')
over = mix.window_lufs(y[int(1.95 * sr):int(2.2 * sr)]).max() - mix.bed_level(levels, 2.0)
assert abs(over - mix.LAUNCH['tap']) < 1.0 and over > 4, over                         # and over it in a launch film

sting = [{'at': 9.7, 'file': 'sting', 'role': 'sting'}]
y, _ = run(sting)
assert abs(peak(y, 9.69) - -9) < 0.6, f'an end sting was faded: {peak(y, 9.69)}'
y, log = run(two + sting, '--music', music, '--full-mix', '--lufs', '-14')
assert abs(dsp.measure_loudness(y)['integrated_lufs'] - -14) < 0.5, log
assert dsp.true_peak_dbtp(y) <= -0.95
assert dsp.amp_to_db(y[int(4.0 * sr):int(4.5 * sr)]) > -40, 'the music is not in the full mix'
print('ok')
`, dir);
  assert.equal(out.trim(), 'ok');
});

test('mix.py: the music goes down before a voice, stays down between its words, and leaves the voice 10 dB over it', () => {
  const out = pyCode(`
import json, os, subprocess, sys, numpy as np
sys.path.insert(0, sys.argv[1])
import audio_dsp as dsp, synth_sfx, mix

tmp = os.path.join(sys.argv[2], 'ducking')
lib = os.path.join(tmp, 'lib')
os.makedirs(lib, exist_ok=True)
wav, _ = synth_sfx.synthesize_recipe('tap', seed=1)
dsp.write_wav(os.path.join(lib, 'tap.wav'), wav)
sr = dsp.RATE
t = np.arange(10 * sr) / sr
pad = 0.1 * (np.sin(2 * np.pi * 220 * t) + 0.3 * np.sin(2 * np.pi * 1760 * t))
music = os.path.join(tmp, 'music.wav')
dsp.write_wav(music, np.column_stack([pad, pad]))
# words of 0.4 s with 0.3 s pauses from 3 s to 6.1 s: a voice as loud as the music
words = ((t >= 3) & (t < 6.1) & (((t - 3) % 0.7) < 0.4)).astype(float)
v = 0.1 * np.sin(2 * np.pi * 300 * t) * words
voice = os.path.join(tmp, 'voice.wav')
dsp.write_wav(voice, np.column_stack([v, v]))
cj, dst = os.path.join(tmp, 'cues.json'), os.path.join(tmp, 'out.wav')
json.dump([{'at': 1.0, 'file': 'tap', 'role': 'tap'}], open(cj, 'w'))
r = subprocess.run([sys.executable, mix.__file__, cj, dst, '--lib', lib, '--len', '10', '--music', music,
                    '--voice', voice, '--full-mix'], capture_output=True, text=True)
assert r.returncode == 0, r.stderr
lead = float(r.stdout.split('voice: ')[-1].split(' dB')[0])
assert abs(lead - mix.VOICE_LEAD) < 1.0, r.stdout
y = dsp.read_audio(dst, stereo=True)
rms = lambda a, b: 20 * np.log10(np.sqrt(np.mean(y[int(a * sr):int(b * sr)] ** 2)) + 1e-12)
before = rms(2.0, 2.5)
assert rms(2.95, 3.0) < before - 2, 'the music is not on its way down before the first word'
assert rms(3.45, 3.65) < before - 6, 'the music came back up in a 0.3 s pause between words'
assert abs(rms(9.0, 9.5) - before) < 1, 'the music did not come back after the voice'
print('ok')
`, dir);
  assert.equal(out.trim(), 'ok');
});

test('synth_music stays in key and its loops pass; audio_check knows a click from a waveform', () => {
  const work = join(dir, 'detect');
  mkdirSync(work, { recursive: true });
  const out = pyCode(`
import os, sys, numpy as np
sys.path.insert(0, sys.argv[1])
import audio_dsp as dsp, audio_check as qc, synth_music

for mode in ('maj', 'min'):
    scale = synth_music.SCALES[mode]
    for degree, intervals in synth_music.PROGRESSIONS[mode]:
        assert all((scale[degree] + i) % 12 in scale for i in intervals), (mode, degree, intervals)

p = os.path.join(sys.argv[2], 'loop.wav')
wav, _ = synth_music.compose('chiptune-arcade', bars=4, loop=True)
dsp.write_wav(p, wav)
codes = [f['code'] for f in qc.analyze_file(p, loop=True)['flags']]
assert not {'CLICK', 'SEAM', 'SEAM_SPECTRAL'} & set(codes), codes

sr = dsp.RATE
t = np.arange(sr) / sr
env = np.minimum(1.0, t / 0.004) * np.exp(-t * 3)
square = np.where(np.mod(t * 523.25, 1.0) < 0.5, 0.3, -0.3) * env
assert qc._click_detector(square, sr, 0.0) == 0
click = 0.4 * np.sin(2 * np.pi * 440 * t) * env
click[20000] += 0.6
assert qc._click_detector(click, sr, 0.0) == 1

big = os.path.join(sys.argv[2], 'long.wav')   # over the old 2.5 MB limit: the page must still carry the sound
dsp.write_wav(big, np.random.default_rng(1).standard_normal((10 * sr, 2)) * 0.1)
page = os.path.join(sys.argv[2], 'audition.html')
qc.write_audition_html([qc.analyze_file(big)], page)
assert "data-src='data:audio/wav;base64," in open(page, encoding='utf-8').read()
print('ok')
`, work);
  assert.equal(out.trim(), 'ok');
});

test('audio_bridge, motlab audio-check CLI, and doctor optional hooks work offline safely', () => {
  const probe = py([join(scripts, 'audio_bridge.py'), 'probe', '--json']);
  const pJson = JSON.parse(probe.stdout);
  for (const k of ['earshot', 'elevenlabs', 'local_sfx_lib', 'acestep_local', 'mmaudio_local']) {
    assert.ok(k in pJson);
  }
  const refusePaid = py([join(scripts, 'audio_bridge.py'), 'elevenlabs-sfx', '--prompt', 'whoosh', '--out', join(dir, 'no.mp3')], 1);
  assert.match(refusePaid.stderr, /ELEVENLABS_API_KEY|--confirm-paid/);

  const cliHelp = spawnSync(process.execPath, [bin, 'audio-check', '--help'], { encoding: 'utf8' });
  assert.equal(cliHelp.status, 0, cliHelp.stderr);
  assert.match(cliHelp.stdout, /audio_check\.py/);

  const none = audioConnectorsCheck({});
  assert.deepEqual([none.ok, none.optional], [false, true]);
  const configured = audioConnectorsCheck({ ELEVENLABS_API_KEY: 'test', MOTLAB_SFX_LIB: dir });
  assert.equal(configured.ok, true);
  assert.match(configured.detail, /ElevenLabs API key/);
});
