# 3D Cinematography: Camera Angles, Lenses, Framing & Moves

Concrete camera direction rules for three.js (`scripts/camera3d.js`) and Blender (`scripts/blender/kit.py`). The user's references and notes always win; these rules stop 3D scenes from falling back to flat "security-camera" framing, awkward perspective distortion, or strobing pans.

## 1. Shot sizes (from subject height to frame height)

Choose a shot size per beat from what the viewer needs to read. Define framing by the ratio `S = subjectHeight / frameHeightAtSubjectPlane` so the camera lands at the right distance automatically (`camera3d.frameBox()` in three.js, `kit.frame_bounds()` in Blender):

| Code | Name | Target `S` | What fills the frame | Use it for |
|---|---|---:|---|---|
| `EWS` | Extreme Wide | `0.15` | Vast environment, tiny subject | Establishing scale, isolation, opening/release |
| `WS` | Wide / Full | `0.55` | Whole subject + clear environment context | Geography, blocking, product in its room |
| `FS` | Full Hero | `0.80` | Whole subject top-to-bottom with clean breathing room | Product hero reveal, character full-body |
| `MS` | Medium Shot | `1.35` | Upper half / core silhouette + immediate surroundings | Main action, gesture, product interaction |
| `MCU` | Medium Close-Up | `2.10` | Shoulders/upper third of subject | Reaction, branding face, primary control |
| `CU` | Close-Up | `3.20` | Face or hero feature filling the frame | Emotion, key material highlight, pivot beat |
| `ECU` | Extreme Close-Up / Macro | `5.50` | Micro-detail: bevel, weave, logo, droplet, lens | Tactile PBR craftsmanship, surface finish |

Composition anchors:
- **Eye line / focal feature on the upper third** (`screenOffset: [0, 0.08]` to `[0, 0.14]`): never dead-centre a character's eyes on the horizon line, and never crop through a joint (neck, elbow, wrist, knee).
- **Lead room**: when a subject faces or moves left/right, offset it opposite its gaze (`screenOffset x = ±0.12` to `±0.22`) so it looks into open space.
- **One point of interest per frame** inside the safe area (8% margin on 16:9; `x: 72..960`, `y: 180..1520` on 9:16).

## 2. Camera angles (azimuth, elevation, roll)

Never default to an arbitrary `(3, 3, 5)` eye. Name the angle intentionally — both `camera3d.js` and `kit.py` accept `{ azimuth, elevation, roll }` in degrees (`azimuth = 0` is front, `+` orbits right, `elevation = 0` is level, `+` looks down from above, `-` looks up from below):

| Angle preset | Azimuth | Elevation | Roll | Narrative / visual meaning |
|---|---:|---:|---:|---|
| `front` (Eye-level) | `0°` | `0°` | `0°` | Neutral, direct, architectural symmetry |
| `three-quarter` | `28°` to `40°` | `10°` to `18°` | `0°` | Most readable 3D silhouette; shows front + side + top volume |
| `low-hero` | `15°` to `35°` | `-12°` to `-22°` | `0°` | Monumental, confident, luxury product / hero dominance |
| `worms-eye` | `0°` to `25°` | `-35°` to `-55°` | `0°` | Dramatic towering scale, architecture, launch climax |
| `high-angle` | `20°` to `40°` | `28°` to `45°` | `0°` | Overview, diorama clarity, vulnerable or tabletop context |
| `overhead` (Flat-lay) | `0°` | `82°` to `89°` | `0°` | Knolling, UI/product layout, graphic symmetry (keep `< 89.5°` to avoid gimbal flip) |
| `profile` | `85°` to `95°` | `0°` to `8°` | `0°` | Formal silhouette, sleek side contour, reveal before turn |
| `dutch` (Canted) | `15°` to `35°` | `-5°` to `10°` | `±8°` to `±16°` | Tension, urgency, kinetic energy (use sparingly, never accidentally) |
| `ots` (Over-the-Shoulder) | `145°` to `160°` | `2°` to `8°` | `0°` | Subject-to-target relation; foreground shoulder occupies `20–30%` frame width |

