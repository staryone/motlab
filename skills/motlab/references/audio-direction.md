# Audio direction: restraint, hierarchy, sync and specificity

You cannot hear the video you are making. This guide applies film spotting, psychoacoustics, UI sound standards and
measurements of 39 professional motion videos so audio reinforces the picture instead of fighting it with constant loud
swooshes and repetitive clicks. `sound-and-music.md` covers the tools and file workflow; `direction.md` covers picture
motion.

---

## 1. Restraint: when NOT to add a sound effect

The fastest signal of amateur AI audio is **"every move gets a sound"**: a loud whoosh on every slide, a pop on every word,
nothing left silent.

- **Let the music carry routine cuts.** Across 35 music-led motion films measured in `earshot`'s study, **21 had no
  standalone SFX louder than the music**, and the rest used only **1 to 4 prominent effects per video (0.2 to 1.3 per
  10 seconds)**. Eight of nine hard cuts fell near a musical onset, most on the eighth-note grid. When music is present
  with clear drums or pulse, cut the picture to its bars/beats (`beats.py`) and leave routine cuts alone.
- **Walter Murch's Law of Two-and-a-Half.** A viewer cleanly parses at most **two to three distinct layers** of similar
  character at once (such as *voice + music + one accent*). Stacking *voiceover + busy synth track + swoosh + typing +
  chime* collapses into fatiguing noise.
- **Group rapid micro-moves (stagger rule).** When 5 cards, bullets or icons cascade in over 0.6 s (`stagger`), do not
  fire 5 loud identical pops. Either carry them cleanly on music alone, or place a subtle ascending pulse only at a calm
  cadence (`>= 120-200 ms` apart, `-18` to `-26 dB`, varied pitch/takes) or score only the final lock-in.
- **Hold back for the payoff (*stop-downs*).** Silence is the sharpest spotlight. Cutting the music and beds to near-silence
  (`-15 dB` or clean gap) for **0.15 to 0.45 s** right before a reveal or logo sting makes a normal-level impact feel
  massive without raising volume. Use one or two per video, not on every scene.
- **Avoid digital dead air between cuts.** In a music-less (`sfx-only`) piece, pure sample zeros between scenes read like
  a broken track; fill pauses with an ultra-quiet room or air tone (`-32` to `-38 LUFS`), and keep accidental silent
  gaps below `0.5 s`. Open the video with sound within `0.05` to `0.45 s` (no cold dead intro).

---

## 2. Context decides the sound plan

| Context | Sonic role of SFX | Target accent density | Strict avoidances |
|---|---|---|---|
| **Music-led promo / launch ad** | Structural punctuation only: big scene shifts, key reveals (`stop-down -> hit`), hero UI presses, end logo sting. | `0.2 - 1.3` prominent hits per `10 s` (often 2–5 total). | Adding a whoosh to every cut; bright high-passed hiss sweeps competing with hats/melody. |
| **Voiceover / explainer / SaaS** | Voice sits undisturbed (`1-4 kHz` clear). SFX fill pauses between clauses or sit warmly under speech (`-2..-8 dB` trim). | Sparse, gap-aligned; never strike over key brand words. | Sharp bright clicks/dings/typing overlapping consonants; loud `-4 dBFS` hits or un-carved music. |
| **Effects-only showcase (no music)** | Carries physical pacing, momentum and texture (`ref_2` model). Wide contrast via deliberate `0.15-0.45 s` stop-downs. | `0.8 - 1.6 / s` during active action bursts, spaced by calm holds (`LRA 8-12 LU`). | Static wall-to-wall noise with no silence contrast; long muddy reverb tails blurring quick cuts. |
| **UI / app walkthrough** | Functional tactile feedback (`tap`, `toggle`, `confirm`, `error`). One cohesive palette (`synth_sfx.py --pack`). | One cue per genuine user interaction; skip hover/micro-scroll noise. | Oversized cinematic booms/lasers; wet concert hall reverb; identical repeated samples (*machine-gunning*). |
| **3D / physical scene (Blender / Three.js)** | Material-faithful foley scaled to object mass (`pitch ~ 1/sqrt(len)`), camera distance (`dist -> LP + room`) and pan. | Matches visible contact and hero camera sweeps. | Plastic UI bloops on heavy stone/metal; louder hits that only raise gain without brightening impact transient. |
| **Talking-head / documentary footage** | Invisible continuity: room tone fill across cuts (`cut_pauses.py`), gentle `15-30 ms` fades, ultra-quiet lower-third ticks. | Minimal (`<= 2` subtle UI graphics cues per segment). | Artificial swooshes on face jump-cuts; dropping room tone to digital zero during pauses. |

---

## 3. Specificity: what sounds work vs amateur clichés

Measured across 39 professional motion videos (`earshot/docs/motion-sfx-study.md`) and Material Design / *Designing Sound*
principles: **pro effects are short, dry, band-limited, near-mono and materially motivated.**

