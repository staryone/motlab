# Direction: what the video says, and motion that feels alive

The look comes from the user's references and brief. This is about directing whatever the look: what each shot is
for, how the shots differ, and how things move inside them. `technique.md` is about building it accurately.

## 1. One idea, said in shots

- Before the shot plan, write in one sentence what the viewer should know or feel at the end, from the brief. Every
  shot adds one thing to it. A shot that adds nothing is cut.
- In an ad or a social clip, the first second shows the subject, or the question the video answers. A logo building
  up on an empty background is not a hook.
- Order the shots so they build to a payoff, the moment the idea lands. In an ad the call to action follows it, held
  long enough to read twice.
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
