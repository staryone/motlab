# Sound effects, voiceover and music

Read [`audio-direction.md`](audio-direction.md) first: when to leave motion silent so music carries the cut, how loud each role belongs, ease-matched `move-peak` sync, and what to avoid so audio feels intentional rather than over-swooshed. Sound can be built with the first version or added later, once the user has music and effects. Any revision that moves a beat moves the sound with it, so run the mix again after timing changes.

## Effects: `scripts/mix.py`

### 1. Take the beats from the page

Never type beat times into the mix by hand. Give each scene a `window.EVENTS` list made from the same constants that
drive its animation, for example `[{ name: 'card.open', t: T.cardOpen }, ...]`, and include beats that are computed
(every step of a sequence, every landing, every word of a headline). Export it with
`motlab events page.html events.json`. A cue that names `"event": "card.open"` then follows the animation when it is
re-timed. `EVENTS` times are per scene: for cues across several scenes, add each scene's start in the video. That is
the end of the scene before it, less the length of a shader transition into it (not a layer transition), so not the sum
of the `TOTAL`s before it when there are transitions. The page itself gets it as `window.SCENE_START`, but only once
`renderAt` runs, so `EVENTS` cannot use it.

When the animation holds poses (8 or 12 a second), pass the same number as `--quant`: each event moves to the start of
the pose in which its change is first visible.

### 2. Find the sounds

A sound named for what it is can still be something else: a search for "coin" brings back music loops called "Coin",
keys and cutlery. You cannot hear, so **check every recording you searched for or downloaded with `motlab sfx` before it
goes into the video**, and say such a sound is right only when it passed. Do not check short synth and UI sounds with
it (the ones `synth_sfx.py` writes, a tick, a pop, a shutter, a made whoosh): CLAP was trained on recordings, and in
tests it passed none of them, the sample project's `tik.wav` and `whoosh.wav` included. Pick those by name and by
their onset and length in `mix.py`'s printout.

- Ask whether the user has a sound library, or look for folders of WAV files on the machine. Run `motlab sfx` on the
  folder with the sound you need to shortlist it by what the files actually are, then copy the matches this video uses
  into its folder. Recorded libraries sound richest, but read their licence for this kind of use.
- For recorded sounds, `python3 scripts/get_sfx.py search "soft whoosh" --max 2` searches Openverse (CC0 by default;
  `--license commercial` adds CC BY, which needs a credit). It needs no key and no paid service. CC BY-SA and BY-ND
  never come back: under CC 4.0, sound synced to video is an adapted work, so SA would put the video under the same
  licence and ND forbids it. Download five to ten candidates per sound into a folder outside the video with
  `python3 scripts/get_sfx.py get <id> ... --out sounds/candidates/coin`, check them, then
  `python3 scripts/get_sfx.py keep --matches sounds/candidates/coin/scores.json --out <video>/audio/sfx`, which copies
  the matches with their credit lines. Without a key Openverse allows 20 requests a minute and 200 a day. Most results
  are Freesound's MP3 previews, which are fine for UI sounds and whooshes. Ask before downloading, and tell the user
  which sounds need a credit.
- Choose the source by the kind of sound, and prefer a named licence. A physical thing (a coin, water, wood, keys,
  footsteps) comes best from a recording, or from ElevenLabs when the user has it connected and asks. A designed sound
  (riser, impact, sub bass, notification ding, logo sting) can be made in code. In one blind test (2026-12-12, one 16 s
  ad, one listener) the pick was ElevenLabs for a coin, a water plop and ticks, code-made sounds for the ding, riser,
  hit, sub and sting, and none of four whooshes. Take that as a starting point and let the user listen.
- Do not script downloads from other free sound sites: Mixkit's terms forbid mass downloading with scripts, Pixabay has
  no API for audio and refuses scripted requests, and Kenney's robots.txt turns AI agents away. The user can download
  from them by hand; run `motlab sfx` on the folder.
- With no library, `python3 scripts/synth_sfx.py sounds/` writes the nine starter 48 kHz WAVs (`whoosh`, `pop`, `tick`, `thud`, `shutter`, `riser`, `air bed`). For bespoke multi-layer, key-tuned or palette-matched cues (`minimal`, `warm`, `retro`, `cinema`), generate individual recipes or anti-machine-gun variation pools (`--recipe whoosh_big --ease ease-out`, `--recipe modal_wood --variants 5 --meta sounds/sounds.json`, `--recipe air_bed --dur 6` for seamless loops). Complex organic recordings (a coin, real footsteps, animals) still come best from real recordings checked with `motlab sfx`.
- If the user has optional external audio tools connected (`python3 scripts/audio_bridge.py probe` / `motlab doctor`, or ElevenLabs / earshot MCP tools in the session) and explicitly authorizes generating sounds or inspecting mixes, use those MCP tools directly or invoke `audio_bridge.py` cleanly. Paid APIs spend credits, so always ask first.

