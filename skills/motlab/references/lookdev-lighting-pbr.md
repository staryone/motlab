# 3D Lookdev: Cinematic Lighting Rigs, PBR Textures & Surface Detail

Concrete lighting and material rules for three.js r186 (`scripts/lookdev3d.js`) and Blender 4.2–5.3 (`scripts/blender/kit.py`, `skills/motlab-assets/scripts/blender/asset3d.py`). The user's references and notes always lead; use these rules to avoid flat ambient CG lighting, plastic-looking shaders, broken colour spaces, and floating objects.

## 1. Motivated lighting, contrast ratios & Kelvin colour

Never ship a scene lit only by uniform ambient light or a single unmotivated white light. Every light needs a role (`key`, `fill`, `rim`, `practical`, `env`) and a physical source story (softbox, window, sun, streetlamp, bounce card).

### Colour temperature (Kelvin → mood)

| Source / mood | Kelvin | Approx. linear tint | Use it for |
|---|---:|---|---|
| Candle / firelight | `1900 K` | Deep amber-orange | Intimate, period, dramatic low-key practicals |
| Tungsten / warm lamp | `3200 K` | Warm golden white | Warm interior practicals, Deakins warm-key vs cool-shadow |
| Golden hour sun | `3800–4500 K` | Amber-gold | Low-angle sun rim, warm product/hero glow |
| Studio / daylight | `5500–5600 K` | Neutral white | Clean commercial products, accurate colour lookdev |
| Overcast sky / shade | `6500–7000 K` | Soft cool white | Shadow fill, colour-true catalog & macro detail |
| Dusk / moonlight | `8000–9500 K` | Cool steel blue | Night exteriors, cold fill against warm practicals |

**Separation rule:** when pairing warm and cool lights (key vs fill, practical vs environment), keep at least **`1500 K` difference** so shadows and highlights read with dimensional depth instead of muddy grey.

### Contrast ratios

| Look | Key : Fill | Rim : Key | World / Env | Character |
|---|---:|---:|---:|---|
| Overcast / catalog | `1.5 : 1` | `0.4 : 1` | High (`0.8–1.0`) | Soft wrap, colour-accurate, zero harsh shadows |
| Clean 3-point studio | `3 : 1` | `0.8 : 1` | Medium (`0.45–0.7`) | Crisp product/character readability with sculpted form |
| Dramatic single-key | `6 : 1` to `8 : 1` | `1.2 : 1` | Very low (`0.05–0.15`) | High contrast, negative fill on shadow side, strong mood |
| Chiaroscuro / noir | `10 : 1+` | `1.5 : 1` | Near black (`0.01–0.05`) | Deep shadows, silhouette edges, motivated practical shafts |

## 2. Seven named lighting rigs (shared across three.js & Blender)

Use the same preset names in `lookdev3d.setupLightingRig()` (three.js) and `kit.light_rig()` (Blender) so lookdev translates cleanly between engines:

| Preset | Key | Fill | Rim / Accent | Env / Backdrop | Best for |
|---|---|---|---|---|---|
| `studio-3pt` | `45°` side, `35°` up, `5600 K`, soft | Opposite `-50°`, `15°` up, `1/3` power, `6500 K` | Behind `160°`, `40°` up, `0.8x` key, `5200 K` | Neutral PMREM (`0.55`), clean shadow floor | Commercial products, characters, lookdev approval |
| `reflective-strip` | Tall vertical softbox strip (`RectAreaLight` / `AREA` rect) grazing the hero edge | Opposite narrower dim strip (`1/4` power) + dark negative fill | Top overhead strip skimming top bevels | Low dark studio gradient (`0.18`) | **Glass, chrome, polished metal, phones, cars** — shape the reflections, not the brightness |
| `deakins-single-key` | Single motivated warm key (`3200 K`) at `65°` side, `28°` up | Negative fill (no fill light) | Subtle cool edge (`7500 K`, `0.35x`) | Deep cool ambient (`0.08`) + matching subtle fog/haze | Dramatic product hero, thriller/cinematic interiors |
| `golden-backlight` | Low warm sun (`3800 K`, `12°` elev) behind-side (`145°`) | Warm gold bounce (`3600 K`, `0.28x`) from front-low | Sun itself acts as bright luminous rim | Warm-to-indigo dusk sky / fog | Outdoor reveals, silhouettes, warm editorial stories |
| `neon-wet-noir` | Magenta/pink practical (`#ff3d9a`) from `+60°` side | Cyan/teal counter-fill (`#22d3ee`) from `-65°` | Cool rim + low-roughness wet floor (`roughness 0.14`) | Near-black (`0.04`) + dark fog | Cyberpunk, tech night scenes, urban stylised shots |
| `overcast-soft` | Large overhead-front zenith diffuse (`6500 K`) | Wrap-around hemisphere sky/ground bounce | Soft `0.3x` separation rim | Bright neutral dome (`0.85`) | Macro textures, food/fabric/clay, colour-true assets |
| `cel-anime-rim` | Crisp high-angle sun (`5500 K`, `50°` up) | Cool violet/indigo hemisphere shadow tint | Sharp grazing Fresnel rim (`#fff3d6`) | Stylized sky dome | Anime/toon 3D, playful mascots, graphic dioramas |

