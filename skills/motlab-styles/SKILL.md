---
name: motlab-styles
description: "4,950+ ready-made, composable animation styles for motlab videos across 13 families: rules in numbers for visuals, 3D cinematography, lighting, PBR materials, pacing, easing, type, shaders and sound, with search and multi-style combining. Guides what the user's references leave open; references and user notes always win. Use when the user names a style, asks which styles exist or for style options, combines styles, or writes one down from a reference video."
---

# motlab-styles

The motlab skill knows the engine and workflow: brief, references, shot plan, page contract, viewer, notes and export. It has no house look of its own. A look comes from the user's references, from another skill the user has, or from one or more styles here. This skill never installs, renders or builds scenes itself; the motlab skill does all of that.

A style here is a direction, not a recipe to copy blindly. Its numbers keep a video from drifting into generic output where the references and brief leave choices open. The user's references and words always come first.

A style is a floor, not a ceiling. Its numbers are the least the video does: push past them wherever the video gets better, with the same full effort and bold ideas the motlab skill asks for, and give the look a clear identity of its own rather than a copy of the style's examples. Whatever the style, the video meets the motlab skill's bar (`references/direction.md` §6 in that skill: any frame works as a poster, no jitter or popping, no banding or flicker, effects that belong to the world, a clean mix). Where a style rule clashes with a bar, the style may put a rule just as strict in its place, such as pixel art's whole-pixel steps instead of motion blur, never nothing.

## Discovering, picking and combining styles

This skill holds **4,973 verified permissive-license styles** (MIT, Apache-2.0, BSD, ISC, CC0-1.0, Unlicense, Zlib) in `catalog/` across 13 families, 16 craft guides in `styles/`, and 14 canonical templates in `templates/`. Never dump the raw JSON catalog into chat or context — query it on demand with `motlab styles` (or `node <this-skill>/scripts/styles.mjs` when installed standalone without the CLI):

```bash
motlab styles families                                          # show all 13 families when the user asks what exists
motlab styles browse 06-handdrawn-paper-riso                    # explore styles inside one family (--slot, --engine, --page)
motlab styles search "risograph editorial"                      # search by mood, medium, effect or Indonesian/English keywords
motlab styles pick "15s vertical cyberpunk coding reel"         # stacks for a brief, to offer when the user asks for options
motlab styles compose risograph-spot-overprint kinetic-reel film-grain-16mm-organic
motlab styles show ad-morph pixel-art                           # inspect exact numbers, template, guide and source credit
```

## Composable Style Stack (combining styles)

Styles do not have to be chosen one at a time. Combine styles across **6 composable slots** using `motlab styles compose <id1> <id2> [...]`:

| Slot | Controls | Examples |
|---|---|---|
| `full` | Complete end-to-end look (can still be overridden per slot) | `ad-morph`, `pixel-art`, `kinetic-reel`, `manim-3b1b-explainer`, `vox-editorial-explainer` |
| `surface` | Rendering medium, texture, palette, lighting (pick 1 dominant surface per scene) | `risograph-spot-overprint`, `excalidraw-whiteboard-sketch`, `isometric-anatomy-cutaway`, `win98-retro-desktop`, `neobrutalism-bold-blocks` |
| `structure` | Shot plan, beat pacing, framing, safe zones and layout flow | `motion-canvas-tech-explainer`, `vizzu-chart-morph-story`, `codehike-spotlight-walkthrough`, `shot-*` |
| `motion` | Easing curves, spring physics, stagger rhythm and camera moves | `spring-snappy-ui`, `spring-molasses-luxury`, `anti-slop-cinematic-polish`, `disney-*` |
| `type` | Headline reveals, kinetic captions, handwriting and syntax code diffs | `shiki-code-magic-move`, `codrops-lcd-type-shuffle`, `tegaki-fluid-handwriting`, `rough-annot-highlight` |
| `fx` | Backdrops, particles, scene transitions, UI beams and geometric loops | `webgl-navier-fluid-neon`, `vanta-fog`, `glt-*`, `pfx-*`, `magicui-*`, `siriwave-multi-curve-voice` |
| `finish` | Post-FX shaders, grain, dithering, CRT scanlines and color grades (max 2 active) | `film-grain-16mm-organic`, `crt-electron-beam-phosphor`, `bayer-ordered-dither-4x4`, `liquid-glass-refraction` |

**Precedence and conflict rules** (applied automatically by `compose` and `pick`):

1. **User references and notes always win** over every style rule. Tell the user which rule you set aside.
2. **Layer precedence:** `user references > surface > structure > motion / type > fx / finish`.
3. **Hard-grid surfaces win over blur:** When `surface` or `full` is `pixel-art` / hard-pixel / ASCII, disable `motionBlur`, Gaussian blur and anti-aliased page-res text.
4. **No-cut morphs skip shader cuts:** When using `ad-morph`, do not insert GLSL transition cuts between shots that already morph a shape across the cut.
5. **Restraint cap:** Keep at most **1 dominant `surface`** per scene and **at most 2 `finish`** overlays so combined styles stay crisp and cohesive.

## Using a style (or composed stack)