#### Checking with `motlab sfx`

```
motlab sfx sounds/candidates/coin --want "a coin dropped on a wooden table" --not "keys jangling,cutlery clinking" --json sounds/candidates/coin/scores.json
```

- `--want` is the sound in English, as a short caption of what is heard, whatever language the user asked in. Add a
  second `--want` for another way to say it ("a coin clinking on a hard surface").
- `--not` names the two to four sounds a wrong result would most likely be: other sounds made of the same material or
  by the same action (a coin: keys, cutlery, a bell; a door slam: knocking, a heavy impact; footsteps: knocking,
  clapping). On FSD50K, naming three of them cut the wrong sounds that passed from 23 to 6 of 891, and lost 2 of 99 right
  ones (`docs/cli.md`, Checking sound effects). Music, speech, noise and a list of common sounds are always rivals.
- Use `match` sounds. Leave `unsure` out unless nothing else passed, and then say so and give the user its file to
  listen to. `no` says what the sound was heard as, which helps the next search ("sounds most like music": add
  "foley" or "sfx" to the query, or `--max 3` for short sounds).
- If nothing matches, search with other words or another source before settling. Do not loosen `--want` until a
  candidate passes.
- The check says the sound is the right thing, not that it fits the video. Pass the matches on to the user to listen
  to in the viewer, with what was checked.
- The first run downloads the model, about 310 MB with WebGPU (half precision) or 160 MB on the CPU (`--cpu`): ask
  first, as with downloads.

On music: with the track's `beats.json` from `beats.py` (see [Timing to music](#timing-to-music)), pass
`--beats beats.json` and a cue can say `"bar": 5` (the first beat of bar 5, from 1), `"bar": 5, "beat": 3` (its third
beat) or `"beat": 12` (the twelfth beat of the track). A bed can end on `"to_bar"`.

### 3. Write the cues

`cues.json` has one entry per beat, for example `{"event": "card.open", "file": "pop", "role": "pop"}`. The header of
`mix.py` lists every field.

