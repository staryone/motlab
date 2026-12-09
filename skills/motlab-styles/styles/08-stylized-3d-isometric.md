# Stylized 3D, Isometric, Voxel & Toon/Cel

Orthographic isometric blocks and machine cutaways, Zdog flat-round pseudo-3D, voxel SVG worlds, cel-shaded anime Three.js scenes, studio glass/clay materials and procedural dioramas (104 catalogued styles in `catalog/08-stylized-3d-isometric.json`).

- **Primary slot:** `surface` (3D / isometric rendering style)
- **Starter templates:** `templates/isometric-3d-2d.html` (offline zero-CDN Canvas 2D isometric/pseudo-3D starter), or `skills/motlab/templates/template-three.html` / `template-3d.html` for full Three.js / `gl3d.js` scenes
- **Discover styles:** `motlab styles browse 08-stylized-3d-isometric` or `motlab styles search "<3d style>" --family 08-stylized-3d-isometric`

## Projection and geometry rules

- **Isometric Canvas 2D (`isomer`, `obelisk`, `anatomy`, `hairline`):** Use true 2:1 or 30-degree isometric projection (`sx = (x - y) * cos(30deg)`, `sy = (x + y) * sin(30deg) - z`). Shade the 3 faces consistently from one top-left key light: top face `100%`, left face `76%`, right face `54%` (with subtle cool hue shift into shadow).
- **Flat-round pseudo-3D (`zdog`):** Draw thick round-capped strokes and sorted depth primitives (`z` painter's algorithm) with flat solid fills, zero harsh specular glare, and crisp friendly silhouettes.
- **Cel / Toon Three.js (`anime-cel-toon-3d`, `sakura-crossing`, `diorama`):** Use 2–3 quantized diffuse bands (`step(0.15, NdotL)` + `step(0.65, NdotL)`), tinted shadows (shift darks toward violet/indigo instead of muddy grey), bright grazing Fresnel rim light (`pow(1 - NdotV, 3)`), and optional inverted-hull dark ink outline (`1.5`–`3` px).
- **Studio Clay / Glass (`three-matte-clay-minimal`, `three-glass-transmission-studio`):** Single soft overhead key light + subtle cool fill + soft contact shadow directly beneath the hero so objects sit grounded instead of floating.

## Camera and motion discipline

- **One continuous move per shot:** Push in or orbit cleanly (`15` to `45` degrees over `2.5` to `4.5` s, `outExpo` or `inOutCubic`); never let an orbit bounce back or rock aimlessly back and forth.
- **Exploded cutaways (`isometric-anatomy-cutaway`):** Separate sub-assemblies along a single clean vertical or isometric axis (`+40` to `+120` px) with `0.08` s stagger, followed by hairline leader lines and crisp numeric labels.
- **Depth cues:** Gently soften distant background planes or tint them `10%`–`20%` toward the horizon colour (atmospheric perspective).

## Combining with other slots

- Combine `surface: isometric-anatomy-cutaway` or `surface: zdog-flat-round-3d` with `structure: ad-morph` (hero morphing between product angles), `type: codrops-editorial-line-sweep`, and `finish: film-grain-16mm-organic`.
- Keep Three.js scenes deterministic from `t` (no `THREE.Clock().getDelta()`); compute rotation/position directly as a function of `t`.

## Checklist before opening the viewer

- [ ] Consistent single key-light direction across all 3D/isometric faces
- [ ] Camera orbits or pushes in one continuous direction (no swing-back)
- [ ] Objects feel grounded with crisp contact shadows or clean isometric base plates
- [ ] Depth sorting (painter's order in 2D or depth buffer in Three.js) has zero popping or Z-fighting

## Credits

Adapted 3D and stylized projection rules from `mrdoob/three.js` (MIT), `pmndrs/drei` (MIT), `wheresryan22/anatomy` (MIT), `img2threejs/img2threejs` (Apache-2.0), `metafizzy/zdog` (MIT), `jdan/isomer` (MIT), `nosir/obelisk.js` (MIT), `lucasmarkes/hairline` (MIT), `sloemo01/diorama` (MIT), `meodai/heerich` (MIT), `Kenton-GMI/sakura-crossing` (MIT), `StarKnightt/golden-line` (MIT), `ColinLeung-NiloCat/UnityURPToonLitShaderExample` (MIT), `ykob/sketch-threejs` (MIT), `amandaghassaei/OrigamiSimulator` (MIT), `Moh4696/open-3d-skills` (MIT) and `oframe/ogl` (Unlicense).
