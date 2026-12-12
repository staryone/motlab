# Generative Art, Audio-Reactive & Codrops Editorial

Algorithmic Voronoi/Lissajous/contour patterns, Milkdrop-inspired WebGL audio visualizers, voice/music waveforms, spectrum equalizers and luxury Codrops editorial scroll/grid/typography choreography (182 catalogued styles in `catalog/12-generative-audio-editorial.json`).

- **Primary slots:** `fx` (generative backdrops, audio visualizers, editorial photo grids) and `type` (Codrops kinetic editorial typography)
- **Starter template:** `templates/generative-audio-2d.html`
- **Discover styles:** `motlab styles browse 12-generative-audio-editorial` or `motlab styles search "<vibe>" --family 12-generative-audio-editorial`

## Generative art discipline

- **Seeded determinism:** Use a fixed PRNG seed (e.g. `mulberry32(42)`) and smooth trigonometric / simplex fields driven strictly by `t` so every frame is reproducible across preview, stills and multi-worker renders.
- **Restrained geometry (`pts`, `canvas-sketch`, `bauhaus`, `swiss`):** Anchor generative beauty in clean mathematical proportion (golden-ratio margins, `12`-column Swiss grids, `3` to `5` hue-shifted tones via `rampensau`, and crisp `1.5`–`3` px linework) rather than noisy rainbow clutter.

## Audio-reactive timing (`beats.py` + `window.SCENE_START`)

- **Drive motion from real audio beats:** Run `skills/motlab/scripts/beats.py` on the project's music track into `beats.json`, read `tGlobal = (window.SCENE_START || 0) + t`, and compute sharp beat impulses `pulse = Math.exp(-8 * timeSinceLastBeat)` so bars, rings and shader warps snap directly to kicks and snares.
- **Voice & podcast audiograms (`siriwave`, `wavesurfer`, `cava`):** Smooth amplitude envelopes over `0.06`–`0.10` s attack/release windows so ribbons and EQ bars breathe fluidly instead of jittering wildly frame-to-frame.
- **Milkdrop / WebGL psychedelic loops (`butterchurn`):** Drive radial zoom/warp speed gently (`0.15`–`0.45` rad/s) and couple brightness spikes to beat impulses so high-energy music videos feel musical without causing visual fatigue.

## Luxury Codrops editorial choreography

- **Typography + imagery interplay (`codrops`):** Pair large high-contrast serif or neo-grotesque headlines (`80`–`140` px, tracking `-0.03em`) with smooth asymmetric clip-mask photo reveals (`0.65`–`0.95` s, `inOutCubic`), counter-moving vertical photo columns (`+45` / `-45` px/s), and crisp hairline dividers (`1` px).
- **Quiet luxury pacing:** Let major hero transitions breathe (`0.7`–`1.0` s) with subtle `2%`–`3%` optical scale drift and warm off-black (`#0a0a0d`) or bone-white (`#f5f2eb`) fields.

## Combining with other slots

- Pair `fx: siriwave-multi-curve-voice` or `fx: wavesurfer-bar-waveform` with `structure: kinetic-reel` for podcasts and spoken clips.
- Pair `surface: gen-swiss-poster-typo` + `type: codrops-blur-to-sharp-type` + `finish: film-grain-16mm-organic` for high-fashion or studio brand promos.
- **Audio & music restraint note (non-automatic):** When generating or editing sound for these templates, align scene cuts to `beats.py` `phrases` / `sections` rather than placing a swoosh on every transition (`skills/motlab/references/audio-direction.md`), keep `minimal-pulse` / electronic underscores around `100-124 BPM` or warm lo-fi beds around `82-94 BPM` in `synth_music.py`, and keep tonal chimes in the track's key.

## Checklist before opening the viewer

- [ ] Generative math is 100% seeded and deterministic from `t`
- [ ] Audio-reactive visuals sync to `beats.json` / `window.SCENE_START` with smooth decay
- [ ] Editorial typography uses disciplined margins, <= 2 font families and crisp clip masks
- [ ] Colour harmony stays within 3–5 intentional tones

## Credits

Adapted generative, audio-reactive and editorial patterns from `williamngan/pts` (Apache-2.0), `mattdesl/canvas-sketch` (MIT), `css-doodle/css-doodle` (MIT), `generative-design/Code-Package-p5.js` (Apache-2.0), `thi-ng/umbrella` (Apache-2.0), `jberg/butterchurn` & `jberg/butterchurn-presets` (MIT), `katspaugh/wavesurfer.js` (BSD-3-Clause), `kopiro/siriwave` (MIT), `karlstav/cava` (MIT), `anvaka/city-roads` (MIT), `rh12503/triangula` (MIT), `riccardoscalco/textures` (MIT), `meodai/rampensau` (MIT) and 23 verified MIT `codrops/*` motion repositories.
