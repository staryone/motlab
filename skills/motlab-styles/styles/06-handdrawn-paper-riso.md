# Hand-Drawn, Painterly, Paper-Cut & Risograph

Whiteboard sketches, Rough.js hachure fills, watercolor & ink-wash procedural brushes, Risograph spot-ink overprints, pop-up papercraft, cut-paper parallax reels, halftone collages and pen-plotter blueprints (113 catalogued styles in `catalog/06-handdrawn-paper-riso.json`).

- **Primary slots:** `surface` (medium & tactile paper look) and `type` (hand-drawn annotations & calligraphy)
- **Starter template:** `templates/handdrawn-paper-2d.html`
- **Discover styles:** `motlab styles browse 06-handdrawn-paper-riso` or `motlab styles search "<craft look>" --family 06-handdrawn-paper-riso`

## Tactile surface and palette rules

- **Paper stock, never pure `#ffffff`:** Ground light craft pieces on warm cream/cotton paper (`#f5efe4` to `#f8f4ec`) with subtle procedural fibre grain (`alpha 0.03–0.05`); ground chalkboards on deep slate (`#1b2320`) and blueprints on Prussian blue (`#0f2d59`).
- **Limited spot inks:**
  - **Risograph (`risograph-spot-overprint`):** 2–3 vibrant inks (`#ff48b0`, `#0078bf`, `#ffe800`, `#1d1d1b`) composited with `'multiply'`, offset by `2` to `3` px misregistration between plates.
  - **Whiteboard / Excalidraw:** Deep charcoal ink (`#1e2430`) + 1–2 muted highlighter accents (amber `#f59f00`, cobalt `#1971c2`, coral `#d94f3d`).
  - **Watercolor / Ink wash (`shuimo`):** Layer 3–5 translucent low-alpha polygon washes (`alpha 0.14–0.24`) with slightly jittered organic edges before drawing crisp dark contour strokes on top.

## Hand-made motion and line boil

- **Stepped frame boil:** Hold line wobble on `6` to `8` steps/s (rendered inside a 24 or 30 fps project via `Math.floor(t * 8)`) with `1.0` to `2.2` px seeded vertex perturbation — enough to feel alive like cel/stop-motion paper without vibrating aggressively.
- **Stroke drawing (`vivus`, `rough-notation`, `whiteboard`):** Reveal strokes progressively over `0.45` to `1.1` s (`outCubic`) with subtle velocity taper (`perfect-freehand` style) so ink appears drawn by a real hand, filling colour washes `0.15` s after the outline completes.
- **Cut-paper / Papercraft shadows:** Draw hard-edged or tight-offset directional paper shadows (`dx: 6..12`, `dy: 8..14`, `alpha 0.18–0.28`) with a crisp `1.5` px light paper cut-edge highlight (`#fffaf2`) on the lit side.

## Framing and typography

- Pair hand-crafted visuals with expressive serif/editorial headlines or friendly handwritten/marker display fonts (`get_font.py`: *Instrument Serif*, *Caveat*, *Patrick Hand*, *Space Mono* for Risograph/Blueprint).
- Keep active negative space (`30%`–`45%` open paper) so texture and linework breathe.

## Sound cues

- Paper flips, marker strokes, soft chalk taps, pencil scratches and page turns (`-14` to `-18` dB) give tactile styles unmistakable physical presence; avoid synthetic sci-fi laser whooshes.

## Combining with other slots

- Pairs brilliantly with `structure: kinetic-reel` (cut-paper vertical explainers), `structure: vox-editorial-explainer`, `type: rough-annot-highlight`, and `finish: film-grain-16mm-organic`.
- Avoid pairing delicate watercolor/paper surfaces with harsh neon cyberpunk glitches unless creating an intentional mixed-media collage.

## Checklist before opening the viewer

- [ ] Paper or slate substrate has warm tint and subtle grain (no flat sterile `#fff`/`#000`)
- [ ] Hand-drawn line boil is seeded deterministically from `Math.floor(t * poseFps)` (no random flicker)
- [ ] Ink outlines complete cleanly before colour washes settle
- [ ] Paper layers show consistent single-direction light and crisp cut edges

## Credits

Adapted craft rules from `excalidraw/excalidraw` (MIT), `rough-stuff/rough` (MIT), `rough-stuff/rough-notation` (MIT), `rough-stuff/wired-elements` (MIT), `cloveric/claude-drawing-skill` (MIT), `acamposuribe/p5.brush` (MIT), `steveruizok/perfect-freehand` (MIT), `xikhar/papercraft` (MIT), `0xS4N4TG/papercut-explainer` (MIT), `pyang5166/gbro-collage-broll` (MIT), `sevenevesai/riso-windowseat` (MIT), `yanliudesign/mono-color-skill` (MIT), `geeklee/srt-whiteboard-animation` (MIT), `gnipbao/story-to-handdrawn-video` (MIT), `maxwellito/vivus` (MIT), `veltman/flubber` (MIT) and `pasqualevitiello/plotter` (MIT).