- **Avoid stock clichés.** Leave out movie explosions, brass *braams*, camera shutters on vector motion, random marimba
  notes as UI clicks, dramatic reverse-sucks on minor slides, and harsh white-noise whooshes centered at `1-4 kHz`.
- **Use warm, low-bodied motion whooshes (`whoosh_big`).** For camera/panel sweeps, **> 80% of pro whoosh energy lives
  below 150–250 Hz** (filtered pink noise + soft downward pitch pass), with upper air kept `-20` to `-30 dB` down. Save
  bright thin `swish` sweeps (`2-8 kHz`, `0.12-0.18 s`) for fast, lightweight elements crossing the screen.
- **Dry and near-mono for punch (`tail <= 0.12`).** Keep clicks, UI pops, transitions and logo hits dry and mostly centered
  (`side 12-30 dB` below mid). Reserve wide stereo decorrelation (`width`, `reverb`) for shimmers, pads and ambient beds,
  checking mono fold-down loss (`<= 3 dB`) because phone speakers sum stereo to mono.
- **Shape materials physically (`t_d` & brightness).**
  - Material ring time (`t_d / f`): rubber & wood die quickly (`t_d ~ 3`), stone/hollow wood resonate mid-low, glass
    (`t_d ~ 120`) and steel (`t_d ~ 400`) ring clear at upper modes (`synth_sfx.py --recipe modal_*`).
  - **Force changes timbre, not just volume:** a harder impact needs a sharper contact `crack` (`2-12 ms`) and brighter upper
    partials, plus micro-rattle chatter when striking hard solids.
- **Match semantics cleanly (Material Design 2 & Brewster Earcons):**
  - Positive / open / toggle-on / step-up: **rising** intervals (`C major pentatonic` or project key so nothing clashes with music).
  - Negative / close / back: **falling** gentler intervals (`-1..-6 dB` softer); errors carry brief controlled roughness
    (`40-80 Hz` flutter), never piercing sirens.
- **Never trigger an identical take consecutively (anti-machine-gun).** Frequent cues (`typing`, `steps`, `pops`, `ticks`)
  require 4–6+ distinct takes or deterministic micro-variation (`mix.py` `"files": [...]` or `"vary": true`: `±0.4`
  semitones, `±1 dB`, slight cutoff shift). Note also timing jitter on typing (`62-150 ms`, median `~87 ms`, `< 2 kHz`
  cleared `-30 dB`).

---

## 4. Loudness hierarchy & frequency space

Never balance sound effects by hitting `-4` or `-9 dBFS` full-scale peaks across everything. Set levels by **BS.1770
perceived loudness** and relative stems:

| Layer / Role | Target level in full mix | Role relative to mix / bed | Frequency & processing rules |
|---|---|---|---|
| **Master output (Web/Social)** | **`-14 LUFS`** integrated (`-16..-9 LUFS` window), **`<= -1.0 dBTP`** true peak, LRA `3-8 LU`. | Master limit last; leaves `1 dB` safety margin for AAC/MP3 encoder overshoot. | High-pass master sub rumble at `22-25 Hz`; 4x true-peak limiter (`mix.py --lufs -14 --tp -1`). |
| **Voiceover / Dialogue** | **`-16 LUFS`** while active (peaks `-12..-6 dBFS`). | **0 dB Reference Anchor.** Everything else yields to speech clarity. | Keep `1-4 kHz` consonants clear; light de-ess if bright UI cues share the scene. |
| **Hero Impact / Stop-Down Hit** | Peak at `-6..-10 dBFS` *(rare: 1–3 per video)*. | `+6` to `+12 dB` briefly over music (`t20 ~ 60 ms`), or at body level in a stop-down. | 4-layer stack (`crack + modal/punch body + clean sub + short room`); add 2nd/3rd sub harmonics (`-14 dB`) so laptops/phones hear the weight (`>= 400 Hz`). |
| **Motion Whoosh / Riser** | `-18` to `-14 dBFS` peak (warm low focus). | `+3` to `+8 dB` gently over music bed; swells down smoothly before any landing hit (`~80 ms` clear). | Carve `1-4 kHz` if speech is active; roll off sub mud `< 150 Hz` on risers. |
| **UI (`click`, `tick`, `pop`, `tap`)** | `-20` to `-28 dBFS` peak; `hover` `6-10 dB` softer still. | `-10` to `-16 dB` under music peaks; lowered another `2-6 dB` under voiceover. | High-pass `< 120-200 Hz` (`typing < 2 kHz`) so low end never turns muddy; trim dead silence before frame 0 (`Kaaresoja 2016`). |
| **Music Bed** | `-17..-20 LUFS` standalone; **`-22..-28 LUFS` under voice**. | Carries the edit groove; duck `-6..-9 dB` + gently dip `2-4 kHz` (`-3 dB`) during active VO. | Single continuous track (or bar-edited seamlessly); end at body level or with a clean `0.3-2.5 s` button/chord ring-out. |
| **Ambience / Room Tone** | **`-28` to `-38 LUFS`**. | Felt only when absent; `8-16 dB` under dialogue/foreground. | High-pass `< 100-120 Hz` to keep sub-bass strictly clear for kick/impacts. |

