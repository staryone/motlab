"""Place, shape, duck, spatialize and master SFX & beds onto an animation's events and music beats.

    python3 mix.py cues.json <out.wav> --lib <folder> [--lib <folder> ...] [--events events.json] [--len 20.2]
                   [--gain 0] [--quant 12] [--voice voice.wav [--duck dB] [--voice-carve]] [--beats beats.json]
                   [--music music.mp3 [--music-volume 1] [--full-mix]]
                   [--context balanced|music-led|voice-led|launch|sfx-only|legacy] [--vary] [--room 0]
                   [--lufs -14] [--tp -1.0]

--events      page's window.EVENTS JSON ([{name, t, dur?, ease?, pan?, dist?, intensity?}]).
--len         length of the mix in seconds (default: the event called "end", else 20).
--quant N     round event times up to the next 1/N s, for posterised animation that shows N poses a second.
--voice       voiceover file from 0 s. The music and the effects go down while it speaks: from 0.12 s before a word,
              held through pauses under 0.45 s so they do not pump, back up over 0.6 s. By default enough for the voice
              to stand 10 dB over the music; --duck sets the dB (9 without --music). --voice-carve adds a 2.4 kHz dip.
--beats       beats.json from beats.py, so cues can address "bar" and "beat".
--music       the music track. Each cue with a role is then set against what the music is doing just before it: its own
              loudest 50 ms that many dB from the music, under it when negative (its "db" still wins; "over" changes the
              number). --beats gives where the track starts and where it is read from, as in project.json; without
              it, both are 0. --music-volume is its "volume" there.
--full-mix    write the whole soundtrack: effects, the music (lowered under --voice) and the voice. List only this
              file in project.json, so the viewer and the export play the same sound.
--context     how the effects sit (default: balanced, as music-led). music-led and balanced: inside the music, soft,
              only hits and stings over it. voice-led: 3 dB softer again. launch: over the music, as punchy launch
              films do. Without --music, each sets the role levels in dBFS.
--vary        apply subtle deterministic anti-machine-gun pitch/gain micro-variation on repeated files.
--room X      send Mix amount (e.g. 0.12) into a light dark shared space (sub kept dry; default 0 dry).
--lufs L      normalize the output to an integrated loudness, for a full mix (-14 for web video). On a sparse effects
              stem it is skipped, as it would push the clicks far over their level.
--tp C        Hamalainen 4x FFT true-peak ceiling in dBTP (default -1.0).

cues.json accepts:
  One-shot: {"event"|"at"|"bar", "file"|"files":[...], "role", "db", "over", "align", "pitch", "lp", "hp", "pan",
             "dist", "vary"}
  Bed:      {"type":"bed", "file", "event"|"at"|"bar", "to_event"|"to"|"to_bar", "db", "from", "fade_in", "fade_out", "lp", "hp", "env"}
"""
import argparse
import json
import os
import subprocess
import sys

import numpy as np
from scipy.signal import butter, sosfilt

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from audio_dsp import (
    RATE,
    amp_to_db,
    k_weight,
    limit_true_peak,
    measure_loudness,
    normalize_lufs,
    read_audio,
    room_reverb,
    true_peak_dbtp,
    voice_carve_duck,
    write_wav,
)

AUDIO = ('.wav', '.aif', '.aiff', '.mp3', '.flac', '.ogg', '.opus', '.m4a')

