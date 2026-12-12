"""Shared clean-room audio DSP utilities for motlab skill scripts.

Implements ITU-R BS.1770-4 K-weighting and gated LUFS / EBU Tech 3342 LRA
metering, 4x FFT true-peak measurement and a zero-latency look-ahead limiter
(Hamalainen 2002 / van Herk running min), plus spectral/EQ/room shaping for
sfx, mix and QC scripts. Uses only stdlib, numpy, scipy and ffmpeg.
"""
import argparse
import os
import subprocess
import sys
import wave

import numpy as np
from scipy.signal import butter, sosfilt

RATE = 48000
OCTAVE_CENTERS = (31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)


def db_to_amp(db):
    return float(10.0 ** (db / 20.0))


def amp_to_db(amp, floor=-120.0):
    a = float(np.max(np.abs(amp))) if np.ndim(amp) else float(abs(amp))
    return floor if a <= 10.0 ** (floor / 20.0) else float(20.0 * np.log10(a))


def to_stereo(x):
    """Ensure shape (N, 2) float64."""
    arr = np.asarray(x, dtype=np.float64)
    if arr.ndim == 1:
        return np.repeat(arr[:, None], 2, axis=1)
    if arr.shape[1] == 1:
        return np.repeat(arr, 2, axis=1)
    return arr[:, :2]


def _ensure_2d(x):
    """Ensure shape (N, C) float64 keeping 1-channel mono intact when given 1D or (N, 1)."""
    arr = np.asarray(x, dtype=np.float64)
    return arr[:, None] if arr.ndim == 1 else arr[:, :2]


def _probe_channels(path):
    p = subprocess.run(
        ['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', path],
        capture_output=True, text=True,
    )
    if p.returncode == 0 and p.stdout.strip().isdigit():
        return max(1, min(2, int(p.stdout.strip())))
    return 2


def read_audio(path, sr=RATE, stereo=False):
    """Read any audio or video soundtrack to float64 (`(N, 1|2)` or forced `(N, 2)` when stereo=True)."""
    if not os.path.exists(path):
        raise FileNotFoundError(path)
    if path.lower().endswith('.wav'):
        try:
            with wave.open(path, 'rb') as w:
                ch, sw, fr, nf = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
                comptype = w.getcomptype()
                if comptype == 'NONE' and fr == sr and sw in (2, 3):
                    raw = w.readframes(nf)
                    if sw == 2:
                        arr = np.frombuffer(raw, dtype='<i2').astype(np.float64) / 32768.0
                    else:
                        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
                        pad = np.zeros((len(b), 4), dtype=np.uint8)
                        pad[:, :3] = b
                        pad[:, 3] = np.where((b[:, 2] & 0x80) != 0, 0xFF, 0x00)
                        arr = pad.view('<i4').ravel().astype(np.float64) / 8388608.0
                    arr = arr.reshape(-1, ch)
                    return to_stereo(arr) if stereo else _ensure_2d(arr)
        except Exception:
            pass
    ch = 1 if (not stereo and _probe_channels(path) == 1) else 2
    cmd = ['ffmpeg', '-v', 'error', '-i', path, '-vn', '-f', 'f32le', '-ac', str(ch), '-ar', str(sr), '-']
    p = subprocess.run(cmd, capture_output=True)
    if p.returncode != 0:
        err = p.stderr.decode('utf-8', 'replace').strip()
        raise RuntimeError(f'ffmpeg decode failed for {path}: {err}')
    if not p.stdout:
        return np.zeros((0, 2 if stereo else ch), dtype=np.float64)
    arr = np.frombuffer(p.stdout, dtype='<f4').reshape(-1, ch).astype(np.float64)
    return to_stereo(arr) if stereo else arr


def write_wav(path, x, sr=RATE, bits=24):
    """Write stereo (or mono upmixed) PCM WAV (`bits` 16 or 24) without spawning ffmpeg."""
    arr = to_stereo(x)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    clipped = np.clip(arr, -1.0, 1.0)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setframerate(int(sr))
        if bits == 16:
            w.setsampwidth(2)
            pcm = np.clip(np.round(clipped * 32767.0), -32768, 32767).astype('<i2')
            w.writeframes(pcm.tobytes())
        else:
            w.setsampwidth(3)
            pcm = np.ascontiguousarray(np.clip(np.round(clipped * 8388607.0), -8388608, 8388607).astype('<i4'))
            bytes3 = pcm.view(np.uint8).reshape(-1, 4)[:, :3]
            w.writeframes(np.ascontiguousarray(bytes3).tobytes())


