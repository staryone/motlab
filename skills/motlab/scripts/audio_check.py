"""Pre-ship audio QC, restraint auditor, 10-band spectral readout, and portable HTML audition sheet.

Gives coding agents numeric "ears" for individual SFX, loops, SFX stems, and
full film renders using calibrated signal integrity thresholds (clip, DC, clicks,
head/tail cuts, mono fold-down loss, Haas echo, spectral loop seam), BS.1770 LUFS /
4x true-peak compliance, voice masking, over-spotting warnings, and an interactive
loudness-matched HTML audition page. Uses only stdlib, numpy, scipy and ffmpeg.
"""
import argparse
import base64
import html
import io
import json
import os
import sys
import wave

import numpy as np

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from audio_dsp import (
    OCTAVE_CENTERS,
    RATE,
    amp_to_db,
    butter_filter,
    db_to_amp,
    measure_landmarks,
    measure_loudness,
    read_audio,
    true_peak_dbtp,
)

AUDIO_EXTS = {'.wav', '.mp3', '.ogg', '.oga', '.opus', '.flac', '.m4a', '.aac', '.webm', '.mp4', '.mov'}
LOSSY_EXTS = {'.mp3', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.webm', '.mp4', '.mov'}

LIMITS = {
    'dc_db': -60.0,
    'cut_head_db': -50.0,
    'cut_tail_db': -60.0,
    'lead_silence_s': 0.05,
    'end_silence_s': 0.25,
    'click_ratio': 20.0,
    'mono_loss_db': 3.0,
    'haas_echo_ms': 30.0,
    'seam_ratio': 5.0,
    'seam_spectral': 1.0,
    'noise_period_corr': 0.38,
    'near_dup_corr': 0.98,
    'level_spread_db': 3.5,
    'small_speaker_min_db': -15.0,
    'cold_open_s': 0.50,
    'max_gap_s': 0.55,
    'dead_end_s': 0.55,
}


def _mono_mix(arr):
    return arr[:, 0] if arr.shape[1] == 1 else 0.5 * (arr[:, 0] + arr[:, 1])


def _click_detector(mono, sr, onset_s):
    """Count lone sample jumps after the initial attack. A jump that comes back within 20 ms (the edges of a square or
    saw wave, noise, a drum's hiss) is the waveform; a click is alone."""
    if len(mono) < 16:
        return 0
    step = np.abs(np.diff(mono))
    # Smooth local baseline via rolling 9-sample max-clipped mean approximation
    k = 9
    pad = np.pad(step, (k // 2, k // 2), mode='edge')
    win = np.lib.stride_tricks.sliding_window_view(pad, k)
    base = np.median(win, axis=1) + 1e-4
    skip = min(len(step), int(round((onset_s + 0.015) * sr)))
    ratio = step[skip:] / base[skip:]
    pk = float(np.max(np.abs(mono))) + 1e-9
    sig_mask = step[skip:] > (0.04 * pk)
    hits = np.flatnonzero((ratio > LIMITS['click_ratio']) & sig_mask) + skip
    near = int(0.020 * sr)
    clicks, last = 0, -10
    for i in hits:
        lo = max(0, i - near)
        around = step[lo:i + near + 1].copy()
        around[max(0, i - 3 - lo):i + 4 - lo] = 0.0   # the click's own way up and down
        if around.max() >= 0.5 * step[i]:
            continue
        clicks += i - last > 3
        last = i
    return int(clicks)


def _stereo_metrics(arr, sr):
    if arr.shape[1] < 2:
        return {'channels': 1, 'correlation': 1.0, 'mono_loss_db': 0.0, 'haas_ms': 0.0, 'side_to_mid_db': -120.0}
    l, r = arr[:, 0], arr[:, 1]
    e_l = float(np.mean(l * l))
    e_r = float(np.mean(r * r))
    if e_l < 1e-14 and e_r < 1e-14:
        return {'channels': 2, 'correlation': 1.0, 'mono_loss_db': 0.0, 'haas_ms': 0.0, 'side_to_mid_db': -120.0}
    denom = np.sqrt(max(1e-18, e_l * e_r))
    corr = float(np.mean(l * r) / denom)
    mid = 0.5 * (l + r)
    side = 0.5 * (l - r)
    e_mid = float(np.mean(mid * mid))
    e_side = float(np.mean(side * side))
    e_avg = 0.5 * (e_l + e_r)
    mono_loss = 10.0 * np.log10(max(1e-18, e_avg) / max(1e-18, e_mid))
    side_to_mid = 10.0 * np.log10(max(1e-18, e_side) / max(1e-18, e_mid))

    # Haas echo delay check (up to 60 ms) via FFT cross-correlation on strongest 1.5 s window
    haas_ms = 0.0
    n_seg = min(len(l), int(1.5 * sr))
    if corr < 0.999 and n_seg > int(0.08 * sr):
        # Pick loudest 1.5 s window
        if len(l) > n_seg:
            pos = max(0, int(np.argmax(np.abs(l) + np.abs(r))) - n_seg // 2)
            pos = min(pos, len(l) - n_seg)
            sl, sr_ch = l[pos:pos + n_seg], r[pos:pos + n_seg]
        else:
            sl, sr_ch = l, r
        max_lag = min(len(sl) // 3, int(0.060 * sr))
        nf = 1 << int(np.ceil(np.log2(len(sl) + max_lag)))
        xc = np.fft.irfft(np.fft.rfft(sl, n=nf) * np.conj(np.fft.rfft(sr_ch, n=nf)), n=nf)
        norm = np.sqrt(max(1e-18, float(np.sum(sl * sl) * np.sum(sr_ch * sr_ch))))
        pos_lags = xc[:max_lag] / norm
        neg_lags = xc[-max_lag:][::-1] / norm
        best_p = int(np.argmax(pos_lags))
        best_n = int(np.argmax(neg_lags))
        best_r = max(float(pos_lags[best_p]), float(neg_lags[best_n]))
        best_lag = best_p if pos_lags[best_p] >= neg_lags[best_n] else best_n
        if best_r > 0.5:
            haas_ms = round(best_lag * 1000.0 / float(sr), 1)

    return {
        'channels': 2,
        'correlation': round(corr, 3),
        'mono_loss_db': round(max(0.0, float(mono_loss)), 2),
        'haas_ms': haas_ms,
        'side_to_mid_db': round(float(side_to_mid), 1),
    }


def _spectral_profile(mono, sr):
    if not len(mono) or np.max(np.abs(mono)) < 1e-12:
        return {'centroid_hz': 0.0, 'rolloff_95_hz': 0.0, 'small_speaker_db': -120.0, 'sub_pct': 0.0, 'mid_pct': 0.0, 'high_pct': 0.0}
    spec = np.abs(np.fft.rfft(mono)) ** 2
    freqs = np.fft.rfftfreq(len(mono), d=1.0 / float(sr))
    band = (freqs >= 20.0) & (freqs <= min(20000.0, 0.48 * sr))
    f, e = freqs[band], spec[band]
    tot = float(np.sum(e)) + 1e-18
    centroid = float(np.sum(f * e) / tot)
    cs = np.cumsum(e) / tot
    r_idx = int(np.searchsorted(cs, 0.95))
    rolloff = float(f[min(r_idx, len(f) - 1)])
    sp_mask = f >= 400.0
    small_spk = 10.0 * np.log10(max(1e-12, float(np.sum(e[sp_mask])) / tot))
    sub = 100.0 * float(np.sum(e[f < 150.0])) / tot
    mid = 100.0 * float(np.sum(e[(f >= 150.0) & (f < 5000.0)])) / tot
    hi = 100.0 * float(np.sum(e[f >= 5000.0])) / tot
    return {
        'centroid_hz': round(centroid, 1),
        'rolloff_95_hz': round(rolloff, 1),
        'small_speaker_db': round(float(small_spk), 1),
        'sub_pct': round(sub, 1),
        'mid_pct': round(mid, 1),
        'high_pct': round(hi, 1),
    }


def _loop_metrics(arr, mono, sr):
    """Evaluate sample-step seam, third-octave spectral seam, and noise periodicity."""
    n = len(mono)
    if n < int(0.25 * sr):
        return {'seam_ratio': 0.0, 'seam_spectral': 0.0, 'noise_period_corr': 0.0}
    diffs = np.abs(np.diff(mono))
    p99 = float(np.percentile(diffs, 99)) + 1e-9
    join_jump = float(abs(mono[0] - mono[-1]))
    seam_ratio = join_jump / p99

    win = min(int(0.100 * sr), n // 3)
    if win < 64:
        return {'seam_ratio': round(seam_ratio, 2), 'seam_spectral': 0.0, 'noise_period_corr': 0.0}

    centers = np.geomspace(50.0, 12500.0, 24)
    fr = np.fft.rfftfreq(win, 1.0 / sr)
    ratio = 2.0 ** (1.0 / 6.0)
    masks = [(fr >= c / ratio) & (fr < c * ratio) for c in centers]
    window = np.hanning(win)

    def band_vec(seg):
        s = np.abs(np.fft.rfft(seg * window)) ** 2
        return np.array([10.0 * np.log10(max(1e-12, float(np.mean(s[m])) if np.any(m) else 1e-12)) for m in masks])

    hop = max(1, win // 50)
    vecs = np.array([band_vec(mono[i:i + win]) for i in range(0, n - win + 1, hop)])
    head_v = band_vec(mono[:win])
    tail_v = band_vec(mono[-win:])
    floor = max(float(vecs.max()), float(head_v.max()), float(tail_v.max())) - 60.0   # ignore what is inaudible
    vecs, head_v, tail_v = np.maximum(vecs, floor), np.maximum(head_v, floor), np.maximum(tail_v, floor)
    join_dist = float(np.mean(np.abs(head_v - tail_v)))
    # A loop of music changes at its bar lines too: the join is a fault only if it is rougher than any of them.
    gap = 50
    body = vecs[gap:-gap] if len(vecs) > 4 * gap else vecs   # not the windows at the join: they hold the fault
    inner = np.abs(body[gap:] - body[:-gap]).mean(axis=1) if len(body) > gap else np.array([1.0])
    seam_spec = join_dist / max(0.8, float(inner.max()))

    # Check periodic noise-buffer tiling only when crest factor indicates steady bed/texture rather than beat drums
    crest_db = amp_to_db(mono) - float(10.0 * np.log10(max(1e-18, float(np.mean(mono * mono)))))
    period_corr = 0.0
    if crest_db < 11.5:
        sub = mono[:min(len(mono), 4 * sr)]
        nf = 1 << int(np.ceil(np.log2(len(sub) * 2)))
        f_x = np.fft.rfft(sub - np.mean(sub), n=nf)
        ac = np.fft.irfft(f_x * np.conj(f_x), n=nf)[:len(sub)]
        if ac[0] > 1e-12:
            ac /= ac[0]
        lo, hi = int(0.020 * sr), min(len(sub) // 2, int(1.0 * sr))
        period_corr = float(np.max(ac[lo:hi])) if hi > lo else 0.0

    return {
        'seam_ratio': round(float(seam_ratio), 2),
        'seam_spectral': round(float(seam_spec), 2),
        'noise_period_corr': round(max(0.0, period_corr), 3),
    }


def _film_arc_and_onsets(mono, arr, sr):
    """Extract launch-film arc metrics (first sound, dead gaps, ending level, onset/hit rate)."""
    dur = len(mono) / float(sr)
    if dur < 0.5:
        return {}
    hop = max(1, int(0.020 * sr))
    nf = max(1, len(mono) // hop)
    frames = mono[:nf * hop].reshape(nf, hop)
    rms_db = 20.0 * np.log10(np.sqrt(np.mean(frames ** 2, axis=1)) + 1e-9)
    pk_db = float(np.max(rms_db))
    aud_thresh = max(-55.0, pk_db - 40.0)
    audible = np.flatnonzero(rms_db >= aud_thresh)
    first_s = (int(audible[0]) * hop) / float(sr) if len(audible) else dur
    end_sil = ((nf - 1 - int(audible[-1])) * hop) / float(sr) if len(audible) else dur

    # Max continuous silence gap after first sound & before ending silence
    max_gap = 0.0
    if len(audible) >= 2:
        quiet = rms_db[int(audible[0]):int(audible[-1]) + 1] < -52.0
        cur = 0
        for q in quiet:
            cur = cur + 1 if q else 0
            max_gap = max(max_gap, cur * hop / float(sr))

    # End LU vs body mean (last 10% or max 3s)
    end_frames = max(1, min(nf, int(min(3.0, 0.15 * dur) / (hop / float(sr)))))
    active_rms = rms_db[rms_db > -55.0]
    body_med = float(np.median(active_rms)) if len(active_rms) else -70.0
    end_med = float(np.median(rms_db[-end_frames:])) - body_med

    # Onset and salient hit density via spectral flux across 10 ms frames
    h10 = max(1, int(0.010 * sr))
    w20 = max(h10 * 2, int(0.020 * sr))
    n10 = max(1, (len(mono) - w20) // h10)
    onsets = 0
    hits = 0
    if n10 >= 6:
        win_h = np.hanning(w20)
        flux = np.zeros(n10, dtype=np.float64)
        prev = None
        for i in range(n10):
            seg = mono[i * h10:i * h10 + w20] * win_h
            m = np.log1p(100.0 * np.abs(np.fft.rfft(seg)))
            if prev is not None:
                diff = m - prev
                flux[i] = float(np.sum(np.maximum(0.0, diff)))
            prev = m
        med_flux = float(np.median(flux)) + 1e-6
        mad = float(np.median(np.abs(flux - med_flux))) + 1e-6
        # Debounce 60 ms
        last_on = -10
        for i in range(1, n10 - 1):
            if flux[i] > flux[i - 1] and flux[i] >= flux[i + 1]:
                if flux[i] > med_flux + 2.5 * mad and (i - last_on) >= 6:
                    onsets += 1
                    last_on = i
                    if flux[i] > med_flux + 6.5 * mad:
                        hits += 1

    return {
        'first_sound_s': round(first_s, 3),
        'end_silence_s': round(end_sil, 3),
        'max_gap_s': round(max_gap, 3),
        'end_vs_body_db': round(end_med, 1),
        'onset_rate': round(onsets / dur, 2),
        'hit_rate': round(hits / dur, 2),
    }


def analyze_file(path, sr=RATE, loop=False, film=False, context='balanced', voice_path=None, events_path=None, target_lufs=None):
    """Run full BS.1770, true-peak, integrity, spectral, and optional film/voice QC on a file."""
    arr = read_audio(path, sr=sr, stereo=False)
    n = len(arr)
    dur = n / float(sr)
    mono = _mono_mix(arr)
    ext = os.path.splitext(path)[1].lower()
    is_lossy = ext in LOSSY_EXTS

    loud = measure_loudness(arr, sr=sr, loop=loop)
    tp = round(true_peak_dbtp(arr, loop=loop), 2)
    spk = round(amp_to_db(arr), 2)
    lm = measure_landmarks(arr, sr=sr)
    st = _stereo_metrics(arr, sr)
    spec = _spectral_profile(mono, sr)

    flags = []
    # 1. Clipping (4+ consecutive samples near peak >= 0.985)
    pk_amp = float(np.max(np.abs(arr))) if n else 0.0
    if pk_amp >= 0.985:
        for ch_i in range(arr.shape[1]):
            at_pk = np.abs(arr[:, ch_i]) >= pk_amp * 0.999
            runs = np.convolve(at_pk.astype(int), np.ones(4, dtype=int), mode='valid')
            if np.any(runs >= 4):
                flags.append(('CLIP', 'critical', '4+ consecutive flat clipped samples at peak'))
                break

    if is_lossy:   # decoded AAC / MP3 already holds the codec overshoot
        if tp > 0.0:
            flags.append(('TRUE_PEAK', 'major', f'true peak {tp:.2f} dBTP over 0 dB clips on playback'))
        elif tp > -0.3 and film:
            flags.append(('NO_HEADROOM', 'minor', f'true peak {tp:.2f} dBTP has little margin left'))
    elif tp > -0.1:
        flags.append(('NO_HEADROOM', 'major', f'true peak {tp:.2f} dBTP near/above 0 dB'))
    elif tp > -1.0 and film:
        flags.append(('TRUE_PEAK', 'major', f'true peak {tp:.2f} dBTP exceeds the -1.0 dBTP web ceiling'))

    # 2. DC offset (skip false warning on tiny < 0.25s low sub thumps)
    if n > int(0.25 * sr):
        dc_amp = max(abs(float(np.mean(arr[:, ch_i]))) for ch_i in range(arr.shape[1]))
        dc_db = amp_to_db(dc_amp)
        if dc_db > LIMITS['dc_db']:
            flags.append(('DC', 'major', f'DC offset {dc_db:.1f} dB > {LIMITS["dc_db"]} dB'))

    # 3. Cut head/tail & dead silence (non-loop one-shots/stems)
    if not loop and n >= 16:
        head_db = amp_to_db(arr[0]) - spk
        tail_db = amp_to_db(arr[-1]) - spk
        if head_db > LIMITS['cut_head_db']:
            flags.append(('CUT_HEAD', 'major', f'starts at {head_db:.1f} dB re peak without fade-in'))
        if tail_db > LIMITS['cut_tail_db']:
            flags.append(('CUT_TAIL', 'major', f'ends abruptly at {tail_db:.1f} dB re peak without fade-out'))
        # True dead lead silence (< -65 dB re peak), avoiding false positives on legitimate smooth fade-in swells/risers
        dead_idx = np.flatnonzero(np.abs(mono) >= pk_amp * db_to_amp(-65.0))
        dead_lead_s = (int(dead_idx[0]) / float(sr)) if len(dead_idx) else dur
        if not film and dead_lead_s > LIMITS['lead_silence_s']:
            flags.append(('LEAD_SILENCE', 'minor', f"{dead_lead_s*1000:.0f} ms flat silence (< -65 dB) before signal starts"))
        if not film and (dur - lm['audible_end']) > LIMITS['end_silence_s']:
            flags.append(('END_SILENCE', 'minor', f"{(dur - lm['audible_end']):.2f} s trailing silence"))

    # 4. Clicks outside attack
    clicks = _click_detector(mono, sr, lm['onset'])
    if clicks > 0 and not loop:
        flags.append(('CLICK', 'minor', f'{clicks} isolated sample click(s) outside initial attack'))

    # 5. Stereo mono-collapse & Haas slap echo
    if st['mono_loss_db'] > LIMITS['mono_loss_db']:
        flags.append(('MONO_LOSS', 'major', f"summing to mono loses {st['mono_loss_db']:.1f} dB (> {LIMITS['mono_loss_db']} dB)"))
    if st['haas_ms'] > LIMITS['haas_echo_ms']:
        flags.append(('HAAS_ECHO', 'minor', f"L/R offset {st['haas_ms']:.1f} ms splits into audible echo"))

    # 6. Small-speaker visibility (except pure intentional sub-drops)
    if spec['small_speaker_db'] < LIMITS['small_speaker_min_db'] and dur > 0.15:
        flags.append(('NO_SMALL_SPEAKER', 'info', f"energy >=400 Hz is {spec['small_speaker_db']:.1f} dB; silent on phone speakers"))

    # 7. Loop seam checks
    loop_res = {}
    if loop:
        loop_res = _loop_metrics(arr, mono, sr)
        if loop_res['seam_ratio'] > LIMITS['seam_ratio']:
            flags.append(('SEAM', 'critical', f"loop join jump ratio {loop_res['seam_ratio']:.1f}x (> {LIMITS['seam_ratio']}x)"))
        if loop_res['seam_spectral'] > LIMITS['seam_spectral']:
            flags.append(('SEAM_SPECTRAL', 'major', f"spectral jump across loop join {loop_res['seam_spectral']:.2f} (> {LIMITS['seam_spectral']})"))
        if loop_res['noise_period_corr'] > LIMITS['noise_period_corr']:
            flags.append(('NOISE_PERIOD', 'minor', f"cyclic noise repetition corr={loop_res['noise_period_corr']:.2f}"))

    # 8. Film arc, web loudness & AI over-spotting checks
    film_res = {}
    if film or context in ('music-led', 'voice-led', 'sfx-only', 'ui-demo') and dur >= 2.0:
        film_res = _film_arc_and_onsets(mono, arr, sr)
        if film and film_res:
            if film_res['first_sound_s'] > LIMITS['cold_open_s']:
                flags.append(('COLD_OPEN', 'major', f"first sound delayed to {film_res['first_sound_s']:.2f} s (> {LIMITS['cold_open_s']} s)"))
            if film_res['end_silence_s'] > LIMITS['dead_end_s']:
                flags.append(('DEAD_END', 'minor', f"{film_res['end_silence_s']:.2f} s silent air after ending"))
            if film_res['max_gap_s'] > LIMITS['max_gap_s'] and context != 'sfx-only':
                flags.append(('SILENT_GAP', 'minor', f"unintentional silent gap of {film_res['max_gap_s']:.2f} s"))
            tgt = target_lufs if target_lufs is not None else (-14.0 if context != 'sfx-only' else -18.0)
            if loud['integrated_lufs'] < tgt - 5.0 or loud['integrated_lufs'] > tgt + 5.0:
                flags.append(('LUFS_WINDOW', 'major', f"integrated loudness {loud['integrated_lufs']:.1f} LUFS far from {tgt:.1f} LUFS target"))
        if context == 'music-led' and film_res and not film and film_res['hit_rate'] * 10 > 2.5:
            flags.append(('OVER_SPOTTED', 'minor', f"{film_res['hit_rate'] * 10:.1f} salient hits per 10 s; music-led "
                          'launch films keep about 0.2 to 1.3 prominent effects per 10 s'))

    # 9. Voiceover masking check in critical 1-4 kHz intelligibility band
    if voice_path and os.path.exists(voice_path):
        v_arr = read_audio(voice_path, sr=sr, stereo=False)
        v_mono = _mono_mix(v_arr)
        m = min(len(mono), len(v_mono))
        if m > int(0.3 * sr):
            mix_mid = butter_filter(mono[:m], sr, 'bandpass', [1000.0, 4000.0], order=2)
            v_mid = butter_filter(v_mono[:m], sr, 'bandpass', [1000.0, 4000.0], order=2)
            hop = int(0.05 * sr)
            nf = m // hop
            vm = np.sqrt(np.mean(v_mid[:nf * hop].reshape(nf, hop) ** 2, axis=1) + 1e-12)
            mm = np.sqrt(np.mean(mix_mid[:nf * hop].reshape(nf, hop) ** 2, axis=1) + 1e-12)
            sp_active = vm > (float(np.percentile(vm, 60)) * 0.4)
            if np.any(sp_active):
                ratio_db = 20.0 * np.log10(float(np.mean(vm[sp_active])) / max(1e-12, float(np.mean(mm[sp_active]))))
                if ratio_db < 3.0 and not film:
                    flags.append(('VOICE_MASKING', 'major', f"1-4 kHz overlap with voice is within {ratio_db:.1f} dB; carve or lower cues"))

    # 10. Optional visual EVENTS restraint check
    if events_path and os.path.exists(events_path) and dur > 0:
        with open(events_path, encoding='utf-8') as f:
            ev = json.load(f)
        ev_list = ev if isinstance(ev, list) else ev.get('events', [])
        if context == 'music-led' and len(ev_list) / max(1.0, dur) > 1.2:
            flags.append(('EVENTS_DENSE', 'info', f"{len(ev_list)} visual events over {dur:.1f} s; leave minor moves to the music"))

    return {
        'file': path,
        'duration_s': round(dur, 4),
        'channels': st['channels'],
        'sample_peak_db': spk,
        'true_peak_dbtp': tp,
        **loud,
        'landmarks': lm,
        'stereo': st,
        'spectral': spec,
        'loop': loop_res,
        'film': film_res,
        'flags': [{'code': c, 'severity': s, 'message': msg} for c, s, msg in flags],
    }


def check_set_consistency(results, sr=RATE):
    """Compare a folder/list of SFX files for near-duplicate machine-gunning and level spread."""
    if len(results) < 2:
        return []
    issues = []
    signals = [ _mono_mix(read_audio(r['file'], sr=sr, stereo=False)) for r in results ]
    # Normalize segments up to 1.5 s for lag-correlation duplicate detection
    max_n = int(1.5 * sr)
    trimmed = [s[:min(len(s), max_n)] for s in signals]
    for i in range(len(trimmed)):
        for j in range(i + 1, len(trimmed)):
            a, b = trimmed[i], trimmed[j]
            na, nb = np.linalg.norm(a), np.linalg.norm(b)
            if na < 1e-6 or nb < 1e-6 or abs(len(a) - len(b)) > max(len(a), len(b)) * 0.25:
                continue
            nf = 1 << int(np.ceil(np.log2(len(a) + len(b))))
            xc = np.fft.irfft(np.fft.rfft(a, n=nf) * np.conj(np.fft.rfft(b, n=nf)), n=nf)
            best_c = float(np.max(np.abs(xc)) / (na * nb))
            if best_c > LIMITS['near_dup_corr']:
                issues.append({
                    'code': 'NEAR_DUPLICATES',
                    'severity': 'major',
                    'message': f"{os.path.basename(results[i]['file'])} and {os.path.basename(results[j]['file'])} corr={best_c:.3f}",
                })
    briefs = [r['brief_lufs'] for r in results if r['brief_lufs'] > -80.0]
    if len(briefs) >= 2:
        spread = max(briefs) - min(briefs)
        if spread > LIMITS['level_spread_db']:
            issues.append({
                'code': 'LEVEL_SPREAD',
                'severity': 'info',
                'message': f"set brief loudness spread {spread:.1f} LU (check intentional soft vs hard variants)",
            })
    return issues


def readout_table(path, sr=RATE):
    """Generate a compact 10-band octave time-slice readout table (DePlot / sfx-skill pattern)."""
    arr = read_audio(path, sr=sr, stereo=False)
    mono = _mono_mix(arr)
    n = len(mono)
    if n == 0:
        return '(empty file)'
    dur = n / float(sr)
    lm = measure_landmarks(arr, sr=sr)
    # Logarithmic slicing from onset for short one-shots (< 2.5s), uniform 10 slices for longer tracks
    if dur <= 2.5:
        s0 = int(lm['audible_start'] * sr)
        edges_ms = [0, 10, 25, 60, 140, 320, 700, 1500, 2500]
        slices = []
        if s0 > int(0.005 * sr):
            slices.append(('pre', 0, s0))
        for a_ms, b_ms in zip(edges_ms, edges_ms[1:]):
            a = s0 + int(a_ms * 1e-3 * sr)
            b = min(n, s0 + int(b_ms * 1e-3 * sr))
            if a < n and b > a:
                slices.append((f'{a_ms}-{b_ms}ms', a, b))
    else:
        step = max(1, n // 10)
        slices = [(f'{i*dur/10:.1f}-{(i+1)*dur/10:.1f}s', i * step, min(n, (i + 1) * step)) for i in range(10)]

    grid = []
    peak_cell = -120.0
    sqrt2 = np.sqrt(2.0)
    for label, a, b in slices:
        seg = mono[a:b]
        if len(seg) < 8:
            continue
        win = np.hanning(len(seg))
        spec = np.abs(np.fft.rfft(seg * win)) ** 2
        fr = np.fft.rfftfreq(len(seg), 1.0 / sr)
        row = []
        for c in OCTAVE_CENTERS:
            if c >= 0.48 * sr or len(seg) < sr / (c / sqrt2):   # not even one cycle: no reading
                row.append(None)
                continue
            m = (fr >= c / sqrt2) & (fr < c * sqrt2)
            pwr = float(np.sum(spec[m])) / max(1e-9, float(np.sum(win ** 2))) if np.any(m) else 0.0
            db_v = 10.0 * np.log10(max(1e-18, pwr))
            peak_cell = max(peak_cell, db_v)
            row.append(db_v)
        grid.append((label, row))

    labels = [f'{int(round(c / 1000))}k' if c >= 1000 else str(int(round(c))) for c in OCTAVE_CENTERS]
    hdr = f"{'slice':11s} " + ' '.join(f'{lbl:>4s}' for lbl in labels)
    lines = [hdr, '-' * len(hdr)]
    for label, row in grid:
        cells = []
        for v in row:
            if v is None:
                cells.append(' n/a')
            else:
                rel = v - peak_cell
                cells.append('   .' if rel < -55.0 else f'{rel:4.0f}')
        lines.append(f'{label:11s} ' + ' '.join(cells))
    return '\n'.join(lines)


def _wav_data_uri(path, sr=RATE, max_s=90.0):
    """The file's sound as a 16-bit WAV inside the page: a page opened from disk cannot fetch files next to it, and
    this plays any format, the sound of an MP4 included. Long files are cut to their first 90 s."""
    arr = read_audio(path, sr=sr, stereo=False)[:int(max_s * sr)]
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(arr.shape[1])
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(np.clip(np.round(arr * 32767.0), -32768, 32767).astype('<i2').tobytes())
    return 'data:audio/wav;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')


def write_audition_html(results, out_path, target_match_lufs=-18.0):
    """Build a standalone zero-CDN HTML audition sheet with loudness-matched and mono preview."""
    cards = []
    for idx, r in enumerate(results):
        p = r['file']
        gain_match_db = 0.0
        ref_l = r['brief_lufs'] if r['duration_s'] < 2.0 else r['integrated_lufs']
        if ref_l > -80.0:
            gain_match_db = round(max(-18.0, min(18.0, target_match_lufs - ref_l)), 1)
        if gain_match_db > 0:
            gain_match_db = round(max(0.0, min(gain_match_db, -1.0 - r['true_peak_dbtp'])), 1)
        data_uri = _wav_data_uri(p)
        flags_html = ''.join(
            f"<span class='flag {html.escape(fl['severity'])}'>{html.escape(fl['code'])}</span>"
            for fl in r['flags']
        ) or "<span class='flag ok'>OK</span>"
        cards.append(
            f"<div class='card' data-idx='{idx}' data-match-db='{gain_match_db}'>"
            f"<div class='top'><strong>{html.escape(os.path.basename(p))}</strong>"
            f"<span class='meta'>{r['duration_s']:.3f}s &middot; {r['integrated_lufs']:.1f} LUFS &middot; "
            f"brief {r['brief_lufs']:.1f} &middot; {r['true_peak_dbtp']:.1f} dBTP &middot; "
            f"spk {r['spectral']['small_speaker_db']:.0f} dB &middot; sync {r['landmarks']['peak']:.3f}s</span></div>"
            f"<div class='row'><button class='play' data-src='{html.escape(data_uri)}'>Play (Matched {gain_match_db:+.1f} dB)</button>"
            f"<div class='flags'>{flags_html}</div></div></div>"
        )

    doc = f"""<!doctype html><html lang='en'><head><meta charset='utf-8'>
<title>motlab Audio Audition Sheet</title>
<style>
  :root {{ color-scheme: dark; --bg:#0d0e11; --card:#17191f; --bd:#2b2f3a; --fg:#eceef2; --muted:#9aa3b2; --acc:#52b7ff; }}
  body {{ margin:24px auto; max-width:920px; padding:0 16px; background:var(--bg); color:var(--fg); font:14px/1.5 system-ui,sans-serif; }}
  h1 {{ font-size:18px; margin:0 0 8px; }}
  .bar {{ display:flex; gap:14px; align-items:center; padding:12px 14px; background:var(--card); border:1px solid var(--bd); border-radius:8px; margin-bottom:16px; flex-wrap:wrap; }}
  label {{ display:flex; align-items:center; gap:6px; cursor:pointer; font-size:13px; color:var(--muted); }}
  .card {{ background:var(--card); border:1px solid var(--bd); border-radius:8px; padding:12px 14px; margin-bottom:10px; }}
  .top {{ display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:8px; }}
  .meta {{ color:var(--muted); font-size:12px; font-variant-numeric:tabular-nums; }}
  .row {{ display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; }}
  button.play {{ background:var(--acc); color:#07131d; border:0; border-radius:6px; padding:6px 12px; font-weight:600; cursor:pointer; }}
  .flags {{ display:flex; gap:6px; flex-wrap:wrap; }}
  .flag {{ font-size:11px; padding:2px 7px; border-radius:4px; background:#232732; }}
  .flag.ok {{ color:#6ee7b7; }} .flag.info {{ color:#93c5fd; }} .flag.minor {{ color:#fcd34d; }} .flag.major,.flag.critical {{ color:#fca5a5; background:#3a1d24; }}
</style></head><body>
<h1>motlab Audio Audition Sheet</h1>
<div class='bar'>
  <label><input type='checkbox' id='match' checked> Loudness-matched ({target_match_lufs:.0f} LUFS) &mdash; avoid louder-sounds-better bias</label>
  <label><input type='checkbox' id='mono'> Mono fold-down (phone speaker simulation)</label>
</div>
{''.join(cards)}
<script>
const ac = new (window.AudioContext || window.webkitAudioContext)();
let curSrc = null;
document.querySelectorAll('button.play').forEach(btn => {{
  btn.addEventListener('click', async () => {{
    if (ac.state === 'suspended') await ac.resume();
    if (curSrc) {{ try {{ curSrc.stop(); }} catch {{}} }}
    const card = btn.closest('.card');
    const res = await fetch(btn.dataset.src);
    const buf = await ac.decodeAudioData(await res.arrayBuffer());
    const src = ac.createBufferSource();
    src.buffer = buf;
    const gain = ac.createGain();
    const useMatch = document.getElementById('match').checked;
    const db = useMatch ? parseFloat(card.dataset.matchDb || '0') : 0;
    gain.gain.value = Math.pow(10, db / 20);
    if (document.getElementById('mono').checked && buf.numberOfChannels > 1) {{
      const ch0 = buf.getChannelData(0), ch1 = buf.getChannelData(1);
      const monoBuf = ac.createBuffer(1, buf.length, buf.sampleRate);
      const dst = monoBuf.getChannelData(0);
      for (let i = 0; i < buf.length; i++) dst[i] = 0.5 * (ch0[i] + ch1[i]);
      src.buffer = monoBuf;
    }}
    src.connect(gain).connect(ac.destination);
    src.start();
    curSrc = src;
  }});
}});
</script></body></html>"""
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write(doc)


def collect_targets(paths):
    """Collect audio/video targets from file arguments, folders (recursively) or project.json."""
    files = []
    loop_hints = set()
    for p in paths:
        if os.path.isdir(p):
            proj = os.path.join(p, 'project.json')
            out_dir = os.path.join(p, 'out')
            if os.path.exists(proj):
                data = json.load(open(proj, encoding='utf-8'))
                for a in data.get('audio', []):
                    fp = os.path.join(p, a['file'])
                    if os.path.exists(fp):
                        files.append(fp)
                if os.path.isdir(out_dir):
                    mp4s = sorted(os.path.join(out_dir, x) for x in os.listdir(out_dir) if x.endswith(('.mp4', '.mov')))
                    files.extend(mp4s)
                continue
            for root, dirs, names in os.walk(p):
                dirs[:] = sorted(d for d in dirs if not d.startswith('.'))
                if 'sounds.json' in names:
                    try:
                        meta = json.load(open(os.path.join(root, 'sounds.json'), encoding='utf-8'))
                        for s in meta.get('sounds', []):
                            if s.get('sync', {}).get('meets') == 'start':
                                loop_hints.add(os.path.normpath(os.path.join(root, s.get('file', ''))))
                    except Exception:
                        pass
                for n in sorted(names):
                    if not n.startswith('.') and os.path.splitext(n)[1].lower() in AUDIO_EXTS:
                        fp = os.path.join(root, n)
                        files.append(fp)
                        if os.path.splitext(n)[0].endswith('_bed'):
                            loop_hints.add(os.path.normpath(fp))
        elif os.path.exists(p):
            files.append(p)
        else:
            raise FileNotFoundError(p)
    return list(dict.fromkeys(files)), loop_hints


def main():
    ap = argparse.ArgumentParser(
        prog='audio_check.py',
        description='Inspect audio files, SFX folders, loops or rendered video soundtracks for QC issues and mix balance.',
    )
    ap.add_argument('paths', nargs='+', help='Audio/video file(s), SFX folder(s), or project folder')
    ap.add_argument('--film', action='store_true', help='Apply full web-video arc, LUFS & true-peak checks')
    ap.add_argument('--set', dest='is_set', action='store_true', help='Compare files as a related SFX variation set')
    ap.add_argument('--loop', action='store_true', help='Check end-to-start seam & noise repetition')
    ap.add_argument('--context', default='balanced', choices=['balanced', 'music-led', 'voice-led', 'sfx-only', 'ui-demo'], help='Spotting & restraint profile')
    ap.add_argument('--voice', help='Optional speech track for 1-4 kHz masking verification')
    ap.add_argument('--events', help='Optional scene events JSON for spotting density verification')
    ap.add_argument('--target-lufs', type=float, default=None, help='Expected integrated LUFS target (default -14 for film)')
    ap.add_argument('--readout', action='store_true', help='Print 10-band octave time-slice table (dB re peak)')
    ap.add_argument('--json', help='Write detailed report JSON to path')
    ap.add_argument('--audition', help='Write standalone loudness-matched HTML audition sheet to path')
    args = ap.parse_args()

    targets, loop_hints = collect_targets(args.paths)
    if not targets:
        print('No audio files found.', file=sys.stderr)
        sys.exit(1)

    results = [
        analyze_file(
            t,
            loop=args.loop or (os.path.normpath(t) in loop_hints),
            film=args.film or t.lower().endswith(('.mp4', '.mov')),
            context=args.context,
            voice_path=args.voice,
            events_path=args.events,
            target_lufs=args.target_lufs,
        )
        for t in targets
    ]
    set_issues = check_set_consistency(results) if (args.is_set or (len(results) > 1 and not args.film)) else []

    crit_or_major = 0
    for r in results:
        label = os.path.basename(r['file'])
        print(
            f"{label}: {r['duration_s']:.3f}s | {r['integrated_lufs']:.1f} LUFS (brief {r['brief_lufs']:.1f}) "
            f"| {r['true_peak_dbtp']:.1f} dBTP | LRA {r['loudness_range_lu']:.1f} LU | "
            f"centroid {r['spectral']['centroid_hz']:.0f} Hz | spk {r['spectral']['small_speaker_db']:.1f} dB | "
            f"mono-loss {r['stereo']['mono_loss_db']:.1f} dB"
        )
        for fl in r['flags']:
            if fl['severity'] in ('critical', 'major'):
                crit_or_major += 1
            print(f"  [{fl['severity'].upper():8s}] {fl['code']}: {fl['message']}")
        if args.readout:
            print(readout_table(r['file']))

    for si in set_issues:
        if si['severity'] in ('critical', 'major'):
            crit_or_major += 1
        print(f"  [{si['severity'].upper():8s}] {si['code']}: {si['message']}")

    if args.audition:
        write_audition_html(results, args.audition)
        print(f'audition -> {args.audition}')
    if args.json:
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, 'w', encoding='utf-8') as f:
            json.dump({'files': results, 'set_issues': set_issues}, f, indent=2)
        print(f'json -> {args.json}')

    print(f'Summary: {len(results)} file(s), {crit_or_major} critical/major flag(s).')


if __name__ == '__main__':
    main()
