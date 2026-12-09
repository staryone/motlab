# GLSL Shaders, Scene Transitions & Post-FX

Procedural WebGL2 fragment shaders, GLSL scene-to-scene transitions, blend modes, liquid glass/metal materials and film post-processing passes (1,158 catalogued styles in `catalog/03-shaders-transitions.json`).

- **Primary slots:** `fx` (transitions, procedural shader backdrops) and `finish` (post-processing, grading, refraction, bloom, glitch)
- **Starter template:** `templates/shader-fx-webgl.html`
- **Engine integration:** Built-in & custom `.glsl` transitions via `project.json` (`src/page/transitions.js`), or full-frame WebGL2 scenes with `renderAt(t)`
- **Discover styles:** `motlab styles browse 03-shaders-transitions` or `motlab styles search "<effect>" --family 03-shaders-transitions`

## WebGL2 determinism and export rules

- **Pure function of `t`:** Drive all noise, ripples, plasma, caustics and liquid motion from uniform `u_time = t` (never frame counters or `Date.now()`), so scrubbing in the viewer and multi-worker renders produce identical frames.
- **Resolution independence:** Pass `u_resolution = [cv.width, cv.height]` and normalize UV coordinates with aspect correction so `--scale 1` (1080p) and `--scale 2` (4K) draw the same proportions.
- **Single-pass budget:** Keep fragment loops bounded (`<= 16` taps for blur/godrays, `<= 48` steps for raymarching) so headless Chrome sustains >= 20 fps at 4K.

## Scene transitions (`gl-transitions`)

- Typical transition length: `0.35` to `0.65` s (`inOutCubic` or `inOutQuart`). Faster (`0.22`–`0.30` s) for punchy reels; slower (`0.7`–`1.0` s) only for dreamy dissolves.
- Use **at most 1–2 distinct transition shaders** across an entire video so cuts feel cohesive rather than like a slideshow demo.
- Never place a shader transition between two `ad-morph` scenes that already carry a morphing shape across the cut.

## Post-FX and grading restraint

- **Stack limit:** Combine at most **2 `finish` passes** (for example: subtle `film-grain-16mm-organic` at `0.04`–`0.06` strength + `color-grade-kodak-warm` or subtle chromatic aberration `0.002`–`0.005` UV offset).
- **Bloom / glow:** Threshold luminance at `>= 0.78`, intensity `0.25` to `0.45`; higher values clip text legibility.
- **Liquid glass / chrome:** Pair refractive glass (`ior ~ 1.15–1.35`, edge dispersion `0.004`) over high-contrast typography or bold gradients so the lens distortion reads clearly.
- **Glitch hits:** Reserve RGB split / horizontal slice distortion for `0.10` to `0.22` s accent hits on beats rather than leaving text unreadable for the whole shot.

## Combining with other slots

- Works cleanly as an `fx` backdrop or `finish` pass over any 2D Canvas or 3D scene.
- Avoid stacking soft Gaussian blur, heavy bloom or chromatic aberration on top of `pixel-art` (breaks hard pixel edges; use `bayer-ordered-dither-4x4` or crisp `crt-electron-beam-phosphor` instead).

## Checklist before opening the viewer

- [ ] Shader output is 100% deterministic from `u_time = t` (scrubbing backward/forward matches)
- [ ] Aspect ratio and pixel scale look identical at `--scale 1` and `--scale 2`
- [ ] Foreground text remains legible (contrast >= 4.5:1) over animated shaders
- [ ] At most 2 post-FX passes active; no permanent unreadable glitch or clipped bloom

## Credits

Adapted shader concepts and taxonomy from `gokayfem/glsl-studies` (MIT), `gl-transitions/gl-transitions` (MIT), `shader-effects-inc/shaders` (MIT), `paper-design/shaders` (Apache-2.0), `pixijs/filters` (MIT), `pmndrs/postprocessing` (Zlib), `brianchirls/Seriously.js` (MIT), `evanw/glfx.js` (MIT), `fand/vfx-js` (MIT), `bilalgursen/liquid-glass` (MIT), `Jakubantalik/metal-fx` (MIT), `jamieowen/glsl-blend` (MIT), `mattdesl/glsl-film-grain` (MIT), `mattdesl/glsl-lut` (MIT), `twostraws/ShaderKit` (MIT) and `QianMo/X-PostProcessing-Library` (MIT).
