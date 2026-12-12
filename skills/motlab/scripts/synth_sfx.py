"""Procedural 4-layer motion SFX, UI palette, physical modal impact, and seamless ambience synthesizer.

Default invocation (`python3 synth_sfx.py <folder>`) preserves the nine 48 kHz
stereo WAVs peaking at 0.89 full scale for backward compatibility. Passing
`--recipe` or `--pack` builds tuned, multi-layer effects with ease-matched
sync peaks, seamless `--loop` beds, round-robin `--variants`, and optional
`--meta sounds.json` landmarks. Uses only stdlib, numpy and scipy.
"""
import argparse
import json
import os
import sys
import wave

import numpy as np
from scipy.signal import resample_poly

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from audio_dsp import (
    RATE,
    butter_filter,
    db_to_amp,
    limit_true_peak,
    measure_landmarks,
    measure_loudness,
    read_audio,
    room_reverb,
    saturate_tanh,
    true_peak_dbtp,
    write_wav,
)

# Pentatonic semitone offsets & MIDI reference for C major / minor keys
NOTE_BASE = {'C': 60, 'C#': 61, 'DB': 61, 'D': 62, 'D#': 63, 'EB': 63, 'E': 64,
             'F': 65, 'F#': 66, 'GB': 66, 'G': 67, 'G#': 68, 'AB': 68, 'A': 69, 'A#': 70, 'BB': 70, 'B': 71}

PACKS = {
    'minimal': {'tilt_lp': 8500.0, 'drive': 1.5, 't_d_scale': 0.8, 'room': 0.04, 'sub_gain': 0.85, 'base_hz': 523.25},
    'warm':    {'tilt_lp': 5200.0, 'drive': 3.5, 't_d_scale': 0.5, 'room': 0.08, 'sub_gain': 1.00, 'base_hz': 392.00},
    'retro':   {'tilt_lp': 7200.0, 'drive': 5.0, 't_d_scale': 0.6, 'room': 0.02, 'sub_gain': 0.90, 'base_hz': 440.00},
    'cinema':  {'tilt_lp': 9000.0, 'drive': 4.5, 't_d_scale': 1.2, 'room': 0.14, 'sub_gain': 1.15, 'base_hz': 261.63},
}

RECIPES = [
    'whoosh_big', 'swish', 'pop_in', 'tap', 'click', 'typing_key',
    'notify', 'success', 'error', 'impact', 'sub_drop', 'riser', 'sting',
    'modal_wood', 'modal_glass', 'modal_metal', 'air_bed', 'room_bed',
]


def _key_root_hz(key_str='C:maj'):
    s = (key_str or 'C:maj').strip().upper()
    name = s.split(':')[0]
    midi = NOTE_BASE.get(name, 60)
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def _pink_noise(rng, n):
    """Voss-McCartney / FFT 1/f pink noise normalized to unit std."""
    w = rng.standard_normal(n + 16)
    spec = np.fft.rfft(w)
    f = np.fft.rfftfreq(len(w), d=1.0 / RATE)
    scale = np.where(f > 18.0, 1.0 / np.sqrt(np.maximum(f, 18.0)), 0.0)
    p = np.fft.irfft(spec * scale, n=len(w))[:n]
    return p / (np.std(p) + 1e-9)