> **Floor-plane rule for low angles:** on scenes with an opaque floor at `y = 0` (three.js) or `z = 0` (Blender), pass `minEyeY: 0.12` to `camera3d.frameBox()` or `min_eye_z=0.12` to `kit.frame_bounds()` so long-lens `low-hero` / `worms-eye` shots skim just above the floor instead of clipping underneath it.

## 3. Real lens optics (mm, sensors & depth of field)

Specify focal length in **millimetres (full-frame 36×24 mm equivalent)** per shot instead of guessing an arbitrary FOV.

| Focal length | FF hFOV | FF vFOV (16:9) | Perspective feel | Best for |
|---|---:|---:|---|---|
| `18–24 mm` | `90°–74°` | `59°–46°` | Wide, exaggerated depth & parallax, fast push-in feel | Environments, interiors, FPV sweeps, dramatic low-angle |
| `35 mm` | `54.4°` | `32.3°` | Natural storytelling eye | Master shots, walk-and-talk, tabletop scenes with context |
| `50 mm` | `39.6°` | `22.9°` | Neutral human perspective, minimal distortion | Medium shots, OTS coverage, clean explainers |
| `85 mm` | `23.9°` | `13.6°` | Flattering compression, calm straight lines | **Default for 3D product shots & portraits** |
| `100–135 mm` | `20.4°–15.2°` | `11.6°–8.6°` | Strong background compression, macro isolation | Close-ups, material details, high-end watch/device shots |
| `200 mm` | `10.3°` | `5.8°` | Flattened depth planes, telephoto tension | Distant isolation, layered silhouettes |

