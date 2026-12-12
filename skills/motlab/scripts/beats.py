"""Find tempo, beats, bars, phrases, structural sections, and biggest rise of a music track, or edit a track on bar lines.

    python3 beats.py <track> <beats.json> [--start 0] [--from 0] [--duration D] [--bpm N] [--meter 4] [--downbeat K]
    python3 beats.py cut <track> <beats.json> <out.wav> --target <seconds> [--fade 0.08]

cut drops whole bars from the middle so that the output is exactly --target seconds long and ends with the track's own
ending: a few bars go at a bar line, the rest of the difference comes off the intro. It keeps the bar of the biggest
rise (the drop) when the target allows, and does not count the inaudible tail after the ending. It writes the bar grid
of the result to <out>.beats.json, so use that file (and the cut with "from": 0) from then on.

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


def bar_report(level, centres, energy, bar_frames, bar_times, total_dur, start):
    """Each bar's loudness (dB, loudest bar 0), the bar with the biggest rise, and the phrases and sections."""
    ends = np.append(bar_frames[1:], len(energy))
    levels = np.array([10 * np.log10(energy[a:max(a + 1, b)].mean() + 1e-12) for a, b in zip(bar_frames, ends)])
    levels -= levels.max()
    rise_bar, clear = None, None
    if len(levels) >= 3:
        lift = [levels[b:b + 4].mean() - levels[max(0, b - 4):b].mean() for b in range(1, len(levels))]
        rise_bar = int(np.argmax(lift)) + 1
        clear = rise_bar if max(lift) >= 1.5 else None   # a flat track has no drop to label
    phrases, sections = analyze_structure(level, centres, bar_frames, bar_times, levels, total_dur, start, clear)
    return levels, rise_bar, phrases, sections


