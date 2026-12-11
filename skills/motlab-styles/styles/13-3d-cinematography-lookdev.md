# 2D/2.5D & 3D Cinematography, Lighting & Lookdev

Real-lens camera angles, optical multiplane parallax (`lookdev2d.js`, `gl3d.js`), deterministic 3D moves (`camera3d.js`, `kit.py`), seven motivated lighting rigs (`lookdev2d.js`, `lookdev3d.js`, `kit.light_rig`), tactile 2D/PBR surface detail, and Blender Cycles lookdev pipelines (76 catalogued styles in `catalog/13-3d-cinematography-lookdev.json`).

- **Slots covered:** `motion` / `structure` (`cam3d-*`, `cam25d-*` angles, lenses, multiplane moves), `finish` (`light3d-*`, `light2d-*` lighting rigs & sweeps), `surface` (`pbr-*`, `tex2d-*` materials & tactile surfaces), `full` / `surface` / `structure` (`blender-*` Cycles pipelines)
- **Starter templates:** `templates/cinema-25d-stage.html` (offline zero-CDN 2D multiplane & WebGL2 `gl3d.js` stage), `templates/cinema-3d-three.html` (three.js r186 with `camera3d.js` + `lookdev3d.js`), `skills/motlab/templates/template-three.html`, or `skills/motlab/scripts/blender/kit.py` for Blender Cycles
- **Deep references:** `skills/motlab/references/cinematography-2d-25d.md`, `skills/motlab/references/cinematography-3d.md` and `skills/motlab/references/lookdev-lighting-pbr.md`
- **Discover styles:** `motlab styles browse 13-3d-cinematography-lookdev` or `motlab styles search "2.5d parallax lighting"` / `"low angle brushed metal studio lighting"`

## Camera angles, lenses & deterministic moves

- **Pick real focal lengths (full-frame 36x24 mm):** `24 mm` for wide environments and dramatic low-angle sweeps, `35–50 mm` for natural narrative shots and OTS coverage, `85 mm` as default for products and portraits, `105–135 mm` for macro craftsmanship and compression. Never rely on Three.js default `setFocalLength()` with `filmGauge=35`.
- **Name the shot size and angle deliberately:** frame by bounding box (`camera3d.frameBox()` / `kit.frame_bounds()`) using `EWS` (`0.15`), `WS` (`0.55`), `FS` (`0.80`), `MS` (`1.35`), `MCU` (`2.10`), `CU` (`3.20`) or `ECU` (`5.50`) and a deliberate angle (`three-quarter`, `low-hero`, `worms-eye`, `high-angle`, `overhead`, `profile`, `dutch`, `ots`).
- **One dominant move per shot:** use trapezoid velocity easing (`camera3d.trapezoid`) with calm holds, ease camera distance in log space, keep steady pans within the RED 7-second ceiling (`hFOV / 7` °/s via `camera3d.checkPanSpeed()`), and respect the 180° axis + 30° rule across cuts.

## Motivated lighting & colour management

- **Every light has a physical role:** key, fill, rim or practical — never ship flat ambient lighting. Keep at least `1500 K` separation when pairing warm and cool lights (`kelvinToRGB()`).
- **Tight shadow frustums (three.js):** use `THREE.PCFShadowMap` (never deprecated `PCFSoftShadowMap`), `2048x2048` shadow maps, `bias -0.0002`, `normalBias 0.02`, and fit the shadow camera to `~1.6 x heroRadius` so contact shadows stay crisp.
- **Tone mapping parity:** use `ACESFilmic` / `AgX` for cinematic highlight roll-off, and `NeutralToneMapping` (three.js) / `Khronos PBR Neutral` (Blender) when verifying exact brand or glTF albedo colour.

## PBR material & micro-detail rules

