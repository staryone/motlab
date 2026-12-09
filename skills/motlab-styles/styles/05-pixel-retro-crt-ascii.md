# Pixel Art, CRT/VHS, PSX, Dithering & ASCII

Coarse pixel grids, 244 pixel-art VFX effects, ordered Bayer dithering, CRT electron-beam scanlines, PS1/PSX affine texture warping, animated monospace ASCII art, digital rain and retro OS desktop interfaces (530 catalogued styles in `catalog/05-pixel-retro-crt-ascii.json`, extending `pixel-art.md`).

- **Primary slots:** `surface` (pixel grid, ASCII cell grid, retro OS chrome, PSX 3D) and `finish` (CRT scanline, Bayer dither, RGB glitch)
- **Starter templates:** `templates/pixel-art-2d.html` (coarse 320x180 pixel art) and `templates/retro-crt-ascii-2d.html` (CRT / scanline / ASCII / retro window starter)
- **Discover styles:** `motlab styles browse 05-pixel-retro-crt-ascii` or `motlab styles search "<retro look>" --family 05-pixel-retro-crt-ascii`

## Grid integrity (the #1 rule)

- **Pixel art & pixel VFX:** Read `styles/pixel-art.md` in full. Draw on `page / 6` (`320 x 180` for 16:9, `180 x 320` for 9:16), scale with `imageSmoothingEnabled = false`, lock colours to 16–32 hue-shifted ramp steps, and keep poses at `12` steps/s (render at `60` fps for smooth camera travel).
- **ASCII & terminal art:** Lock every glyph to a strict monospace cell grid (`80 x 28` to `110 x 36` cells on 1080p; `charW / charH ~ 0.58`). Drive brightness ramps from dense to sparse (`@%#*+=-:. `) with crisp high-contrast phosphor ink (`#33ff66`, `#ffb000`, or `#d8e8ff`) on near-black `#080a0d`.
- **Retro OS interfaces (`98.css`, `system.css`, `NES.css`, `XP.css`, `TuiCss`):** Honor exact 1–2 px beveled borders (light top-left `#ffffff`, dark bottom-right `#404040`), zero modern drop-shadow blur, crisp bitmap/pixel fonts, and authentic window-cascade timing (`0.08`–`0.14` s stepped pop-ins).

## CRT, VHS and Bayer dithering numbers

- **CRT scanlines:** Darken alternate horizontal bands by `14%` to `24%` (`alpha 0.14–0.24`), subtle barrel curvature (`k = 0.04–0.08`), phosphor bloom only on bright highlights (`>= 0.75`), and optional soft vignette (`0.25` edge falloff).
- **Ordered Bayer dithering (4x4):** Quantize gradients into 2, 4, or 8 palette stops via a fixed 4x4 threshold matrix so fades read cleanly with zero flickering noise.
- **VHS / Glitch hits:** Keep tracking jitter and RGB horizontal split (`4` to `12` px) brief (`0.12` to `0.25` s) on cuts or beat drops; keep static grain subtle (`alpha 0.05–0.09`).
- **PS1 / PSX 3D:** Snap projected vertex screen positions to a coarse integer grid (`320 x 240` or `400 x 225`), limit colour depth to 5-bit per channel (`32` levels), and add close linear fog.

## Sound cues

- Pair retro/pixel beats with crisp synthesized chiptune blips, square-wave UI clicks, CRT power-on hum (`-24` dB), mechanical keyboard clacks (`vhs`), or brief static bursts on transitions (`synth_sfx.py`).

## Combining with other slots

- Pairs cleanly with `structure: kinetic-reel` (9:16 safe-zone retro reels), `structure: ad-morph` (retro window-to-window morphs), or `type: codrops-lcd-type-shuffle`.
- **Conflicts to avoid:** Never apply `motionBlur`, smooth Gaussian blur, or smooth anti-aliased page-resolution text on top of a hard `pixel-art` buffer (`motlab styles compose` flags this automatically).

## Checklist before opening the viewer

- [ ] Pixel or ASCII grid stays uniform — no mixed smooth/chunky resolutions
- [ ] CRT scanlines and glitch bursts never drop headline readability below WCAG AA
- [ ] Retro OS windows use authentic flat bevels (no soft blurred drop shadows)
- [ ] Fast horizontal moves stay <= 2 art pixels/frame (or use 60 fps + smear lines)

## Credits

Adapted rules and effects from `patch-gg/pixelfx` (MIT), `kailashsr38/ascii-magic-art` (MIT), `nostalgic-css/NES.css` (MIT), `jdan/98.css` (MIT), `sakofchit/system.css` (MIT), `botoxparty/XP.css` (MIT), `khang-nd/7.css` (MIT), `vinibiavatti1/TuiCss` (MIT), `charmbracelet/vhs` (MIT), `Rezmason/matrix` (MIT), `blurbusters/crt-beam-simulator` (MIT), `ahopness/GodotRetro` (CC0-1.0), `MenacingMecha/godot-psx-style-demo` (MIT), `niccolofanton/dithering-shader` (MIT), `danielwh2/sprite-stacking` (MIT), `7PH/powerglitch` (MIT) and `peterbrittain/asciimatics` (Apache-2.0).
