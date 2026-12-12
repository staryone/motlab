"""Zero-dependency 4-voice procedural underscore & bar-locked music loop generator.

Composes cohesive instrumental music timed cleanly to whole bars and animation
durations across five presets (`minimal-pulse`, `warm-lofi`, `chiptune-arcade`,
`corporate-pluck`, `cinematic-sub`), following clean voice-leading (minimal pitch
step, common tones held, no minor-2nd/9th clashes against sustained chords,
high-passed pads clearing bass). Optionally writes a synchronized `beats.json`.
Uses only stdlib, numpy and scipy.
"""
import argparse
import json
import os
import sys

import numpy as np

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from audio_dsp import (
    RATE,
    butter_filter,
    db_to_amp,
    measure_loudness,
    normalize_lufs,
    room_reverb,
    saturate_tanh,
    true_peak_dbtp,
    write_wav,
)

NOTE_MAP = {'C': 0, 'C#': 1, 'DB': 1, 'D': 2, 'D#': 3, 'EB': 3, 'E': 4, 'F': 5,
            'F#': 6, 'GB': 6, 'G': 7, 'G#': 8, 'AB': 8, 'A': 9, 'A#': 10, 'BB': 10, 'B': 11}

SCALES = {
    'maj': [0, 2, 4, 5, 7, 9, 11],
    'min': [0, 2, 3, 5, 7, 8, 10],
    'pent_maj': [0, 2, 4, 7, 9],
    'pent_min': [0, 3, 5, 7, 10],
}

# Diatonic 4-bar progressions in scale degrees (0-indexed) -> chord intervals (in semitones from root)
PROGRESSIONS = {
    'maj': [(0, [0, 4, 7, 11]), (4, [0, 4, 7, 10]), (5, [0, 3, 7, 10]), (3, [0, 4, 7, 9])],     # I - V7 - vi - IV
    'min': [(0, [0, 3, 7, 10]), (5, [0, 4, 7, 11]), (2, [0, 4, 7, 11]), (6, [0, 4, 7, 10])],     # i - VI - III - VII
}

PRESETS = {
    'minimal-pulse':   {'default_bpm': 112.0, 'lp': 6500.0, 'drive': 2.0, 'wave': 'sine',     'swing': 0.0,  'room': 0.14},
    'warm-lofi':       {'default_bpm': 86.0,  'lp': 3600.0, 'drive': 3.5, 'wave': 'triangle', 'swing': 0.05, 'room': 0.20},
    'chiptune-arcade': {'default_bpm': 132.0, 'lp': 9500.0, 'drive': 1.5, 'wave': 'square',   'swing': 0.0,  'room': 0.04},
    'corporate-pluck': {'default_bpm': 118.0, 'lp': 8200.0, 'drive': 1.8, 'wave': 'triangle', 'swing': 0.0,  'room': 0.16},
    'cinematic-sub':   {'default_bpm': 92.0,  'lp': 4400.0, 'drive': 3.0, 'wave': 'saw',      'swing': 0.0,  'room': 0.22},
}


def midi_to_hz(m):
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def _parse_key(key_str):
    s = (key_str or 'C:maj').strip()
    parts = s.split(':')
    root_pc = NOTE_MAP.get(parts[0].upper(), 0)
    mode = 'min' if (len(parts) > 1 and parts[1].lower().startswith('min')) else 'maj'
    return root_pc, mode


def _blep_osc(freq, n, sr=RATE, wave='sine', duty=0.5):
    phase_inc = float(freq) / float(sr)
    ph = np.mod(np.arange(n, dtype=np.float64) * phase_inc, 1.0)
    if wave == 'sine':
        return np.sin(2.0 * np.pi * ph)
    if wave == 'triangle':
        return 2.0 * np.abs(2.0 * np.mod(ph + 0.25, 1.0) - 1.0) - 1.0
    dt = max(1e-6, phase_inc)
    if wave == 'saw':
        y = 2.0 * ph - 1.0
        m1 = ph < dt
        u1 = ph[m1] / dt
        y[m1] -= (u1 + u1 - u1 * u1 - 1.0)
        m2 = ph > 1.0 - dt
        u2 = (ph[m2] - 1.0) / dt
        y[m2] -= (u2 * u2 + u2 + u2 + 1.0)
        return y
    raw = np.where(ph < duty, 1.0, -1.0)
    return raw


