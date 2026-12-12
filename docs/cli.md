# Command line

```text
motlab render <project> [out.mp4] [--scale 2] [--only 3] [--fresh] [--parallel 3] [--qp 22] [--codec hevc]  all scenes and audio in project.json, as one MP4
motlab new <folder>                               a new project: a copy of the sample project to start from
motlab start [--domain viewer.example.com]       the viewer in the background at http://127.0.0.1:4173, one for all projects
motlab edit   [project]                           open a project in the viewer, starting it first if needed
motlab stop | restart                             end the viewer, or start it again from the same folder
motlab working <project> [text] [--note 3,5] [--scene 2] [--done]  show in the open viewer what the agent is working on
motlab history <project> [on | off | restore <id> [--file f]]  the project's checkpoints
motlab stills <page.html> <outDir> <t1> <t2> ...  single frames as PNG or JPEG
motlab stills <project> <outDir> <t1> <t2> ...    frames of the whole video at those times
motlab video  <page.html> <out.mp4> [options]     one page as an MP4
motlab events <page.html> <out.json>              the page's EVENTS, for syncing sound
motlab check  <page.html|project>                 how each scene moves, frame by frame, and the moments to look at
motlab depth  <image> [<image> ...] [--cpu]       a depth map of each photo or frame, for parallax layers
motlab matte  <clip> --click x,y [...]            which pixels are one object in every frame of a clip
motlab sfx    <sound|folder> ... --want "..."     whether each sound is the one asked for, best first
motlab audio-check <sound|folder|project> [...]   BS.1770 LUFS, true peak, integrity flags, restraint audit & HTML audition
motlab styles [families|browse|search|show|pick|compose|stats]  browse, search, auto-pick and combine animation styles
motlab help                                       this list and the engine folder (also motlab --help or -h)
motlab version                                    the installed version, such as 0.4.0 (also motlab --version or -v)
motlab doctor                                     check Node, Chrome, ffmpeg, the skill's Python packages and earshot
motlab setup [--skill <target>] [--update] ...    copy the skills to agent folders after npm install -g, and add the command if needed
motlab update [--dry-run]                         the newest motlab (from GitHub, or the npm commands that get it), and the skills copied again where they were installed
motlab uninstall [--dry-run] [--yes]              remove the skills, ~/.motlab, the cache folder and a clone's command
```