# Context-aware role targets (dBFS peak or brief-LUFS scaled). Legacy preserves pre-1.1 defaults.
ROLES_BY_CONTEXT = {
    'legacy': {
        'hit': (-4, 'start'), 'tap': (-14, 'start'), 'click': (-14, 'start'), 'ui': (-14, 'start'),
        'pop': (-14, 'start'), 'key': (-14, 'start'), 'tick': (-14, 'start'), 'swish': (-14, 'peak'),
        'whoosh': (-9, 'peak'), 'riser': (-12, 'end'), 'sub': (-6, 'start'), 'sting': (-6, 'start'),
        'notify': (-14, 'start'), 'hover': (-22, 'start'), 'ambience': (-24, 'start'),
    },
    'balanced': {
        'hit': (-8, 'start'), 'sting': (-9, 'start'), 'sub': (-12, 'start'), 'riser': (-15, 'end'),
        'whoosh': (-16, 'peak'), 'swish': (-19, 'peak'), 'notify': (-18, 'start'), 'pop': (-20, 'start'),
        'tap': (-21, 'start'), 'ui': (-21, 'start'), 'click': (-22, 'start'), 'key': (-24, 'start'),
        'tick': (-24, 'start'), 'hover': (-30, 'start'), 'ambience': (-30, 'start'),
    },
    'music-led': {
        'hit': (-7, 'start'), 'sting': (-8, 'start'), 'sub': (-10, 'start'), 'riser': (-15, 'end'),
        'whoosh': (-17, 'peak'), 'swish': (-20, 'peak'), 'notify': (-19, 'start'), 'pop': (-21, 'start'),
        'tap': (-22, 'start'), 'ui': (-22, 'start'), 'click': (-23, 'start'), 'key': (-25, 'start'),
        'tick': (-25, 'start'), 'hover': (-31, 'start'), 'ambience': (-32, 'start'),
    },
    'voice-led': {
        'hit': (-10, 'start'), 'sting': (-11, 'start'), 'sub': (-14, 'start'), 'riser': (-17, 'end'),
        'whoosh': (-19, 'peak'), 'swish': (-22, 'peak'), 'notify': (-21, 'start'), 'pop': (-23, 'start'),
        'tap': (-24, 'start'), 'ui': (-24, 'start'), 'click': (-25, 'start'), 'key': (-27, 'start'),
        'tick': (-27, 'start'), 'hover': (-33, 'start'), 'ambience': (-33, 'start'),
    },
    'sfx-only': {
        'hit': (-5, 'start'), 'sting': (-6, 'start'), 'sub': (-8, 'start'), 'riser': (-12, 'end'),
        'whoosh': (-12, 'peak'), 'swish': (-15, 'peak'), 'notify': (-15, 'start'), 'pop': (-16, 'start'),
        'tap': (-17, 'start'), 'ui': (-17, 'start'), 'click': (-18, 'start'), 'key': (-20, 'start'),
        'tick': (-20, 'start'), 'hover': (-27, 'start'), 'ambience': (-28, 'start'),
    },
}
ROLES_BY_CONTEXT['launch'] = ROLES_BY_CONTEXT['music-led']   # same levels where there is no music
ROLES = ROLES_BY_CONTEXT['legacy']  # backward-compatible alias

# With --music: where each role sits against the music. The cue's own loudest 50 ms against the median 50 ms level of
# the music in the second before it, both K-weighted, in dB; under 0 is under the music.
#
# launch: punchy launch films, where effects stand out. Medians from earshot's launch kit (MIT,
# github.com/Leonxlnx/earshot, forge/kits/launch.json), measured as cue plus music against the music; sting and hover
# are set by analogy. They are turned into the cue's own level below.
LAUNCH_HEARD = {
    'hit': 7.5, 'sting': 7.5, 'sub': 7.0, 'riser': 8.0, 'whoosh': 8.5, 'swish': 9.0, 'notify': 8.5, 'pop': 8.5,
    'tap': 6.5, 'ui': 6.5, 'click': 6.5, 'key': 6.5, 'tick': 3.0, 'hover': 1.0,
}
LAUNCH = {r: round(10 * np.log10(10 ** (v / 10) - 1), 1) for r, v in LAUNCH_HEARD.items()}
# music-led: the music carries the film and the effects sit inside it, soft; only a hit or a sting at the payoff
# comes out over it. Picked in a blind test on a 16 s demo ad (2026-12-13) over the launch levels and over all of
# these 4 dB softer.
INSIDE = {
    'hit': 3.0, 'sting': 3.0, 'sub': 2.0, 'riser': 2.0, 'whoosh': -4.0, 'swish': -5.0, 'notify': -2.0, 'pop': -3.0,
    'tap': -3.0, 'ui': -3.0, 'click': -4.0, 'key': -6.0, 'tick': -6.0, 'hover': -12.0,
}
OVER_MUSIC_BY_CONTEXT = {
    'launch': LAUNCH, 'legacy': LAUNCH, 'music-led': INSIDE, 'balanced': INSIDE, 'sfx-only': INSIDE,
    'voice-led': {r: v - 3.0 for r, v in INSIDE.items()},   # 3 dB softer again: the voice leads
}
OVER_MUSIC = OVER_MUSIC_BY_CONTEXT['balanced']
# How far a voice stands over the music while it speaks. audio-direction.md puts the voice at -16 LUFS and the music
# under it at -22 to -28 LUFS, 6 to 12 dB; --duck lowers the music (and the effects) until the voice is this far over.
# In the same blind test 10 dB was picked over 14 dB and over a fixed 9 dB duck without hold.
VOICE_LEAD = 10.0
BED_FLOOR = -60.0   # LUFS: quieter music than this is silence, and the cue keeps its role level