- `role` sets both headroom and alignment cleanly by `--context` (`balanced`, `music-led`, `voice-led`, `sfx-only` or `legacy`). Instead of pushing everything near full scale, modern presets keep hero accents impactful (`hit -8..-7`, `sting -9`, `sub -12`) while seating motion/UI softly underneath (`whoosh -19..-16`, `swish -20..-19`, `pop/tap/ui -24..-20`, `click/tick/key -27..-22`, `hover -33..-30`, `ambience -33..-30`). Pass `--context legacy` for the older peak levels (`hit -4`, `whoosh -9`, `ui -14`, `ambience -24`), or override any cue with `"db"`.
- With `--music`, the role no longer sets a fixed level: each cue is set against what the music is doing just before
  it, its own loudest 50 ms that many dB from the music. With `music-led` (and `balanced`) the effects sit inside the
  music, soft: `tap` -3, `click` -4, `whoosh` -4, `tick` -6, and only `hit` and `sting` (+3) and `sub` and `riser`
  (+2) come out over it. `voice-led` is 3 dB softer again. `--context launch` puts them over the music as punchy
  launch films do (`hit` +6.6, `whoosh` +7.8, `click` +5.4, `tick` 0; from medians in earshot's launch kit). In a
  blind test on a 16 s demo ad (2026-12-13) one listener picked the `music-led` levels over the launch levels and
  over all of them 4 dB softer; that is one ear on one ad, not a measurement of professional mixes. `"over": -6`
  changes one cue
  (negative is under the music), and `"db"` still sets a fixed level. A short sound over very loud music is held at
  -1 dBFS and printed as such.
- The anchor is the point of the sound placed on the beat: struck sounds on the moment they become audible (past any
  silence at the start of the file), a whoosh on its loudest point, a riser on its end. Without a role, `align` is
  `auto`: `start` if the sound peaks within 60 ms of becoming audible, `arrive` (first within 3 dB of the peak) if it
  is nearly full at least 100 ms before its peak, `peak` otherwise. Set `"align"` to `start`, `arrive`, `peak` or
  `end` to choose; the printout marks automatic choices with `*`. Cue files from before 2026-11-13 without `align`
  used `peak`; add `"align": "peak"` to keep that.
- `"files": ["tap_01.wav", "tap_02.wav", ...]` (or `"vary": true` / `--vary`) cycles variants or jitters pitch/gain so repeated UI/step hits never machine-gun.
- Visual `EVENTS` metadata (`{ name, t, dur?, ease?, pan?, dist? }`) feeds `mix.py` directly: `whoosh`/`swish` auto-align their peak to `ease` (`ease-out 0.25`, `ease-in-out 0.50`, `ease-in 0.75`), screen `pan` maps left/right, and `dist` applies subtle high-frequency softening and optional `--room` send.
- If `--lib` contains a `sounds.json` (from `synth_sfx.py --meta`), `mix.py` reads its measured `sync.at` anchor automatically.
- `pitch` varies a repeated sound (a run of clicks climbing from 0.9 to 1.3), `lp` and `hp` soften it, `dur` cuts a long
  tail, `pan` places it left or right.
- Beds (`"type": "bed"`) are long layers: looped if short, faded in and out, with an `env` of level changes over time.
  The default fades are 0.5 s in and 1 s out. When they do not fit, both are shortened in proportion so the bed
  still reaches its level where they meet.

### 4. Mix

With music, build the whole soundtrack and list only that file in `project.json`, so the viewer and the export play
the same sound:

```bash
python3 scripts/mix.py cues.json "<video>/audio/master.wav" --lib sounds/ --events events.json --context music-led --vary \
    --music "<video>/audio/music.mp3" --beats "<video>/audio/beats.json" --full-mix --lufs -14
```

`--beats` also gives where the music starts and is read from, as in `project.json`; `--music-volume` is its `volume`.
With `--voice <video>/audio/voice.wav` (the voice as it plays in the video, from 0 s), the voice comes first: the music
and the effects go down until the voice stands 10 dB over the music, at least 4 and at most 18 dB (`--duck 6` sets
it; in the same blind test 10 dB was picked over 14 dB and over the old fixed 9 dB duck). They start down 0.12 s before a word, stay down through pauses under 0.45 s so the music does not pump between
words, and come back up over 0.6 s. `--voice-carve` also dips 2.4 kHz, and the printout says how far the voice sits
over the music. `--full-mix --lufs -14` masters it with a true-peak limiter at -1 dBTP.

To keep the music as its own entry in `project.json` instead, pass `--music` without `--full-mix`: the effects are
still set against it. Without music, leave a sparse effects track at its role levels: normalizing three clicks to a
loudness target pushes them some 20 dB up, so `--lufs` skips that and says so.

```bash
python3 scripts/mix.py cues.json "<video>/audio/sfx.wav" --lib sounds/ --events events.json --context music-led --vary
```

It reads WAV, AIFF, MP3, FLAC, OGG, Opus and M4A. For each cue it prints how far the anchor landed from its beat
(0 ms is right; more than a frame is a bug) and, with `--music`, how far it sits over or under the music.

Before opening the viewer, verify the audio with numerical "ears":

```bash
motlab audio-check "<video>/audio/sfx.wav" --events events.json --context music-led --readout --audition "<video>/out/audition.html"
motlab audio-check "<video>/out/<name>.mp4" --film --target-lufs -14
```

This checks `CLIP`, `DC`, `CLICK`, `CUT_HEAD/TAIL`, `MONO_LOSS > 3 dB`, `HAAS_ECHO > 30 ms`, loop seams (`--loop`), voice masking (`--voice`) and over-spotting, and prints a 10-band octave time-slice readout (`--readout`). `--audition` writes a loudness-matched HTML page with the audio inside it, so it plays when opened from disk.

It warns about:

- a cue outside 0 to `--len`, which is cut off or silent (often a per-scene event time missing its scene's start);
- one file five or more times in a row (except ticks and keys, or with `--vary`): use another file or vary `pitch`;
- `tick`, `key` and `pop` cues closer than 66, 87 and 114 ms, where they start to blur (from earshot's launch kit).

Last, it lists up to five moments to **listen to by ear**: the first sound, the loudest cue, the busiest second, any
gap of more than 2.5 s, and with `--voice` the loudest cue under speech. You cannot hear the result, so pass these
moments on to the user when you open the viewer.

A full sound bed usually has three layers: two to four quiet beds (a soft tonal pad, a high airy layer, a faint
texture) that lift towards the reveal; soft whooshes (-26 to -33 dB) under camera and object moves; and the hits, pops
and clicks on top, with a riser and a low hit under the final reveal. Look at a waveform (`showwavespic`) for silent
stretches. Beside music, set the effects against it with `--music` rather than normalizing them to a loudness.

### 5. Add it to the project

Save the WAV in `<video>/audio/` and list it in `project.json`. The viewer plays it and Export mixes it in.

### Taste

- Aim for clean, light sounds: soft pops, tonal clicks, wooden or glassy taps, airy whooshes.
- Save whooshes for things that travel: the camera, a sliding panel. A cut or a shape change sounds better as a pop,
  a tick or a soft hit.
- Leave out bells and dings, typing sounds and hums, and never play one file identically several times in a row.
- Let the sound say what happens: pieces locking together click, a panel opening slides, a reveal rises and lands.

## earshot, when the user has it

[earshot](https://github.com/Leonxlnx/earshot) (MIT, CPU only) turns sound into words and numbers an agent can read.
motlab does not depend on it, so check once at the start of the sound work:

- `motlab doctor` has an earshot line: `ok` means the CLI and its models are there, `warn` says which is missing.
  `earshot --help` running is enough for the CLI. If the session lists earshot MCP tools, use those instead.
- Neither: carry on with the steps above. Mention earshot once only if the user asks how to pick sounds better.
- The analysis commands need about 1.1 GB of models (`earshot doctor --fetch`). Ask before fetching them.

With earshot, use it at three points, and read `earshot <command> --help` for the arguments rather than guessing them:

1. **Choosing sounds** (step 2). `earshot find` and `match` search a library by what the sounds are, not their names,
   and `describe` says what one sound is. Use them to shortlist from a big library, then check the shortlist with `motlab sfx` and its
   onset and length with `mix.py`'s printout. Each call loads the models again (20 to 40 s), so batch questions into few calls.
2. **Checking the mix** (step 4). `earshot measure` gives LUFS, true peak and loudness range without loading models.
   Measure the effects track and a full mix with voice and music. `critique` and `timeline` on the full mix can point
   at silent stretches or a cue that covers a word.
3. **Filling a gap** with no fitting sound in the library: `earshot sfx list --kind whoosh`, then
   `earshot sfx render <id> -o <video>/audio/sfx/<name>.wav --dur 0.8` renders one from code, nothing downloaded.

Its words are hints, not taste: it cannot judge whether a sound fits the brand, knows nothing of licences, and hears
nothing above 14 kHz. Say in the hand-off which checks came from earshot, and keep the "listen by ear" moments for the user.

## Voiceover

If the user has ElevenLabs connected to the agent (a connector or MCP server), the agent can write the script to the
exact timing of the scenes and generate the voice in the same session. Each take costs the user ElevenLabs
credits, so make one only on request. Without the connection, the user pastes your script into ElevenLabs themselves.

- Budget roughly 2.2 words per second so the delivery is not rushed. A 10-second video holds 18 to 22 words.
- Write a line for each shot in the way the brand talks, and finish on what the viewer should do or remember.
- Only claims the user can back up; no promised results.
- Add delivery notes (pace, mood, pauses, which word carries the stress) and offer a second version aimed at another
  audience. When the real take arrives, re-time the scene constants to it.

## Timing to music

When the music is there before the animation, the shots follow it. `scripts/beats.py` measures the track and writes
its tempo, beats and bars in video time:

```bash
python3 scripts/beats.py <video>/audio/music.mp3 <video>/audio/beats.json --start 0 --from 0
```

Give it the same `start`, `from` and `duration` as the track's entry in `project.json`, and run it again when they
change. It prints the tempo, how many bars there are, where bar 1 is, the bar with the biggest rise (a drop or a
chorus) and the loudness of each bar. In `beats.json`, `beats` and `bars` are lists of seconds, bar 1 first; beats
before bar 1 are a pickup.

- The tempo can come out half or double the felt one. If the beats are twice too many or too few, pass `--bpm`.
- Add `"beats": "audio/beats.json"` to `project.json`: the viewer then shows the beats and numbered bars on its
  timeline.
- Bar 1 is a guess (the beat with the most kick in its place in the bar), and often wrong. Ask the user to listen
  and count along: "Does count 1 land on the first beat, at 0.65 s?" When they say it is a beat later or earlier, run
  `beats.py` again with `--downbeat K` (the beat they name, from 1); the viewer's timeline shows the new bars at once.
  `--meter 3` for a waltz.
- Plan the shots in bars: a cut on the first beat of a bar, the biggest change on `rise`. A scene reads `beats.json`
  in `ready` and compares `window.SCENE_START + t` with its times (`docs/projects.md`, "Where a scene starts"). Set
  each scene's `TOTAL` from the plan, as constants: a scene that ends on a bar line has the length of the bars it
  covers, and the next one starts on it. A scene's length is rounded to whole frames, so a cut lands up to half a
  frame from its beat.
- A visible hit goes on the frame on or just before its beat: sound ahead of the picture is noticed sooner (about
  45 ms) than sound behind it (about 125 ms, ITU-R BT.1359).
- `mix.py --beats` places effects on bars and beats (above).

Tried on one 32 s hip-hop track (MP3): 103.8 BPM and 56 beats. earshot's own beat tracker also heard 103.8 BPM and 56
beats, and all 56 of ours fell on its beat grid. On a made-up click track at 120 BPM the beats were within 3 ms of
the clicks (`test/beats.test.js`), but the 11 ms that every beat is moved later was measured on that same track. The
guess for bar 1 on the real track was right by ear, with a tick mixed in on every bar. Not tried: tracks that
change tempo, swing, or start with a long intro without drums.

## Music

When the user has no track, find free ones for them to choose from:

- `python3 scripts/get_sfx.py search "bright ukulele" --music --max 180` searches Kevin MacLeod's catalogue
  (incompetech.com, CC BY 4.0) by mood, genre, instrument and length, and shows each track's BPM. The credit line that
  `get` writes into `CREDITS.md` has to be where viewers can find it (the video's description or credits). A video that
  cannot carry a credit needs a CC0 track or a paid licence from the author.
- `--music --license cc0` searches Openverse for CC0 music of 30 s or more, mostly Freesound loops: no credit needed.

Offer two or three, ask before downloading (a track is several MB), and let the user listen. Then take its beats with
`beats.py` and cut it to the video's length. A short cut of a long track keeps the intro and the ending, so a drop in the
middle goes: run `beats.py` with `--from` a few bars before the biggest rise it prints, then cut, and the drop stays in.

For a track made to order, write a prompt for a music generator such as Suno with the exact length the video needs. The
user generates the track and sends the file, which goes into `project.json` at a level below the effects and the voice.
Check whether the user has a connector for the service before assuming they work in its website, and point out that
commercial use can depend on their plan.

- Match the tempo to anything rhythmic on screen: pulses every 0.62 s are 97 BPM.
- Offer two or three directions that fit the video's look. For each, give a style line and a structure (intro, build,
  drop, outro, instrumental) with the lift landing on the video's biggest moment. For example: "warm minimal house, 97 BPM, instrumental, soft round kick, muted
  plucks, gentle chords, bright and calm", or "playful indie electronic, 97 BPM, instrumental, hand claps, bouncy bass,
  toy-piano melody, cheerful".
- For a track longer than the video, cut it to the video's length so that it ends on its own ending:
  `python3 scripts/beats.py cut <video>/audio/music.mp3 <video>/audio/beats.json <video>/audio/music-cut.wav --target 18.0`.
  Whole bars go from the middle, at a bar line, and any rest comes off the intro (or up to half a second of silence is
  added at the start). It keeps the bar of the biggest rise, the drop, when the target allows, and does not count an
  inaudible tail as the ending. Use the new file with `"from": 0` and no `"duration"`, and the `music-cut.beats.json` written
  next to it, which has the beats and bars of the result.
- When the user has no music yet and wants a royalty-free underscore locked to exact bars/key immediately offline, generate one with `synth_music.py`:
  `python3 scripts/synth_music.py <video>/audio/music.wav --preset minimal-pulse --bars 8 --bpm 112 --key C:maj --beats-out <video>/audio/beats.json`.
  Treat it as a placeholder: a produced track with a licence sounds far better in the finished video.
  (Or check external generators only when requested: Suno, ElevenLabs Music MCP/`audio_bridge.py elevenlabs-music`, or a local ACE-Step server via `audio_bridge.py`. `audio_bridge.py local-foley` uses MMAudio, whose weights are CC-BY-NC 4.0: not for client or commercial work.)
- Keep the music 8 to 10 dB under hero SFX hits and yield `2-4 kHz` under voiceover; see `audio-direction.md`.