The viewer commands are described in [the viewer](viewer.md), `motlab working` in [Live updates](viewer.md#live-updates), `motlab history` in [History](viewer.md#history), `--domain` in [On a VPS with a domain](viewer.md#on-a-vps-with-a-domain), `motlab setup` in [From npm](install.md#from-npm), `motlab update` in [Updating](install.md#updating) and `motlab uninstall` in [Removing](install.md#removing).

`<project>` is a folder with `project.json`, or a project file in it such as `video/project-tiktok.json` (a [version](projects.md#versions)). `motlab help` (or `motlab --help`) prints the same list and the engine folder.

## Single pages

```bash
motlab stills page.html outDir 0.5 2 4.25
motlab video page.html out.mp4 --fps 25 --scale 2
motlab events page.html events.json
```

`stills` writes files named after the time with two decimals, for example `0.50.png`, `2.00.png` and `4.25.png`, or JPEG with `--format jpg`. Times that round to the same name, or the same time twice, get `-2`, `-3` and so on: `1.001 1.004 2` writes `1.00.png`, `1.00-2.png` and `2.00.png`. Another run replaces files of the same name. Its default scale is 1.

Given a project folder or project file instead of a page, `stills` takes times of the whole video and draws each frame as the render would there: the scene or the transition, with `SCENE_START` and the [overlays](projects.md#overlays). It opens every scene once first, to lay the scenes out.

`stills`, `events` and `video` serve the nearest folder above the page that has a `project.json`, the same folder the viewer serves, so a scene can load `../` files. A page outside a project is served from its own folder. Pass `--root` to serve another folder.

When the page throws while loading, the error names the file, line and column, for example `SyntaxError: Illegal return statement (/scenes/bad.html:4:1)`.

## Checking how scenes move

*Experimental*: what it reports and its rules may still change in a 1.x release ([stability](stability.md)).

```bash
motlab check video/
motlab check video/scenes/02-feature.html
```

`check` plays a scene page, or every scene of a project, frame by frame in headless Chrome, at half size and at most 30 frames a second. For each scene it prints how much of the time something moves, a line of marks over time (one a quarter second, or more for a long scene: `_` where nothing moves, then `.` to `#` as more of the picture changes) and the moments worth a look, in seconds into the scene:

```text
scenes/01-hook.html  4 s, something moves 30% of the time
  |__.....________|  one mark per 0.25 s, _ where nothing moves
    1.7 s  nothing moves for the last 2.3 s
```

What it names:

- Nothing moves for a second or more: no part of the picture changed by more than 4 of 255 levels within 0.1 s. Each frame is shrunk by halves to at most 256 pixels wide, so every pixel counts; shrunk in one step, a line 3.5 px wide that shook 8 times a second was missed.
- The picture jumps: more than 12% of it changes in one frame, five times as much as in the frames around it.
- A move at an even speed that stops (no easing), or one that stops dead (still fast on its last frame). These come from where the page draws each text (`fillText`, `strokeText`) and picture (`drawImage`) on its canvas, frame by frame, while it can be seen: not faded out, and inside the canvas. Things that start or stop on the same frame are one line, such as a panel and the text on it.
- Text under 26 px at 1080p (its font size, with the canvas transform), and text gone before it can be read: on screen for less than its words at 4 a second, plus half a second. Text on screen at the first or last frame, and text another follows at once (typed out, wrapped again, or a counter), are left out.

Some of what it names is meant, such as a hold on the end card. A three.js or WebGL scene, or text drawn on another canvas first, is measured by its pixels alone. A project's scenes get their `SCENE_START`; a page alone starts at 0. On the test laptop (Windows 11, RTX 3060 Laptop, Chrome 158) it took 10.7 s for a 7-scene, 20 s ad, 20.7 s for 8 three.js scenes (43.5 s) and 40.4 s for 10 scenes (125.4 s).

## Depth maps

*Experimental*: its options may still change in a 1.x release ([stability](stability.md)).

```bash
motlab depth photo.jpg frame-0040.png
motlab depth photo.jpg --cpu
```

`depth` writes `photo.depth.png` next to each image, as large as the image: a grey picture where nearer is lighter. It is for cutting a photo into layers for parallax (`skills/motlab/scripts/depth_layers.py`, then `/__motlab/camera.js` in the scene); the skill's `references/motion-and-libraries.md` has the steps. JPEG, PNG, WebP, AVIF and BMP are read.

The model is [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small) (Apache 2.0), run by [transformers.js](https://github.com/huggingface/transformers.js) 4.3.2 in headless Chrome: through WebGPU on the GPU in half precision when Chrome has it, else on the CPU in 8-bit (`--cpu` asks for the CPU). It measures depth and makes no picture. The first run downloads transformers.js and the ONNX runtime from jsDelivr and the model from Hugging Face, about 70 MB (27 MB more for the CPU model), into a Chrome profile kept in the cache folder (`depth-chrome` in `MOTLAB_CACHE_DIR`); later runs need no network. The profile was 107 MB after the first run.

On the test laptop (Windows, RTX 3060 Laptop) the first run took 16 s with the download, and a later one 2.4 s in all for an 800x800 photo, of which the map took 0.2 s. Several images in one command load the model once. On the CPU the same photo took 3.9 s. Not tried: macOS, Linux, and a machine whose Chrome has no WebGPU.

## Mattes

*Experimental*: its options may still change in a 1.x release ([stability](stability.md)).

```bash
motlab matte footage/room.mp4 --click 910,540 --click 960,470 --name chair
motlab matte footage/street.mp4 --at 2.5 --click 640,400 --exclude 700,380 --range 2,8 --name person
motlab matte footage/hand.mp4 --points nail --name finger
```

`matte` finds which pixels are one object in every frame of a clip, so a scene can draw animation behind it (`/__motlab/comp.js`; the skill's `references/on-footage.md` has the steps). Give where the object is at `--at` seconds into the clip (default 0), in the clip's pixels: `--click x,y` on it (as many as needed), `--exclude x,y` on things next to it that are not part of it, or `--box x1,y1,x2,y2` around it. `--points name` asks with a points track from `skills/motlab/scripts/track.py` in every frame instead, and `--not name` with one that is not the object. `--range from,to` does only that part of the clip, in seconds. `--name` (default `matte`) names the result, so a clip can have several.

It writes `<clip>.<name>.matte.webm` next to the clip and adds an entry to `<clip>.track.json`, the file the tracks go in, with a score from 0 to 1 per frame (0 where the object was not found). The matte is SAM's own mask: 256 x 256 over the whole frame, a grey picture where 128 is the edge, encoded as lossless VP9. The page enlarges it and sets the edge's softness.

The model is [SAM 2.1 tiny](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX) (Apache 2.0), run by transformers.js in headless Chrome like `depth`, which has SAM 2 for single pictures only. So the object is carried from frame to frame as SAM-PT does it: each frame is asked with three points inside the last frame's mask and the box around it, or with the points track, and of SAM's three answers the one that overlaps the last frame's most is kept, so the object does not turn into its neighbour. A frame whose answer overlaps the last one by less than 0.3 keeps the last frame's matte with a score of 0. The first run downloads about 80 MB into the same Chrome profile as `depth`.

On the test laptop: a chair in a 12 s, 1920 x 1080 clip with the camera moving (288 frames) in 90 s, 0.3 s a frame, every frame with a score of 0.92 or more; the lamp in front of it (a thin arc and a rod) in 88 s. A disc crossing a made 640 x 360 clip overlapped the true disc by 0.98 on average and 0.92 at least over 48 frames. Before keeping the mask that overlaps the last one, the chair turned into the wall after 40 frames. Not tried: people, hair, fast motion, the CPU, macOS and Linux.

## Checking sound effects

*Experimental*: its options may still change in a 1.x release ([stability](stability.md)).

```bash
motlab sfx candidates/ --want "a coin dropped on a wooden table" --not "keys jangling,cutlery clinking" --json candidates/scores.json
motlab sfx ~/sounds/foley --want "a heavy door slamming shut" --want "a door slam"
```

`sfx` says whether each sound file is the sound that was asked for, so a search result named "coin" that is really a
music loop or a bunch of keys does not go into a video. `--want` describes the sound in English (one or more lines,
CLAP was trained on English captions), and `--not` names sounds it could be mistaken for (repeat it or separate with
commas). Files and folders are read, folders with everything in them: WAV, MP3, OGG, Opus, FLAC, M4A, AAC and WebM,
decoded by Chrome (not AIFF, which Chrome's `decodeAudioData` refuses with an `EncodingError`). A sound longer than 10 s is heard from where it becomes audible for 10 s.

Each sound is scored against the `--want` lines and against rivals: the `--not` lines, music, speech and background
noise, and 19 common sounds (a whoosh, a click, rain, an engine...) less any that shares a word with a `--want` line.
The scores are a softmax over all of them. It prints, best first:

- `match`: the `--want` lines together scored 0.5 or more, and one of them scored above every rival.
- `unsure`: 0.25 or more, but not a match. On the test below every unsure sound but two was the wrong one, so listen
  before using one.
- `no`, with the rival it sounded most like; `silent` for a file with no sound, and `error` for one Chrome could not
  decode. The last line counts them all, so the numbers add up to the files read: `3 match, 0 unsure, 6 no, 1 error
  of 10`.

It checks recordings: short synth and UI sounds (the sample project's `tik.wav` and `whoosh.wav`, `synth_sfx.py`'s pop
and shutter) did not pass even when asked for by what they are.

`--json` writes the scores of every sound and label, which `skills/motlab/scripts/get_sfx.py keep --matches` reads.

The model is [LAION CLAP](https://huggingface.co/laion/clap-htsat-unfused) (HTSAT, unfused; Apache 2.0, ONNX weights
from `Xenova/clap-htsat-unfused`), run by transformers.js in headless Chrome like `depth`. It hears and makes no sound.
The first run downloads about 160 MB in 8-bit for the CPU (about 310 MB in half precision with WebGPU) into the same
Chrome profile as `depth`.

How well it works was measured on [FSD50K](https://zenodo.org/records/4060432)'s evaluation set: 99 clips with only
one kind of sound in them, 10 of each of coin dropping, keys jangling, glass shattering, door slamming, footsteps, dog
barking, cutlery, knocking and zipper, and 9 of typing. Each class was asked for in turn against all 99 clips:

| Rivals | Right sounds passed | Wrong sounds passed |
|---|---|---|
| Music, speech and noise only | 95 of 99 | 115 of 891 |
| Those and the 19 common sounds | 92 of 99 | 23 of 891 |
| Those and three close sounds named with `--not` (keys and cutlery for a coin) | 90 of 99 | 6 of 891 |

So `--not` matters: name the two or three sounds a wrong result would most likely be. LAION's larger CLAP for general
sounds was tried too: it passed more right sounds (94 of 99 with three `--not` lines) but let through 16 wrong ones,
and is a larger download. Asking for a coin against all 99 clips through the command passed 9 of the 10 coins and
nothing else, with three wrong sounds unsure, in 50 s on the CPU of a cloud Linux machine, with the model already
downloaded. In 80 clips taken without the one-kind filter, most dog barks were rejected: they were field recordings with
traffic or wind chimes over the dog. Not tried: WebGPU, macOS and Windows, and sounds made by a generator.

## Audio quality & loudness check

*Experimental*: its options may still change in a 1.x release ([stability](stability.md)).

```bash
motlab audio-check promo/audio/sfx.wav --events events.json --context music-led --readout --audition promo/out/audition.html
motlab audio-check promo/out/promo.mp4 --film --target-lufs -14
motlab audio-check promo/audio/air.wav --loop
```

`audio-check` wraps `skills/motlab/scripts/audio_check.py` (Python + `numpy` + `scipy`) to measure ITU-R BS.1770-4 integrated LUFS, 200 ms `brief_lufs`, EBU Tech 3342 loudness range (LRA), 4x FFT true peak (`dBTP`), small-speaker energy share (`>= 400 Hz`), mono fold-down loss, Haas echo offset, signal integrity flags (`CLIP`, `DC`, `CUT_HEAD`, `CUT_TAIL`, `CLICK`), seamless loop continuity (`SEAM`, `SEAM_SPECTRAL`), film/mix restraint checks (over-spotting density, cold opens, dead ends, 1–4 kHz voice masking), a 10-band octave time-slice readout table (`--readout`), and a standalone loudness-matched HTML audition sheet with the audio inside it (`--audition`).

## Styles

*Experimental*: its options and catalog format may still change in a 1.x release ([stability](stability.md)).

```bash
motlab styles families
motlab styles browse 06-handdrawn-paper-riso --slot surface
motlab styles search "risograph editorial"
motlab styles pick "15s vertical cyberpunk coding reel with glitch CRT"
motlab styles compose risograph-spot-overprint kinetic-reel film-grain-16mm-organic
motlab styles show ad-morph pixel-art
```

`motlab styles` runs `skills/motlab-styles/scripts/styles.mjs` over the 4,973-style catalog in `skills/motlab-styles/catalog/` (13 families, adapted from 192 verified permissive open-source repositories). `pick` auto-selects and combines a conflict-free style stack for a natural-language brief in English or Indonesian (detecting `16:9`, `9:16` or `1:1`), and `compose` merges styles across slots (`full`, `surface`, `structure`, `motion`, `type`, `fx`, `finish`) while enforcing precedence (`user references > surface > structure > motion / type > fx / finish`) and flagging technical clashes such as hard pixel grids against blur or competing lighting rigs. Pass `--json` to any subcommand for machine-readable output.

## Options

`render` takes `--scale`, `--only`, `--fresh`, `--parallel`, `--qp` and `--codec` (the last two also from `project.json`); the rest are for `video` (and `--root`, `--chrome`, `--scale` and `--format` for `stills`, and `--root` and `--chrome` for `events`).

| Option | Meaning |
|---|---|
| `--fps` | Frames per second, default 24 (`render` takes it from `project.json`) |
| `--scale` | Passed to the page as `?scale=`. 2 turns a 1920x1080 page into 4K. Default 2 for video and render, 1 for stills |
| `--audio` | Audio file to mux in (AAC 320k, or 16-bit PCM for `prores4444`), cut to the video length |
| `--encoder` | `auto`, `hw` or `sw`, see [encoder choice](rendering.md#encoder-choice) |
| `--codec` | `auto`, `h264`, `hevc` or `prores4444`. H.264 is kept unless HEVC is clearly faster; `prores4444` writes a `.mov` with alpha and PCM audio |
| `--workers` | Split the frames over this many Chrome processes and join the parts with ffmpeg concat (default 1) |
| `--qp` | Constant QP for encoders that support it (default 18 for H.264, 20 for HEVC; lower is better and larger) |
| `--bitrate` | Use variable bitrate at this many Mbit/s instead of constant QP |
| `--mux` | `auto`, `mediabunny` or `raw`. Auto tries the in-page MP4 muxer, then a raw bitstream wrapped by ffmpeg |
| `--reprobe` | Time the encoders again instead of using the saved timings |
| `--only` | Render these scenes again although they did not change (1-based, comma separated), for example `--only 3` or `--only 3,5`, with the transitions touching them. A render draws only what changed since the last one anyway, so this is for a page whose change motlab cannot see. Only for `render`, see [Rendering a project](projects.md#rendering-a-project) |
| `--fresh` | Render every scene and transition again, instead of reusing the ones that did not change since the last render. Only for `render` |
| `--parallel` | How many scenes and transitions `render` renders at once. On a GPU each is a tab of one headless Chrome; without a GPU each has a Chrome of its own, reused across parts. Default 3, or fewer on a machine with under 12 CPU threads or 3 GB of free memory. 1 renders them one after another. See [Rendering a project](projects.md#rendering-a-project) |
| `--root` | Folder to serve. Default is the nearest folder above the page with a `project.json`, else the page's folder |
| `--chrome` | Path to a Chromium-based browser (Chrome, Chromium, Edge, Brave, etc.). Default: found automatically, or the `CHROME` environment variable |
| `--format` | `png` or `jpg`, for `stills` |

`--gpu` is accepted and ignored, so older commands that pass it keep working. Chrome runs with `--enable-gpu --force_high_performance_gpu --enable-unsafe-swiftshader` (set `MOTLAB_GPU=default` to leave out `--force_high_performance_gpu` and stay on the default/integrated GPU); the last lets WebGL fall back to software where there is no GPU. When motlab runs as root, as in a container or on a VPS logged in as root, Chrome also gets `--no-sandbox`, because Chrome refuses to start as root without it; motlab only opens the user's own pages.

## Environment

| Variable | Meaning |
|---|---|
| `CHROME` | Path to a Chromium-based browser (Chrome, Chromium, Edge, Brave, etc.) |
| `MOTLAB_GPU` | Set to `default` to leave out `--force_high_performance_gpu` so headless Chrome uses its default (integrated) GPU. Useful on dual-GPU laptops whose discrete GPU has no hardware video encoder |
| `MOTLAB_VIEWER_PASSWORD` | The viewer's password with `motlab start --domain` or `motlab restart` on a domain, at least 12 characters. See [On a VPS with a domain](viewer.md#on-a-vps-with-a-domain) |
| `MOTLAB_CACHE_DIR` | Where the encoder timings, the cached scene parts and the depth, matte and sound models are saved. Default `%LOCALAPPDATA%\motlab` on Windows, `~/.cache/motlab` elsewhere |

## Page contract

A scene page must have:

- `<canvas id="c">` with even width and height (H.264 and HEVC need them)
- `window.renderAt(t)`, which draws the frame at `t` seconds and may be async
- `window.TOTAL`, the length in seconds
- `window.ready`, a promise that resolves when fonts and assets are loaded

And may have:

- `window.EVENTS`, a list of `{ name, t }` for placing sound effects on beats
- support for `?t=` (show one frame, for opening the page by hand) and `?scale=` (the resolution multiplier)

The renderer and the viewer set `window.SCENE_START` before the first `renderAt`: where `t = 0` of the page falls in the whole video, in seconds, and 0 for a page rendered on its own. A page reads it inside `renderAt`, since it is not there yet while the page loads, and its `TOTAL` must not depend on it ([Where a scene starts](projects.md#where-a-scene-starts)).

The frame count is `round(TOTAL * fps)`, and frame `f` is drawn at `t = f / fps`. The page itself is never edited by the renderer: `src/page/runtime.js` is injected and drives it.