# Sub-bass cleanup floor for light/high-frequency SFX roles when cue omits explicit "hp"
DEFAULT_ROLE_HP = {
    'click': 180.0, 'tick': 200.0, 'key': 350.0, 'hover': 250.0,
    'swish': 220.0, 'ui': 140.0, 'notify': 150.0, 'ambience': 110.0, 'riser': 130.0,
}

# Closest spacing in ms between cues of one role before blurring together
CLOSEST = {'tick': 66, 'key': 87, 'pop': 114}
CEILING = -1.0   # dBTP ceiling of finished mix
EASE_PEAK = {'ease-out': 0.25, 'out': 0.25, 'ease-in-out': 0.50, 'in-out': 0.50, 'ease-in': 0.75, 'in': 0.75}


def db(x):
    return 10 ** (x / 20)


def fail(msg):
    sys.exit(f'mix.py: {msg}')


def decode(path):
    return read_audio(path, sr=RATE, stereo=True)


def library(folders):
    found = []
    meta_by_file = {}
    for folder in folders:
        for root, _, names in os.walk(folder):
            if 'sounds.json' in names:
                try:
                    data = json.load(open(os.path.join(root, 'sounds.json'), encoding='utf8'))
                    for entry in data.get('sounds', []):
                        fp = os.path.normpath(os.path.join(root, entry.get('file', '')))
                        meta_by_file[fp] = entry
                except Exception:
                    pass
            found += [os.path.join(root, n) for n in names if n.lower().endswith(AUDIO) and not n.startswith('._')]
    return sorted(found), meta_by_file


def pick_file(files, text, index=0):
    matches = [f for f in files if text.lower() in os.path.basename(f).lower()]
    if not matches:
        fail(f'no file in the library has "{text}" in its name')
    return matches[min(index, len(matches) - 1)]


def speed(x, factor):
    if abs(factor - 1) < 1e-3:
        return x
    where = np.arange(0, len(x) - 1, factor)
    return np.stack([np.interp(where, np.arange(len(x)), x[:, ch]) for ch in (0, 1)], axis=1)


def filtered(x, hz, kind):
    hz = float(np.clip(hz, 15.0, RATE * 0.45))
    return sosfilt(butter(2, hz / (RATE / 2), kind, output='sos'), x, axis=0)


def envelope(x):
    width = int(0.01 * RATE)
    return np.convolve(np.abs(x).max(axis=1), np.ones(width) / width, mode='same')


def landmarks(x):
    e = envelope(x)
    top = e.max() or 1.0
    above = lambda level: np.flatnonzero(e > top * level)
    tail = above(0.05)
    return {
        'start': int(above(0.08)[0]) if len(above(0.08)) else 0,
        'arrive': int(above(0.71)[0]) if len(above(0.71)) else 0,
        'peak': int(np.argmax(e)),
        'end': int(tail[-1]) if len(tail) else len(x),
    }


def guess_align(marks):
    if marks['peak'] - marks['start'] <= 0.06 * RATE:
        return 'start'
    if marks['peak'] - marks['arrive'] >= 0.10 * RATE and marks['arrive'] - marks['start'] < 0.45 * RATE:
        return 'arrive'
    return 'peak'


def speech(voice):
    """Which 10 ms blocks of the voice file have speech in them."""
    hop = RATE // 100
    level = np.abs(voice).max(axis=1)
    blocks = len(level) // hop
    if not blocks:
        return np.zeros(1, bool)
    rms = np.sqrt((level[:blocks * hop].reshape(blocks, hop) ** 2).mean(axis=1))
    return rms > np.percentile(rms, 95) * db(-30)


def ducking(speaking, length, depth, attack=0.08, release=0.6, hold=0.45, ahead=0.12):
    """The gain under a voice: down `depth` dB from `ahead` s before it speaks, held through pauses shorter than `hold`
    s, so the music does not pump up between words, and back up over `release` s."""
    hop, n = RATE // 100, len(speaking)
    c = np.concatenate([[0], np.cumsum(speaking)])
    i = np.arange(n)
    talk = c[np.minimum(n, i + int(round(ahead * 100)) + 1)] - c[np.maximum(0, i - int(round(hold * 100)))] > 0
    target = np.where(talk, db(-depth), 1.0)
    fall, rise = np.exp(-1 / (attack * 100)), np.exp(-1 / (release * 100))
    gain, now = np.empty_like(target), 1.0
    for k, want in enumerate(target):
        now = want + (now - want) * (fall if want < now else rise)
        gain[k] = now
    return np.interp(np.arange(length), np.arange(n) * hop, gain, right=1.0)