1. Use the catalog when the user names a style or asks for options, not on your own: a stack picked by keywords from a brief mixes looks that do not belong together, and a look the user did not ask for comes from their references and brief. For named styles run `motlab styles compose <ids...>` or `motlab styles show <id>`. For options run `motlab styles pick "<brief>"`, offer two or three of the stacks it returns, a line each, and build from the one they choose.
2. Read the returned craft guide(s) in `styles/` before planning shots. A style changes the shot plan, not only the finish. Then write the stack down as one look in `<video>/style.md` (the motlab skill's `references/direction.md` §5): the look in one sentence, its star, a "never" list of the failures this stack is prone to, which rule came from which style, and which rules the references set aside. Several styles make one look, not a mix of looks.
3. Copy the returned primary template from `templates/` into `<video>/scenes/` next to any motlab helper scripts it uses.
4. Apply the stack across every scene for what the references leave open. Before opening the viewer, check the guide's stills checklist and run `motlab check <video>` (the motlab skill's step 6, read with its `references/direction.md`): the style says how things should move, and the check shows how they do. Where the style asks for stillness, such as Ad morph's end card, its note is meant.
5. With an asset kit (`motlab-assets`), the kit's `style.md` sets how assets are drawn and `motlab-styles` sets how scenes move and finish. Where the two disagree, ask the user.
6. A note from the user beats any style rule. Make the change and mention which rule it broke in case they want the rest of the video to match.

## Flagship styles & 13 families

| Flagship / Family | Count | Focus | Guide & starter template |
|---|---:|---|---|
| **Ad morph** (`ad-morph`) | 1 | 8–20 s no-cut morphing product/app ads | `styles/ad-morph.md`, `templates/ad-morph-2d.html` |
| **Pixel art** (`pixel-art`) | 1 | 320x180 pixel grid, hue-shifted ramps, 12 fps poses, sprite stacks | `styles/pixel-art.md`, `templates/pixel-art-2d.html` |
| **Kinetic reel** (`kinetic-reel`) | 1 | 9:16 vertical Reels/Shorts with safe zones, 2.5D cards & captions | `styles/kinetic-reel.md`, `templates/kinetic-reel-2d.html` |
| `01-video-motion-recipes` | 1,320 | Film looks, product shot recipes, B-roll & explainer pacing | `styles/01-video-motion-recipes.md`, `templates/ad-morph-2d.html` |
| `02-motion-principles` | 166 | Disney 12 principles, springs, stagger & anti-slop timing | `styles/02-motion-principles.md`, `templates/ad-morph-2d.html` |
| `03-shaders-transitions` | 1,158 | WebGL2 GLSL studies, scene transitions, liquid glass & post-FX | `styles/03-shaders-transitions.md`, `templates/shader-fx-webgl.html` |
| `04-particles-fluid-bg` | 73 | Fluid sims, confetti, fireworks, flow fields & 3D backdrops | `styles/04-particles-fluid-bg.md`, `templates/particles-fluid-2d.html` |
| `05-pixel-retro-crt-ascii` | 530 | 244 pixel VFX, ASCII art, CRT/VHS, PS1/PSX & retro OS UIs | `styles/05-pixel-retro-crt-ascii.md`, `templates/retro-crt-ascii-2d.html` |
| `06-handdrawn-paper-riso` | 113 | Whiteboard sketches, watercolor/ink, Risograph & papercraft | `styles/06-handdrawn-paper-riso.md`, `templates/handdrawn-paper-2d.html` |
| `07-kinetic-type-code` | 69 | Masked type reveals, handwriting, code magic-move & decks | `styles/07-kinetic-type-code.md`, `templates/kinetic-type-code-2d.html` |
| `08-stylized-3d-isometric` | 104 | Isometric cutaways, Zdog pseudo-3D, voxels & anime cel/toon | `styles/08-stylized-3d-isometric.md`, `templates/isometric-3d-2d.html` |
| `09-ui-microinteractions` | 804 | SaaS bento grids, border beams, neo-brutalism & UI micro-FX | `styles/09-ui-microinteractions.md`, `templates/ui-bento-motion-2d.html` |
| `10-loaders-loop-motifs` | 294 | Seamless spinners, geometric loops, shimmers & weather icons | `styles/10-loaders-loop-motifs.md`, `templates/ui-bento-motion-2d.html` |
| `11-dataviz-math-diagrams` | 84 | Manim math, editorial diagrams, chart morphs, KPIs & 3D globes | `styles/11-dataviz-math-diagrams.md`, `templates/dataviz-explainer-2d.html` |
| `12-generative-audio-editorial` | 182 | Generative art, audio visualizers & Codrops editorial motion | `styles/12-generative-audio-editorial.md`, `templates/generative-audio-2d.html` |
| `13-3d-cinematography-lookdev` | 76 | 2D/2.5D multiplane & `gl3d.js` stages, 3D lenses/angles, 7 lighting rigs, tactile/PBR & Blender Cycles | `styles/13-3d-cinematography-lookdev.md`, `templates/cinema-25d-stage.html`, `templates/cinema-3d-three.html` |

## A style from a reference video

When the user gives a video whose look they want:

1. Look at it. A sheet of one frame a second, and the frames around each cut:
   `ffmpeg -i ref.mp4 -vf "fps=1,scale=480:-1,tile=6x10" -frames:v 1 sheet.jpg`, and
   `ffmpeg -i ref.mp4 -vf "select='gt(scene,0.3)',scale=480:-1,tile=6x4" -fps_mode vfr -frames:v 1 cuts.jpg` for the cuts.
   `ffprobe` gives its size and frame rate.
2. Write down what it does, in numbers where you can: shot lengths; how each shot changes (a hard cut, which shader
   transition, a shape carried across, a wipe); camera moves and how they ease; text (kind of typeface, size against
   the frame height, how it comes in and goes out, how long it stays); colours; finish (grain, blur, shadows, glow);
   and where the sound hits.
3. Save it as `<video>/style.md`, in the same sections as `styles/ad-morph.md`, and build from it.
4. Only when the user wants it for other videos too, add it to this folder as `styles/<name>.md` with a line on where
   it came from, and register it in `catalog/`.

A style is how things are framed and move. It does not copy someone else's footage, artwork, characters or campaign lines, and it is not a way to pass a video off as a brand's own.
