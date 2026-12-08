# Video-as-Code, Film Looks & Shot Recipes

A family of shot grammars, film aesthetics, product launch structures, B-roll loops and vertical/horizontal pacing presets (1,320 catalogued styles in `catalog/01-video-motion-recipes.json`, alongside the full flagship specs `ad-morph.md` and `kinetic-reel.md`).

- **Primary slot:** `structure` (or `full` / `surface` for complete film looks)
- **Starter templates:** `templates/ad-morph-2d.html` (16:9 no-cut morph), `templates/kinetic-reel-2d.html` (9:16 vertical reel)
- **Discover styles:** `motlab styles browse 01-video-motion-recipes` or `motlab styles search "<brief>" --family 01-video-motion-recipes`

## Structure and pacing

- **Hook within 0.25 s:** Open on motion, a clean bold claim, or a flood of brand colour. Never fade up from black on frame 0 (frame 0 doubles as the thumbnail).
- **Beat lengths:**
  - Fast product launch / social reels: `1.4` to `2.6` s per beat.
  - Narrative explainers / B-roll over voiceover: `2.4` to `4.2` s per beat, locked to sentence breaks or music bars (`beats.py`).
  - End card / CTA hold: `2.0` to `2.8` s completely steady and centred.
- **One idea per shot:** Write each shot as `<time range> | what we see | what moves | how it reaches the next shot`. If a shot holds two competing subjects, split it.

## Transitions and camera

- **Seamless morph shots (`ad-morph`):** Carry one anchor shape (logo disc, card, button, highlight bar) across the cut with `inOutCubic` over `0.4` to `0.65` s; do not layer shader transitions over a morph.
- **Editorial / explainer cuts (`vox`, `shotcraft`, `broll`):** Hard cuts on the beat or `0.25` to `0.4` s directional wipe / punch-in (`1.00x` -> `1.08x` -> `1.00x`).
- **Continuous camera life:** Keep a slow `2%` to `4%` push or drift on holds via `/__motlab/camera.js` so no shot reads as frozen except the final end card. Ease zoom in log space.

## Typography and contrast

- Headlines at `5%` to `8%` of frame height (`56` to `88` px on 1080p), tight tracking (`-0.025em` to `-0.035em`), at most `5` to `7` words per line.
- Body/labels minimum `28` px on 1080x1920 and `24` px on 1920x1080. Maintain WCAG AA contrast (`4.5:1` body, `3:1` display).
- Replace expensive `shadowBlur` with crisp 1-2 px borders and flat solid offset cards (`docs/rendering.md`).

## Sound cues

- Place `hit` (`-6` dB) on the opening hook and hero reveal, `whoosh` (`-10` dB, peak) under fast wipes/pans, and rising-pitch `tap`/`pop` (`-14` dB) on staggered reveals.
- Duck music beds `-9` dB under voiceover (`mix.py --voice ... --duck 9`) and leave the final `1.5` to `2.0` s uncluttered.

## Combining with other slots

- Pair a `structure` preset from this family with any `surface` (e.g. `risograph-spot-overprint`, `pixel-art`, `excalidraw-whiteboard-sketch`), `type` (`shiki-code-magic-move`, `codrops-lcd-type-shuffle`), and up to 2 `finish` passes (`film-grain-16mm-organic`, `crt-electron-beam-phosphor`).
- Run `motlab styles compose <ids...>` to verify precedence and detect conflicts before coding scenes.

## Checklist before opening the viewer

- [ ] Frame `0.08` s reads cleanly as a cover still with zero black fade-in
- [ ] Every beat stays within its target pacing range and has a planned exit into the next beat
- [ ] Camera never reverses direction mid-move; nothing is dead still except the end card
- [ ] Headlines fit in 1–2 short lines with >= 4.5:1 body contrast

## Credits

Adapted rules and taxonomy from permissive open-source repositories including `heygen-com/hyperframes` (Apache-2.0), `Vincentwei1021/video-shotcraft` (Apache-2.0), `Remocn/remocn` (MIT), `gongnyang/awesome-ai-motion` (MIT), `alchaincyf/huashu-art-motion` (MIT), `deenukhan/animation-styles` (MIT), `BubbleBrainBB/BB-Video` (MIT), `ItsssssJack/claude-video-2` (MIT), `charlie947/motion-graphics-skills` (MIT), `CK42BB/vox-explainer-skill` (MIT), `nateherkai/herk-edit-kit` (MIT) and `bangtutorial/bang-motion` (MIT). No upstream code is copied verbatim.