def extend_to_start(times, frames, energy):
    """The tracker misses a beat on the very first sample (nothing rises before it): add beats back towards 0 s while
    there is sound where they would be."""
    if len(times) < 2:
        return times, frames
    period = float(np.median(np.diff(times)))
    loud = float(np.median(energy[np.clip(frames, 0, len(energy) - 1)]))
    times, frames = list(times), list(frames)
    while times[0] - period > -0.03:
        t = max(0.0, times[0] - period)
        k = int(round(max(0.0, t - LATENCY) * FPS))
        if energy[k:k + 3].max() < 0.01 * loud:   # 20 dB under a beat: nothing there
            break
        times.insert(0, t)
        frames.insert(0, k)
    return np.array(times), np.array(frames)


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
    # Similarity from the distance in dB, with a 3 dB floor on the spread: on a loop that never changes the bars are
    # then alike, instead of tiny noise being scaled up into sections (as a z-score would).
    z = (feat - feat.mean(axis=0)) / np.maximum(feat.std(axis=0), 3.0)
    ssm = np.exp(-0.5 * ((z[:, None, :] - z[None, :, :]) ** 2).sum(axis=-1))

    L = 2 if nb < 16 else 4
    grid = np.arange(-L, L, dtype=np.float64) + 0.5   # symmetric, so the kernel sums to zero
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
    """Make the track exactly `target_sec` long and keep its ending: drop whole bars from the middle, then take the
    rest off the intro (back-timing, as a music editor does), and write the bar grid of the result next to it."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from audio_dsp import RATE as SR_OUT, read_audio, write_wav

    with open(beats_json, encoding='utf-8') as f:
        info = json.load(f)
    start, skip = float(info.get('start', 0.0)), float(info.get('from', 0.0))
    seg = read_audio(track, sr=SR_OUT, stereo=True)[int(round(skip * SR_OUT)):]   # what the project plays
    level = np.abs(seg).max(axis=1)
    heard = np.flatnonzero(level > level.max() * 10 ** (-50 / 20)) if len(seg) else []
    if len(heard) and heard[-1] + int(0.3 * SR_OUT) < len(seg):   # a long silent tail is not the ending
        seg = seg[:heard[-1] + int(0.3 * SR_OUT)].copy()
        fade = int(0.1 * SR_OUT)
        seg[-fade:] *= np.linspace(1.0, 0.0, fade)[:, None]
    total = len(seg) / float(SR_OUT)
    bars = [b - start for b in info.get('bars', [])]
    bars = [b for b in bars if 0.05 < b < total - 0.1]
    rise = info.get('rise')
    drop = int(np.argmin([abs(b - (rise - start)) for b in bars])) if bars and rise is not None else None
    bar_len = float(np.median(np.diff(bars))) if len(bars) > 1 else 0.0

    # Which bars [a, b) to drop. a == b drops none and only trims the intro. b is at most the last bar, so the ending
    # stays. What is over the target then comes off the front; a little short is silence at the front.
    best, lengths = None, []
    if len(bars) >= 4 and target_sec < total - 0.05:
        options = [(0, 0)] + [(a, b) for a in range(1, len(bars) - 1) for b in range(a + 1, len(bars))]
        for a, b in options:
            gone = bars[b] - bars[a] if b > a else 0.0
            over = total - gone - target_sec
            lengths.append(total - gone)
            if over < -0.5 or over > bar_len + 0.1:
                continue
            score = (over if over >= 0 else -3.0 * over) / bar_len
            if drop is not None and a <= drop < b:
                score += 2.0   # the drop is the film's payoff: cut it only when nothing else fits
            if b > a:
                ia, ib = int(round(bars[a] * SR_OUT)), int(round(bars[b] * SR_OUT))
                w = int(0.10 * SR_OUT)
                before = float(np.sqrt(np.mean(seg[max(0, ia - w):ia] ** 2) + 1e-12))
                after = float(np.sqrt(np.mean(seg[max(0, ib - w):ib] ** 2) + 1e-12))
                score += 0.5 + abs(np.log10(before / after)) - (0.35 if (b - a) % 4 == 0 else 0.15 if (b - a) % 2 == 0 else 0.0)
            if best is None or score < best[0]:
                best = (score, a, b)
        if best is None:
            near = sorted(set(round(v, 2) for v in lengths), key=lambda v: abs(v - target_sec))[:3]
            fail(f'cannot make {target_sec:.2f} s from whole bars; the nearest lengths are '
                 f'{", ".join(f"{v:.2f}" for v in sorted(near))} s. Pick one as --target.')

    want = int(round(target_sec * SR_OUT))
    t_a = t_b = 0.0   # the part taken out of the middle, in seconds of seg
    out = seg
    if best is not None and best[2] > best[1]:
        _, a, b = best
        t_a, t_b = bars[a], bars[b]
        ia, ib = int(round(t_a * SR_OUT)), int(round(t_b * SR_OUT))
        cf = max(0, min(int(round(crossfade_s * SR_OUT)), ia, ib - ia))
        if cf:
            # crossfade over the end of the bar before the splice, so bar b's downbeat lands exactly on bar a's
            head, tail = seg[ia - cf:ia], seg[ib - cf:ib]
            r = float(np.clip(np.sum(head * tail) / (np.sqrt(np.sum(head ** 2) * np.sum(tail ** 2)) + 1e-12), 0.0, 1.0))
            th = np.linspace(0.0, np.pi * 0.5, cf)[:, None]
            wo, wi = np.cos(th), np.sin(th)
            seam = (head * wo + tail * wi) / np.sqrt(1.0 + 2.0 * r * wo * wi)   # level stays even on a repeating loop
            out = np.vstack([seg[:ia - cf], seam, seg[ib:]])
        else:
            out = np.vstack([seg[:ia], seg[ib:]])

    shift = 0.0   # seconds taken off the front (negative: silence added there)
    if target_sec < total - 0.05:
        if best is None:   # no bar grid to cut on: fade out at the target
            out = seg[:want].copy()
            fo = min(len(out) // 4, int(0.4 * SR_OUT))
            out[-fo:] *= np.linspace(1.0, 0.0, fo)[:, None]
        else:
            extra = len(out) - want
            shift = extra / float(SR_OUT)
            if extra > 0:
                out = out[extra:].copy()
                fi = max(int(0.005 * SR_OUT), min(extra, int(0.25 * SR_OUT)))
                out[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
            elif extra < 0:
                out = np.vstack([np.zeros((-extra, 2)), out])
    write_wav(out_path, out, sr=SR_OUT, bits=24)
    length = len(out) / float(SR_OUT)

    # The bar grid of the result: beats outside the dropped part, moved by the splice and the front trim.
    end_cap = want / float(SR_OUT) if best is None else length
    def moved(times):
        kept = [t if t < t_a - 1e-3 else t - (t_b - t_a) for t in times
                if t_b == t_a or t < t_a - 1e-3 or t >= t_b - 1e-3]
        return [t - shift for t in kept if -0.02 <= t - shift < end_cap]

    new_beats = moved([b - start for b in info.get('beats', [])])
    new_bars = moved([b - start for b in info.get('bars', [])])
    video = lambda t: round(max(0.0, float(t)) + start, 3)
    meta = {'tempo': info.get('tempo'), 'meter': info.get('meter', 4),
            'downbeat': 1 + int(np.argmin([abs(t - new_bars[0]) for t in new_beats])) if new_bars and new_beats else 1,
            'beats': [video(t) for t in new_beats], 'bars': [video(t) for t in new_bars]}
    if new_bars:
        y = decode(out_path, 0, None)
        level, centres, energy = spectrum(y)
        frames = np.clip(np.round((np.array(new_bars) - LATENCY) * FPS).astype(int), 0, len(energy) - 1)
        levels, rise_bar, phrases, sections = bar_report(level, centres, energy, frames, np.array(new_bars),
                                                         len(y) / float(RATE), start)
        meta.update({'rise': video(new_bars[rise_bar]) if rise_bar is not None else None,
                     'levels': [round(float(v), 1) for v in levels], 'phrases': phrases, 'sections': sections})
    meta.update({'start': start, 'from': 0, 'file': out_path})
    sidecar = os.path.splitext(out_path)[0] + '.beats.json'
    with open(sidecar, 'w', encoding='utf8') as f:
        json.dump(meta, f, indent=1)

    if best is None and target_sec >= total - 0.05:
        print(f'nothing to cut: the track is {total:.2f} s, the target {target_sec:.2f} s -> {out_path}')
    elif best is None:
        print(f'no bar grid to cut on: faded out at {target_sec:.2f} s, so the ending is lost -> {out_path}')
    else:
        done = []
        if t_b > t_a:
            done.append(f'dropped bars {best[1] + 1}..{best[2]} ({best[2] - best[1]} bars) at {t_a:.2f} s')
        if shift > 0.001:
            done.append(f'took {shift:.2f} s off the intro')
        elif shift < -0.001:
            done.append(f'added {-shift:.2f} s of silence at the start')
        print(f'{"; ".join(done) or "kept as it is"}; duration {length:.3f}s, ending kept -> {out_path}')
    print(f'beats of the result -> {sidecar} (in project.json: this file with "from": 0 and no "duration")')


def main():
    if len(sys.argv) > 1 and sys.argv[1] == 'cut':
        ap = argparse.ArgumentParser(prog='beats.py cut', description='Make a track an exact length: drop middle bars, trim the intro, keep the ending.')
        ap.add_argument('track')
        ap.add_argument('beats')
        ap.add_argument('out')
        ap.add_argument('--target', type=float, required=True, help='Desired output duration in seconds')
        ap.add_argument('--fade', type=float, default=0.08, help='Crossfade at the splice, seconds (default 0.08)')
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
    times, frames = extend_to_start(times, frames, energy)
    tempo = 60 / np.median(np.diff(times)) if len(times) > 1 else bpm

    low = onsets(level[:, centres < 200])
    if opt.downbeat:
        if not 1 <= opt.downbeat <= len(frames):
            fail(f'--downbeat must be from 1 to {len(frames)}')
        down = opt.downbeat
        guessed = False
    else:
        phase = [low[f[f >= 2]].mean() if (f >= 2).any() else -np.inf
                 for f in (frames[p::opt.meter] for p in range(opt.meter))]   # frame 0 has nothing to rise from
        down = int(np.argmax(phase)) + 1
        guessed = True
    bar_frames, bar_times = frames[down - 1::opt.meter], times[down - 1::opt.meter]
    levels, rise_bar, phrases, sections = bar_report(level, centres, energy, bar_frames, bar_times, total_dur, opt.start)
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
