# CLAUDE.md: BEATMAKING-VISUALS

Working notes for agents. This repo makes **U2C (UCHE2CRAZYYY) beat-preview videos**: every frame is drawn by code, locked to the beat grid, with meters measured from the real audio. It is also an add-on of the U2C Beatstore (`philipmadupro-ship-it/uche-beatstore-g-a`).

## Start here
- Any video job, end to end: load the **`u2c-video-generation`** skill. It picks the path and routes to the task skills.
- A multi-stage job (brief to published video): start the **`u2c-showrunner`** agent. It runs the production team (`u2c-production-team` skill) in `jobs/<slug>/`.
- A single change (a meter, a cue, the logo): load the matching task skill and follow its done checklist.

## Repo map
| Path | What | Notes |
|---|---|---|
| `web-app/` | **U2C Studio**, the browser editor (plain ES modules, open `index.html` from any static server) | The ONE source of the look: `src/v8/*` (film, brand, meters, views), `src/cues/*` (cue sheet), `src/analysis/*` |
| `web-app/cut.html` + `web-app/src/cut/` | **U2C Cut**: drop a beat and footage, templates cut on the grid, timeline editor, captions | Tests: `node web-app/tests/cut-templates.mjs`, `downbeat.mjs`, `cut.mjs` (ffmpeg). Not part of the store add-on yet |
| `motion/` | Native renderer (HyperFrames + canvas, librosa analysis): `render.mjs` | Runs a SYNCED copy of the web look (`motion/tools/sync_web.mjs` into `film/v9/`). Never edit `film/v9/src` |
| `tools/u2c.py` | Python front door: `doctor`, `render`, `stills`, `review`, `batch`, `covers`, `test`, `sync`, `push` | stdlib only; paths from env (below) |
| `tools/voice.py`, `tools/sfx.py` | Offline voice tag (Piper) and synthesised lab SFX | deterministic, no samples |
| `plugin/u2c-store/` | Rust crate: the DAW plugin's store connection (device sign-in, send beat, send video) | contract: beatstore `docs/plugin-api.md` |
| `docs/` | `USER-GUIDE`, `AUTOMATION`, `STORE-INTEGRATION`, `SKILLS-PLAN`, prompts v17/v21/v22 | `SKILLS-PLAN.md` section 2 resolves skill conflicts |
| `.claude/skills/u2c-*` | Task skills | see table below |
| `.claude/agents/u2c-*` | Production team | see `u2c-production-team` |

## Paths (the skills were written before `motion/` moved into this repo)
Older skills say `/home/user/u2c-motion` (branch v9) for the native renderer. In this checkout that is **`motion/`**. Use:
```
WEB=web-app            NAT=motion            PY=motion/.venv/bin/python
```
`tools/u2c.py` reads `U2C_WEB`, `U2C_NATIVE`, `U2C_OUT`, `U2C_PUB`, `U2C_DELIVER`; set `U2C_NATIVE=$PWD/motion` when its default (`/home/user/u2c-motion-v14`) does not exist. `/home/user/research/*` (METERS-SPEC, STYLE-RESEARCH, voices) is local-only and may be missing: say so instead of inventing its contents. Run `python3 tools/u2c.py doctor` first in a fresh environment.

## Skills
| Task | Skill |
|---|---|
| Whole pipeline, choosing a path | `u2c-video-generation` |
| Style rules, element budget, umbrella QA | `u2c-beat-preview-motion` |
| Grid, downbeat, quantising, sync test | `u2c-beat-timing` |
| Camera shots, pushes, holds | `u2c-camera-cuts` |
| Cue sheets, property registry | `u2c-cue-sheet` |
| Stage colours, Nigredo grey test | `u2c-stage-palettes` |
| Waveform | `u2c-waveform` |
| Meters | `u2c-meters` |
| Logo chain | `u2c-logo-chain` |
| Chain pendant (maths; the elephant is not drawn in v21+) | `u2c-chain-pendant` |
| Render, stills, parity, QA gate, director notes | `u2c-render-qa` |
| Sending a video or beat to the store, cloud render, add-on build | `u2c-store-push` |
| FL Studio plugin and its store crate | `u2c-daw-plugin` |
| Voice tag, SFX, generated covers (Higgsfield / ElevenLabs) | `u2c-ai-assets` |
| Running the agent team | `u2c-production-team` |

## House rules (these win every conflict, including with generic skills)
1. **Beats, not seconds.** Every event is computed from the grid and listed in `film.js schedule()`; sync test <= 1 frame.
2. **No fades, no crossfades, no glitch / RGB split / CRT, no particles, no lens flares.** Hard cuts and pushes that land on a bar line.
3. **One look source.** Edit looks in `web-app/src/v8`, then `node motion/tools/sync_web.mjs --web web-app`. Web export and native render of the same sheet must be bit-identical (parity).
4. **Real meters.** Values from the mastered clip, never animated toward a target.
5. **Audio is mastered once,** by `clipdata.py`: -14 LUFS integrated, <= -1 dBTP. Other tools only measure. Re-measure after adding voice or SFX.
6. **Palettes from `S` only.** Nigredo / white: R=G=B on every pixel. Accent <= 2 % of pixels, one element.
7. **Safe zones** on 9:16: x 12-88 %, y 15-78 %.
8. **Determinism:** no `Date.now`, no unseeded random; the seed lives in the sheet.
9. **Fonts:** Akira Expanded / Synkopy are licensed and gitignored (`web-app/assets/fonts/`). Never commit, copy into a build, or upload them. No monospace in the video (PROMPT-v21).

## Public repo
This repository is **public**. Never commit: beat audio, rendered MP4s, generated images or voice, cover art that is not yours to publish, licensed fonts, voice models, tokens, voice IDs, store URLs with secrets, or the owner's email. Production jobs live in `jobs/` (gitignored). A token lives in the OS keychain or an env var (`U2C_TOKEN`), never in a file here.

## Tests (run each target once; long renders in the background)
```
node web-app/tests/smoke.mjs          # NOEXPORT=1 skips the MP4 export
node web-app/tests/meters.mjs
node web-app/tests/host-api.mjs       # the store contract: run before any change to HOST-API
$PY motion/tests/sync_test.py --title "T" [--cues sheet.json]
$PY motion/tests/qa_video.py <mp4> --stage <stage>
```
CI: `.github/workflows/notify-store.yml` tells the store when `web-app/` changes (the store re-runs its add-on sync).

## Low-usage habits
Delegate builds and renders to Sonnet/Haiku agents, use Python stdlib or the existing tools before writing new ones, render stills before a full render, and never re-run a paid generation to retry it.
