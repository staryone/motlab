"""Find tempo, beats, bars, phrases, structural sections, and biggest rise of a music track, or edit a track on bar lines.

    python3 beats.py <track> <beats.json> [--start 0] [--from 0] [--duration D] [--bpm N] [--meter 4] [--downbeat K]
    python3 beats.py cut <track> <beats.json> <out.wav> --target <seconds> [--fade 0.08]

--start, --from, --duration   the track's entry in project.json: where it starts in the video, where in the file it
                              starts reading, and how much of it plays. Every time written is in video time, so a
                              scene compares it with SCENE_START + t and mix.py places cues on it as it is.
--bpm N       use this tempo instead of the measured one (the measure can pick half or double the tempo).
--meter 4     beats in a bar.
--downbeat K  the K-th beat (from 1) is the first beat of a bar. Without it the beat with the most low end (the kick)
              in its place in the bar is taken, which is often wrong: listen, and give it when the bars are off.

beats.json adds musical phrase groupings (`phrases`, typically 4-bar chunks) and structural segments
(`sections`: intro, groove, build, drop, breakdown, outro) on top of all 1.x fields:
    {"tempo": 128.0, "meter": 4, "downbeat": 1, "beats": [0.231, ...], "bars": [0.231, ...], "rise": 15.234,
     "levels": [-21.3, ...], "phrases": [...], "sections": [...], "start": 0, "from": 0, "file": "audio/music.mp3"}
"""
import argparse
import json
import os
import subprocess
import sys

import numpy as np

RATE = 22050
HOP = 256            # 11.6 ms per onset frame
FFT = 1024           # 46 ms: a longer window puts beats up to half of it early
FPS = RATE / HOP
LATENCY = 0.011      # 10.8 ms measured average early bias on test/beats.test.js click track


def fail(msg):
    sys.exit(f'beats.py: {msg}')


def decode(path, skip, length):
    cmd = ['ffmpeg', '-v', 'error', *(['-ss', str(skip)] if skip else []), *(['-t', str(length)] if length else []),
           '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-']
    try:
        pcm = subprocess.run(cmd, capture_output=True, check=True).stdout
    except subprocess.CalledProcessError as e:
        fail(f'ffmpeg could not read {path}: {e.stderr.decode(errors="replace").strip()}')
    return np.frombuffer(pcm, np.float32).astype(np.float64)


def bands(count=40, low=30.0, high=8000.0):
    """Triangular filters spaced evenly on a log frequency scale, as a (count, FFT/2+1) matrix."""
    freqs = np.fft.rfftfreq(FFT, 1 / RATE)
    edges = np.geomspace(low, high, count + 2)
    out = np.zeros((count, len(freqs)))
    for i in range(count):
        a, b, c = edges[i:i + 3]
        out[i] = np.clip(np.minimum((freqs - a) / (b - a), (c - freqs) / (c - b)), 0, None)
    return out, edges[1:-1]