**Exact conversion formulas** (built into `camera3d.setLens()` and `kit.set_lens()`):
- Active extraction height for a target aspect ratio `a` on sensor `(W_s, H_s)`:
  - If `a >= W_s / H_s` (landscape 16:9 on 36×24 FF): `h_eff = W_s / a` (`20.25 mm` for 16:9 on FF), `w_eff = W_s`.
  - If `a < W_s / H_s` (portrait 9:16): `w_eff = H_s * a`, `h_eff = H_s` (or frame on width so vertical shots don't crop too tight).
- Vertical FOV for `THREE.PerspectiveCamera.fov`:
  `vFovDeg = 2 * atan(h_eff / (2 * mm)) * 180 / PI`
  Do **not** rely on `camera.setFocalLength()` defaults: its `filmGauge = 35` shifts FOV silently with aspect ratio.
- Thin-lens Depth of Field (Blender `cam.data.dof` or three.js bokeh):
  `H = (mm * mm) / (fstop * coc) + mm` (`coc = 0.029 mm` on FF, `0.020 mm` on S35 16:9).
  Near focus `Dn = s * (H - mm) / (H + s - 2 * mm)`; Far focus `Df = s * (H - mm) / (H - s)` (for `s < H`).
  Use `f/2.8–f/5.6` for real-scale products (1 unit = 1 m), `f/1.4–f/2.0` for portraits, `f/8–f/11` for wide environments.

## 4. Motivated camera moves, speed limits & continuity

A camera move needs a reason. Without a reason, hold a composed shot with a subtle `2–4%` living creep so the frame breathes without wandering.

### Rig rules in numbers
- **Never linear by default.** Use a trapezoid speed profile (`easeInOutCubic` / `outExpo` over `15–30%` of the move at each end) or 3-pass smoothed curves. Linear speed is allowed only on continuous turntables and conveyor/scroll shots.
- **Composed holds.** Give major start/end compositions `0.4–0.8 s` of calm landing or very slow creep (`< 3%` scale drift), never slamming into a cut mid-acceleration (unless intentionally cutting on a whip/push-in peak).
- **One dominant axis per shot.** Pick ONE primary move (`dolly`, `orbit`, `crane`, `truck`, `pan`, `tilt`, or `dollyZoom`). Keep any secondary drift at `≤ 25%` of the primary displacement so the camera never feels floaty or drunken.
- **Never reverse direction mid-shot.** An orbit or push-in keeps one clean direction; rocking back and forth looks accidental.
- **Pan/tilt speed ceiling (RED 7-second rule at 24–30 fps, 180° shutter):** keep steady pans at or below `hFOV / 7` degrees per second (`~10.5°/s` at 24 mm, `~7.8°/s` at 35 mm, `~5.7°/s` at 50 mm, `~3.4°/s` at 85 mm) unless using motion blur (`SUB >= 8` / whip pan) or tracking a locked subject. `camera3d.checkPanSpeed()` checks this automatically.
- **Dolly vs Zoom:**
  - *Dolly* moves the camera physically → changes parallax and perspective (use for immersion, reveals, product approach).
  - *Zoom* changes focal length in place → flattens/magnifies without parallax (use for compression or crash zoom).
  - *Dolly-Zoom (Vertigo)* varies `mm(t)` and distance simultaneously via `distance(t) = targetHeight / (2 * tan(vFov(mm(t)) / 2))` so the hero stays constant size while the background warps dramatically (a `2.5x–3.5x` focal ratio such as `28 mm → 85 mm` reads clearly).

### Multi-shot continuity rules
- **180° line-of-action rule:** when cutting between angles of two subjects (or a hero facing a target), keep every camera on the same side of the imaginary axis between them so screen-left/screen-right direction never flips unexpectedly.
- **30° rule:** on a cut to the same subject, change camera azimuth by at least `30°` OR jump at least 2 shot-size bands (e.g. `WS → MCU`, `MS → CU`) so the cut looks deliberate rather than a jump-cut mistake.
- **Eye-trace across cuts:** place the next shot's primary subject near where the viewer's eye rested at the end of the previous shot.
- **Match motion across a cut:** if cutting mid-movement (action cut or continuous camera handoff), compute the next scene's `t = 0` pose as the previous scene's pose at `TOTAL` (one frame past its last frame).

## 5. Matching `camera3d.js` (three.js) and `kit.py` (Blender)

Both helpers share the same deterministic contract (pure function of time `t`, safe for arbitrary frame seeking):

| Concept | three.js (`scripts/camera3d.js`) | Blender (`scripts/blender/kit.py`) |
|---|---|---|
| Real focal length | `setLens(cam, 85, W / H)` | `kit.set_lens(cam, mm=85, fstop=4.0, focus_target=hero)` |
| Auto-frame subject | `frameBox(box, { shot: 'FS', mm: 85, azimuth: 32, elevation: 14 })` | `kit.frame_bounds(cam, [hero], shot='FS', azimuth=32, elevation=14)` |
| Dolly push-in | `dolly(t, fromPose, toPose, { from, to, ease: 'outExpo' })` | `kit.dolly_pose(t, p0, p1, start, end)` |
| Orbit | `orbit(t, frame, { azFrom: -25, azTo: 35, from: 0, to: END })` | `kit.orbit_pose(t, center, dist, az_from=-25, az_to=35, elev=14)` |
| Dolly-zoom | `dollyZoom(t, cam, target, subjectHeight, { mmFrom: 28, mmTo: 85 })` | `kit.dolly_zoom_pose(t, cam, target, subject_h, mm_from=28, mm_to=85)` |
| Seeded handheld | `handheld(t, { amount: 0.015, rotDeg: 0.4, speed: 1.8, seed: 1 })` | `kit.handheld_offset(t, amount=0.015, rot_deg=0.4, speed=1.8, seed=1)` |

## 6. Pre-render camera QA checklist

- [ ] Every shot declares shot size (`WS`–`ECU`), lens in `mm`, angle preset, and one motivated move (or explicit hold + subtle creep)
- [ ] Subject bounding box fits cleanly with breathing room; eyes/hero detail sit near the upper third and never clip frame edges
- [ ] Start and end poses land cleanly without linear stops or mid-shot direction reversal
- [ ] Steady pans stay within `hFOV / 7` °/s (or enable motion blur `SUB >= 8` / Cycles motion blur on intentional whips)
- [ ] Multi-shot cuts respect the 180° axis and change angle `>= 30°` or jump `>= 2` shot-size bands
- [ ] `t` seeking is deterministic: rendering stills in reverse order produces byte-identical frames