## 3. Shadow, IBL & colour-management discipline

### three.js r186 (`lookdev3d.js`)
- **Shadows need all 3 switches:** `renderer.shadowMap.enabled = true`, `key.castShadow = true`, and every actor `castShadow = true` + floor `receiveShadow = true`.
- **Use `THREE.PCFShadowMap`** (already soft in r182+; `PCFSoftShadowMap` is deprecated and logs warnings).
- **Tight shadow frustum:** fit `key.shadow.camera` (`left/right/top/bottom/near/far`) to `~1.6 × heroRadius` around the hero target, with `mapSize` `2048×2048`, `bias = -0.0002`, `normalBias = 0.02`. An oversized frustum blurs contact shadows into mush.
- **Scale punctual lights when rescaling scenes:** `PointLight` and `SpotLight` use physical inverse-square falloff (`decay = 2`). Scaling a scene uniformly by `s` requires `distance' = s * distance` and `intensity' = s² * intensity` (directional lights do not scale).
- **IBL & HDR environments:** load `.hdr`/`.exr` via `HDRLoader`/`EXRLoader` (`mapping = EquirectangularReflectionMapping`) or use `PMREMGenerator` with `RoomEnvironment` (dispose the room & generator after baking). Tune strength with `scene.environmentIntensity` and orientation with `scene.environmentRotation` (`material.envMapIntensity` only affects per-material `envMap`).
- **Tone mapping:** always set `renderer.outputColorSpace = THREE.SRGBColorSpace` and pick one curve:
  - `THREE.ACESFilmicToneMapping` or `THREE.AgXToneMapping` for cinematic roll-off.
  - `THREE.NeutralToneMapping` (Khronos PBR Neutral) for brand-accurate product colours and Blender lookdev parity.
  - If using `EffectComposer`, **always end the chain with `OutputPass`** or the render comes out dark and untoned.
- **Avoid point-light shadows unless essential** (6 shadow passes per light); keep shadows on the primary key/spot light.

### Blender 4.2 – 5.3 (`kit.py` & `asset3d.py`)
- **View transform:** use `AgX` (`AgX - Medium High Contrast`) for final cinematic shots, and **`Khronos PBR Neutral`** when judging or matching brand/glTF albedo colours against three.js.
- **Softness = physical light size:** a larger, closer `AREA` light creates softer shadows and prevents Cycles fireflies (never use a tiny 0.05 m light at 50,000 W).
- **Light linking (Blender 4.0+/5.x):** assign `light_obj.light_linking.receiver_collection` (`kit.link_light()`) so a bright hero rim light sculpts the product without washing out the backdrop.
- **Sky & HDRI:** use `kit.hdri_world(path, strength, rotation_z)` for Poly Haven CC0 HDRIs, or `kit.sky_world(elevation_deg, rotation_deg)` which selects Blender 5.x `MULTIPLE_SCATTERING` sky (falling back cleanly to `NISHITA` on 4.x).
- **Volumetric haze:** `kit.volumetric_haze(density=0.02, anisotropy=0.6)` adds visible light shafts in Cycles (raise samples and warn the user about extra render time).
- **Blender 5.x API safety:** always find shader nodes by `n.type` (e.g. `BSDF_PRINCIPLED`), never localized names; do not rely on deprecated `material.use_nodes` or legacy `action.fcurves` (5.x uses channelbags).

