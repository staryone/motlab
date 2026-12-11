# 2D & 2.5D Cinematography: Multiplane Cameras, Fake-3D Depth, Lighting & Tactile Detail

Concrete camera, lighting and surface-craft rules for **2D Canvas scenes** (`/__motlab/camera.js`, `scripts/lookdev2d.js`) and **2.5D WebGL2 panel stages** (`scripts/gl3d.js`, `scripts/camera3d.js`). The user's references and notes always win; use these rules so 2D and 2.5D videos feel shot through a real lens on a physical stage instead of flat slides or sterile clip-art.

## 1. Choosing the right 2D / 2.5D depth illusion

Pick one depth method per scene and commit to it:

| Technique | Best for | Tools |
|---|---|---|
| **Optical Multiplane Parallax** (Disney multiplane camera) | Illustrated scenes, paper-cut worlds, editorial explainers, layered UI scroll with depth | `lookdev2d.createMultiplane()` + `/__motlab/camera.js` |
| **2.5D Perspective Panel Stage (WebGL2)** | UI/app screens, product cards, floating dashboards, glass reflections, true perspective orbits & DoF | `scripts/gl3d.js` + `camera3d.toGl3dView()` + `lookdev2d.gl3dLightingRig()` |
| **Photo Depth Layers** | Turning a still photograph or illustration into a subtle 2.5D parallax push-in | `motlab depth` + `scripts/depth_layers.py` + `/__motlab/camera.js` |
| **2.5D Cloner Depth Echo** | Showing scale, batch processing, multi-shot/multi-tenant bursts with receding Z-copies | `lookdev2d.clonerEchoLayout()` or `gl3d.js` |
| **Fake-3D Sprite Stack** | Playful rotating 2.5D pixel/voxel props on a 2D canvas | `/__motlab/sprite.js` (`loadStack`) + `skills/motlab-assets/scripts/slices.py` |

## 2. True optical multiplane math (2D camera that behaves like 3D)

Never hand-animate arbitrary parallax offsets per layer — drive every depth plane from **one optical camera** (`lookdev2d.createMultiplane()`):

- Place the camera at distance `D = 1 / zoom` in front of the hero plane (`z = 0`).
- Every plane at depth `z` (`z > 0` recedes into the background; `z < 0` crosses near the lens in the foreground) scales by:
  `scale(z) = lens / (D + z)`
- **Dolly vs Lens Zoom vs 2D Dolly-Zoom (Vertigo):**
  - *Dolly* changes `zoom` (`D = 1 / zoom`, eased in log space): near planes grow faster than far planes, changing spatial depth. Use this to travel into a world.
  - *Lens zoom* changes `lens` (eased in log space): magnifies every plane equally around screen centre with zero parallax shift. Use for documentary crash-zooms or punch-ins.
  - *2D Multiplane Dolly-Zoom (`multiplaneDollyZoom()`)* dollies `D(t)` while solving `lens(t) = holdScale * D(t)` on every frame so the hero plane (`z = 0`) stays **locked at constant screen size** while background planes (`z > 0`) stretch away or loom dramatically. Requires at least two planes behind the hero.
- **Parallax speed ladder & depth anchoring:**
  - Use **3 to 4 depth tiers** with at least `~2x` speed separation between tiers so depth reads immediately:
    - Far backdrop (`z ≈ +1.5..+2.5`, speed `~0.30–0.40x`): slightly desaturated (`0.7`), blended `25–40%` toward horizon airlight haze, subtle DoF softness.
    - Mid hero plane (`z = 0`, speed `1.0x`): **razor-sharp, zero blur**, full contrast, grounded cast/contact shadows.
    - Near foreground framing (`z ≈ -0.35..-0.55`, speed `~1.4–1.8x`): soft foreground DoF blur (`6–14 px` at 1080p) passing across lower/side frame edges.
    - Pinned `0x` anchor layer (optional): clean minimal title/mark locked to screen space so the eye feels the world moving behind it.
  - Never apply full-screen live `ctx.filter = 'blur(...)'` to a whole 4K canvas every frame (it costs 3x+ render time); pre-blur static offscreen far/near layers once or use `gl3d.js` GPU mipmap DoF.
- **Close-range ink/line-weight compensation:** when pushing in to scale `S`, divide authored stroke widths by `S^0.35` (`lookdev2d.lineWeight(basePx, scale)`). Dividing by `S` makes close-ups look sterile; `S^0.35` lets lines gain subtle presence as the camera moves closer.

## 3. Bridging `camera3d.js` into `gl3d.js` (2.5D WebGL2 stages)

`gl3d.js` uses real 3D perspective (`eye`, `target`, `up`, `fov`, `roll`), so every 3D cinematography move from `references/cinematography-3d.md` works directly on 2.5D UI/card stages via `camera3d.toGl3dView(pose, opts)`:

- **Scale convention:** at `fov 34–38°` (roughly `32–36 mm` full-frame) and distance `~1500–1700` units, `1` world unit equals `~1` pixel at 1080p. `frameBox()` + `toGl3dView()` places cards at exact `WS`–`ECU` ratios automatically.
- **Camera angles work on 2.5D panels too:** `three-quarter` (`az 22–35°, el 8–16°`) shows thickness/parallax stacks; `low-hero` (`el -10..-16°`, with `floorY` reflections) makes cards feel monumental; `dutch` (`roll ±8..12°`) adds kinetic energy via `view.roll`.
- **Off-centre vanishing point for depth cloners (`clonerEchoLayout()`):** receding Z-copies stacked behind a centred hero hide completely behind the front card; shifting the vanishing point toward an upper corner fans the receding trail out legibly (`5–8` copies, alpha `1.0 → 0.28`, staggered spring fan-out + synchronized ease-in snap-back).
- **Camera continuity & speed discipline:** keep steady pans within `hFOV / 7` °/s (`camera3d.checkPanSpeed()`), use `motionBlur` / `SUBFRAMES >= 12` on fast whip pans, vary framing across shots (mix `WS`, `MS`, `CU` instead of repeating one distance), and keep 9:16 key visuals inside `x: 72..960`, `y: 220..1520`.