When mixing an **effects-only stem WAV** via `mix.py` to stack later against music in `project.json`, aim the exported SFX
track around **`-20 LUFS` integrated with true peak `<= -2.0 dBTP`** (`--lufs -20 --tp -2`) so it does not shout over
music at `volume: 0.6`.

---

## 5. Music sync, phrasing & motion math

1. **Detect structure before cutting (`beats.py`).** `beats.py` writes `beats`, `bars`, `rise`, plus phrase groupings
   (`phrases`: 4/8-bar spans) and `sections` (`intro`, `groove`, `build`, `drop`, `breakdown`, `outro`). Plan scene cuts on
   `bars` / `phrases` and place the payoff change on `drop` or `rise`.
2. **Edit track length by whole bars, never random fades (`beats.py cut`).** Remove integer multiples of 4/8 bars from
   a mid-song transition with an equal-power crossfade on bar lines so the track hits exact video duration while keeping
   its natural **ending**.
3. **Sync Formula (`wyzowl/sfx-kit` & `ITU-R BT.1359`):**
   $$\text{start} = t_{\text{moment}} - \text{sync.at}$$
   - **`instant`** (`hit`, `pop`, `click`, `tap`): `sync.at` sits on its attack/peak; place on the visual impact frame (or
     at most 1 frame early/late; audio arriving `> 45 ms` *before* picture is noticed faster than audio `> 125 ms` *after*).
   - **`move-peak`** (`whoosh`, `swish`): `sync.at` aligns with the animation's **peak velocity frame**:
     - `ease-out` (fast start): peak at **`0.25 * dur`** (`t + 0.25 * dur`)
     - `ease-in-out` (symmetric): peak at **`0.50 * dur`** (`t + 0.50 * dur`)
     - `ease-in` (fast exit into cut): peak at **`0.75 * dur`** (`t + 0.75 * dur`)
   - **`arrival`** (`riser`, `reverse`, `zip-up`): `sync.at` is its **end** (`dur`); ends at cut frame `0..+20 ms`, then
     cuts or ducks into stop-down / hit.
   - **`action-start`** (`typing`, `swipe`, `countup`): `sync.at = 0`, begins with the first frame of motion.
4. **Bridging 2D / 2.5D / 3D Motion (`EVENTS` -> `mix.py`):** Scenes built with `camera3d.js` or `lookdev2d.js` know
   screen position (`x in [-1, 1]`), depth (`dist in [0, 1]`), easing curve and motion span. Writing optional metadata on
   `window.EVENTS`:
   ```js
   window.EVENTS = [
     { name: 'panel-glide', t: 1.20, dur: 0.55, ease: 'ease-out', pan: -0.35, dist: 0.2 },
     { name: 'hero-lock',   t: 3.60, ease: 'instant', pan: 0, dist: 0.05, intensity: 'hero' }
   ];
   ```
   lets `mix.py` automatically match `move-peak`, pan smoothly (`±0.4` max for readability), and soften/reverb distant
   elements while keeping hero impacts tight and dry.

---

## 6. Pre-ship Audio QC (`audio_check.py` & optional `earshot`)

Run **`python scripts/audio_check.py`** before opening the viewer (`motlab edit`), just as `motlab check` audits motion:

1. Run `python3 scripts/audio_check.py <video>/audio/sfx.wav --events events.json --context music-led --readout --audition <video>/out/audition.html`
   and check the **final combined audio** (`<video>/out/<name>.mp4` or mixed bounce with `--film`).
2. Fix every critical flag (`CLIP`, `DC`, `CLICK`, `CUT_TAIL`, `COLD_OPEN > 0.5s`, `TRUE_PEAK > -1.0 dBTP`, `MONO_LOSS > 3 dB`,
   `VOICE_MASKING`, or `OVER_SPOTTING` density warnings). Read the **10-band octave table** (`31 Hz–16 kHz`) to confirm
   low-bodied whooshes don't mud 250 Hz, UI typing has nothing below 1.5 kHz, and 50/60 Hz mains hum isn't creeping in.
3. If the user has **earshot** (`motlab doctor` shows `earshot: ok`), run `audio_bridge.py earshot-critique` (or `earshot critique`)
   to add model-based `p_real` realness and music-presence scoring. Always hand the user the HTML audition sheet or the
   exact `listen by ear` timestamps to approve subjectively.