## 4. The 7 PBR rules & measured material table

Violating these rules is the #1 reason 3D renders look like cheap plastic CGI:

1. **Metallic is binary:** `0.0` for dielectrics (plastic, paint, wood, stone, rubber, fabric, glass, skin) and `1.0` for raw conductors (steel, chrome, gold, copper, aluminium). **Painted metal is dielectric (`0.0`)** with metalness `1.0` only inside chipped wear masks.
2. **Base colour = pure albedo (no baked shadows/highlights):** keep dielectrics within linear `0.012–0.87` (~sRGB `30–240`: charcoal ≈ `45–55`, snow ≈ `235–240`). Metals carry their reflectance colour in albedo (`sRGB 180–255`, never near-black). Ban untinted default `#808080` grey.
3. **Roughness breakup carries realism:** real surfaces never have one uniform scalar roughness. Modulate roughness by `±0.08` to `±0.20` with procedural noise, smudges, grain or edge wear (`lookdev3d.proceduralTextureSet()` in three.js; `kit.pbr_mat(..., rough_var=0.12)` in Blender).
4. **Strict colour spaces:**
   - **sRGB (`THREE.SRGBColorSpace` / Blender `sRGB`)**: `map` (Base Color), `emissiveMap`, `sheenColorMap`.
   - **Linear data (`THREE.NoColorSpace` / Blender `Non-Color`)**: `normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`, `bumpMap`, `displacementMap`, `thicknessMap`, `ORM`. Wrong colour space washes out albedo or flattens normals.
5. **OpenGL normal maps (`Y+`):** Blender, glTF and three.js all expect OpenGL tangent normals (`+Y` up). If an external texture pack ships DirectX normals (`-Y`), invert the green channel before use.
6. **Three.js `MeshPhysicalMaterial` exact quirks (verified against source):**
   - `sheen` alone does nothing because `sheenColor` defaults to `#000000`; always set a non-black `sheenColor`. Moreover, `sheen` darkens diffuse base energy by `1 - 0.157 * max(sheenColor)` — `lookdev3d.pbrMaterial()` compensates base colour automatically when requested.
   - `clearcoatRoughness` is clamped internally at `>= 0.0525` (`0.0` renders identically to `0.0525`).
   - **Never use `transmission` for skin** (screen-space glass refraction looks glassy and costs an extra render target). Use subtle `clearcoat: 0.12–0.18, clearcoatRoughness: 0.35–0.45` in three.js, or true `Subsurface Weight/Scale` (`0.005–0.02 m`) in Blender Cycles.
   - For `transmission > 0` (glass/liquid), set `opacity: 1`, `transparent: false` (three.js handles transmission separately), realistic `ior` (`1.33` water, `1.5` glass), and non-zero `thickness` matching world scale.
7. **Micro-detail & grounded contact:** chamfer/bevel hard edges (`RoundedBoxGeometry` or Blender Bevel) so rims catch specular highlights, add subtle procedural bump/normal micro-relief, and verify crisp contact shadows where objects meet a surface.

### Measured PBR starting priors (adapt to references)

