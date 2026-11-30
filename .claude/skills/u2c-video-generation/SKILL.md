---
name: u2c-video-generation
description: The full U2C beat-video pipeline, from a beat WAV to a delivered (and optionally store-published) preview. Covers choosing a path (native render, U2C Studio web export, cloud render worker, DAW plugin), the step order, the QA gate and optional AI assets. Use to plan or run any U2C beat preview end to end, or to decide which u2c-* skill or agent a request needs. Details live in the linked u2c-* skills.
---
# U2C video generation

## Pick a path
| Need | Path | Skill |
|---|---|---|
| Polished 9:16 / 16:9 preview for delivery | Native render: `node motion/render.mjs --cues sheet.json` (or `python3 tools/u2c.py render`) | u2c-render-qa |
| Many beats, same look | `python3 tools/u2c.py batch manifest.json` | u2c-render-qa |
| Quick edit, or the producer designs it by hand | U2C Studio (web-app) -> Export MP4, or export the sheet and render natively | u2c-cue-sheet |
| Render without this machine (from the store) | Store's cloud render queue -> `scripts/render-worker` runs `motion/render.mjs` | u2c-store-push |
| Live session or screen-style video from FL | DAW plugin Record (Reader or Animated) | u2c-daw-plugin |
| Send a bounce / video straight from FL Studio | DAW plugin (`plugin/u2c-store`) | u2c-daw-plugin |
| Voice tag, SFX, a cover image | `tools/voice.py`, `tools/sfx.py` first; Higgsfield / ElevenLabs only on request | u2c-ai-assets |
| Multi-stage job (brief -> publish) | `u2c-showrunner` agent | u2c-production-team |

One cue sheet drives every path. Design once, render anywhere: the same sheet + same covers + same beat must give the same frames on web and native (parity).

## Steps
0. **Environment.** `python3 tools/u2c.py doctor`. If the native renderer is missing, `export U2C_NATIVE=$PWD/motion`. Sync the look: `node motion/tools/sync_web.mjs --web web-app`.
1. **Beat in.** A WAV (from the DAW, a drop, or `motion/audio/`, never committed). Grid: `motion/tools/beatgrid.py` (BPM, downbeat, bar 1, key, sections). Check bar lines sit on kicks: `node motion/render.mjs --test waveform --stills 2` (u2c-beat-timing). A filename like `Night Shift 140 Fm.wav` states what the producer meant: if the grid disagrees by anything other than half/double, stop and ask.
2. **Section.** Default = 1 bar before the first drop that fits; ends on a bar line so it loops. Length rounds to whole bars (128 BPM: 15 s = 8 bars, 30 s = 16).
3. **Look.** Look (`player` default for store videos, `exe`, `lab`, `scope`), stage (u2c-stage-palettes), tags (`motion/tags.default.json` overrides: title, credit only). Covers: `python3 tools/u2c.py covers DIR` (slot 0 = the beat's cover).
4. **Timeline.** Generate the default sheet (preset `default|calm|drop|tour`), then edit: camera plan (u2c-camera-cuts), logo (u2c-logo-chain), meters (u2c-meters, u2c-waveform). Validate the sheet: no unknown paths, every key on the grid (u2c-cue-sheet).
5. **Stills first.** `--stills` at the downbeat, each push landing and the drop peak; contact sheet. Fix here; it is minutes, not a render.
6. **Render.** `node motion/render.mjs --cues sheet.json --beat X.wav --aspect 9:16 --len 30 --filmstrip` in the background, logged to `out/.../render-*.log`. Keep the sheet next to the MP4.
7. **QA gate** (u2c-render-qa section 4): sync <= 1 frame, cuts on beats + no fades + palette (`qa_video.py`), meters, waveform, duration = bars x 4 x beat, -14 LUFS / <= -1 dBTP, loop seam, safe zones, filmstrip looked at. Paste the PASS lines in the delivery note.
8. **Director notes** until a pass has nothing above polish. Each note is a parameter change (cue path + value), never taste.
9. **Deliver / publish.** Local delivery folder (`U2C_DELIVER`). Store: `python3 tools/u2c.py push TRACK_ID video.mp4 --cues sheet.json` only with the producer's go-ahead; "On store" stays off until they switch it on (the MP4 carries the full beat) (u2c-store-push).

## Which is the source of truth when they disagree
House rules in `CLAUDE.md` > PROMPT-v22/v21 > the task skills > `u2c-beat-preview-motion` umbrella > any generic skill. `docs/SKILLS-PLAN.md` section 2 lists the known conflicts (fades, overshoot on glass, mono fonts, elephant, invert flash) and how they were resolved.

## AI assets (they cost credits)
- Offline first: `tools/voice.py` (Piper) and `tools/sfx.py` are free, deterministic and need no approval.
- **Higgsfield** (images, video): cover placeholders only, user-initiated. Estimate the cost, run independent jobs as one batch, then `jobs_wait`. Never re-run a job to retry it. Generated video never goes inside the film (every frame must be a function of time).
- **ElevenLabs** (voice tags): voice_id from `creative_list_voices` only; leave generations_count at its default; never repeat a call to retry. Voice IDs stay out of the public repo.
- Generated media stays out of git. Details: u2c-ai-assets.

## Done checklist
- [ ] Look edits made in `web-app/src/v8` and synced; nothing edited under `motion/film/v9/src`.
- [ ] Sheet file saved next to the MP4; QA gate PASS lines in the note.
- [ ] Nothing private (audio, MP4, covers, fonts, tokens) staged in git.
- [ ] Store push only with a recorded go-ahead; public flag untouched unless asked.

## Low-usage habits
Delegate builds to Sonnet/Haiku agents, use Python stdlib or Rust helpers, stills before renders, and run each test target once.