def _voice_lead_chord(prev_voicing, target_pcs, low_midi=52, high_midi=72):
    """Choose closest-motion chord voicing respecting low-interval clarity (no muddy clusters below C3)."""
    cands = []
    for pc in target_pcs:
        opts = [m for m in range(low_midi, high_midi + 1) if m % 12 == pc % 12]
        if not opts:
            opts = [low_midi + (pc % 12)]
        cands.append(opts)

    if not prev_voicing:
        # Spread first voicing openly: wide bottom, closer top
        chosen = []
        for idx, opts in enumerate(cands):
            tgt = low_midi + idx * 5
            chosen.append(min(opts, key=lambda x: abs(x - tgt)))
        return sorted(set(chosen))

    chosen = []
    for idx, opts in enumerate(cands):
        ref = prev_voicing[min(idx, len(prev_voicing) - 1)]
        best = min(opts, key=lambda m: abs(m - ref) + (4.0 if m in chosen else 0.0))
        chosen.append(best)
    return sorted(chosen)


def _drum_kick(n_len, warm=True):
    n = min(n_len, int(0.32 * RATE))
    t = np.arange(n) / float(RATE)
    f = 115.0 * np.exp(-t * 36.0) + 48.0
    sig = np.sin(2.0 * np.pi * np.cumsum(f) / float(RATE)) * np.exp(-t * (14.0 if warm else 18.0))
    if warm:
        sig = saturate_tanh(sig, 3.0)
    sig[:min(n, 96)] *= np.linspace(0.0, 1.0, min(n, 96))
    return butter_filter(sig, RATE, 'highpass', 28.0, 2)


def _drum_snare(rng, n_len, crisp=True):
    n = min(n_len, int(0.18 * RATE))
    t = np.arange(n) / float(RATE)
    body = np.sin(2.0 * np.pi * np.cumsum(210.0 * np.exp(-t * 30.0) + 150.0) / float(RATE)) * np.exp(-t * 28.0) * 0.55
    hi_cut = 7500.0 if crisp else 4200.0
    ns = butter_filter(rng.standard_normal(n), RATE, 'bandpass', [900.0, hi_cut], 2) * np.exp(-t * 24.0) * 0.65
    sig = saturate_tanh(body + ns, 1.4)
    sig[:min(n, 48)] *= np.linspace(0.0, 1.0, min(n, 48))
    return sig


def _drum_hat(rng, n_len, cutoff=6800.0):
    n = min(n_len, int(0.06 * RATE))
    t = np.arange(n) / float(RATE)
    ns = butter_filter(rng.standard_normal(n), RATE, 'bandpass', [cutoff, min(16000.0, cutoff * 1.9)], 2)
    sig = ns * np.exp(-t * 95.0)
    sig[:min(n, 32)] *= np.linspace(0.0, 1.0, min(n, 32))
    return sig


def _add_at(buf, mono, idx, gain=1.0, pan=0.0):
    n = len(buf)
    if idx < 0:
        mono = mono[-idx:]
        idx = 0
    fit = max(0, min(len(mono), n - idx))
    if fit <= 0:
        return
    ang = (pan + 1.0) * (np.pi * 0.25)
    gl, gr = gain * np.cos(ang), gain * np.sin(ang)
    buf[idx:idx + fit, 0] += mono[:fit] * gl
    buf[idx:idx + fit, 1] += mono[:fit] * gr


def _add_wrapped(buf, mono, idx, loop, gain=1.0, pan=0.0):
    n = len(buf)
    ang = (pan + 1.0) * (np.pi * 0.25)
    gl, gr = gain * np.cos(ang), gain * np.sin(ang)
    end = idx + len(mono)
    if end <= n:
        buf[idx:end, 0] += mono * gl
        buf[idx:end, 1] += mono * gr
    elif loop:
        first = n - idx
        buf[idx:n, 0] += mono[:first] * gl
        buf[idx:n, 1] += mono[:first] * gr
        rem = min(n, len(mono) - first)
        buf[:rem, 0] += mono[first:first + rem] * gl
        buf[:rem, 1] += mono[first:first + rem] * gr
    else:
        _add_at(buf, mono, idx, gain=gain, pan=pan)


