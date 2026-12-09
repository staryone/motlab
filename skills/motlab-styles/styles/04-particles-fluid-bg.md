# Particles, Fluid Simulation & Ambient Backdrops

Deterministic particle emitters, confetti/fireworks celebrations, Navier-Stokes fluid swirls, vector-field streamlines, organic morphing blobs and looping ambient backdrops (73 catalogued styles in `catalog/04-particles-fluid-bg.json`).

- **Primary slot:** `fx` (ambient backdrop or payoff accent)
- **Starter template:** `templates/particles-fluid-2d.html`
- **Discover styles:** `motlab styles browse 04-particles-fluid-bg` or `motlab styles search "<effect>" --family 04-particles-fluid-bg`

## Deterministic simulation rule (critical for motlab)

- Every frame must compute directly from `t` (closed-form ballistic equations `x0 + vx*dt`, `y0 + vy*dt + 0.5*g*dt*dt`, seeded PRNG `mulberry32`, simplex/value noise fields) **or** step a fixed-dt simulation from `t = 0` with a constant seed for short bursts.
- Never use `Math.random()` inside `renderAt(t)` — headless Chrome renders scenes at arbitrary timestamps (`?t=`), and random calls cause flickering frames.

## Density, scale and visual restraint

- **Ambient backdrops (`vanta`, `fieldplay`, `granim`, `blobs`):** Keep backdrop luminance low (`10%` to `25%` contrast against the base fill) and drift slow (`12` to `35` px/s) so foreground typography and UI panels stay effortless to read.
- **Particle count budget (2D Canvas):** `80` to `350` particles at 1080p/4K with flat fills or pre-baked soft sprites (never `shadowBlur` per particle — `docs/rendering.md` showed 160 `shadowBlur` calls cap 2D rendering near 32 fps).
- **Payoff bursts (`confetti`, `fireworks`, `sparks`):** Fire at the exact event beat (`t = eventTime`), spread over `0.15` s, peak brightness in `0.2` s, and decay cleanly over `1.4` to `2.4` s with air drag (`exp(-k * dt)`).
- **Looping backgrounds:** For seamless loops of length `TOTAL`, drive angles with `2 * Math.PI * (t / TOTAL)` and wrap toroidal coordinates modulo canvas bounds + margin.

## Colour and depth

- Use 2–3 depth layers (far small dim particles moving at `0.35x`, mid at `0.7x`, foreground crisp at `1.0x`) for natural parallax.
- Match particle colours to the brand's primary + 1–2 tint steps (`white` / pale tint reserved for hot cores and glints).

## Sound cues

- Pair `confetti` and `fireworks` launches with a crisp `pop` (`-10` dB) followed by a subtle shimmer/crackle tail (`-18` dB).
- Under ambient `fluid`, `wind` or `space` backdrops, use a quiet low-passed air bed (`-22` to `-26` dB).

## Combining with other slots

- Ideal as the `fx` layer underneath `structure: kinetic-reel`, `structure: ad-morph`, or `type: kinetic-type`.
- Keep backdrop opacity restrained when paired with `surface: hand-drawn` or `surface: editorial-paper` (use muted ink specks or slow paper grain rather than neon WebGL fluids).

## Checklist before opening the viewer

- [ ] Zero `Math.random()` calls inside `renderAt(t)`; same `t` draws pixel-identical frames
- [ ] No per-particle `shadowBlur`; fast 60 fps canvas draw
- [ ] Ambient backdrops stay quiet enough that foreground text passes >= 4.5:1 contrast
- [ ] Payoff bursts align to the exact beat time in `window.EVENTS`

## Credits

Adapted motion physics and presets from `PavelDoGreat/WebGL-Fluid-Simulation` (MIT), `tsparticles/tsparticles` (MIT), `tengbao/vanta` (MIT), `catdad/canvas-confetti` (ISC), `crashmax-dev/fireworks-js` (MIT), `sarcadass/granim.js` (MIT), `VincentGarreau/particles.js` (MIT), `drawcall/Proton` (MIT), `liabru/matter-js` (MIT), `hunar4321/particle-life` (MIT), `Alchemist0823/three.quarks` (MIT), `anvaka/fieldplay` (MIT), `mapbox/webgl-wind` (ISC), `g-harel/blobs` (MIT) and `ebruneton/black_hole_shader` (BSD-3-Clause).