## 4. 2D & 2.5D lighting, tinted shadows & atmosphere

Flat vectors with uniform `#000000` drop shadows look like templates. Light 2D and 2.5D scenes with the same **7 named lighting rigs** as 3D (`lookdev2d.LIGHTING_2D_PRESETS` and `lookdev2d.gl3dLightingRig(preset)`):

- **Directional shading on 2.5D cards (`gl3d.js` `view.lighting`):** pass `lighting: gl3dLightingRig('deakins-single-key')` (or any of the 7 rigs) to `stage.render(panels, view)`. The shader automatically shades each panel from its 3D surface normal against the key light, tints cool/warm shadow angles, and adds a grazing Fresnel rim highlight as cards turn.
- **Tinted shadows — never muddy grey:**
  - *Daylight:* shadows keep ~`0.5x` luminance of the lit surface while preserving hue and slightly boosting saturation (warm wood stays warm brown in shadow, grass stays rich teal-green).
  - *Golden hour / sunset:* shadows shift cool toward **violet-blue** against warm amber light, never muddy olive-brown.
  - *Noir / night:* deep indigo/slate shadow ambience (`7500–9000 K`) paired with warm practical pools (`1900–3200 K`, at least `1500 K` separation).
- **Aerial perspective & sky gradients:**
  - Far planes blend `25–40%` toward the horizon airlight colour (`lookdev2d.planeHaze()`) and lift their darkest values `12–15%` so distant elements never read darker than the foreground.
  - Calibrated skies (`lookdev2d.drawSkyGradient()`) stay luminous at the horizon and saturate cleanly toward zenith (`low/upper luminance ~1.28` by day, `~1.55` at golden hour) without muddy mid-band grey.
- **Grounded contact shadows (`lookdev2d.drawContactShadow()`):** combine a tight dark contact core directly under the base with a softer tinted drop blob offset away from the key light.
- **Restrained physical light-play (cap at `<= 2` per video!):**
  - *Spotlight Sweep (`drawSpotlightSweep()`):* on a dark stage (`0.06–0.08` dim base), a damped pendulum elliptical light sweeps across typography/hero before smoothly iris-opening.
  - *Sheen Sweep (`drawSheenSweep()`):* on dark cards/hardware, a single 115° dual-layer highlight band (wide soft `0.14` + narrow core `0.50` screen blend) clipped strictly inside the rounded silhouette, physically motivated by the card turning toward the key light. Skip light sweeps on bright white backgrounds where highlights read as invisible mud.
- **Emissive-only glow (`drawEmissiveGlow()`):** reserve soft radial bloom (`e-fold ≈ 1.5%` of frame height) strictly for actual light emitters (lamps, neon, sun, LEDs); plain white text and faces stay razor-sharp.

## 5. Tactile 2D surface detail (anti-slop craft)

Give flat shapes physical material evidence using deterministic seeded textures (`lookdev2d.createSurfaceTexture()` — zero `Math.random()`):

- **Surface presets:** `paper-grain` (editorial/print warmth), `cardstock` (cut-paper & Vox collage), `brushed-metal` (anisotropic hardware streaks), `frosted-noise` (glass/UI depth plates), `halftone-dots` (print accent), `film-grain` (organic low-alpha finish).
- **Bevel & edge light (`drawBevelCard()`):** dark/metallic UI cards read as physical objects when topped with a subtle directional `1–1.5 px` specular top-edge hairline, a darker bottom edge rim, and low-opacity micro-grain (`0.04–0.09` alpha).
- **Readable text grounds:** never place text directly over busy textured/parallax art without a calm plate, subtle scrim, or dedicated negative space.

## 6. Pre-viewer 2D / 2.5D QA checklist

- [ ] One coherent depth system per scene (multiplane, `gl3d.js`, depth layers or sprite stack — not mismatched fake drifts)
- [ ] Hero plane is razor-sharp while far/near planes carry deliberate depth anchors (speed gradient `>= 2x`, aerial haze, soft blur)
- [ ] Shadows are colour-tinted and grounded (contact core + offset drop blob), never flat muddy grey
- [ ] Light sweeps / spotlight reveals are physically motivated and capped at `<= 2` per video
- [ ] Surfaces show subtle tactile grain/bevel detail (no sterile default flat fills) and text has a clean ground
- [ ] Deterministic from `t`: rendering stills in forward and reverse order produces byte-identical frames

## Credits

Rules, optical multiplane formulas, shadow colour measurements and light-play parameters distilled from permissive open-source repositories: `alexgreensh/anidoodle` (Apache-2.0), `Vincentwei1021/video-shotcraft` (Apache-2.0), `mromidev/claude-animated-shorts` (MIT), `Alisa0808/vox-director` (MIT), `cth9191/animate` (MIT), `wheresryan22/anatomy` (MIT) and `motion-canvas/motion-canvas` (MIT). No upstream code copied verbatim.