def _filter(x, kind, hz, loop):
    """A filter that, on a loop, starts in the state it ends in, so the join stays smooth."""
    if not loop:
        return butter_filter(x, RATE, kind, hz, 2)
    return butter_filter(np.vstack([x, x]), RATE, kind, hz, 2)[len(x):]


def compose(preset='minimal-pulse', bpm=None, bars=8, meter=4, key='C:maj', intensity='balanced', loop=False, seed=42):
    """Compose 4-voice synchronized instrumental track + exact beats/bars/sections metadata."""
    cfg = PRESETS.get(preset, PRESETS['minimal-pulse'])
    tempo = float(bpm or cfg['default_bpm'])
    beat_s = 60.0 / tempo
    bar_s = beat_s * meter
    dur_s = bars * bar_s
    tail_s = 0.0 if loop else 0.85
    total_n = int(round((dur_s + tail_s) * RATE))
    bar_n = int(round(bar_s * RATE))
    step_s = beat_s / 2.0  # eighth-note musical grid

    rng = np.random.default_rng(seed)
    root_pc, mode = _parse_key(key)
    scale = SCALES[mode]
    pent = SCALES['pent_maj' if mode == 'maj' else 'pent_min']
    prog = PROGRESSIONS[mode]

    # Allocate 4 cleanly separated stems for controlled mix hygiene
    drums = np.zeros((total_n, 2), dtype=np.float64)
    bass = np.zeros((total_n, 2), dtype=np.float64)
    chords = np.zeros((total_n, 2), dtype=np.float64)
    lead = np.zeros((total_n, 2), dtype=np.float64)

    kick_w = _drum_kick(RATE, warm=(preset != 'chiptune-arcade'))
    snare_w = _drum_snare(rng, RATE, crisp=(preset != 'warm-lofi'))

    prev_v = None
    motifs = [
        [0, 2, 4, 2, 3, 2, 1, -1],
        [4, 2, 0, 2, 3, 4, 2, -1],
        [0, -1, 2, 4, 2, -1, 1, 0],
    ]
    motif = motifs[seed % len(motifs)]

    bars_list = []
    beats_list = []

    for b in range(bars):
        b_start_s = b * bar_s
        bars_list.append(round(b_start_s, 3))
        for k in range(meter):
            beats_list.append(round(b_start_s + k * beat_s, 3))

        deg, intervals = prog[b % len(prog)]
        chord_root_pc = (root_pc + scale[deg % len(scale)]) % 12
        chord_pcs = [(chord_root_pc + iv) % 12 for iv in intervals]
        voicing = _voice_lead_chord(prev_v, chord_pcs, low_midi=50, high_midi=71)
        prev_v = voicing

        # Form & restraint arc across bars: gentler opening bar 1 (unless loop), fuller mid, resolve on last bar
        is_intro = (not loop and b == 0 and bars >= 4 and intensity != 'drive')
        is_drop_bar = (bars >= 4 and b == bars // 2)
        energy = 0.72 if is_intro else (1.12 if is_drop_bar else 1.0)

        b_idx = int(round(b_start_s * RATE))
        n_bar_seg = min(total_n - b_idx, bar_n + int(0.15 * RATE))

        # 1. Pad / Chords voice (stereo spread across voices, HPF cleans sub-bass globally)
        t_ch = np.arange(n_bar_seg) / float(RATE)
        ch_env = np.minimum(1.0, t_ch / 0.08) * np.exp(-t_ch * (1.2 if preset in ('warm-lofi', 'cinematic-sub') else 2.0))
        if preset == 'minimal-pulse':
            # Subtle rhythmic pulse on offbeats instead of muddy drone
            ch_env *= 0.65 + 0.35 * np.sin(2.0 * np.pi * (t_ch / beat_s) * 2.0)
        w = 'sine' if preset == 'minimal-pulse' else ('saw' if preset == 'cinematic-sub' else 'triangle')
        voice_pans = [0.0, -0.58, 0.58, -0.38] if b % 2 == 0 else [0.0, 0.58, -0.58, 0.38]
        ch_scale = (0.36 * energy) / max(1, len(voicing))
        for v_i, m in enumerate(voicing):
            detune_hz = 0.45 * (-1.0 if (v_i % 2) else 1.0) if v_i > 0 else 0.0
            hz_v = midi_to_hz(m) + detune_hz
            v_wave = (_blep_osc(hz_v, n_bar_seg, wave=w) + 0.25 * _blep_osc(hz_v * 2.0, n_bar_seg, wave='sine')) * ch_env * ch_scale
            _add_wrapped(chords, v_wave, b_idx, loop, pan=voice_pans[v_i % len(voice_pans)])

        # 2. Sub/Bass voice (root octave C2..B2 = MIDI 36..47, mono dead-center)
        bass_midi = 36 + chord_root_pc
        if bass_midi > 46:
            bass_midi -= 12
        bass_steps = [0, 3, 4] if preset != 'cinematic-sub' else [0]
        for st_i in bass_steps:
            t_note_s = b_start_s + st_i * step_s
            n_dur = int((step_s * (2.6 if preset == 'cinematic-sub' else 1.6)) * RATE)
            tb = np.arange(n_dur) / float(RATE)
            hz = midi_to_hz(bass_midi)
            sig = np.sin(2 * np.pi * hz * tb) + 0.34 * np.sin(2 * np.pi * (hz * 2.0) * tb) * np.exp(-tb * 6.0)
            b_env = np.minimum(1.0, tb / 0.008) * np.exp(-tb * (2.4 if preset == 'cinematic-sub' else 5.2))
            b_wave = saturate_tanh(sig * b_env, cfg['drive']) * (0.34 * energy)
            _add_wrapped(bass, b_wave, int(round(t_note_s * RATE)), loop, pan=0.0)

        # 3. Drums & Percussive Groove
        if not (is_intro and preset in ('cinematic-sub', 'warm-lofi')):
            steps_in_bar = meter * 2
            for s_idx in range(steps_in_bar):
                sw = cfg['swing'] * step_s if (s_idx % 2 == 1) else 0.0
                pos_s = b_start_s + s_idx * step_s + sw
                pos_i = int(round(pos_s * RATE))
                # Kick spacing honors intensity: sparse beat-1 anchor in calm, beats 1+3 in balanced, syncopation in drive
                play_kick = (s_idx == 0) or (intensity != 'calm' and s_idx == 4 and preset != 'cinematic-sub') or (intensity == 'drive' and s_idx == 3 and preset == 'minimal-pulse')
                if play_kick:
                    _add_wrapped(drums, kick_w, pos_i, loop, gain=(0.33 if intensity == 'calm' else 0.55) * energy)
                # Backbeat snare/clap on beats 2 and 4 (unless intro calm)
                if s_idx in (2, 6) and not is_intro and preset != 'cinematic-sub':
                    _add_wrapped(drums, snare_w, pos_i, loop, gain=(0.18 if intensity == 'calm' else 0.36) * energy)
                # Alternating hat velocity with subtle L/R swing width
                if preset in ('minimal-pulse', 'warm-lofi', 'corporate-pluck', 'chiptune-arcade'):
                    hv = (0.14 if intensity == 'calm' else 0.21) if s_idx % 2 == 0 else (0.08 if intensity == 'calm' else 0.12)
                    if b == bars - 1 and s_idx == steps_in_bar - 1 and not loop:
                        hv *= 0.5  # clear out before button ending
                    _add_wrapped(drums, _drum_hat(rng, RATE), pos_i, loop, gain=hv * energy, pan=0.28 if s_idx % 2 == 0 else -0.22)

        # 4. Melodic Pluck / Lead (vertical hygiene: snap clash tones onto chord pcs; keep loop continuity across wrap)
        is_phrase_rest = (not loop and b % 4 == 3 and not is_drop_bar)
        if not (is_intro or is_phrase_rest):
            for s_idx in range(min(len(motif), meter * 2)):
                deg_m = motif[s_idx]
                if deg_m < 0 or (not loop and b == bars - 1 and s_idx >= 4):
                    continue
                pc_m = (root_pc + pent[deg_m % len(pent)]) % 12
                # Vertical hygiene: avoid minor-2nd clash against sustained chord notes (1 or 11 semitones mod 12)
                if any((pc_m - cpc) % 12 in (1, 11) for cpc in chord_pcs):
                    pc_m = chord_pcs[min(1, len(chord_pcs) - 1)]
                m_note = 72 + pc_m
                pos_s = b_start_s + s_idx * step_s + (cfg['swing'] * step_s if s_idx % 2 == 1 else 0.0)
                n_len = int(round(beat_s * 0.75 * RATE))
                tl = np.arange(n_len) / float(RATE)
                hz = midi_to_hz(m_note)
                if cfg['wave'] == 'sine':
                    tone = np.sin(2 * np.pi * hz * tl) + 0.30 * np.sin(2 * np.pi * hz * 2.0 * tl) * np.exp(-tl * 14.0)
                else:
                    tone = _blep_osc(hz, n_len, wave=cfg['wave'], duty=0.25)
                l_env = np.minimum(1.0, tl / 0.004) * np.exp(-tl * (7.5 if preset != 'cinematic-sub' else 4.2))
                vel = 0.30 * (1.1 if s_idx % 4 == 0 else 0.85) * energy
                _add_wrapped(lead, tone * l_env * vel, int(round(pos_s * RATE)), loop, pan=0.45 if s_idx % 2 == 0 else -0.45)

    # Final resolved tonic chord "button" after the last bar when not looping
    if not loop:
        btn_i = int(round(dur_s * RATE))
        n_btn = max(64, total_n - btn_i)
        tb = np.arange(n_btn) / float(RATE)
        btn_env = np.minimum(1.0, tb / 0.010) * np.exp(-tb * 2.6)
        btn = np.zeros(n_btn)
        root_hz = midi_to_hz(48 + root_pc)
        for mult, g in [(0.5, 0.5), (1.0, 0.45), (1.5, 0.25), (2.0, 0.2)]:
            btn += g * np.sin(2.0 * np.pi * (root_hz * mult) * tb)
        _add_at(chords, btn * btn_env * 0.45, btn_i)

    # Vertical frequency separation before master sum: clean sub <160 Hz off chords & lead!
    chords = _filter(chords, 'highpass', 180.0, loop)
    lead = _filter(lead, 'highpass', 240.0, loop)
    chords = room_reverb(chords, mix=min(0.32, cfg['room'] + 0.08), decay_s=0.60)
    lead = room_reverb(lead, mix=min(0.30, cfg['room'] * 0.9 + 0.04), decay_s=0.55)

    mix_n = int(round(dur_s * RATE)) if loop else total_n
    if loop:
        # Circularly wrap reverb/note tails past mix_n back onto the start of the loop so space decays seamlessly
        full_sum = drums + bass + chords + lead
        tail_extra = full_sum[mix_n:]
        full = full_sum[:mix_n].copy()
        w_len = min(len(tail_extra), mix_n)
        if w_len > 0:
            full[:w_len] += tail_extra[:w_len]
    else:
        full = (drums[:mix_n] + bass[:mix_n] + chords[:mix_n] + lead[:mix_n])
    full = _filter(full, 'lowpass', cfg['lp'], loop)
    full = _filter(full, 'highpass', 26.0, loop)

    if not loop:
        fo = min(mix_n // 5, int(0.25 * RATE))
        full[-fo:] *= np.linspace(1.0, 0.0, fo)[:, None]
        fi = min(mix_n // 10, int(0.015 * RATE))
        full[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]

    master = normalize_lufs(full, sr=RATE, target_lufs=-16.0, ceiling_db=-1.5)
    if not loop:
        # Ensure clean endpoint after true-peak limiter look-ahead window
        fi_e = min(len(master) // 16, int(0.012 * RATE))
        fo_e = min(len(master) // 8, int(0.024 * RATE))
        master[:fi_e] *= np.linspace(0.0, 1.0, fi_e)[:, None]
        master[-fo_e:] *= np.linspace(1.0, 0.0, fo_e)[:, None]

    # each bar's measured level, the loudest 0 dB (as beats.py writes it)
    power = [np.mean(master[int(round(b * bar_s * RATE)):int(round((b + 1) * bar_s * RATE))] ** 2) for b in range(bars)]
    bar_levels = [round(float(10 * np.log10(p + 1e-12) - 10 * np.log10(max(power) + 1e-12)), 1) for p in power]

    phrases = [
        {'phrase': i + 1, 'bar_start': b0 + 1, 'bar_end': min(bars, b0 + 4),
         'start': round(b0 * bar_s, 3), 'end': round(min(bars, b0 + 4) * bar_s, 3)}
        for i, b0 in enumerate(range(0, bars, 4))
    ]
    sections = []
    mean_level = lambda a, b: round(float(np.mean(bar_levels[a:b])), 1)
    if bars >= 4 and not loop:
        sections.append({'label': 'intro', 'bar_start': 1, 'bar_end': 1, 'start': 0.0, 'end': round(bar_s, 3), 'level_db': bar_levels[0]})
        mid = bars // 2
        sections.append({'label': 'groove', 'bar_start': 2, 'bar_end': mid, 'start': round(bar_s, 3), 'end': round(mid * bar_s, 3), 'level_db': mean_level(1, mid)})
        sections.append({'label': 'drop', 'bar_start': mid + 1, 'bar_end': bars, 'start': round(mid * bar_s, 3), 'end': round(dur_s, 3), 'level_db': mean_level(mid, bars)})
    else:
        sections.append({'label': 'groove', 'bar_start': 1, 'bar_end': bars, 'start': 0.0, 'end': round(dur_s, 3), 'level_db': mean_level(0, bars)})

    beats_meta = {
        'tempo': round(tempo, 2),
        'meter': meter,
        'downbeat': 1,
        'beats': beats_list,
        'bars': bars_list,
        'rise': round((bars // 2) * bar_s, 3) if bars >= 4 else 0.0,
        'levels': bar_levels,
        'phrases': phrases,
        'sections': sections,
        'key': key,
        'start': 0.0,
        'from': 0.0,
    }
    return master, beats_meta


def main():
    ap = argparse.ArgumentParser(
        prog='synth_music.py',
        description='Compose a zero-dependency 4-voice procedural music underscore / bar-locked loop.',
    )
    ap.add_argument('out', help='Output WAV file path')
    ap.add_argument('--preset', default='minimal-pulse', choices=list(PRESETS.keys()), help='Musical style preset')
    ap.add_argument('--bpm', type=float, default=None, help='Tempo in BPM (defaults to preset tempo)')
    ap.add_argument('--bars', type=int, default=8, help='Length in bars (default 8)')
    ap.add_argument('--meter', type=int, default=4, help='Beats per bar (default 4)')
    ap.add_argument('--key', default='C:maj', help='Musical key (e.g. C:maj, A:min, G:maj)')
    ap.add_argument('--intensity', default='balanced', choices=['calm', 'balanced', 'drive'])
    ap.add_argument('--loop', action='store_true', help='Write seamless loopable file with exact bar length')
    ap.add_argument('--beats-out', help='Write synchronized beats.json path alongside the WAV')
    ap.add_argument('--seed', type=int, default=42, help='Deterministic motif/drum seed')
    args = ap.parse_args()

    audio, meta = compose(
        preset=args.preset, bpm=args.bpm, bars=max(1, args.bars), meter=max(1, args.meter),
        key=args.key, intensity=args.intensity, loop=args.loop, seed=args.seed,
    )
    write_wav(args.out, audio, sr=RATE, bits=24)
    meta['file'] = os.path.basename(args.out)
    loud = measure_loudness(audio, sr=RATE, loop=args.loop)
    tp = true_peak_dbtp(audio, loop=args.loop)
    print(f"{args.out}  {len(audio)/RATE:.3f}s  {meta['tempo']} BPM  {args.bars} bars  {args.key}  "
          f"{loud['integrated_lufs']:.1f} LUFS  {tp:.1f} dBTP")
    if args.beats_out:
        os.makedirs(os.path.dirname(os.path.abspath(args.beats_out)), exist_ok=True)
        with open(args.beats_out, 'w', encoding='utf8') as f:
            json.dump(meta, f, indent=1)
        print(f'beats -> {args.beats_out}')


if __name__ == '__main__':
    main()
