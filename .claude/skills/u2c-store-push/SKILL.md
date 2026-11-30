---
name: u2c-store-push
description: Getting U2C videos and beats into the U2C Beatstore: tools/u2c.py push (presign, PUT, register with a personal access token), the store's cloud render queue and its worker, the Studio add-on build (sync-studio, host API v1, the bridge), and the "On store" public switch. Use when sending a finished MP4 to a store track, setting up or debugging the render worker, changing web-app/HOST-API.md, or when the store's add-on build is stale.
---
# U2C store push

The store side is documented in the beatstore repo (`philipmadupro-ship-it/uche-beatstore-g-a`): `docs/visualizer-api.md` (routes), `docs/addons.md` (add-on contract), `docs/plugin-api.md` (DAW), `scripts/render-worker/README.md`. This repo's side: `docs/STORE-INTEGRATION.md`, `web-app/HOST-API.md`.

## Rules
- **Local first.** Studio and the renderer work with no store at all. Every store call is a choice the producer made.
- **One API.** The Studio panel, the worker, `u2c.py push` and the plugin all make the same three calls: presign -> PUT to storage -> register. Do not add a fourth way.
- **Public is opt-in.** A video arrives private. "On store" is the producer's switch on `/visualizer/<trackId>`; the MP4 carries the full beat, so never flip it for them.
- **Tokens** (`u2c_...`, Settings -> Access tokens, scope `visualizer:write`; the plugin also gets `beats:write`) live in an env var or the OS keychain. Never in a file, a commit, a cue sheet, a log line or a chat message.
- **Producer-only routes.** A buyer account cannot call them; a 403 with a valid-looking token means wrong scope or a revoked token, not a bug to work around.

## Send a finished video
```
export U2C_STORE_URL=https://<store>   U2C_TOKEN=<from the keychain / env, never pasted here>
python3 tools/u2c.py push TRACK_ID out/.../video.mp4 --cues out/.../cues.json
```
- TRACK_ID is the store track uuid (Library row -> Make video shows it; `GET /api/plugin/tracks?q=` lists them with a plugin token).
- Send the cue sheet too: it lets the store re-render the same video later.
- Exit 2 = env not set. Report the HTTP status and body of a failure; do not retry a register that returned 4xx.

## Cloud render (store mig 208)
The dashboard's "queue a cloud render" writes a job (look, stage, aspect, length). `scripts/render-worker/worker.ts` (beatstore) claims it with a token, downloads the beat and cover, runs **this repo's** `motion/render.mjs --beat --look --stage --aspect --len --title --out [--cues]`, uploads the MP4 through the same three calls.
- Before the first worker run: `node motion/tools/sync_web.mjs --web web-app` (and check it copied `analysis/bandenv.js`; a fresh checkout cannot render without it).
- The worker puts the beat's cover at `motion/film/v9/assets/covers/cover-0.jpg` for one render and restores the original. A crashed worker can leave a stranger's cover there: check `git status motion/film/v9/assets/covers` before committing.
- What `render.mjs` accepts is a promise to the store: renaming a flag or changing the default output path breaks the worker. Change both repos together.

## Studio as a store add-on
- The store builds `public/addons/u2c-studio/` from `web-app/` with `node --experimental-strip-types scripts/addons/sync-studio.ts --from <this repo>/web-app`. It copies index.html, src, assets, NOTICE; never tests, demos, sample covers or any file named akira/synkopy.
- The bridge (`src/lib/addons/studio-bridge`, store side) uses `window.u2cHost` v1 + `u2c:ready` / `u2c:export`, with a DOM fallback for older builds.
- Changing `HOST-API.md`: bump `version`, keep the old behaviour working one release, run `node web-app/tests/host-api.mjs`, and tell the store side (its `check-addon.test.ts` fails a stale build). `.github/workflows/notify-store.yml` pings the store on `web-app/` changes.
- Studio may load Google Fonts / jsDelivr itself (optional, with fallbacks). Pin exact versions in `web-app/src/lib/cdn.js`.

## Done checklist
- [ ] Token from env/keychain only; nothing secret in the diff, the sheet or the log.
- [ ] Push answered 2xx and the video shows on `/visualizer/<trackId>`; public flag untouched.
- [ ] Host API change: version bumped, `host-api.mjs` PASS, store side informed.
- [ ] Worker change: a clean-checkout render works (`sync_web.mjs` then `render.mjs --stills 2`).
