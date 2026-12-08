# Animated UI Components & Micro-Interactions

SaaS bento grids, glowing border beams, neo-brutalist cards, magnetic buttons, clip-path wipes, icon morphs, streaming AI interface cards and tactile click/hover micro-interactions (804 catalogued styles in `catalog/09-ui-microinteractions.json`).

- **Primary slots:** `fx` (UI beams, sparkles, cards, clip wipes), `surface` (neo-brutalism, dark glass SaaS), and `motion` (snappy entrances, micro-shakes, icon morphs)
- **Starter template:** `templates/ui-bento-motion-2d.html`
- **Discover styles:** `motlab styles browse 09-ui-microinteractions` or `motlab styles search "<ui effect>" --family 09-ui-microinteractions`

## SaaS and product UI layout rules

- **Bento grid proportions:** Use clean `24` px gutters, `20`–`28` px corner radii, `1.5`–`2` px subtle edge borders (`rgba(255,255,255,0.10)` on dark, `rgba(15,23,42,0.12)` on light), and clear visual hierarchy (1 hero tile spanning 2 columns + 2–3 supporting metric/action tiles).
- **Border beams & spotlight sweeps (`magicui`, `motion-primitives`):** Trace a single glowing highlight segment (`18%`–`28%` of perimeter length) around the focal card over `2.4` to `3.6` s. Never light every card on screen at once — spotlight only the active card being discussed.
- **Neo-Brutalism (`neobrutalism-bold-blocks`):** Thick `4` px pure-black borders (`#000`), solid flat offset shadows (`dx: 8, dy: 8`, zero blur), vivid high-contrast fills (`#ffdd00`, `#ff5e5b`, `#38bdf8`, `#a3e635`), and snappy `0.14` s button press displacement (`+4` px down-right into the shadow).
- **Clip-path wipes (`argyleink/transition.css`):** Circle-expand, diamond-reveal, polygon-wipe and curtain splits run cleanly over `0.32` to `0.48` s (`inOutCubic`) using Canvas `ctx.clip()` paths.

## Micro-interaction choreography

- **Pointer click / press simulation:** Move a clean vector pointer on a slight ease-out arc over `0.35` s, dip scale `1.00 -> 0.94 -> 1.00` over `0.18` s on press, fire an optional expanding ring ripple (`0.30` s), and trigger the resulting UI state immediately on frame 0 of the release.
- **No `shadowBlur` sprawl:** Use crisp layered flat shadows or tight 1 px inner specular top highlights (`rgba(255,255,255,0.14)`) for fast 60 fps exports.

## Sound cues

- Soft tactile mechanical ticks (`-16` dB) on button presses and card locks, gentle rising chime (`-14` dB) on success states/checkmarks, and brief airy swish (`-14` dB) on bento swaps.

## Combining with other slots

- Pairs seamlessly with `structure: ad-morph` (app launch ads), `structure: kinetic-reel` (9:16 feature drops), `motion: spring-snappy-ui`, and `type: shiki-code-magic-move`.

## Checklist before opening the viewer

- [ ] Only ONE active UI tile carries a spotlight/border beam at any moment
- [ ] All mockups use crisp vector text and icons (no blurry low-res screenshots at 4K)
- [ ] Clicks show clear anticipation, press dip (`0.94x`) and immediate state payoff
- [ ] Zero `shadowBlur` bottlenecks; cards stay sharp across `--scale 1` and `--scale 2`

## Credits

Adapted UI motion systems from `magicuidesign/magicui` (MIT), `nolly-studio/cult-ui` (MIT), `ibelick/motion-primitives` (MIT), `uiverse-io/galaxy` (MIT), `miniMAC/magic` (MIT), `codse/animata` (MIT), `danielpetho/fancy` (MIT), `kokonut-labs/kokonutui` (MIT), `karthikmudunuri/eldoraui` (MIT), `Seokwoooo/lucian-uxui-prompt` (MIT), `argyleink/transition.css` (Apache-2.0), `argyleink/open-props` (MIT), `ekmas/neobrutalism-components` (MIT), `jonsuh/hamburgers` (MIT), `elrumordelaluz/csshake` (MIT), `webkul/micron` (MIT), `yesiamrocks/cssanimation` (Apache-2.0) and `nolimits4web/atropos` (MIT).
