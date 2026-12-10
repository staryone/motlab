# 3D Cinematography, Lighting & PBR Lookdev

Real-lens 3D camera angles, framing and deterministic moves (`camera3d.js`, `kit.py`), seven motivated lighting rigs (`lookdev3d.js`, `kit.light_rig`), measured PBR materials with procedural surface micro-detail, and Blender Cycles lookdev pipelines (56 catalogued styles in `catalog/13-3d-cinematography-lookdev.json`).

- **Slots covered:** `motion` / `structure` (`cam3d-*` angles, lenses, moves), `finish` (`light3d-*` lighting rigs), `surface` (`pbr-*` materials), `full` / `surface` / `structure` (`blender-*` Cycles pipelines)
- **Starter templates:** `templates/cinema-3d-three.html` (three.js r186 with `camera3d.js` + `lookdev3d.js`), `skills/motlab/templates/template-three.html`, or `skills/motlab/scripts/blender/kit.py` for Blender Cycles
- **Deep references:** `skills/motlab/references/cinematography-3d.md` and `skills/motlab/references/lookdev-lighting-pbr.md`
- **Discover styles:** `motlab styles browse 13-3d-cinematography-lookdev` or `motlab styles search "low angle brushed metal studio lighting"`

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

Rules, optics, lighting ratios and PBR parameters distilled from permissive open-source repositories: `CloudAI-X/threejs-skills` (MIT), `gamedev-skills/awesome-gamedev-agent-skills` (Apache-2.0), `img2threejs/img2threejs` (Apache-2.0), `EL4CTEO/blender-skills` (MIT), `arjun988/blender-skills` (MIT), `viettranx/3dviz-pro-max` (MIT), `matinsizen/ai-3d-animator-skill` (MIT), `sirioberati/ai-filmmaking-camera-control-seedance-2-5` (MIT), `Leonxlnx/cinetic` (MIT), `0xzgbot/hermes-media-skill-pack` (MIT), `keng1304/awesome-ai-visual-realism-prompts` (MIT), `Rylaispirit/cinematic-video-prompt-skill` (MIT), `yomotsu/camera-controls` (MIT), `0beqz/realism-effects` (MIT) and `mrdoob/three.js` (MIT). No upstream code copied verbatim.