| Preset | Metalness | Roughness | Extra physical params | Procedural micro-detail |
|---|---:|---:|---|---|
| `polished-metal` | `1.0` | `0.12` | `envMapIntensity: 1.2` | Subtle micro-smudge roughness (`±0.05`) |
| `brushed-metal` | `1.0` | `0.34` | `anisotropy: 0.85` | Directional brushed streak normal + roughness |
| `anodized-alu` | `1.0` | `0.28` | `anisotropy: 0.25` | Fine bead-blast micro-bump (`scale 40`) |
| `gold` / `copper` / `brass` | `1.0` | `0.22–0.30` | Tinted F0 albedo (`#f5cf72`, `#e28d6b`, `#d8b468`) | Subtle patina/fingerprints in roughness |
| `painted-metal` | `0.0` | `0.38` | `clearcoat: 0.85, clearcoatRoughness: 0.08` | Subtle orange-peel normal + optional edge wear |
| `glossy-plastic` | `0.0` | `0.26` | `clearcoat: 0.25, ior: 1.5` | Light specular breakup (`±0.06`) |
| `matte-plastic` | `0.0` | `0.66` | `ior: 1.5` | Fine stipple/grain bump |
| `matte-rubber` | `0.0` | `0.86` | `ior: 1.48` | Mottled high-frequency grip bump |
| `ceramic-glaze` | `0.0` | `0.24` | `clearcoat: 0.75, clearcoatRoughness: 0.08` | Very subtle hand-thrown glaze undulation |
| `clear-glass` | `0.0` | `0.05` | `transmission: 1.0, ior: 1.5, thickness: 0.4` | Clean Fresnel; edge reflections from strip lights |
| `frosted-glass` | `0.0` | `0.48` | `transmission: 0.88, ior: 1.5, thickness: 0.5` | Fine etched micro-normal |
| `wood-raw` / `wood-varnish` | `0.0` | `0.72` / `0.38` | Varnish adds `clearcoat: 0.70` | Stretched wood-grain albedo + roughness + bump |
| `concrete-stone` | `0.0` | `0.84` | High AO in crevices | Multi-scale mineral mottle + porous bump |
| `fabric-matte` | `0.0` | `0.86` | `sheen: 0.65, sheenRoughness: 0.80` (with `sheenColor`) | Crosshatch weave normal + subtle fuzz |
| `velvet` / `silk` | `0.0` | `0.72` / `0.32` | Velvet `sheen: 1.0, sheenRoughness: 0.65`; Silk `sheen: 0.85, sheenRoughness: 0.25, anisotropy: 0.45` | Fine directional weave |
| `clay` | `0.0` | `0.88` | `specularIntensity: 0.25` | Low-frequency hand-sculpt bump + subtle fingerprint |
| `puffy-soft` | `0.0` | `0.42` | `sheen: 0.55, clearcoat: 0.20, clearcoatRoughness: 0.45` | Zero sharp edges; smooth soft wrap |
| `skin-stylized` | `0.0` | `0.50` | Three.js `clearcoat: 0.14, clearcoatRoughness: 0.38`; Blender `sss: 0.25` | Fine pore normal + warm shadow bounce |

## 5. Lookdev workflow & QA checklist

Follow the studio lookdev loop instead of tweaking lighting and materials blindly at once:
1. **Silhouette / Clay pass:** inspect shape, proportions, contact with the floor, and camera framing on neutral grey before fancy materials.
2. **Base PBR + Neutral rig (`studio-3pt`, `NeutralToneMapping` / `Khronos PBR Neutral`):** check that metals read as metal, dielectrics read as dielectric, and colours match references.
3. **Beauty lighting rig:** switch to the scene's mood rig (`deakins-single-key`, `reflective-strip`, `golden-backlight`, `neon-wet-noir`, etc.) and change **one variable per check** (light OR material OR camera).
4. **Still audit (`motlab stills` + `contact_sheet.py`):**
   - [ ] Does the hero read clearly in grayscale (silhouette + value separation between hero and background)?
   - [ ] Are contact shadows visible and anchored cleanly under grounded objects (no floating gap, no shadow acne)?
   - [ ] Do specular highlights break up across surfaces (no flat uniform roughness or default `#808080` grey)?
   - [ ] Do all edges catch light cleanly (bevels / smooth normals, no Z-fighting)?
   - [ ] In three.js, does `lookdev3d.auditScene3D(scene, renderer)` report zero `colorMapsNotSRGB`, active tone mapping, and shadows enabled?
   - [ ] When handing off Blender → three.js (`asset3d.bake(..., pack_orm=True)`), do ORM (`R=AO, G=Rough, B=Metal`), OpenGL normals, and scale match in `model.html`?

## Credits

Rules and physical parameters distilled from permissive open-source repositories: `CloudAI-X/threejs-skills` (MIT), `gamedev-skills/awesome-gamedev-agent-skills` (Apache-2.0), `img2threejs/img2threejs` (Apache-2.0), `EL4CTEO/blender-skills` (MIT), `arjun988/blender-skills` (MIT), `viettranx/3dviz-pro-max` (MIT), `matinsizen/ai-3d-animator-skill` (MIT), `sirioberati/ai-filmmaking-camera-control-seedance-2-5` (MIT), `Leonxlnx/cinetic` (MIT), `0xzgbot/hermes-media-skill-pack` (MIT), `keng1304/awesome-ai-visual-realism-prompts` (MIT) and `Rylaispirit/cinematic-video-prompt-skill` (MIT). No upstream code copied verbatim.