def butter_filter(x, sr, kind, freq, order=2):
    """Apply Butterworth SOS filter (`lowpass`, `highpass`, or `bandpass` [lo, hi])."""
    nyq = 0.5 * sr
    if kind == 'bandpass':
        lo, hi = max(10.0, freq[0]) / nyq, min(nyq * 0.96, freq[1]) / nyq
        if hi <= lo:
            return np.asarray(x, dtype=np.float64)
        wn = [lo, hi]
    else:
        wn = float(np.clip(freq / nyq, 1e-4, 0.96))
    sos = butter(order, wn, btype=kind, output='sos')
    return sosfilt(sos, np.asarray(x, dtype=np.float64), axis=0)


def biquad_peaking(x, sr, fc, q=1.0, gain_db=0.0):
    """Apply RBJ Audio EQ Cookbook peaking filter along axis 0."""
    if abs(gain_db) < 1e-3 or fc >= 0.48 * sr:
        return np.asarray(x, dtype=np.float64)
    A = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * np.pi * (fc / float(sr))
    alpha = np.sin(w0) / (2.0 * max(1e-3, q))
    b0 = 1.0 + alpha * A
    b1 = -2.0 * np.cos(w0)
    b2 = 1.0 - alpha * A
    a0 = 1.0 + alpha / A
    a1 = -2.0 * np.cos(w0)
    a2 = 1.0 - alpha / A
    sos = np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]], dtype=np.float64)
    return sosfilt(sos, np.asarray(x, dtype=np.float64), axis=0)


def k_weight_sos(sr=RATE):
    """ITU-R BS.1770-4 stage-1 high-shelf + stage-2 high-pass (DeMan bilinear coeff formulation)."""
    # Exact nominal ITU-R BS.1770-4 analog filter frequencies & Q values (Brecht DeMan / pyloudnorm)
    G, fc_hs, Q_hs = 3.999843853973347, 1681.974450955533, 0.7071752369554196
    K = np.tan(np.pi * fc_hs / float(sr))
    Vh = 10.0 ** (G / 20.0)
    Vb = Vh ** 0.499666774155
    a0_ = 1.0 + K / Q_hs + K * K
    s1 = [
        (Vh + Vb * K / Q_hs + K * K) / a0_,
        2.0 * (K * K - Vh) / a0_,
        (Vh - Vb * K / Q_hs + K * K) / a0_,
        1.0,
        2.0 * (K * K - 1.0) / a0_,
        (1.0 - K / Q_hs + K * K) / a0_,
    ]
    fc_hp, Q_hp = 38.13547087602444, 0.5003270373238773
    K2 = np.tan(np.pi * fc_hp / float(sr))
    d2 = 1.0 + K2 / Q_hp + K2 * K2
    s2 = [
        1.0, -2.0, 1.0,
        1.0, 2.0 * (K2 * K2 - 1.0) / d2, (1.0 - K2 / Q_hp + K2 * K2) / d2,
    ]
    return np.array([s1, s2], dtype=np.float64)


def k_weight(x, sr=RATE):
    """Apply BS.1770-4 K-weighting along axis 0 preserving channel count (1 or 2)."""
    arr = _ensure_2d(x)
    return sosfilt(k_weight_sos(sr), arr, axis=0)


def _block_powers(kw_sq, block_samples, hop_samples):
    n = len(kw_sq)
    if n < block_samples:
        padded = np.zeros((block_samples, kw_sq.shape[1]), dtype=np.float64)
        padded[:n] = kw_sq
        kw_sq = padded
        n = block_samples
    cs = np.vstack([np.zeros((1, kw_sq.shape[1])), np.cumsum(kw_sq, axis=0)])
    starts = np.arange(0, n - block_samples + 1, max(1, hop_samples))
    means = (cs[starts + block_samples] - cs[starts]) / float(block_samples)
    # Channel weights under BS.1770-4 are G_L = G_R = 1.0 (or G_mono = 1.0)
    return np.sum(means, axis=1)


