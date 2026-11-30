---
name: u2c-production-team
description: How the U2C production team of agents (u2c-showrunner, u2c-designer, u2c-storyboarder, u2c-builder, u2c-renderer, u2c-reviewer, u2c-editor, u2c-publisher) runs a beat-video job in jobs/<slug>/: who reads and writes which file, the order of stages, the PASS / CHANGES gate, and where user approvals are recorded. Use when starting or resuming a multi-stage U2C video job, or when one of these agents needs to know its handoff contract.
---
# U2C production team

Adapted from the animation-studio agents on the beatstore branch `claude/magical-feynman-8omlaq`, rewired to this repo's real pipeline: the storyboard IS a u2c-cues sheet (so both renderers can play it), the renderer is `motion/render.mjs`, the QA gate is the existing test suite, and loudness is the house -14 LUFS (not -16).

## The job folder (gitignored)
```
jobs/<slug>/
  brief.md          user's request: beat, title, aspects, lengths, stages, channels, deadline, what is private
  status.md         one line per stage + the user's approvals VERBATIM (showrunner only)
  plan.md           goal, deliverables matrix, owners, risks (showrunner)
  design.md         look, stage, tags, covers, any palette override with cue paths (designer)
  beat-table.md     bar-by-bar plan for people (storyboarder)
  cues.json         the u2c-cues v1 sheet = the storyboard for machines (storyboarder)
  build-log.md      code changes in web-app/src + tests run (builder, only when a sheet cannot do it)
  stills/ renders/  render-log.md                                     (renderer)
  review.md         first line PASS or CHANGES, then P0/P1/P2 notes as parameter changes (reviewer)
  final/            mixed masters + mix-log.md with measured LUFS/TP (editor)
  publish/          manifest.md, platform exports, checksums (publisher)
```
Audio, covers and MP4s are referenced by path or copied here, never committed. `jobs/` is in `.gitignore`.

## Order
showrunner -> designer -> storyboarder -> reviewer (sheet) -> [builder if a needed property does not exist] -> renderer (stills) -> reviewer (stills) -> renderer (full) -> reviewer (video, QA gate) -> editor (only if voice/SFX/extra cuts) -> reviewer -> publisher.

## Rules every agent keeps
- Read the previous stage's file, write only your own. A problem in someone else's file goes in your output as a note for the showrunner.
- `CHANGES` sends work back to the stage that owns the finding; nothing moves forward on `CHANGES` or a missing verdict.
- Every note is a parameter: cue path + value, or file + constant. No adjectives without numbers.
- Approvals are only the user's words copied into `status.md`. An agent's report is never an approval.
- House rules in `CLAUDE.md` win. Nothing private leaves the machine without a recorded approval for that channel.

## Models (low usage)
showrunner: inherit · designer, storyboarder, reviewer, builder: sonnet · renderer, editor, publisher: haiku. Raise one only when its stage fails twice.

## Starting a job
Ask the user for anything blocking (beat file, title, aspect, length, stage, where it goes), write `jobs/<slug>/brief.md`, then run the `u2c-showrunner` agent with the slug.