def _edge_fade(x, ms_in=2.0, ms_out=8.0):
    arr = np.asarray(x, dtype=np.float64).copy()
    fi = min(len(arr) // 3, max(2, int(round(ms_in * 1e-3 * RATE))))
    fo = min(len(arr) // 2, max(2, int(round(ms_out * 1e-3 * RATE))))
    ramp_in = 0.5 - 0.5 * np.cos(np.linspace(0.0, np.pi, fi))
    ramp_out = 0.5 + 0.5 * np.cos(np.linspace(0.0, np.pi, fo))
    if arr.ndim == 2:
        arr[:fi] *= ramp_in[:, None]
        arr[-fo:] *= ramp_out[:, None]
    else:
        arr[:fi] *= ramp_in
        arr[-fo:] *= ramp_out
    return arr


def _make_seamless_loop(stereo, crossfade_s=0.35):
    """Overlap-add crossfade tail into head for click/spectral-free looping."""
    n = len(stereo)
    cf = min(n // 3, max(32, int(round(crossfade_s * RATE))))
    body_len = max(1, n - cf)
    t = np.linspace(0.0, np.pi * 0.5, cf)
    fade_in = np.sin(t)[:, None]
    fade_out = np.cos(t)[:, None]
    head = stereo[:cf] * fade_in + stereo[-cf:] * fade_out
    out = stereo[:body_len].copy()
    out[:cf] = head
    # Re-pad with periodic wrap to exact original sample length `n` if requested
    if body_len < n:
        extra = n - body_len
        out = np.vstack([out, out[:extra]])
    return out


def _polyblep_tone(freq_arr, sr=RATE, wave='sine'):
    """Band-limited polyBLEP oscillator supporting time-varying instantaneous frequency array."""
    phase_inc = np.asarray(freq_arr, dtype=np.float64) / float(sr)
    phase = np.mod(np.cumsum(phase_inc), 1.0)
    if wave == 'sine':
        return np.sin(2.0 * np.pi * phase)
    if wave == 'triangle':
        return 2.0 * np.abs(2.0 * np.mod(phase + 0.25, 1.0) - 1.0) - 1.0
    # PolyBLEP step helper for square / saw
    def blep(t, dt):
        y = np.zeros_like(t)
        m1 = t < dt
        u1 = t[m1] / np.maximum(dt[m1], 1e-9)
        y[m1] = u1 + u1 - u1 * u1 - 1.0
        m2 = t > (1.0 - dt)
        u2 = (t[m2] - 1.0) / np.maximum(dt[m2], 1e-9)
        y[m2] = u2 * u2 + u2 + u2 + 1.0
        return y

    if wave == 'saw':
        return (2.0 * phase - 1.0) - blep(phase, phase_inc)
    raw = np.where(phase < 0.5, 1.0, -1.0)
    return raw + blep(phase, phase_inc) - blep(np.mod(phase + 0.5, 1.0), phase_inc)


def _dynamic_bandpass(noise, f_center, q=1.8):
    """Two-stage SVF-style time-varying resonant bandpass filter in pure NumPy/SciPy."""
    n = len(noise)
    fc = np.clip(np.asarray(f_center, dtype=np.float64), 35.0, 0.42 * RATE)
    f = 2.0 * np.sin(np.pi * fc / float(RATE))
    damp = 1.0 / max(0.5, q)
    # Chunked 128-sample update or tight loop over short blocks: 1-second clip = 48k samples (~2ms in C/hybrid)
    # Vectorized STFT overlap-add gain filter over 256-sample frames keeps it pure NumPy fast and artifact-free!
    hop = 128
    win = 512
    w = np.hanning(win)
    out = np.zeros(n, dtype=np.float64)
    padded = np.pad(noise, (win // 2, win), mode='constant')
    freqs = np.fft.rfftfreq(win, 1.0 / float(RATE))
    _ = f, damp
    for s in range(0, n, hop):
        seg = padded[s:s + win] * w
        c = float(fc[min(n - 1, s + hop // 2)])
        bw = max(30.0, c / max(0.5, q))
        # Smooth second-order bandpass magnitude response
        resp = 1.0 / np.sqrt(1.0 + ((freqs * freqs - c * c) / np.maximum(1e-6, freqs * bw)) ** 2)
        resp[0] = 0.0
        y = np.fft.irfft(np.fft.rfft(seg) * resp, n=win)
        end = min(n, s + win)
        out[s:end] += y[:end - s] * w[:end - s]
    return out * 0.6


def _ease_peak_pos(ease):
    return {'ease-out': 0.28, 'out': 0.28, 'ease-in-out': 0.50, 'in-out': 0.50, 'ease-in': 0.74, 'in': 0.74}.get(ease, 0.50)


def _modal_strike(rng, dur, f0, t_d, ratios, hardness=0.75):
    """Physical struck modal body (`exp(-t * f / t_d)`) + short contact crack."""
    n = max(64, int(round(dur * RATE)))
    t = np.arange(n) / float(RATE)
    # Contact pulse excites modes weighted by brightness & hardness
    body = np.zeros(n, dtype=np.float64)
    for k, r in enumerate(ratios):
        freq = f0 * r
        if freq >= 0.45 * RATE:
            continue
        decay_rate = max(3.5, freq / max(1.0, t_d))
        amp = (1.0 / ((k + 1) ** (1.3 - 0.6 * hardness)))
        phase = float(rng.uniform(0.0, 2.0 * np.pi))
        body += amp * np.sin(2.0 * np.pi * freq * t + phase) * np.exp(-t * decay_rate)
    # Short crack/contact burst (2-10 ms)
    crack_len = min(n, int((0.002 + (1.0 - hardness) * 0.008) * RATE))
    crack = np.zeros(n, dtype=np.float64)
    if crack_len > 8:
        ct = np.linspace(0.0, 1.0, crack_len)
        c_noise = butter_filter(rng.standard_normal(crack_len), RATE, 'highpass', 1200.0 + 2500.0 * hardness, order=2)
        crack[:crack_len] = c_noise * ((1.0 - ct) ** 3) * (0.28 + 0.35 * hardness)
    return _edge_fade(body + crack, ms_in=0.8, ms_out=12.0)


def _pitch_shift_simple(arr, semitones):
    """Clean fractional speed/pitch micro-shift for anti-machine-gun variant jitter."""
    if abs(semitones) < 1e-3:
        return arr
    ratio = 2.0 ** (semitones / 12.0)
    up, dn = 1000, max(500, min(2000, int(round(1000 * ratio))))
    n_orig = len(arr)
    shifted = resample_poly(arr, up, dn, axis=0)
    if len(shifted) >= n_orig:
        return _edge_fade(shifted[:n_orig], ms_in=0.5, ms_out=4.0)
    out = np.zeros_like(arr)
    out[:len(shifted)] = shifted
    return _edge_fade(out, ms_in=0.5, ms_out=4.0)


def synthesize_recipe(recipe, dur=None, pack='warm', ease='ease-in-out', key='C:maj', seed=1, pitch_jitter=0.0):
    """Build a stereo 48 kHz effect and its sync metadata from a physical 4-layer recipe."""
    cfg = PACKS.get(pack, PACKS['warm'])
    rng = np.random.default_rng(seed)
    root = _key_root_hz(key)
    p = cfg['tilt_lp']
    meets = 'instant'
    loop = False

    if recipe == 'whoosh_big':
        d = dur or 0.65
        n = int(round(d * RATE))
        t = np.linspace(0.0, 1.0, n)
        pk = _ease_peak_pos(ease)
        # Skewed bell accelerating into peak, falling clean
        env = np.where(t <= pk, (t / max(1e-3, pk)) ** 2.4, np.exp(-5.0 * (t - pk) / max(1e-3, 1.0 - pk)))
        env = np.clip(env, 0.0, 1.0)
        pink = _pink_noise(rng, n)
        # Pro motion whooshes concentrate >80% energy < 220 Hz with soft higher air pass
        low_body = _dynamic_bandpass(pink, 75.0 + 135.0 * env, q=1.1)
        air_layer = _dynamic_bandpass(pink, 400.0 + 1400.0 * env, q=1.5) * db_to_amp(-14.0)
        mono = (low_body + air_layer) * env
        mono = saturate_tanh(mono, cfg['drive'] * 0.6)
        mono = butter_filter(mono, RATE, 'highpass', 28.0, order=2)
        stereo = np.column_stack([mono, mono]) * _edge_fade(np.ones(n), 8.0, 20.0)[:, None]
        meets = 'move-peak'

    elif recipe == 'swish':
        d = dur or 0.16
        n = int(round(d * RATE))
        t = np.linspace(0.0, 1.0, n)
        pk = _ease_peak_pos(ease)
        env = np.where(t <= pk, (t / max(1e-3, pk)) ** 2.0, np.exp(-6.5 * (t - pk) / max(1e-3, 1.0 - pk)))
        n_src = butter_filter(_pink_noise(rng, n), RATE, 'highpass', 900.0, order=2)
        body = _dynamic_bandpass(n_src, 1600.0 + 3600.0 * env, q=2.0) * env
        stereo = np.column_stack([body, body])
        meets = 'move-peak'

    elif recipe == 'pop_in':
        d = dur or 0.18
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        # Pro motion element pop-in: 95-140 Hz body + tiny tick -28 dB down
        f_env = 145.0 * np.exp(-t * 32.0) + 88.0
        body = np.sin(2.0 * np.pi * np.cumsum(f_env) / float(RATE)) * np.exp(-t * 22.0)
        body = saturate_tanh(body, cfg['drive'] * 0.5)
        tk = np.zeros(n)
        m = min(n, int(0.015 * RATE))
        tk[:m] = butter_filter(rng.standard_normal(m), RATE, 'bandpass', [2200.0, 6500.0], 2) * np.exp(-np.arange(m) / (0.004 * RATE)) * db_to_amp(-22.0)
        mono = _edge_fade(body + tk, 1.0, 12.0)
        # Slight controlled stereo width via subtle allpass-like 1.5 ms diffuse tick
        r_ch = mono.copy()
        sh = int(0.0012 * RATE)
        r_ch[sh:] = mono[sh:] * 0.7 + mono[:-sh] * 0.3
        stereo = np.column_stack([mono, r_ch])
        meets = 'instant'

    elif recipe == 'tap':
        d = dur or 0.09
        mono = _modal_strike(rng, d, 160.0 if pack != 'minimal' else 220.0, 3.0 * cfg['t_d_scale'], [1.0, 1.58, 2.35], hardness=0.7)
        mono = butter_filter(mono, RATE, 'highpass', 90.0, order=2)
        stereo = np.column_stack([mono, mono])
        meets = 'instant'

    elif recipe == 'click':
        d = dur or 0.045
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        f0 = 3200.0 if pack == 'warm' else 4800.0
        tone = _polyblep_tone(np.full(n, f0), wave='sine' if pack != 'retro' else 'square') * np.exp(-t * 140.0)
        snap = butter_filter(rng.standard_normal(n), RATE, 'highpass', 2400.0, order=2) * np.exp(-t * 180.0)
        mono = butter_filter(_edge_fade(tone * 0.65 + snap * 0.45, 0.5, 6.0), RATE, 'highpass', 650.0, order=2)
        stereo = np.column_stack([mono, mono])
        meets = 'instant'

    elif recipe == 'typing_key':
        d = dur or 0.065
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        # High-passed crisp noise 3-11 kHz (< 1.5 kHz strictly quiet!)
        ns = butter_filter(rng.standard_normal(n), RATE, 'bandpass', [2800.0, 10500.0], order=3)
        env = np.where(t < 0.002, t / 0.002, np.exp(-(t - 0.002) * 85.0))
        mono = _edge_fade(ns * env, 0.5, 8.0)
        stereo = np.column_stack([mono, mono])
        meets = 'instant'

    elif recipe == 'notify':
        d = dur or 0.36
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        f1 = root * 2.0
        f2 = f1 * (2.0 ** (7.0 / 12.0))   # clean perfect fifth step
        gap = int(0.085 * RATE)
        n1 = _polyblep_tone(np.full(n, f1), wave='triangle' if pack == 'retro' else 'sine') * np.exp(-t * 16.0)
        n2 = np.zeros(n)
        t2 = np.arange(max(0, n - gap)) / float(RATE)
        if len(t2):
            sig2 = (np.sin(2 * np.pi * f2 * t2) + 0.25 * np.sin(2 * np.pi * (f2 * 3.0) * t2) * np.exp(-t2 * 35.0)) * np.exp(-t2 * 10.0)
            n2[gap:] = sig2 * 1.15
        mono = butter_filter(_edge_fade(n1 * 0.7 + n2, 1.0, 20.0), RATE, 'highpass', 300.0, order=2)
        stereo = room_reverb(mono, mix=cfg['room'] * 0.8, decay_s=0.35)
        meets = 'instant'

    elif recipe == 'success':
        d = dur or 0.52
        n = int(round(d * RATE))
        notes = [root * 2.0, root * 2.0 * (2.0 ** (4.0 / 12.0)), root * 4.0]
        starts = [0.0, 0.075, 0.15]
        mono = np.zeros(n)
        for idx, (st_s, freq) in enumerate(zip(starts, notes)):
            i0 = int(st_s * RATE)
            if i0 >= n:
                continue
            tl = np.arange(n - i0) / float(RATE)
            decay = 6.5 if idx == 2 else 16.0
            gain = 1.0 if idx == 0 else (0.85 if idx == 1 else 0.95)
            tone = np.sin(2 * np.pi * freq * tl) + 0.18 * np.sin(2 * np.pi * freq * 2.0 * tl) * np.exp(-tl * 20.0)
            mono[i0:] += tone * np.exp(-tl * decay) * gain
        mono = butter_filter(_edge_fade(mono, 1.5, 35.0), RATE, 'highpass', 220.0, order=2)
        stereo = room_reverb(mono, mix=cfg['room'], decay_s=0.45)
        meets = 'instant'

    elif recipe == 'error':
        d = dur or 0.28
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        # Controlled muted descending double pulse (Brewster / Arnal gentle 45 Hz roughness, never alarm-harsh)
        p1 = _polyblep_tone(np.full(n, root * 0.75), wave='triangle') * np.exp(-t * 28.0)
        g = int(0.095 * RATE)
        p2 = np.zeros(n)
        if g < n:
            tl = np.arange(n - g) / float(RATE)
            f_fall = root * 0.75 * (2.0 ** (-2.0 / 12.0))
            mod = 0.65 + 0.35 * np.sin(2.0 * np.pi * 55.0 * tl)
            p2[g:] = _polyblep_tone(np.full(len(tl), f_fall), wave='triangle') * np.exp(-tl * 18.0) * mod
        mono = butter_filter(_edge_fade(p1 + p2, 1.5, 22.0), RATE, 'lowpass', 2400.0, order=2)
        mono = butter_filter(mono, RATE, 'highpass', 110.0, order=2)
        stereo = np.column_stack([mono, mono])
        meets = 'instant'

    elif recipe == 'impact':
        d = dur or 0.75
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        # 4 layers: crack + body thud + sub drop (clean + harmonics for phone) + tight dark tail
        crack = butter_filter(rng.standard_normal(n), RATE, 'bandpass', [1400.0, 7000.0], 2) * np.exp(-t * 160.0) * 0.45
        f_body = 140.0 * np.exp(-t * 22.0) + root * 0.25
        body = _polyblep_tone(f_body, wave='sine') * np.exp(-t * 7.5)
        body = saturate_tanh(butter_filter(body, RATE, 'highpass', 85.0, 2), cfg['drive'])
        f_sub = 90.0 * np.exp(-t * 8.0) + max(34.0, root * 0.1875)
        sub_pure = _polyblep_tone(f_sub, wave='sine') * np.exp(-t * 4.2)
        # Add 2nd/3rd harmonics at -14 dB so punch reads on phone speakers
        sub_harm = butter_filter(saturate_tanh(sub_pure, 8.0), RATE, 'bandpass', [110.0, 500.0], 2) * db_to_amp(-12.0)
        sub = butter_filter(sub_pure * cfg['sub_gain'] + sub_harm, RATE, 'highpass', 25.0, 2)
        mono = _edge_fade(crack + body * 0.55 + sub * 0.85, 1.0, 40.0)
        stereo = room_reverb(mono, mix=cfg['room'] * 1.1, decay_s=0.45, hp_hz=180.0, lp_hz=min(4200.0, p))
        # Preserve centred punch on impact sub/transient
        stereo = 0.75 * stereo + 0.25 * np.column_stack([mono, mono])
        meets = 'instant'

    elif recipe == 'sub_drop':
        d = dur or 0.90
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        end_f = max(34.0, min(55.0, root * 0.1875))
        f_curve = end_f * (2.0 ** (1.2 * np.exp(-t * 5.0)))
        sub = _polyblep_tone(f_curve, wave='sine') * np.where(t < 0.005, t / 0.005, np.exp(-(t - 0.005) * 3.8))
        harm = butter_filter(saturate_tanh(sub, 9.0), RATE, 'bandpass', [90.0, 480.0], 2) * db_to_amp(-13.0)
        mono = butter_filter(_edge_fade(sub + harm, 2.0, 60.0), RATE, 'highpass', 24.0, 2)
        stereo = np.column_stack([mono, mono])
        meets = 'instant'

    elif recipe == 'riser':
        d = dur or 2.0
        n = int(round(d * RATE))
        t = np.linspace(0.0, 1.0, n)
        curve = t ** 3.0
        n_src = butter_filter(_pink_noise(rng, n), RATE, 'highpass', 180.0, 2)
        sweep = _dynamic_bandpass(n_src, 240.0 + 4800.0 * curve, q=2.2)
        tonal = _polyblep_tone(root * (2.0 ** (curve * 1.5)), wave='saw') * 0.22 * (curve ** 1.3)
        tonal = butter_filter(tonal, RATE, 'lowpass', p, 2)
        mono = _edge_fade((sweep * 0.8 + tonal) * (0.04 + 0.96 * curve), 25.0, 14.0)
        stereo = room_reverb(mono, mix=min(0.22, cfg['room'] + 0.06), decay_s=0.5)
        meets = 'arrival'

    elif recipe == 'sting':
        d = dur or 1.4
        n = int(round(d * RATE))
        t = np.arange(n) / float(RATE)
        chirp = _polyblep_tone(1400.0 * np.exp(-t * 32.0) + root * 0.5, wave='triangle') * np.exp(-t * 16.0) * 0.55
        pad = (
            np.sin(2 * np.pi * (root * 0.5) * t)
            + 0.6 * np.sin(2 * np.pi * root * t)
            + 0.35 * np.sin(2 * np.pi * (root * 1.5) * t)
        ) * np.exp(-t * 2.6) * 0.5
        mono = butter_filter(_edge_fade(chirp + pad, 2.0, 80.0), RATE, 'highpass', 32.0, 2)
        stereo = room_reverb(mono, mix=cfg['room'] + 0.08, decay_s=0.6)
        meets = 'instant'

    elif recipe.startswith('modal_'):
        mat = recipe.split('_')[1]
        if mat == 'wood':
            d, f0, td, rat, hard = dur or 0.18, 280.0, 3.2 * cfg['t_d_scale'], [1.0, 1.42, 2.75, 4.1], 0.55
        elif mat == 'glass':
            d, f0, td, rat, hard = dur or 0.45, 920.0, 120.0 * cfg['t_d_scale'], [1.0, 2.32, 3.87, 5.41], 0.85
        else:  # metal
            d, f0, td, rat, hard = dur or 0.55, 540.0, 180.0 * cfg['t_d_scale'], [1.0, 1.59, 2.14, 2.91, 3.65], 0.90
        mono = _modal_strike(rng, d, f0, td, rat, hardness=hard)
        mono = butter_filter(mono, RATE, 'highpass', 95.0, 2)
        stereo = room_reverb(mono, mix=cfg['room'] * 0.7, decay_s=0.35)
        meets = 'instant'

    elif recipe in ('air_bed', 'room_bed'):
        d = dur or 4.0
        n = int(round(d * RATE))
        loop = True
        cf = min(0.45, d * 0.25)
        raw_len = n + int(round(cf * RATE))
        lp_cut = 3200.0 if recipe == 'air_bed' else 900.0
        hp_cut = 160.0 if recipe == 'air_bed' else 90.0
        mid_n = butter_filter(_pink_noise(rng, raw_len), RATE, 'bandpass', [hp_cut, lp_cut], 2)
        side_n = butter_filter(_pink_noise(rng, raw_len), RATE, 'bandpass', [max(hp_cut, 280.0), lp_cut], 2)
        l_ch = 0.80 * mid_n + 0.36 * side_n
        r_ch = 0.80 * mid_n - 0.36 * side_n
        stereo = _make_seamless_loop(np.column_stack([l_ch, r_ch]), crossfade_s=cf)[:n]
        meets = 'start'
    else:
        raise ValueError(f'Unknown recipe "{recipe}". Choose one of: {", ".join(RECIPES)}')

    stereo = butter_filter(stereo, RATE, 'lowpass', p, order=2)
    if abs(pitch_jitter) > 1e-3 and not loop:
        stereo = _pitch_shift_simple(stereo, pitch_jitter)

    if not loop:
        # Smooth residual room-reverb and filter tails cleanly to zero to avoid abrupt tail cuts
        out_ms = min(36.0, max(14.0, (len(stereo) / float(RATE)) * 90.0))
        stereo = _edge_fade(stereo, ms_in=1.0, ms_out=out_ms)

    # Consistent post-leveling: steady peak ceiling below clipping while honoring brief LUFS loudness
    pk = float(np.max(np.abs(stereo))) + 1e-12
    stereo = stereo * (0.88 / pk)
    stereo = limit_true_peak(stereo, sr=RATE, ceiling_db=-1.0)
    if not loop:
        stereo = _edge_fade(stereo, ms_in=0.8, ms_out=8.0)
    lm = measure_landmarks(stereo, sr=RATE)
    loud = measure_loudness(stereo, sr=RATE, loop=loop)
    sync_at = 0.0 if meets == 'start' else (lm['peak'] if meets == 'move-peak' else (lm['duration'] if meets == 'arrival' else lm['onset']))
    meta = {
        'id': recipe,
        'recipe': recipe,
        'pack': pack,
        'duration': lm['duration'],
        'channels': 2,
        'sync': {'at': round(sync_at, 4), 'meets': meets},
        'timing': lm,
        'level': {
            'brief_lufs': loud['brief_lufs'],
            'integrated_lufs': loud['integrated_lufs'],
            'true_peak_dbtp': round(true_peak_dbtp(stereo, loop=loop), 2),
        },
        'tuning': key if recipe in ('notify', 'success', 'error', 'impact', 'sub_drop', 'sting', 'riser') else None,
    }
    return stereo, meta


def write_default_kit(out_folder):
    """Preserve exact filenames, lengths (48 kHz stereo 16-bit) and 0.89 peak of the 9 built-in sounds."""
    os.makedirs(out_folder, exist_ok=True)
    rng = np.random.default_rng(7)

    def write_legacy_peak(name, stereo, secs):
        target_n = int(secs * RATE)
        arr = np.asarray(stereo, dtype=np.float64)
        if len(arr) > target_n:
            arr = arr[:target_n]
        elif len(arr) < target_n:
            arr = np.vstack([arr, np.zeros((target_n - len(arr), 2))])
        peak = float(np.max(np.abs(arr))) + 1e-9
        scaled = arr * (0.89 / peak)
        write_wav(os.path.join(out_folder, name + '.wav'), scaled, sr=RATE, bits=16)

    for tag, d, rec in [('short', 0.4, 'swish'), ('medium', 0.7, 'whoosh_big'), ('long', 1.1, 'whoosh_big')]:
        s, _ = synthesize_recipe(rec, dur=d, pack='warm', seed=10 + int(d * 10))
        write_legacy_peak(f'synth whoosh {tag}', s, d)
    for name, rec, d, s_id in [
        ('synth pop', 'pop_in', 0.16, 20),
        ('synth tick', 'click', 0.05, 21),
        ('synth thud', 'impact', 0.8, 22),
        ('synth shutter', 'tap', 0.09, 23),
        ('synth riser', 'riser', 2.4, 24),
        ('synth air bed', 'air_bed', 4.0, 25),
    ]:
        _ = rng
        wav, _ = synthesize_recipe(rec, dur=d, pack='warm', seed=s_id)
        write_legacy_peak(name, wav, d)


def main():
    ap = argparse.ArgumentParser(
        prog='synth_sfx.py',
        description='Generate starter 9-sound kit (positional <folder>) or layered multi-pack SFX / variants with metadata.',
    )
    ap.add_argument('folder', nargs='?', help='Output folder for default 9-file starter kit (when --recipe is omitted)')
    ap.add_argument('--recipe', help=f'Recipe to synthesize: {", ".join(RECIPES)}')
    ap.add_argument('--pack', default='warm', choices=list(PACKS.keys()), help='Cohesive sonic palette')
    ap.add_argument('--dur', type=float, default=None, help='Duration in seconds')
    ap.add_argument('--ease', default='ease-in-out', choices=['ease-out', 'ease-in-out', 'ease-in'], help='Ease curve for whoosh/swish sync peak')
    ap.add_argument('--key', default='C:maj', help='Musical key for tonal SFX (e.g. C:maj, A:min)')
    ap.add_argument('--variants', type=int, default=1, help='Generate N micro-varied anti-machine-gun takes')
    ap.add_argument('--out', help='Output WAV path or directory (with --variants > 1)')
    ap.add_argument('--meta', help='Write Wyzowl-compatible sounds.json metadata to path')
    ap.add_argument('--seed', type=int, default=1, help='Deterministic RNG seed')
    ap.add_argument('--list', action='store_true', help='List available recipes and packs')
    args = ap.parse_args()

    if args.list:
        print('Packs:', ', '.join(PACKS.keys()))
        print('Recipes:', ', '.join(RECIPES))
        return

    if args.recipe:
        out = args.out or args.folder
        if not out:
            ap.error('--out or <folder> is required with --recipe')
        metas = []
        n_var = max(1, args.variants)
        for idx in range(n_var):
            rng = np.random.default_rng(args.seed + idx * 131)
            jitter = float(rng.uniform(-0.45, 0.45)) if n_var > 1 else 0.0
            gain_j = float(rng.uniform(-0.8, 0.8)) if n_var > 1 else 0.0
            wav, meta = synthesize_recipe(
                args.recipe, dur=args.dur, pack=args.pack, ease=args.ease,
                key=args.key, seed=args.seed + idx * 37, pitch_jitter=jitter,
            )
            wav = limit_true_peak(wav * db_to_amp(gain_j), sr=RATE, ceiling_db=-1.0)
            if n_var == 1 and out.lower().endswith('.wav'):
                dest = out
            else:
                base_dir = os.path.dirname(out) if out.lower().endswith('.wav') else out
                stem = os.path.splitext(os.path.basename(out))[0] if out.lower().endswith('.wav') else args.recipe
                dest = os.path.join(base_dir or '.', f'{stem}_{idx+1:02d}.wav')
            write_wav(dest, wav, sr=RATE, bits=24)
            meta['id'] = os.path.splitext(os.path.basename(dest))[0]
            meta['file'] = os.path.basename(dest)
            metas.append(meta)
            print(f"{dest}  {meta['duration']:.3f}s  sync={meta['sync']['at']:.3f}s ({meta['sync']['meets']})  brief={meta['level']['brief_lufs']:.1f} LUFS")
        if args.meta:
            os.makedirs(os.path.dirname(os.path.abspath(args.meta)), exist_ok=True)
            with open(args.meta, 'w', encoding='utf-8') as f:
                json.dump({'pack': args.pack, 'key': args.key, 'sounds': metas}, f, indent=2)
            print(f'meta -> {args.meta}')
        return

    if not args.folder:
        ap.print_help()
        return

    write_default_kit(args.folder)
    print(f'Wrote 9 starter 48 kHz WAVs to {args.folder}')


if __name__ == '__main__':
    main()