def measure_loudness(x, sr=RATE, loop=False):
    """Compute ITU-R BS.1770-4 integrated LUFS, max momentary, brief (200ms) LUFS, LRA (LU)."""
    arr = _ensure_2d(x)
    if not len(arr):
        return {
            'integrated_lufs': -120.0, 'max_momentary_lufs': -120.0,
            'brief_lufs': -120.0, 'loudness_range_lu': 0.0,
        }
    kw_in = np.vstack([arr, arr]) if loop else arr
    kw = k_weight(kw_in, sr)
    if loop:
        kw = kw[len(arr):]
    kw_sq = kw * kw

    def pow_to_lufs(p):
        p = np.asarray(p, dtype=np.float64)
        with np.errstate(divide='ignore', invalid='ignore'):
            out = np.where(p > 1e-12, -0.691 + 10.0 * np.log10(np.maximum(p, 1e-12)), -120.0)
        return out

    # Integrated LUFS: 400 ms block, 100 ms step, -70 LUFS absolute & -10 LU relative gate
    b400 = max(1, int(round(0.400 * sr)))
    h100 = max(1, int(round(0.100 * sr)))
    p400 = _block_powers(kw_sq, b400, h100)
    l400 = pow_to_lufs(p400)
    abs_mask = l400 >= -70.0
    if not np.any(abs_mask):
        int_lufs = -120.0
    else:
        ungated = -0.691 + 10.0 * np.log10(max(1e-12, float(np.mean(p400[abs_mask]))))
        rel_mask = l400 >= (ungated - 10.0)
        mask = abs_mask & rel_mask
        int_lufs = -0.691 + 10.0 * np.log10(max(1e-12, float(np.mean(p400[mask])))) if np.any(mask) else -120.0

    # Max momentary (400 ms at 10 ms hop) & brief (200 ms at 5 ms hop for one-shot SFX)
    p_mom = _block_powers(kw_sq, b400, max(1, int(round(0.010 * sr))))
    max_mom = float(np.max(pow_to_lufs(p_mom)))
    b200 = max(1, int(round(0.200 * sr)))
    p_brief = _block_powers(kw_sq, b200, max(1, int(round(0.005 * sr))))
    brief = float(np.max(pow_to_lufs(p_brief)))

    # EBU Tech 3342 Loudness Range (3 s short-term, 100 ms hop; avoid trailing padding bias on tracks >= 3s)
    b3s = max(1, int(round(3.0 * sr)))
    p3s = _block_powers(kw_sq, b3s, h100)
    l3s = pow_to_lufs(p3s)
    st_abs = l3s[l3s >= -70.0]
    if len(st_abs) < 2:
        lra = 0.0
    else:
        st_pwr = float(np.mean(10.0 ** (st_abs / 10.0)))
        st_int = 10.0 * np.log10(max(1e-12, st_pwr))
        st_rel = st_abs[st_abs >= st_int - 20.0]
        lra = float(np.percentile(st_rel, 95) - np.percentile(st_rel, 10)) if len(st_rel) >= 2 else 0.0

    return {
        'integrated_lufs': round(float(int_lufs), 2),
        'max_momentary_lufs': round(float(max_mom), 2),
        'brief_lufs': round(float(brief), 2),
        'loudness_range_lu': round(float(lra), 2),
    }


