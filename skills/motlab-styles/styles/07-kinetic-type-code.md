# Kinetic Typography, Handwriting & Code Decks

Word-by-word and per-character choreography, masked slide reveals, LCD glyph shuffles, cursive SVG handwriting, syntax-highlighted code magic-move walkthroughs and editorial presentation themes (69 catalogued styles in `catalog/07-kinetic-type-code.json`).

- **Primary slot:** `type` (and `structure` for code tutorials / presentation decks)
- **Starter template:** `templates/kinetic-type-code-2d.html`
- **Discover styles:** `motlab styles browse 07-kinetic-type-code` or `motlab styles search "<text style>" --slot type`

## Legibility and timing numbers

- **Reading speed rule:** Hold every headline on screen at least `1.2 s + 0.22 s * wordCount` after its entrance finishes. Viewers cannot read a sentence that exits the instant the last word lands.
- **Scale and tracking:**
  - Hero display headlines: `6%` to `10%` of canvas height (`68`–`112` px on 1080p), tight tracking (`-0.025em` to `-0.04em`), line-height `1.02` to `1.12`.
  - Supporting copy / captions: `32`–`44` px, line-height `1.35`, contrast >= `4.5:1`.
  - Code blocks (`shiki-code-magic-move`, `codehike`): `26`–`34` px monospace (`JetBrains Mono` / `Fira Code`), line-height `1.5`, max `10`–`14` visible lines per frame so every token is readable on a phone.

## Entrance choreography patterns

- **Editorial mask rise:** Clip each line or word to its exact baseline bounding box and lift `y` from `+100%` to `0` over `0.36` to `0.50` s (`outExpo`), staggered `0.06` to `0.09` s apart.
- **Blur-to-sharp reveal (`ad-morph`, `codrops-blur-to-sharp-type`):** Rise `18`–`24` px while alpha climbs `0 -> 1` and softness tightens cleanly; no bouncy scale pops.
- **Terminal / LCD shuffle (`codrops-lcd-type-shuffle`, `vhs`):** Cycle `3`–`5` scramble steps per glyph over `0.25`–`0.45` s left-to-right, resolving deterministically by index so text stabilizes quickly.
- **Code magic-move (`shiki-code-magic-move`):** Keep unchanged lines/tokens smoothly interpolating `(x0, y0) -> (x1, y1)` over `0.45`–`0.60` s (`inOutCubic`), fade deleted lines out in the first `35%`, and fade inserted lines in during the final `45%`; dim non-focal lines to `alpha 0.30` (`codehike` spotlight).
- **Rolling diff / ticker (`smart-ticker`, `number-flow`):** Keep shared characters anchored while changed characters roll vertically inside a tight height clip.

## Font pairing

- Use at most **2 font families** per video: one expressive display/headline family + one crisp body or monospace family downloaded cleanly with `skills/motlab/scripts/get_font.py` and checked with `font-specimen.html`.

## Sound cues

- Subtle mechanical clicks (`-18` dB) on typing/shuffle cadences, soft muted thumps (`-12` dB) on heavy display drops, and gentle page/slide whooshes (`-14` dB) on code step transitions.

## Combining with other slots

- Drops cleanly onto ANY `surface` or `structure` (`surface: risograph-spot-overprint` + `type: codrops-scroll-type-split`, or `surface: vhs-clean-cli-terminal` + `type: shiki-code-magic-move`).

## Checklist before opening the viewer

- [ ] Every headline stays readable long enough to be read twice (`>= 1.2 + 0.22*words` s)
- [ ] Code lines stay <= 14 per shot and >= 26 px with dimmed non-focused context
- [ ] Masked reveals clip cleanly at the baseline with no stray descender cutoff
- [ ] Contrast >= 4.5:1 for body/code and >= 3:1 for display headlines

## Credits

Adapted typography and code-motion patterns from `chenglou/pretext` (MIT), `bradley/Blotter` (MIT), `gkurt/tegaki` (MIT), `shshaw/Splitting` (MIT), `shikijs/shiki-magic-move` (MIT), `code-hike/codehike` (MIT), `slidevjs/slidev` (MIT), `hakimel/reveal.js` (MIT), `impress/impress.js` (MIT), `lewislulu/html-ppt-skill` (MIT), `hugohe3/ppt-master` (MIT), `tombcato/smart-ticker` (MIT), `lochie/torph` (MIT), `akzhy/Vara` (MIT) and `bokub/chalk-animation` (MIT).
