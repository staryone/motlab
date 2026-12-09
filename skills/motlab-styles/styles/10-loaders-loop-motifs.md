# Loaders, Spinners & Geometric Loop Motifs

Seamless geometric spinners, harmonic dot waves, pulsing HUD rings, SVG stroke loaders, skeleton shimmers and animated weather iconography (294 catalogued styles in `catalog/10-loaders-loop-motifs.json`).

- **Primary slot:** `fx` (rhythmic loop motifs, UI wait beats, HUD indicators, decorative beat accents)
- **Starter template:** `templates/ui-bento-motion-2d.html`
- **Discover styles:** `motlab styles browse 10-loaders-loop-motifs` or `motlab styles search "<motif>" --family 10-loaders-loop-motifs`

## Perfect-loop mathematics

- Every motif in this family is periodic with cycle duration `P` (`0.8` to `2.0` s, or locked directly to 1–2 music bars from `beats.py`).
- Compute phase cleanly as `u = ((t % P) + P) % P / P` (`0 <= u < 1`), using `Math.sin(2 * Math.PI * (u - i / N))` so the last frame of a loop connects to frame 0 with zero hitch.
- For staggered dots/bars (`N = 3..12`), space phase offsets evenly by `1 / N` and ease individual pulses with `inOutSine` or `inOutCubic`.

## Visual proportion and restraint

- **Stroke and geometry:** Keep stroke widths even (`3` to `6` px at 1080p) with `lineCap = 'round'` and consistent visual centre.
- **Role in video:** Use loaders as **brief motivated beats** (`0.6` to `1.4` s — e.g. "searching...", "compiling...", "processing...") before snapping cleanly into the real result, or as subtle low-alpha (`0.12`–`0.20`) HUD telemetry rings in tech explainers.
- **Skeleton shimmer (`react-content-loader`):** Sweep a `220` px angled highlight band (`rgba(255,255,255,0.08)`) across muted placeholder bars over `1.1` s, then cross-reveal real content card-by-card (`0.06` s stagger).

## Sound cues

- Soft rhythmic tick or muted marimba pulse synced to half-cycles (`-18` dB), resolving into a crisp confirmation chime (`-12` dB) the instant the loader hands off to the finished state.

## Combining with other slots

- Drop onto `surface: vhs-clean-cli-terminal`, `surface: datav-scifi-hud-command`, `structure: kinetic-reel` or `structure: ad-morph` whenever a workflow step processes or waits.

## Checklist before opening the viewer

- [ ] Loop phase `u = (t % P) / P` returns seamlessly to its starting state with zero jump
- [ ] Geometry uses crisp even strokes and round caps (no jagged aliased arcs)
- [ ] Processing/loading beats stay concise (`<= 1.4` s) before revealing the payoff

## Credits

Adapted loop motifs from `tobiasahlin/SpinKit` (MIT), `ConnorAtherton/loaders.css` (MIT), `n3r4zzurr0/svg-spinners` (MIT), `SamHerbert/SVG-Loaders` (MIT), `GriffinJohnston/ldrs` (MIT), `jh3y/whirl` (MIT), `kimmobrunfeldt/progressbar.js` (MIT), `danilowoz/react-content-loader` (MIT) and `basmilius/meteocons` (MIT).