def _fft_interpolate(seg, factor):
    m = len(seg)
    spec = np.fft.rfft(seg, axis=0)
    if factor > 1 and m % 2 == 0:
        spec[m // 2] *= 0.5
    return np.fft.irfft(spec, n=m * factor, axis=0) * float(factor)


def true_peak_envelope(x, oversample=4, block=61440, margin=2048, loop=False):
    """Per-sample band-limited 4x oversampled true peak within +/-1 sample across channels."""
    arr = _ensure_2d(x)
    n, ch = arr.shape
    if n == 0:
        return np.zeros(0, dtype=np.float64)
    out = np.empty(n, dtype=np.float64)
    for s in range(0, n, block):
        if loop and n > margin:
            idx = (np.arange(s - margin, s + block + margin) % n)
            seg = arr[idx]
        else:
            a, b = max(0, s - margin), min(n, s + block + margin)
            seg = np.zeros((block + 2 * margin, ch), dtype=np.float64)
            seg[a - (s - margin):b - (s - margin)] = arr[a:b]
        up = np.abs(_fft_interpolate(seg, oversample)).max(axis=1)
        pad = np.pad(up, oversample - 1, mode='edge')
        around = pad[0::oversample][:len(seg)].copy()
        for j in range(1, 2 * oversample - 1):
            np.maximum(around, pad[j::oversample][:len(seg)], out=around)
        keep = min(block, n - s)
        out[s:s + keep] = around[margin:margin + keep]
    return out


def true_peak_dbtp(x, oversample=4, loop=False):
    tp = true_peak_envelope(x, oversample=oversample, loop=loop)
    return amp_to_db(float(np.max(tp)) if len(tp) else 0.0)


def _van_herk_min(a, width):
    """Sliding window min over `width` samples (O(N), van Herk 1992)."""
    width = max(1, int(width))
    if width == 1:
        return a.copy()
    n = len(a)
    pad = (-n) % width
    ap = np.concatenate([a, np.full(pad, np.inf)]) if pad else a
    m = len(ap)
    blocks = ap.reshape(m // width, width)
    prefix = np.minimum.accumulate(blocks, axis=1).ravel()
    suffix = np.minimum.accumulate(blocks[:, ::-1], axis=1)[:, ::-1].ravel()
    out = np.empty(n, dtype=a.dtype)
    valid = n - width + 1
    if valid > 0:
        out[:valid] = np.minimum(suffix[:valid], prefix[width - 1:width - 1 + valid])
    if n > width - 1:
        tail_start = max(0, valid)
        for i in range(tail_start, n):
            out[i] = float(np.min(ap[i:n]))
    return out


def limit_true_peak(x, sr=RATE, ceiling_db=-1.0, lookahead_ms=3.0, release_ms=60.0):
    """Zero-latency Hamalainen (2002) 4x FFT true-peak look-ahead limiter."""
    arr = to_stereo(x)
    n = len(arr)
    if n == 0:
        return arr
    ceiling = db_to_amp(ceiling_db)
    tp = true_peak_envelope(arr, oversample=4)
    if float(np.max(tp)) <= ceiling:
        return arr
    need_log = np.minimum(0.0, np.log(np.maximum(ceiling, 1e-12) / np.maximum(tp, 1e-12)))
    la = max(4, int(round(lookahead_ms * 1e-3 * sr)))
    # Hold wide enough for lowest audible crest (half period of 27.5 Hz = 18.2 ms)
    hold = max(la, int(round(0.0185 * sr)))
    la_ext = np.pad(need_log, (0, la), mode='constant', constant_values=0.0)
    held = np.empty(n, dtype=np.float64)
    # min(need[i - (hold-la) .. i + la]): shift centered running min
    back = max(0, hold - la)
    span_in = np.pad(la_ext, (back, 0), mode='constant', constant_values=0.0)
    vmin = _van_herk_min(span_in, hold + 1)
    held[:] = vmin[:n]

    # Exponential release in log-gain domain -> linear O(N) vectorized via slope max
    r_coeff = 1.0 / max(1e-4, release_ms * 1e-3 * sr)
    # Exact decay: rel[k] = min(held[k], rel[k-1] + r_coeff_dB) converted via max(-att)
    att = -held
    idx = np.arange(n, dtype=np.float64)
    ramp_max = np.maximum.accumulate(att + idx * r_coeff) - idx * r_coeff
    rel_log = -ramp_max

    # Raised cosine smoothing over `la` samples guarantees smoothed gain <= held <= need
    k_win = np.hanning(la + 2)[1:-1]
    k_win /= np.sum(k_win)
    padded_rel = np.pad(rel_log, (la - 1, 0), mode='constant', constant_values=0.0)
    smoothed = np.convolve(padded_rel, k_win, mode='valid')[:n]
    gain = np.exp(np.minimum(smoothed, need_log))
    limited = arr * gain[:, None]
    # Final hard guard against single-sample filter-end edge under half-rate steps
    tp2 = float(np.max(true_peak_envelope(limited, oversample=4)))
    if tp2 > ceiling * 1.001:
        limited = limited * (ceiling / tp2)
    return limited


def normalize_lufs(x, sr=RATE, target_lufs=-14.0, ceiling_db=-1.0, brief=False):
    """Scale `x` to target integrated (or brief 200ms) LUFS and limit true peaks."""
    arr = to_stereo(x)
    m = measure_loudness(arr, sr=sr)
    cur = m['brief_lufs'] if brief else m['integrated_lufs']
    if cur <= -90.0:
        return arr
    scaled = arr * db_to_amp(target_lufs - cur)
    return limit_true_peak(scaled, sr=sr, ceiling_db=ceiling_db)


def saturate_tanh(x, drive_db=4.0):
    """Gentle odd-harmonic waveshaper (normalized small-signal slope)."""
    if drive_db <= 0.0:
        return np.asarray(x, dtype=np.float64)
    g = db_to_amp(drive_db)
    return np.tanh(np.asarray(x, dtype=np.float64) * g) / np.tanh(g)


def room_reverb(x, sr=RATE, predelay_ms=15.0, decay_s=0.45, lp_hz=4500.0, hp_hz=180.0, mix=0.14):
    """Light, dark stereo room tail (sub kept dry/mono, zero metallic flutter)."""
    arr = to_stereo(x)
    if mix <= 0.0 or not len(arr):
        return arr
    src = butter_filter(arr, sr, 'highpass', hp_hz, order=2)
    src = butter_filter(src, sr, 'lowpass', lp_hz, order=2)
    pre = max(0, int(round(predelay_ms * 1e-3 * sr)))
    if pre:
        src = np.vstack([np.zeros((pre, 2)), src[:-pre]])
    # Decorrelated prime-ratio feedback combs + early tap delays
    taps_ms = [17.3, 29.7, 43.1, 61.9]
    rt_samples = max(1, int(decay_s * sr))
    wet = np.zeros_like(arr)
    for k, ms in enumerate(taps_ms):
        d = max(1, int(round(ms * 1e-3 * sr)))
        if d >= len(arr):
            continue
        g = 0.001 ** (d / float(rt_samples))
        g = min(0.86, max(0.15, g * (0.85 - 0.08 * k)))
        ch_in = src[:, 0] if k % 2 == 0 else src[:, 1]
        # Vectorized multi-echo decay up to 96 dB drop
        echo = np.zeros(len(arr), dtype=np.float64)
        cur = ch_in.copy()
        step_gain = g
        for hop in range(1, 14):
            shift = hop * d
            if shift >= len(arr) or step_gain < 1e-4:
                break
            echo[shift:] += cur[:-shift] * step_gain
            step_gain *= g
        wet[:, k % 2] += echo * 0.55
        wet[:, 1 - (k % 2)] += echo * 0.25
    wet = butter_filter(wet, sr, 'lowpass', lp_hz, order=2)
    return arr + wet * mix


def envelope_rms_10ms(x, sr=RATE):
    arr = to_stereo(x)
    mono = np.max(np.abs(arr), axis=1)
    hop = max(1, int(0.010 * sr))
    n_win = max(1, len(mono) // hop)
    sq = mono[:n_win * hop].reshape(n_win, hop) ** 2
    rms = np.sqrt(np.mean(sq, axis=1) + 1e-12)
    return np.interp(np.arange(len(mono)), np.arange(n_win) * hop + hop // 2, rms)


def voice_carve_duck(bed, voice, sr=RATE, broadband_db=-4.0, dip_db=-3.5, attack_ms=40.0, release_ms=450.0):
    """Smoothly duck and dynamically carve 2.4 kHz presence when speech is active."""
    arr = to_stereo(bed)
    v = to_stereo(voice)
    m = min(len(arr), len(v))
    if m == 0:
        return arr
    env = envelope_rms_10ms(v[:m], sr=sr)
    nz = env[env > 1e-4]
    thresh = (float(np.percentile(nz, 25)) * 0.35) if len(nz) else 1.0
    active = (env > thresh).astype(np.float64)
    # Smooth envelope with asymmetric hold/release via forward/backward decay passes
    a_step = 1.0 / max(1, int(attack_ms * 1e-3 * sr))
    r_step = 1.0 / max(1, int(release_ms * 1e-3 * sr))
    # Bidirectional smoothed speech activity gate
    win = max(1, int(0.08 * sr))
    kernel = np.hanning(win + 2)[1:-1]
    kernel /= np.sum(kernel)
    smooth = np.convolve(active, kernel, mode='same')
    # Expand hold forward for natural word spacing
    hold = np.minimum(1.0, smooth * 1.4)
    rel_idx = np.arange(m, dtype=np.float64)
    held_env = np.maximum.accumulate(hold + rel_idx * r_step) - rel_idx * r_step
    gate = np.clip(held_env, 0.0, 1.0)
    # Apply gentle static carve + crossfade controlled by active speech gate
    out = arr.copy()
    sub_gain = db_to_amp(broadband_db)
    carved = biquad_peaking(arr[:m], sr, fc=2400.0, q=0.85, gain_db=dip_db) * sub_gain
    out[:m] = arr[:m] * (1.0 - gate[:, None]) + carved * gate[:, None]
    _ = a_step
    return out


def measure_landmarks(x, sr=RATE):
    """Compute Wyzowl-style energy envelope timing marks (seconds) from a WAV array."""
    arr = to_stereo(x)
    n = len(arr)
    if n == 0:
        return {'duration': 0.0, 'audible_start': 0.0, 'onset': 0.0, 'peak': 0.0, 'body_end': 0.0, 'audible_end': 0.0}
    hop = max(1, int(0.001 * sr))
    nf = max(1, n // hop)
    frames = arr[:nf * hop].reshape(nf, hop, 2)
    env = np.sqrt(np.mean(frames ** 2, axis=(1, 2)) + 1e-16)
    peak_i = int(np.argmax(env))
    pk = float(env[peak_i])
    if pk <= 1e-9:
        d = n / float(sr)
        return {'duration': round(d, 4), 'audible_start': 0.0, 'onset': 0.0, 'peak': 0.0, 'body_end': d, 'audible_end': d}
    aud = np.flatnonzero(env >= pk * 0.01)    # -40 dB
    ons = np.flatnonzero(env >= pk * 0.1)     # -20 dB
    return {
        'duration': round(n / float(sr), 4),
        'audible_start': round((int(aud[0]) * hop) / float(sr), 4) if len(aud) else 0.0,
        'onset': round((int(ons[0]) * hop) / float(sr), 4) if len(ons) else 0.0,
        'peak': round((peak_i * hop) / float(sr), 4),
        'body_end': round((int(ons[-1] + 1) * hop) / float(sr), 4) if len(ons) else round(n / float(sr), 4),
        'audible_end': round((int(aud[-1] + 1) * hop) / float(sr), 4) if len(aud) else round(n / float(sr), 4),
    }


def octave_bands_db(x, sr=RATE):
    """Energy share per IEC 61260-1 nominal octave band (31.5 Hz..16 kHz) relative to total."""
    arr = to_stereo(x)
    mono = 0.5 * (arr[:, 0] + arr[:, 1])
    if not len(mono) or np.max(np.abs(mono)) < 1e-12:
        return {c: -120.0 for c in OCTAVE_CENTERS}
    spec = np.abs(np.fft.rfft(mono)) ** 2
    freqs = np.fft.rfftfreq(len(mono), d=1.0 / float(sr))
    total = float(np.sum(spec[freqs >= 20.0])) + 1e-18
    out = {}
    sqrt2 = np.sqrt(2.0)
    for c in OCTAVE_CENTERS:
        if c >= 0.48 * sr:
            out[c] = None
            continue
        mask = (freqs >= c / sqrt2) & (freqs < c * sqrt2)
        e = float(np.sum(spec[mask]))
        out[c] = round(10.0 * np.log10(max(1e-12, e / total)), 1)
    return out


def _cli():
    ap = argparse.ArgumentParser(
        prog='audio_dsp.py',
        description='Inspect ITU-R BS.1770 LUFS, true peak, LRA and octave balance of an audio file.',
    )
    ap.add_argument('file', help='Audio or video file to measure')
    ap.add_argument('--loop', action='store_true', help='Measure across loop join')
    args = ap.parse_args()
    arr = read_audio(args.file, sr=RATE)
    m = measure_loudness(arr, sr=RATE, loop=args.loop)
    m['true_peak_dbtp'] = round(true_peak_dbtp(arr, loop=args.loop), 2)
    m['landmarks'] = measure_landmarks(arr, sr=RATE)
    for k, v in m.items():
        print(f'{k}: {v}')


if __name__ == '__main__':
    _cli()