- **Binary metalness:** `0.0` for dielectrics (including painted metal, plastic, wood, glass, rubber, ceramic, fabric, skin) and `1.0` for raw conductors (steel, chrome, gold, copper, aluminium).
- **Roughness breakup & micro-bump:** modulate roughness by `±0.05`–`±0.14` and add subtle OpenGL (`+Y`) normal/bump detail via `lookdev3d.pbrMaterial()` or `kit.pbr_mat()`.
- **Strict colour spaces:** `sRGB` for Base Color / Emissive / Sheen Color maps; linear `NoColorSpace` / `Non-Color` for Normal, Roughness, Metallic, AO and ORM (`R=AO, G=Roughness, B=Metallic`) maps.
- **Three.js `MeshPhysicalMaterial` safeguards:** always pair `sheen > 0` with a non-black `sheenColor` (and base-colour compensation), keep `clearcoatRoughness >= 0.0525`, and never use `transmission` for skin.

## 2D & 2.5D optical multiplane & `gl3d.js` stages

- **True multiplane parallax (`lookdev2d.createMultiplane()`):** place camera distance `D = 1 / zoom` from hero plane `z = 0` so every plane scales by `lens / (D + z)`. Solve `lens = holdScale / zoom` (`multiplaneDollyZoom()`) for exact 2D Vertigo dolly-zooms, and scale ink widths by `S^0.35` (`lineWeight()`).
- **2.5D WebGL2 panel stages (`gl3d.js`):** convert any `camera3d` pose with `camera3d.toGl3dView(pose, opts)` and pass `lighting: lookdev2d.gl3dLightingRig(preset)` + `roll` so 2D UI cards receive directional key/fill wrap shading, grazing Fresnel rims, floor reflections and mipmap DoF without a CDN.
- **Tinted shadows & restrained light-play:** shift shadows into the scene's colour mood (warm hue-preserved daylight, violet-blue sunset shadows, cool noir fill), blend far layers `25–40%` toward horizon airlight (`planeHaze()`), and cap physical light sweeps (`drawSpotlightSweep()`, `drawSheenSweep()`) to `<= 2` per video on dark grounds.
- **Tactile surfaces:** break up flat vectors with deterministic `createSurfaceTexture()` (`paper-grain`, `cardstock`, `brushed-metal`, `frosted-noise`) and `drawBevelCard()`.

## Combining with other slots

- Stack one PBR `surface` (`pbr-brushed-metal-anisotropic`) + one camera `motion` (`cam3d-low-angle-hero-push`) + one lighting `finish` (`light3d-reflective-strip-luxury`) + optional kinetic `type` (`codrops-editorial-line-sweep`).
- Keep **only one 3D lighting rig** active per scene (`compose` warns automatically if two competing `light3d-*` rigs are stacked).

## Checklist before opening the viewer

- [ ] Shot size (`WS`–`ECU`), focal length (mm) and named camera angle chosen intentionally
- [ ] Hero reads cleanly in grayscale silhouette with grounded contact shadows (no floating gap)
- [ ] Specular highlights break up across surfaces (procedural roughness/normal maps, no `#808080` plastic look)
- [ ] `lookdev3d.auditScene3D(scene, renderer)` reports zero colour-space or shadow issues (three.js)
- [ ] Steady pan speed stays within `hFOV / 7` °/s (or motion blur enabled for whips) and `t` seeking is byte-deterministic

## Credits

Rules, optics, multiplane parallax formulas, lighting ratios and PBR/2D surface parameters distilled from permissive open-source repositories: `CloudAI-X/threejs-skills` (MIT), `gamedev-skills/awesome-gamedev-agent-skills` (Apache-2.0), `img2threejs/img2threejs` (Apache-2.0), `EL4CTEO/blender-skills` (MIT), `arjun988/blender-skills` (MIT), `viettranx/3dviz-pro-max` (MIT), `matinsizen/ai-3d-animator-skill` (MIT), `sirioberati/ai-filmmaking-camera-control-seedance-2-5` (MIT), `Leonxlnx/cinetic` (MIT), `0xzgbot/hermes-media-skill-pack` (MIT), `keng1304/awesome-ai-visual-realism-prompts` (MIT), `Rylaispirit/cinematic-video-prompt-skill` (MIT), `yomotsu/camera-controls` (MIT), `0beqz/realism-effects` (MIT), `mrdoob/three.js` (MIT), `alexgreensh/anidoodle` (Apache-2.0), `Vincentwei1021/video-shotcraft` (Apache-2.0), `mromidev/claude-animated-shorts` (MIT), `Alisa0808/vox-director` (MIT) and `cth9191/animate` (MIT). No upstream code copied verbatim.