def spoken(speaking, total):
    """The samples of the mix in which the voice speaks."""
    said = np.zeros(total, bool)
    spans = np.repeat(speaking, RATE // 100)[:total]
    said[:len(spans)] = spans
    return said


def window_lufs(x, hop=0.01, win=0.05):
    """K-weighted level (LUFS) of every 50 ms window of a stereo signal, one window each 10 ms."""
    p = (k_weight(x, RATE) ** 2).sum(axis=1)
    w, h = int(win * RATE), int(hop * RATE)
    if len(p) < w:
        p = np.pad(p, (0, w - len(p)))
    c = np.concatenate([[0.0], np.cumsum(p)])
    starts = np.arange(0, len(p) - w + 1, h)
    return -0.691 + 10 * np.log10(np.maximum(c[starts + w] - c[starts], 0.0) / w + 1e-12)


def place_music(path, total, volume, start, skip):
    """The music as project.json plays it: read from `skip`, starting at `start`, at `volume`."""
    music = decode(path)[int(round(skip * RATE)):]
    at = int(round(start * RATE))
    if at < 0:
        music, at = music[-at:], 0
    out = np.zeros((total, 2))
    n = max(0, min(len(music), total - at))
    out[at:at + n] = music[:n] * volume
    if (skip or start < 0) and n:   # entered in the middle of the file: no click
        fade = min(n, int(0.02 * RATE))
        out[at:at + fade] *= np.linspace(0, 1, fade)[:, None]
    return out


def bed_level(levels, t, hop=0.01):
    """The music's level around a cue: the median window in the second before it, or None where it is silent."""
    end = max(t, 0.5)
    a, b = int(max(0.0, end - 1.0) / hop), max(1, int((end - 0.05) / hop) + 1)
    part = levels[a:b]
    if not len(part):
        return None
    level = float(np.median(part))
    return level if level > BED_FLOOR else None


def sounding_share(x):
    """The share of 400 ms blocks with any sound in them: low for a sparse effects stem."""
    w = int(0.4 * RATE)
    blocks = [np.abs(x[i:i + w]).max() for i in range(0, max(1, len(x) - w + 1), w)]
    return float(np.mean(np.array(blocks) > db(-60)))


class Timeline:
    def __init__(self, events, quant, music=None):
        self.events = events
        self.quant = quant
        self.music = music

    def on_music(self, bar, beat):
        if not self.music:
            fail('a cue with "bar" or "beat" needs --beats beats.json')
        beats = self.music['beats']
        i = (beat or 1) - 1
        if bar is not None:
            i += self.music['downbeat'] - 1 + (bar - 1) * self.music['meter']
        if not 0 <= i < len(beats):
            where = f'bar {bar} beat {beat or 1}' if bar is not None else f'beat {beat}'
            fail(f'{where} is beat {i + 1}, outside the {len(beats)} beats of the music')
        return float(beats[i])

    def snap(self, t):
        return np.ceil(t * self.quant - 1e-6) / self.quant if self.quant else t

    def event_meta(self, name):
        if name not in self.events:
            fail(f'unknown event "{name}"')
        val = self.events[name]
        return val if isinstance(val, dict) else {'name': name, 't': float(val)}

    def event(self, name):
        return self.snap(self.event_meta(name)['t'])

    def time(self, value):
        return self.event(value) if isinstance(value, str) else float(value)

    def cue_time(self, cue, name_key='event', time_key='at'):
        if name_key in cue:
            meta = self.event_meta(cue[name_key])
            base = self.snap(meta['t'])
            # Move-peak auto sync along visual ease curve when whoosh/swish cites event with dur+ease and aligns at peak
            role = cue.get('role')
            if role in ('whoosh', 'swish') and 'offset' not in cue and cue.get('align', 'auto') in ('auto', 'peak'):
                dur_ev = float(meta.get('dur', 0.0) or 0.0)
                ease = meta.get('ease')
                if dur_ev > 0.05 and ease in EASE_PEAK:
                    base += dur_ev * EASE_PEAK[ease]
        elif 'bar' in cue or 'beat' in cue:
            base = self.on_music(cue.get('bar'), cue.get('beat'))
        else:
            base = float(cue[time_key])
        return base + cue.get('offset', 0)


def label(cue):
    if 'event' in cue:
        return cue['event']
    if 'bar' in cue:
        return f'bar {cue["bar"]}' + (f'.{cue["beat"]}' if 'beat' in cue else '')
    return f'beat {cue["beat"]}' if 'beat' in cue else ''


def add_bed(out, cue, sound, level, when, length):
    start = when.cue_time(cue)
    if 'to_event' in cue:
        stop = when.time(cue['to_event'])
    elif 'to_bar' in cue:
        stop = when.on_music(cue['to_bar'], cue.get('to_beat'))
    else:
        stop = float(cue.get('to', length))
    n = int((stop - start) * RATE)
    if n <= 0:
        fail(f'bed {cue["file"]} ends before it starts')
    skip = int(cue.get('from', 0) * RATE)
    source = sound[skip:] if skip < len(sound) else sound
    body = np.tile(source, (n // max(1, len(source)) + 1, 1))[:n]
    gain = np.full(n, db(level))
    if cue.get('env'):
        points = sorted((when.time(t), d) for t, d in cue['env'])
        times = start + np.arange(n) / RATE
        gain *= db(np.interp(times, [p[0] for p in points], [p[1] for p in points]))
    fade_in = int(cue.get('fade_in', 0.5) * RATE)
    fade_out = int(cue.get('fade_out', 1.0) * RATE)
    if fade_in + fade_out > n:
        fade_in = int(n * fade_in / (fade_in + fade_out))
        fade_out = n - fade_in
    if fade_in:
        gain[:fade_in] *= np.linspace(0, 1, fade_in) ** 2
    if fade_out:
        gain[-fade_out:] *= np.linspace(1, 0, fade_out) ** 2
    at = int(start * RATE)
    if at < 0:
        body, gain, at = body[-at:], gain[-at:], 0
    fit = max(0, min(len(body), len(out) - at))
    if fit:
        out[at:at + fit] += body[:fit] * gain[:fit, None]
    print(f'BED {start:6.2f}-{stop:5.2f}  {level:+5.1f} dB  {os.path.basename(cue["file"])[:60]}')


def main():
    ap = argparse.ArgumentParser(prog='mix.py', description=__doc__.splitlines()[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cues')
    ap.add_argument('out')
    ap.add_argument('--lib', action='append', required=True)
    ap.add_argument('--events')
    ap.add_argument('--len', type=float)
    ap.add_argument('--gain', type=float, default=0.0)
    ap.add_argument('--quant', type=float, default=0.0)
    ap.add_argument('--voice')
    ap.add_argument('--duck', type=float, default=None,
                    help=f'dB the music and effects go down under the voice (default: enough for the voice to stand '
                         f'{VOICE_LEAD:g} dB over the music, 4 to 18; 9 without --music)')
    ap.add_argument('--voice-carve', action='store_true', help='Also apply gentle 2.4 kHz presence dip under speech')
    ap.add_argument('--beats')
    ap.add_argument('--music', help='Music track: set each cue over it, not at a fixed level')
    ap.add_argument('--music-volume', type=float, default=1.0, help='The music\'s "volume" in project.json (default 1)')
    ap.add_argument('--full-mix', action='store_true', help='Include the music (ducked) and the voice in the output')
    ap.add_argument('--context', default='balanced', choices=list(ROLES_BY_CONTEXT.keys()), help='Level & restraint profile')
    ap.add_argument('--vary', action='store_true', help='Auto micro-vary repeated identical SFX takes')
    ap.add_argument('--room', type=float, default=0.0, help='Shared dark room send mix (0..0.3, sub kept dry)')
    ap.add_argument('--lufs', type=float, default=None, help='Normalize to this integrated loudness (full mix: -14)')
    ap.add_argument('--tp', type=float, default=CEILING, help='4x True Peak ceiling in dBTP (default -1.0)')
    opt = ap.parse_args()
    if opt.full_mix and not (opt.music or opt.voice):
        ap.error('--full-mix needs --music or --voice')

    role_table = ROLES_BY_CONTEXT[opt.context]
    over_table = OVER_MUSIC_BY_CONTEXT[opt.context]
    files, meta_by_file = library(opt.lib)
    raw_events = json.load(open(opt.events, encoding='utf8')) if opt.events else []
    events = {e['name']: e for e in raw_events}
    grid = json.load(open(opt.beats, encoding='utf8')) if opt.beats else None
    when = Timeline(events, opt.quant, grid)
    length = opt.len or (events['end']['t'] if 'end' in events else None) or 20.0
    total = int(length * RATE)
    out = np.zeros((total + 4 * RATE, 2))
    send = np.zeros_like(out)   # one shared room, fed by every cue: no reverb on reverb
    music = levels = None
    if opt.music:
        music = place_music(opt.music, total, opt.music_volume,
                            float((grid or {}).get('start', 0.0)), float((grid or {}).get('from', 0.0)))
        levels = window_lufs(music)
    decoded, placed, outside = {}, [], []
    last_rr = {}
    seen_counts = {}
    rng = np.random.default_rng(42)

    for cue in json.load(open(opt.cues, encoding='utf8')):
        role = cue.get('role')
        if role is not None and role not in role_table:
            fail(f'unknown role "{role}"; use one of {", ".join(role_table)}')
        level = cue.get('db', role_table[role][0] if role else None)
        if level is None:
            fail(f'cue {json.dumps(cue)} needs "db" or "role"')

        # Round-robin variants ("files": [...]) preventing immediate consecutive duplicate
        if 'files' in cue and isinstance(cue['files'], list) and cue['files']:
            pool = [pick_file(files, pat, 0) for pat in cue['files']]
            rr_key = '|'.join(cue['files'])
            prev_i = last_rr.get(rr_key, -1)
            next_i = (prev_i + 1) % len(pool)
            last_rr[rr_key] = next_i
            path = pool[next_i]
        else:
            path = pick_file(files, cue['file'], cue.get('pick', 0))

        if path not in decoded:
            raw = decode(path)
            decoded[path] = raw / (np.abs(raw).max() + 1e-9)

        seen_counts[path] = seen_counts.get(path, 0) + 1
        do_vary = bool(cue.get('vary', opt.vary))
        pitch = float(cue.get('pitch', 1.0))
        gain_jit = 0.0
        if do_vary and seen_counts[path] > 1:
            pitch *= float(2.0 ** (rng.uniform(-0.45, 0.45) / 12.0))
            gain_jit = float(rng.uniform(-0.9, 0.9))

        sound = speed(decoded[path], pitch)
        ev_meta = when.event_meta(cue['event']) if 'event' in cue else {}

        # Low-pass: cue explicit override OR gentle distance air absorption from event `dist` (0..1)
        lp_hz = cue.get('lp')
        dist = float(cue.get('dist', ev_meta.get('dist', 0.0)) or 0.0)
        if not lp_hz and dist > 0.1:
            lp_hz = 16000.0 - 11500.0 * min(1.0, dist)
        if lp_hz:
            sound = filtered(sound, lp_hz, 'lowpass')

        hp_hz = cue.get('hp') or (DEFAULT_ROLE_HP.get(role) if opt.context != 'legacy' else None)
        if hp_hz:
            sound = filtered(sound, hp_hz, 'highpass')

        if cue.get('type') == 'bed':
            add_bed(out, dict(cue, file=path), sound, level, when, length)
            continue

        if cue.get('dur'):
            sound = sound[:int(cue['dur'] * RATE)].copy()
            fade = min(len(sound), int(0.08 * RATE))
            sound[len(sound) - fade:] *= np.linspace(1, 0, fade)[:, None]

        pan = float(cue.get('pan', ev_meta.get('pan', 0.0)) or 0.0)
        pan = float(np.clip(pan, -0.85, 0.85))
        sound = sound * np.sqrt(2) * np.array([np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)])

        beat = when.cue_time(cue)
        over = bed = None
        held = False
        if levels is not None and 'db' not in cue and (role in over_table or 'over' in cue):
            over = float(cue.get('over', over_table.get(role)))
            bed = bed_level(levels, beat)
        if bed is not None:
            # the cue's own loudest 50 ms lands `over` dB from the music around it (under it when negative)
            loudest = float(window_lufs(sound).max())
            level = bed + over - loudest
            ceiling = -1.0 - amp_to_db(sound)
            if level > ceiling:   # a short sound over loud music: held at -1 dBFS, so it lands lower
                level = ceiling
                over = level + loudest - bed
                held = True
        sound = sound * db(level + gain_jit)

        # Sync anchor: prefer measured sounds.json landmark when present, else signal landmarks
        align = cue.get('align', 'auto')
        chosen = align == 'auto'
        s_meta = meta_by_file.get(os.path.normpath(path))
        marks = landmarks(sound)
        if chosen and s_meta and 'sync' in s_meta:
            anchor = int(round(float(s_meta['sync']['at']) / pitch * RATE))   # a higher pitch plays shorter
            align = s_meta['sync'].get('meets', 'start')
        else:
            if chosen:
                align = role_table[role][1] if role else guess_align(marks)
            if align not in marks:
                fail(f'unknown align "{align}"; use auto, start, arrive, peak or end')
            anchor = marks[align]

        if not 0 <= beat < length:
            outside.append((beat, label(cue), os.path.basename(path)))
        first = int(beat * RATE) - anchor
        if first < 0:
            sound, anchor, first = sound[-first:], anchor + first, 0
        fit = max(0, min(len(sound), len(out) - first))
        out[first:first + fit] += sound[:fit]
        if opt.room > 0 and (opt.context != 'legacy' or dist > 0.15):
            send[first:first + fit] += sound[:fit] * min(0.35, opt.room * (1.0 + 1.2 * dist))
        placed.append({'t': beat, 'align': align, 'auto': chosen, 'event': label(cue), 'name': os.path.basename(path),
                       'role': role, 'db': level, 'actual': (first + anchor) / RATE, 'varied': do_vary,
                       'over': over if bed is not None else None, 'held': held})

    out, send = out[:total] * db(opt.gain), send[:total] * db(opt.gain)
    if send.any():
        out = out + room_reverb(send, mix=1.0) - send   # the room's sound only, once

    speaking = depth = None
    power = lambda x, at: 10 * np.log10(np.mean(x[at] ** 2) + 1e-12)
    if opt.voice:
        v_arr = decode(opt.voice)
        speaking = speech(v_arr)
        said = spoken(speaking, total)
        depth = opt.duck
        if depth is None:
            depth = 9.0
            if music is not None and said.any():   # lower the music until the voice stands VOICE_LEAD dB over it
                voice_now = np.zeros((total, 2))
                voice_now[:min(total, len(v_arr))] = v_arr[:total]
                depth = float(np.clip(VOICE_LEAD - (power(voice_now, said) - power(music, said)), 4.0, 18.0))
        gain = ducking(speaking, total, depth)
        out *= gain[:, None]
        if opt.voice_carve:
            out = voice_carve_duck(out, v_arr, sr=RATE, broadband_db=0.0, dip_db=-3.5)

    voice_lead = None
    if opt.full_mix:
        under = music
        if under is not None and opt.voice:
            under = under * gain[:, None]
            if opt.voice_carve:
                under = voice_carve_duck(under, v_arr, sr=RATE, broadband_db=0.0, dip_db=-3.5)
        if under is not None:
            out = out + under
        if opt.voice:
            voice = np.zeros((total, 2))
            voice[:min(total, len(v_arr))] = v_arr[:total]
            out = out + voice
            if under is not None and said.any():
                voice_lead = power(voice, said) - power(under, said)

    # Fade what still rings at the end, but never a cue's attack: a logo sting near the end stays whole.
    last = max((p['actual'] for p in placed), default=0.0)
    tail = total - max(total - int(0.6 * RATE), int((last + 0.1) * RATE))
    tail = min(total, max(tail, int(0.015 * RATE)))
    if tail > 0:
        out[total - tail:] *= np.linspace(1, 0, tail)[:, None]

    skipped = None
    lufs = opt.lufs
    if lufs is not None and music is not None and not opt.full_mix:
        skipped = 'the levels follow the music; --lufs would move them off it'
        lufs = None
    if lufs is not None and not opt.full_mix:
        now = measure_loudness(out, sr=RATE)['integrated_lufs']
        if lufs - now > 6 and sounding_share(out) < 0.5:
            skipped = (f'a sparse effects stem ({now:.1f} LUFS): reaching {lufs:g} would push the cues up '
                       f'{lufs - now:.0f} dB, so they keep their role levels. Normalize the full mix instead')
            lufs = None
    if lufs is not None:
        out = normalize_lufs(out, sr=RATE, target_lufs=lufs, ceiling_db=opt.tp)
        short = lufs - measure_loudness(out, sr=RATE)['integrated_lufs']
        if short > 0.5:   # the limiter took some of it: once more
            out = limit_true_peak(out * db(min(short, 3.0)), sr=RATE, ceiling_db=opt.tp)
    else:
        out = limit_true_peak(out, sr=RATE, ceiling_db=opt.tp)

    write_wav(opt.out, out, sr=RATE, bits=24)
    report(placed, outside, out, length, speaking, depth, opt)
    if skipped:
        print(f'WARNING: --lufs skipped: {skipped}')
    if opt.music and not opt.full_mix:
        print(f'effects only: keep {os.path.basename(opt.music)} in project.json with volume {opt.music_volume:g}')
    if voice_lead is not None:
        print(f'voice: {voice_lead:+.1f} dB over the music while it speaks'
              + (' (WARNING: under 6 dB, lower --music-volume or raise --duck)' if voice_lead < 6 else ''))


def report(placed, outside, out, length, speaking, depth, opt):
    placed.sort(key=lambda p: p['t'])
    worst = 0.0
    for p in placed:
        off = (p['actual'] - p['t']) * 1000
        worst = max(worst, abs(off))
        print(f"{p['t']:6.3f}s  {p['event'][:14]:14s} {p['align'] + ('*' if p['auto'] else ''):7s} {off:+6.1f} ms  {p['name'][:58]}"
              + (f"  {abs(p['over']):.1f} dB {'over' if p['over'] >= 0 else 'under'} the music"
                 + (' (held at -1 dBFS)' if p['held'] else '')
                 if p['over'] is not None else ''))

    peak = 20 * np.log10(np.abs(out).max() + 1e-9)
    tp = true_peak_dbtp(out)
    loud = measure_loudness(out, sr=RATE)
    print(f'sync: {len(placed)} cues, worst offset {worst:.1f} ms (1 frame @ 24fps = 41.7 ms), '
          f"peak {peak:.1f} dBFS, {tp:.1f} dBTP, {loud['integrated_lufs']:.1f} LUFS, LRA {loud['loudness_range_lu']:.1f} LU (* = auto align)")
    if speaking is not None:
        print(f'voice: music and effects lowered {depth:.1f} dB while it speaks, from 0.12 s before it and through '
              f'pauses under 0.45 s ({speaking.mean() * 100:.0f}% of the voice file is speech)')

    for t, event, name in outside:
        print(f'WARNING: cue at {t:.3f} s ({event or "at"}, {name[:40]}) is outside 0-{length:.3f} s, so it is cut or silent')

    start = 0
    for n in range(1, len(placed) + 1):
        if n < len(placed) and placed[n]['name'] == placed[start]['name']:
            continue
        varied = all(p['varied'] for p in placed[start + 1:n])
        if n - start >= 5 and not varied and placed[start]['role'] not in ('tick', 'key'):
            print(f"WARNING: {placed[start]['name'][:40]} plays {n - start} times in a row from {placed[start]['t']:.2f} s; "
                  'use "files":[...] or --vary to avoid machine-gunning')
        start = n

    for role, gap in CLOSEST.items():
        times = [p['t'] for p in placed if p['role'] == role]
        close = [(a, b) for a, b in zip(times, times[1:]) if (b - a) * 1000 < gap]
        if close:
            a, b = close[0]
            print(f'WARNING: {len(close)} pairs of {role} cues are closer than {gap} ms and blur together '
                  f'(first at {a:.3f} s, {(b - a) * 1000:.0f} ms apart)')

    # Restraint & over-spotting guards against AI swoosh/click bloat
    if length >= 3.0 and opt.context in ('music-led', 'launch'):
        non_key = [p for p in placed if p['role'] not in ('click', 'key', 'tick', 'hover', 'ambience')]
        rate_10s = len(non_key) * (10.0 / length)
        if rate_10s > 2.5:
            print(f'WARNING [restraint]: {len(non_key)} prominent cues in {length:.1f} s ({rate_10s:.1f}/10 s) for a music-led mix; '
                  'launch films show about 0.2-1.3 prominent ones per 10 s: drop routine whooshes and hits and let the music carry cuts')
        whooshes = [p for p in placed if p['role'] == 'whoosh']
        if len(whooshes) >= 4 and len(whooshes) / length > 0.35:
            print(f'WARNING [whoosh fatigue]: {len(whooshes)} whooshes in {length:.1f} s; reserve whooshes for major screen transitions')

    if not placed:
        return
    times = np.array([p['t'] for p in placed])
    moments = [(placed[0]['t'], 'the first sound')]
    loud_cue = max(placed, key=lambda p: p['db'])
    moments.append((loud_cue['t'], f"the loudest cue ({loud_cue['name'][:30]}, {loud_cue['db']:+.0f} dB)"))
    per_second = [((times >= t) & (times < t + 1)).sum() for t in times]
    busy = int(np.argmax(per_second))
    moments.append((times[busy], f'the busiest second ({per_second[busy]} cues)'))
    edges = np.concatenate([[0.0], times, [length]])
    gap = int(np.argmax(np.diff(edges)))
    if edges[gap + 1] - edges[gap] > 2.5 and opt.context == 'sfx-only':
        moments.append((edges[gap], f'{edges[gap + 1] - edges[gap]:.1f} s with no sound (SFX-only cuts rarely leave > 2.5 s)'))
    if speaking is not None:
        over = [p for p in placed if speaking[min(len(speaking) - 1, int(p['t'] * 100))]]
        if over:
            top = max(over, key=lambda p: p['db'])
            moments.append((top['t'], f"the loudest cue over the voice ({top['name'][:30]}): is the word still clear?"))
    grouped = {}
    for t, why in moments:
        grouped.setdefault(round(float(t), 2), []).append(why)
    print('listen by ear:')
    for t, why in list(grouped.items())[:5]:
        print(f'  {t:6.2f}s  {"; ".join(why)}')


if __name__ == '__main__':
    main()
