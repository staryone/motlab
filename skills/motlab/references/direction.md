# Direction: the aim, what the video says, motion that feels alive, and the bar

The look comes from the user's references and brief. This is about directing whatever the look: what each shot is
for, how the shots differ, and how things move inside them. `technique.md` is about building it accurately.

## Aim

Make the best video you can, not one that is merely correct. A video that only follows the rules looks like every
other generated video; what makes people stop and watch is a strong idea and the care in every frame. So give it
your full effort and imagination: don't settle for the first idea that works, take bold risks in the staging, the
camera, how one shot turns into the next and the light, and push each idea as far as it goes while it still serves
the brief. Bold means one strong idea carried all the way through with full craft. It does not mean more of
everything: few words, few sounds and the user's references still hold.

- From the brief, write in one line what the video must be above all (clear, beautiful, funny, fast, premium). When
  two choices pull apart, that line decides.
- Separate what the user fixed (the story beats, the words, the brand, the length, the references) from what is
  open. What they fixed stays. What is open (the staging, the camera, the form of the effects, how shapes transform)
  is yours to decide, boldly.

## 1. One idea, said in shots

- Before the shot plan, write in one sentence what the viewer should know or feel at the end, from the brief. Every
  shot adds one thing to it. A shot that adds nothing is cut.
- In an ad or a social clip, the first second shows the subject, or the question the video answers. A logo building
  up on an empty background is not a hook.
- Order the shots so they build to a payoff, the moment the idea lands. In an ad the call to action follows it, held
  long enough to read twice.
- Make the payoff a real surprise or a real pleasure: set up what the viewer expects, then give them more than that.
  A payoff they saw coming three shots earlier lands flat.
- Each shot has one thing to look at: the biggest, the brightest, or the one that moves. Put the next shot's subject
  where the eye already is, or carry the eye there with a move.

## 2. Contrast and rhythm between shots

- Neighbouring shots differ in at least one way: the subject's size in the frame (wide or close), speed, how full the
  frame is, light or colour. Two shots in a row that look and move alike read as one shot that goes on too long.
- Give each shot its energy in the plan (calm, build, hit, hold), and read the list top to bottom: it should rise to
  the payoff, not stay at one level.
- Vary shot lengths. A big move lands harder after a short calm, and a short hold after a hit lets it register. With
  music, cut on its phrases (`sound-and-music.md`).

## 3. Motion that feels alive

These are the principles of animation from Disney's animators (Thomas and Johnston, *The Illusion of Life*, 1981)
that matter most in motion graphics. `/__motlab/motion.js` has the easings, `spring` and `stagger` for them
(`motion-and-libraries.md`).

- **Ease every start and stop.** Things arrive with an ease-out, leave with an ease-in and cross the frame with an
  ease-in-out. A constant speed is for things that never stop in the shot: a scroll, a conveyor, a slow drift.
- **Anticipation.** A small move the other way before a big one: a pull back before a push, a squash before a jump.
- **Follow-through.** Something that stops overshoots a little and settles (`spring`), and the parts attached to it
  stop a few frames after it.
- **Overlap.** The parts of a group do not start on the same frame. Offset them with `stagger`, the lead first, so the
  group reads as one move with a direction.
- **Arcs.** A thing that travels far goes on a curve, not a straight line.
- **Secondary motion.** While the main action holds, something small keeps going (a slow camera push, a drift, a
  light passing over a surface, a loop in a screen), so a held frame does not look frozen. A frame where nothing
  moves is a choice, made for a reason: a beat of silence, the last frame.
- **Timing.** Small things move quickly; large things and the camera move slowly. Nothing crosses a big part of the
  frame between two frames unless it smears (`motionBlur`).

## 4. Check how it moves

Stills show what is on screen, not how it moves, and you cannot watch the video play. `motlab check <video>` plays
every scene frame by frame. For each scene it prints how much of the time something moves, one mark per quarter
second (`_` where nothing moves, then `.` to `#` as more of the picture changes), and the moments to look at:

| It says | What it usually is | What to do |
|---|---|---|
| nothing moves for 1.6 s | the scene builds, then sits | keep the main action going, or add secondary motion; a hold on the last frame or a beat of silence can stay |
| moves at an even speed and stops: no easing | a linear tween | ease it |
| stops dead, still fast on its last frame | an ease-in, or a move cut off | ease it out, or let it overshoot and settle |
| the picture jumps | a cut inside the page, something popping in, or an ease so sharp its first frame covers most of the move | if it is not a cut on purpose, bring the thing in with a move or a fade, or soften the ease |
| texts are under 26 px at 1080p | text too small to read on a phone | make it bigger, or move the camera in on it |
| on screen for 0.5 s; reading it once takes about 1.5 s | text gone before it can be read | hold it longer (`technique.md` §5), or cut it |

Run it when every scene is built, before opening the viewer, and on the scenes a round of notes changed. Look at
each moment it names in stills (`motlab stills <scene> <dir> <time>`) before changing anything: it measures pixels
and what the page draws, and some of what it names is meant. Things that start or stop on the same frame are counted
as one move, such as a panel and the text on it. It follows texts and pictures drawn straight onto the canvas; a
three.js or WebGL scene, or text drawn on another canvas first, is measured by its pixels alone.

## 5. Find the look before building all of it

- **Study the references.** For each one, write a line on why it works (where the eye goes, how light, colour and
  pace carry the mood) and how it was made, in terms the engine can build: a multiplane camera, a shader, a boiling
  hand-drawn line, a shape that morphs. Take the reasons, never the pictures: no tracing, and no reusing someone
  else's artwork, assets or brushes.
- **Study the subject.** How the real thing looks and moves: the product in a hand, the app's real screens, how a
  material catches light, how an animal moves. Look it up where the references don't show it. Real detail is what
  separates a crafted shot from a generic one.
- **Write the look down** in `<video>/style.md`, short:
  - the look in one sentence ("a dark painting that moves", "a paper desk lit by one lamp")
  - what it is built around, its star: the light, the type, one colour, the product's material
  - the line from the Aim: what the video must be above all
  - what the user fixed and what is open
  - palette, type, how things move, the finish
  - the sound plan: the kind of video and its `mix.py --context` (`audio-direction.md` §2), what the music does,
    whether a voice leads, and the few moments that get a prominent sound
  - a "never" list: the failures this look is prone to (a dark look: muddy shadows, crushed detail; a clean UI
    look: sterile flat panels, template drop shadows; a hand-made look: a filter over a normal render)
  - the bars from §6 as this look meets them

  When a style is written down from a reference video (the motlab-styles skill), it goes in the same file.
- **Build the payoff shot first**, finished, and check it in stills and with `motlab check`. Settle the look on that
  shot, correct `style.md`, then build the other shots to match it. This is the order you build in, not a step for
  the user: they still first see the whole video.
- Before every round of notes, read `style.md` again, so a fix keeps the look. When a note changes the look, change
  `style.md` too.

## 6. The bar every video meets

Check each of these before the viewer opens. Where the look sets one aside on purpose (pixel art has hard edges and
no motion blur; a hand-drawn look boils its lines), write a rule just as strict for that look in `style.md`. A bar is
replaced, never dropped.

- **Frames.** Any frame, paused anywhere, works as a poster: one clear subject, a composition chosen on purpose,
  nothing cut awkwardly by the edge, and the subject separated from what is behind it by value or colour. Check a
  contact sheet at one frame a second and inside every transition.
- **Motion.** The principles in §3. No jitter, popping, parts passing through each other, or a stop that is not
  meant. Every moment `motlab check` names is fixed or meant.
- **Light and depth.** A clear direction of light and a front and back to the picture. No banding in gradients and
  dark areas (add fine grain or dither), no jagged thin lines and edges, and no flicker from frame to frame that is
  not meant.
- **Assets and texture.** Sharp at 4K where the camera gets closest. No blur, visible tiling, or texture that slides
  over its surface instead of moving with it.
- **Effects.** Part of the world: lit by the same light and moving by the same rules as everything else, never a
  sticker on top. They are one of the best things in the video, or they are cut.
- **Text.** `technique.md` §5.
- **Sound.** `motlab audio-check` with nothing critical or major, no clipping or clicks, and effects placed the way
  `audio-direction.md` says.
