# Math Explainers, Animated DataViz & Diagrams

3Blue1Brown Manim math visuals, Motion Canvas technical signal diagrams, editorial zero-slop diagrams, chart-to-chart morphs, bar chart races, rolling KPI odometers, 3D globes and sketchy infographics (84 catalogued styles in `catalog/11-dataviz-math-diagrams.json`).

- **Primary slots:** `structure` (explainer layout, diagram choreography, chart storytelling) and `type` (rolling KPI numbers)
- **Starter template:** `templates/dataviz-explainer-2d.html`
- **Discover styles:** `motlab styles browse 11-dataviz-math-diagrams` or `motlab styles search "<chart or diagram>" --family 11-dataviz-math-diagrams`

## Clarity-first numbers

- **One insight per chart beat:** Show at most `5` to `7` bars, `2` to `3` line series, or `6` to `9` diagram nodes on screen at once. Highlight the active series/node in full accent saturation while dimming background context to `25%`–`35%` alpha.
- **No decorative chartjunk:** Omit heavy 3D bevels, cluttered gridlines (`alpha <= 0.08`), or soft blurred drop shadows (`cathrynlavery/diagram-design` principle: crisp alignment, clear whitespace, flat 1.5–2 px rules).
- **Direct labelling:** Put values and series names directly beside the end of each line or top of each bar (`>= 26` px on 1080p) instead of forcing viewers to hunt a tiny corner legend.

## Signature animations

- **3Blue1Brown Manim (`manim-3b1b-explainer`):** Deep slate canvas (`#0e1117`), fine coordinate grid (`#1e293b`), bright cyan (`#58c4dd`) + gold (`#facc15`) + coral (`#f87171`) parametric strokes drawing progressively (`outCubic`, `0.8`–`1.4` s), with clean step-by-step equation transforms.
- **Chart-to-chart morph (`vizzu-chart-morph-story`):** Keep each data datum as a persistent geometric entity whose `(x, y, w, h, color)` interpolates smoothly (`inOutCubic`, `0.7`–`1.0` s) as the chart transforms from bars to scatter or stacked area.
- **Rolling KPI counters (`number-flow-spring-odometer`):** Use tabular numerals (`font-variant-numeric: tabular-nums` or fixed digit-column widths), clip each digit slot vertically, and ease into the final number with `outExpo` (`0.7`–`1.2` s) — never flash random chaotic digits right up to the cut.
- **Signal-flow diagrams (`motion-canvas`, `xyflow`):** Draw static architecture boxes first (`0.08` s stagger), then send luminous `10`–`14` px pulse packets gliding along orthogonal or smooth cubic Bezier connectors (`1.0`–`1.6` s per hop).

## Sound cues

- Soft ascending ticks (`pitch 0.92 -> 1.16`) as bars climb or nodes connect, gentle soft click on packet arrivals, and a clean warm chord/hit when the headline takeaway lands.

## Combining with other slots

- Combine `structure: vizzu-chart-morph-story` or `structure: diag-architecture-containment` with `surface: excalidraw-whiteboard-sketch` (hand-drawn diagrams!), `surface: datav-scifi-hud-command` (cyber HUD telemetry), or `surface: mono-ink-halftone-editorial` (editorial journalism charts).

## Checklist before opening the viewer

- [ ] Active metric or node stands out immediately; background context is dimmed
- [ ] Numbers align cleanly (fixed digit width / right-aligned) and stay readable >= 26 px
- [ ] Every chart/diagram holds at least 1.5 s after animating so viewers actually absorb the data
- [ ] Zero overlapping labels or truncated axes at `--scale 1` and `--scale 2`

## Credits

Adapted visualization and diagram craft from `3b1b/manim` (MIT), `ManimCommunity/manim` (MIT), `motion-canvas/motion-canvas` (MIT), `cathrynlavery/diagram-design` (MIT), `d3/d3` (ISC), `apache/echarts` (Apache-2.0), `chartjs/Chart.js` (MIT), `vizzuhq/vizzu-lib` (Apache-2.0), `barvian/number-flow` (MIT), `inorganik/countUp.js` (MIT), `shuding/cobe` (MIT), `vasturiano/globe.gl` (MIT), `xyflow/xyflow` (MIT), `mermaid-js/mermaid` (MIT), `jwilber/roughViz` (MIT), `timqian/chart.xkcd` (MIT), `DataV-Team/DataV` (MIT) and `visgl/deck.gl` (MIT).
