# U2C Studio × U2C Beatstore

Status: **built** (beatstore branch `claude/epic-noether-3wlpic`, this repo branch `claude/store-addon-coordination`). This page replaces the earlier plan. The store's own docs are the source of truth for its side: `docs/addons.md` (the add-on contract) and `docs/visualizer-api.md` (the HTTP routes) in `philipmadupro-ship-it/uche-beatstore-g-a`.

## Shape
Studio is an **add-on** of the beatstore (Catalog → Add-ons). **Local first:** Studio works entirely on the producer's computer. The cloud is an optional side: sending a finished video to the store, or rendering it on a worker. Neither is needed to open or use Studio.

| Piece | Lives in | What it does |
|---|---|---|
| Studio (web app) | `web-app/` | The editor. Exposes the **host API** (`web-app/HOST-API.md`). |
| Add-on build | beatstore `scripts/addons/sync-studio.ts` | Copies `web-app/` (no tests, demos, sample covers, never a licensed font) into the store's `public/addons/u2c-studio/` and adds one script tag. Studio's files are not edited by it. |
| Bridge | beatstore `src/lib/addons/studio-bridge` | Runs inside the framed Studio: loads the track's beat and cover through the host API, captures exports, offers "Send to store". |
| Render worker | beatstore `scripts/render-worker/` | Claims a render job, runs `motion/render.mjs` (this repo), uploads the MP4 as a normal video. |
| Python | `tools/u2c.py push` | Sends a finished MP4 (and optionally its cue sheet) to a store track with a personal access token. |

All three ways of sending a video (the panel in Studio, the worker, `u2c.py push`) make the same three calls: presign, PUT to storage, register. One API, one set of rules.

## What this repo promises the store
- `window.u2cHost` v1 and the events `u2c:ready` / `u2c:export` (`web-app/HOST-API.md`, tested by `tests/host-api.mjs`).
- `motion/render.mjs --beat WAV --look --stage --aspect --len --title --out [--cues]`, with covers read from `film/v9/assets/covers/cover-0.jpg` (slot 0 = the beat's cover; the worker swaps it for one render and restores it).
- `tools/sync_web.mjs` copies everything the renderer imports. (It used to miss `analysis/bandenv.js`, so a fresh checkout could not render at all; fixed on this branch and verified by rendering from a clean tree.)

## What the store promises Studio
- It never edits Studio's code; it builds from `web-app/` as is.
- Studio opened from a beat gets `?track=<uuid>`; the producer's session (or a token, for scripts) is the only permission, and the store's server decides it.
- A video reaches the store only when the producer chooses to send it, and is public only when they switch it on (the MP4 carries the full audio).

## Keeping the two in step
- A change to the host API bumps `version` here and is mirrored in the bridge; the bridge keeps a fallback for the previous behaviour so the two repos can be updated at different times.
- Before merging either side: Studio `node tests/host-api.mjs`; store `npm test` (its add-on tests rebuild nothing, but `check-addon.test.ts` fails a stale `public/addons/u2c-studio/` build), then re-run the store's sync.

## Security notes (store rules apply)
- The store is producer-only for these routes, never "any signed-in user" (buyers share its auth).
- The licensed fonts (Akira Expanded, Synkopy) are never copied into any build; without them the renderer and Studio fall back to stand-ins.
- No secrets in Studio. A token lives in the OS keychain or an environment variable of the machine that uses it, never in a project file.
