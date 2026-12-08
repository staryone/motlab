# Motion Grammar, Easing & Choreography

Timing curves, spring physics presets, Disney's 12 animation principles in numbers, stagger choreography and anti-slop polish rules (166 catalogued styles in `catalog/02-motion-principles.json`).

- **Primary slot:** `motion`
- **Engine helper:** `/__motlab/motion.js` (`ease`, `cubicBezier`, `spring`, `stagger`, `motionBlur`) and `/__motlab/camera.js`
- **Starter template:** `templates/ad-morph-2d.html`
- **Discover styles:** `motlab styles browse 02-motion-principles` or `motlab styles search "<query>" --slot motion`

## Core timing numbers

- **Micro transitions (hover, icon morph, badge pop):** `0.16` to `0.28` s.
- **Standard entrances (cards, headlines, panels):** `0.34` to `0.55` s (`outExpo` or `outCubic`). First drafts are almost always too fast — when text is involved, slow entrances by 30–50%.
- **Hero morphs and layout shifts:** `0.45` to `0.75` s (`inOutCubic`).
- **Exits:** `20%` to `30%` faster than entrances (`inCubic` or `inQuad`) so outgoing elements clear cleanly without dragging.
- **Cascade staggers:** `0.05` to `0.09` s between words or grid items; cap total stagger span at `0.45` s so the last item does not arrive late.

## Spring presets (`/__motlab/motion.js`)

| Feel | Stiffness | Damping | Use for |
|---|---:|---:|---|
| Snappy UI (`spring-snappy-ui`) | `320` | `28` | Product UI cards, drawers, pills, buttons |
| Playful pop (`spring-wobbly-playful`) | `180` | `12` | Mascots, badges, confetti hits, checkmarks |
| Editorial glide (`spring-molasses-luxury`) | `120` | `26` | Luxury headlines, hero reveals, slow panels |
| Mechanical snap (`ease-back-overshoot`) | `260` | `20` | Counter flips, hardware switches, stamps |

## Disney principles in code

- **Anticipation:** `6%` to `10%` opposite pull or squash over `0.10` to `0.16` s right before a major launch or morph.
- **Squash and stretch:** Preserve area (`scaleX = 1 / scaleY`); keep deformation between `0.88` and `1.14` for UI, up to `1.28` for cartoon/mascot work.
- **Follow-through and overlapping action:** Secondary parts (shadows, labels, badges, antennae) lag primary motion by `0.04` to `0.09` s and settle `0.08` s later.
- **Arcs:** Non-mechanical moves travel on a gentle quadratic Bezier arc (`12` to `40` px lift) rather than rigid straight diagonals.
- **Secondary accents (`mojs-radial-burst`, `mojs-concentric-ripple`):** Reward payoff moments with a brief `0.28` to `0.42` s burst of 6–12 geometric ticks or expanding ring.

## Anti-slop rules

- Never use linear easing for spatial movement (only for continuous rotations, infinite marquees, progress bars and steady background drifts).
- Never bounce every element; pick one focal hero per beat to carry spring overshoot while supporting elements settle cleanly (`outExpo`).
- Do not mix stepped hand-made motion (`8`–`12` fps holds) with `motionBlur` on the same element.

## Checklist before opening the viewer

- [ ] Entrances settle smoothly (`outExpo`/`outCubic`/spring); exits clear faster than entrances
- [ ] Staggers share one rhythm (`0.05`–`0.09` s) and finish within `0.45` s
- [ ] At most one hero subject overshoots per beat; supporting elements never distract
- [ ] Continuous holds carry a subtle drift (`2%`–`4%`) without jittering

## Credits

Adapted principles and presets from `juliangarnier/anime` (MIT), `emilkowalski/skills` (MIT), `motiondivision/motion` (MIT), `pmndrs/react-spring` (MIT), `mojs/mojs` (MIT), `theatre-js/theatre` (Apache-2.0), `LottieFiles/motion-design-skill` (MIT), `Tejashmakwana/motionmaxxing` (Apache-2.0), `dylantarre/animation-principles` (MIT), `d3/d3-ease` (BSD-3-Clause) and `gre/bezier-easing` (MIT).