def spectrum(x):
    """Band levels in dB per onset frame. Frame k is centred at k * HOP samples."""
    x = np.pad(x, FFT // 2)
    frames = 1 + (len(x) - FFT) // HOP
    window = np.hanning(FFT)
    idx = np.arange(FFT)[None, :] + HOP * np.arange(frames)[:, None]
    power = np.abs(np.fft.rfft(x[idx] * window, axis=1)) ** 2
    fb, centres = bands()
    level = 10 * np.log10(np.maximum(power @ fb.T, 1e-10))
    return np.maximum(level, level.max() - 80), centres, power.sum(axis=1)


def onsets(level):
    """How much the bands rise from one frame to the next, averaged, with slow changes taken out."""
    rise = np.maximum(0, np.diff(level, axis=0, prepend=level[:1])).mean(axis=1)
    k = max(3, int(FPS))   # about one second
    slow = np.convolve(rise, np.ones(k) / k, mode='same')
    curve = rise - slow
    return curve / (curve.std() + 1e-9)


def measure_tempo(curve, low=50.0, high=220.0, centre=120.0, octaves=1.0):
    n = len(curve)
    spec = np.fft.rfft(curve - curve.mean(), 2 * n)
    ac = np.fft.irfft(np.abs(spec) ** 2)[:n]
    lags = np.arange(1, min(n, int(4 * FPS)))
    bpm = 60 * FPS / lags
    weight = np.exp(-0.5 * (np.log2(bpm / centre) / octaves) ** 2)
    score = ac[lags] * weight * ((bpm >= low) & (bpm <= high))
    i = int(np.argmax(score))
    if 0 < i < len(score) - 1:
        a, b, c = score[i - 1:i + 2]
        shift = 0.5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c else 0.0
    else:
        shift = 0.0
    return 60 * FPS / (lags[i] + shift)


def track_beats(curve, bpm, tightness=400.0):
    period = 60 * FPS / bpm
    k = int(round(period))
    window = np.exp(-0.5 * (np.arange(-k, k + 1) * 32.0 / period) ** 2)
    local = np.convolve(curve, window, mode='same')
    n = len(local)
    score, back = np.zeros(n), np.full(n, -1)
    lo, hi = int(round(period / 2)), int(round(2 * period))
    for t in range(n):
        first, last = max(0, t - hi), t - lo
        if last < first:
            score[t] = local[t]
            continue
        prev = np.arange(first, last + 1)
        cost = -tightness * np.log((t - prev) / period) ** 2
        options = score[prev] + cost
        j = int(np.argmax(options))
        score[t] = local[t] + options[j]
        back[t] = prev[j]
    peaks = np.flatnonzero((score[1:-1] > score[:-2]) & (score[1:-1] >= score[2:])) + 1
    if not len(peaks):
        fail('found no beats: the track may be silent or too short')
    good = peaks[score[peaks] >= 0.5 * np.median(score[peaks])]
    beats = [int(good[-1])]
    while back[beats[-1]] >= 0:
        beats.append(int(back[beats[-1]]))
    beats = np.array(beats[::-1])
    strong = 0.5 * np.sqrt((local[beats] ** 2).mean())
    keep = np.flatnonzero(local[beats] >= strong)
    return beats[keep[0]:keep[-1] + 1] if len(keep) else beats


def refine(curve, frames):
    """Each beat between onset frames: the top of a parabola through its frame and the two beside it."""
    out = frames.astype(float)
    for i, f in enumerate(frames):
        if 0 < f < len(curve) - 1:
            a, b, c = curve[f - 1:f + 2]
            bend = a - 2 * b + c
            if bend < 0:
                out[i] += np.clip(0.5 * (a - c) / bend, -0.5, 0.5)
    return out


def analyze_structure(level, centres, bar_frames, bar_times, levels, total_dur, start_offset, rise_bar):
    """Group bars into 4-bar phrases and detect musical sections (intro/groove/build/drop/breakdown/outro)."""
    nb = len(bar_frames)
    if nb == 0:
        return [], []
    video = lambda t: round(float(t) + start_offset, 3)

    # 1. 4-bar phrases
    phrases = []
    for p_idx, b0 in enumerate(range(0, nb, 4)):
        b1 = min(nb - 1, b0 + 3)
        end_t = bar_times[b1 + 1] if (b1 + 1) < nb else total_dur
        phrases.append({
            'phrase': p_idx + 1,
            'bar_start': b0 + 1,
            'bar_end': b1 + 1,
            'start': video(bar_times[b0]),
            'end': video(end_t),
        })

    if nb < 4:
        return phrases, [{'label': 'main', 'bar_start': 1, 'bar_end': nb, 'start': video(bar_times[0]), 'end': video(total_dur), 'level_db': round(float(levels.mean()), 1)}]

    # 2. Bar-level self-similarity novelty curve (Foote checkerboard across 6 spectral bands)
    ends = np.append(bar_frames[1:], len(level))
    feat = np.zeros((nb, 4), dtype=np.float64)
    low_m = centres < 180
    mid_m = (centres >= 180) & (centres < 2000)
    hi_m = centres >= 2000
    for i, (a, b) in enumerate(zip(bar_frames, ends)):
        seg = level[a:max(a + 1, b)]
        feat[i, 0] = float(np.mean(seg[:, low_m]))
        feat[i, 1] = float(np.mean(seg[:, mid_m]))
        feat[i, 2] = float(np.mean(seg[:, hi_m]))
        feat[i, 3] = float(levels[i])
    norm = (feat - feat.mean(axis=0)) / (feat.std(axis=0) + 1e-6)
    # Cosine similarity matrix (nb x nb)
    row_n = np.linalg.norm(norm, axis=1, keepdims=True) + 1e-9
    un = norm / row_n
    ssm = un @ un.T

    L = 2 if nb < 16 else 4
    grid = np.arange(-L, L)
    # Gaussian-tapered checkerboard kernel along boundary lag (i)
    k1d = np.where(grid < 0, -1.0, 1.0) * np.exp(-0.5 * (grid / max(1.0, L * 0.5)) ** 2)
    kern = np.outer(k1d, k1d)
    novelty = np.zeros(nb, dtype=np.float64)
    for b in range(L, nb - L + 1):
        sub = ssm[b - L:b + L, b - L:b + L]
        novelty[b] = max(0.0, float(np.sum(sub * kern)))

    # Pick clear boundaries separated by >= 2 bars (snapped gently to phrase if within 1 bar)
    bounds = [0]
    med_nov = float(np.median(novelty[novelty > 0])) if np.any(novelty > 0) else 0.0
    thresh = max(0.35, med_nov * 1.45)
    for b in range(2, nb - 1):
        if novelty[b] >= thresh and novelty[b] >= novelty[b - 1] and novelty[b] >= novelty[b + 1]:
            if b - bounds[-1] >= 2:
                bounds.append(b)
    if rise_bar is not None and rise_bar not in bounds and all(abs(rise_bar - x) > 1 for x in bounds) and 1 <= rise_bar <= nb - 1:
        bounds.append(rise_bar)
        bounds.sort()
    if nb - bounds[-1] < 2 and len(bounds) > 1:
        bounds.pop()

    # Classify each segment by comparative energy and position
    med_lvl = float(np.median(levels))
    sections = []
    for idx, b0 in enumerate(bounds):
        b1 = (bounds[idx + 1] - 1) if idx + 1 < len(bounds) else (nb - 1)
        seg_lvl = float(np.mean(levels[b0:b1 + 1]))
        low_kick = float(np.mean(feat[b0:b1 + 1, 0])) - float(np.mean(feat[:, 0]))
        end_t = bar_times[b1 + 1] if (b1 + 1) < nb else total_dur
        if idx == 0 and seg_lvl < med_lvl - 2.5:
            lbl = 'intro'
        elif idx == len(bounds) - 1 and seg_lvl < med_lvl - 3.0:
            lbl = 'outro'
        elif rise_bar is not None and b0 <= rise_bar <= b1:
            lbl = 'drop'
        elif idx + 1 < len(bounds) and float(np.mean(levels[bounds[idx + 1]:min(nb, bounds[idx + 1] + 2)])) > seg_lvl + 3.0 and (b1 - b0 + 1) <= 4:
            lbl = 'build'
        elif seg_lvl < med_lvl - 3.5 or low_kick < -4.0:
            lbl = 'breakdown'
        else:
            lbl = 'groove'
        sections.append({
            'label': lbl,
            'bar_start': b0 + 1,
            'bar_end': b1 + 1,
            'start': video(bar_times[b0]),
            'end': video(end_t),
            'level_db': round(seg_lvl, 1),
        })
    return phrases, sections


def cut_to_duration(track, beats_json, out_path, target_sec, crossfade_s=0.08):
    """Trim a music track to `target_sec` by dropping middle bars cleanly along bar boundaries."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from audio_dsp import RATE as SR_OUT, read_audio, write_wav

    info = json.load(open(beats_json, encoding='utf-8'))
    arr = read_audio(track, sr=SR_OUT, stereo=True)
    total_s = len(arr) / float(SR_OUT)
    start_off = float(info.get('start', 0.0))
    skip_s = float(info.get('from', 0.0))
    # Convert bar times from video clock back to local file clock
    bars = [b - start_off + skip_s for b in info.get('bars', [])]
    bars = [b for b in bars if 0.05 < b < total_s - 0.1]
    if target_sec >= total_s - 0.05:
        n = min(len(arr), int(round(target_sec * SR_OUT)))
        write_wav(out_path, arr[:n], sr=SR_OUT, bits=24)
        print(f'kept track without middle cut ({total_s:.2f} s <= {target_sec:.2f} s) -> {out_path}')
        return
    if len(bars) < 4:
        # Fallback: smooth end fade when track lacks bar grid
        n = int(round(target_sec * SR_OUT))
        out = arr[:n].copy()
        fo = min(n // 4, int(0.4 * SR_OUT))
        out[-fo:] *= np.linspace(1.0, 0.0, fo)[:, None]
        write_wav(out_path, out, sr=SR_OUT, bits=24)
        print(f'trimmed to {target_sec:.2f} s (too few bars for bar-cut) -> {out_path}')
        return

    # Search middle bar pairs (a, b) removing bars [a..b] so intro bar 1 & natural ending survive
    best = None
    for a in range(1, len(bars) - 2):
        for b in range(a + 1, len(bars)):
            new_dur = bars[a] + (total_s - bars[b])
            err = abs(new_dur - target_sec)
            if err > 2.2:
                continue
            dropped = b - a
            phrase_bonus = -0.35 if dropped % 4 == 0 else (-0.15 if dropped % 2 == 0 else 0.0)
            # Energy continuity across the splice (last 100 ms before bar_a vs first 100 ms of bar_b)
            ia, ib = int(round(bars[a] * SR_OUT)), int(round(bars[b] * SR_OUT))
            w = int(0.10 * SR_OUT)
            ea = float(np.sqrt(np.mean(arr[max(0, ia - w):ia] ** 2) + 1e-12))
            eb = float(np.sqrt(np.mean(arr[ib:min(len(arr), ib + w)] ** 2) + 1e-12))
            ediff = abs(np.log10(ea / eb))
            score = err * 2.0 + ediff + phrase_bonus
            if best is None or score < best[0]:
                best = (score, a, b, new_dur)

    if best is None:
        n = int(round(target_sec * SR_OUT))
        out = arr[:n].copy()
        fo = min(n // 4, int(0.4 * SR_OUT))
        out[-fo:] *= np.linspace(1.0, 0.0, fo)[:, None]
        write_wav(out_path, out, sr=SR_OUT, bits=24)
        print(f'trimmed to {target_sec:.2f} s -> {out_path}')
        return

    _, a, b, _ = best
    ia, ib = int(round(bars[a] * SR_OUT)), int(round(bars[b] * SR_OUT))
    cf = min(int(round(crossfade_s * SR_OUT)), ia // 2, (len(arr) - ib) // 2)
    cf = max(32, cf)
    t = np.linspace(0.0, np.pi * 0.5, cf)
    fade_out = np.cos(t)[:, None]
    fade_in = np.sin(t)[:, None]
    seam = arr[ia - cf:ia] * fade_out + arr[ib:ib + cf] * fade_in
    joined = np.vstack([arr[:ia - cf], seam, arr[ib + cf:]])

    # Fine-trim slightly off initial silence or pad tail by <= 0.1 s to hit exact target duration
    want_n = int(round(target_sec * SR_OUT))
    if len(joined) > want_n:
        trim_front = min(len(joined) - want_n, int(0.08 * SR_OUT))
        out = joined[trim_front:trim_front + want_n].copy()
    elif len(joined) < want_n:
        out = np.vstack([joined, np.zeros((want_n - len(joined), 2))])
    else:
        out = joined.copy()
    fi_start = min(len(out) // 10, int(0.010 * SR_OUT))
    out[:fi_start] *= np.linspace(0.0, 1.0, fi_start)[:, None]
    fo_end = min(len(out) // 6, int(0.025 * SR_OUT))
    out[-fo_end:] *= np.linspace(1.0, 0.0, fo_end)[:, None]
    write_wav(out_path, out, sr=SR_OUT, bits=24)
    print(f'cut bars {a+1}..{b} ({b - a} bars dropped cleanly at {bars[a]:.2f}s->{bars[b]:.2f}s), duration {len(out)/SR_OUT:.3f}s -> {out_path}')


def main():
    if len(sys.argv) > 1 and sys.argv[1] == 'cut':
        ap = argparse.ArgumentParser(prog='beats.py cut', description='Edit track length cleanly by dropping middle bars at bar lines.')
        ap.add_argument('track')
        ap.add_argument('beats')
        ap.add_argument('out')
        ap.add_argument('--target', type=float, required=True, help='Desired output duration in seconds')
        ap.add_argument('--fade', type=float, default=0.08, help='Equal-power bar crossfade seconds (default 0.08)')
        opt = ap.parse_args(sys.argv[2:])
        cut_to_duration(opt.track, opt.beats, opt.out, opt.target, crossfade_s=opt.fade)
        return

    ap = argparse.ArgumentParser(prog='beats.py', description=__doc__.splitlines()[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('track')
    ap.add_argument('out')
    ap.add_argument('--start', type=float, default=0.0)
    ap.add_argument('--from', dest='skip', type=float, default=0.0)
    ap.add_argument('--duration', type=float)
    ap.add_argument('--bpm', type=float)
    ap.add_argument('--meter', type=int, default=4)
    ap.add_argument('--downbeat', type=int)
    opt = ap.parse_args()
    if opt.meter < 1:
        fail('--meter must be 1 or more')

    x = decode(opt.track, opt.skip, opt.duration)
    if len(x) < RATE * 2:
        fail(f'{opt.track} has less than 2 s of sound to read')
    total_dur = len(x) / float(RATE)
    level, centres, energy = spectrum(x)
    curve = onsets(level)
    bpm = opt.bpm or measure_tempo(curve)
    frames = track_beats(curve, bpm)
    if len(frames) < opt.meter:
        fail(f'found {len(frames)} beats, fewer than one bar')
    times = refine(curve, frames) / FPS + LATENCY
    tempo = 60 / np.median(np.diff(times)) if len(times) > 1 else bpm

    low = onsets(level[:, centres < 200])
    if opt.downbeat:
        if not 1 <= opt.downbeat <= len(frames):
            fail(f'--downbeat must be from 1 to {len(frames)}')
        down = opt.downbeat
        guessed = False
    else:
        phase = [low[frames[p::opt.meter]].mean() for p in range(opt.meter)]
        down = int(np.argmax(phase)) + 1
        guessed = True
    bar_frames, bar_times = frames[down - 1::opt.meter], times[down - 1::opt.meter]

    ends = np.append(bar_frames[1:], len(energy))
    levels = np.array([10 * np.log10(energy[a:b].mean() + 1e-12) for a, b in zip(bar_frames, ends)])
    levels -= levels.max()
    rise_bar = None
    if len(levels) >= 3:
        lift = [levels[b:b + 4].mean() - levels[max(0, b - 4):b].mean() for b in range(1, len(levels))]
        rise_bar = int(np.argmax(lift)) + 1

    phrases, sections = analyze_structure(level, centres, bar_frames, bar_times, levels, total_dur, opt.start, rise_bar)
    video = lambda t: round(float(t) + opt.start, 3)
    out = {
        'tempo': round(float(tempo), 2), 'meter': opt.meter, 'downbeat': down,
        'beats': [video(t) for t in times], 'bars': [video(t) for t in bar_times],
        'rise': video(bar_times[rise_bar]) if rise_bar is not None else None,
        'levels': [round(float(v), 1) for v in levels],
        'phrases': phrases,
        'sections': sections,
        'start': opt.start, 'from': opt.skip, 'file': opt.track,
    }
    with open(opt.out, 'w', encoding='utf8') as f:
        json.dump(out, f, indent=1)

    print(f'tempo {out["tempo"]} BPM ({"measured" if not opt.bpm else "given"}), {len(times)} beats, '
          f'{len(bar_frames)} bars of {opt.meter} from beat {down}{" (guessed: check by ear, set --downbeat)" if guessed else ""}')
    print(f'first beat {out["beats"][0]:.3f} s, bar 1 at {out["bars"][0]:.3f} s, last beat {out["beats"][-1]:.3f} s (video time)')
    if rise_bar is not None:
        print(f'biggest rise: bar {rise_bar + 1} at {out["rise"]:.3f} s')
    print('bar levels (dB): ' + ' '.join(f'{i + 1}:{v:.0f}' for i, v in enumerate(levels)))
    if sections:
        print('sections: ' + ' | '.join(f"{s['label']} b{s['bar_start']}-{s['bar_end']} ({s['start']:.1f}-{s['end']:.1f}s)" for s in sections))


if __name__ == '__main__':
    main()
