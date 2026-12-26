---
name: u2c-daw-plugin
description: The U2C Studio DAW plugin (Rust, nih-plug VST3/CLAP, wry webview) that visualises the live session and records it to video, and its store connection (crate plugin/u2c-store: device sign-in with a code, sending a bounce as a draft or new version, sending its video, the token in the OS keychain, the u2c-store CLI). Use when building, changing, testing or shipping the plugin, its WebSocket bridge, DAW-window capture, live Record, Reader/Animated modes, auto-update, the Mac bundle, or when a beat or video should go straight from the DAW to the store. Not for offline beat-preview renders (u2c-render-qa).
---
# U2C DAW plugin

Branch `vst-plugin`. Crates: `plugin` (main), `plugin/dsp`, `plugin/send` (U2C Send), `plugin/updater`.
Install on the Master in FL Studio (macOS: use the VST3; the AU does not load in FL).

## Architecture
- HTTP `127.0.0.1:17870` serves the embedded web app (fallback); cached updates live in `~/Library/Application Support/U2C Studio/webapp/<sha>`.
- WebSocket `127.0.0.1:17871` carries:
  - JSON for transport, meters (`fl` = peak/RMS/hold/clip, no gain reduction), hits, MIDI and sends;
  - PCM pull, DAW-window JPEG frames, and the `windows`, `pick_window`, `recordings` and `reveal` messages.
- Audio thread: writes only to a lock-free ring. All analysis runs on a worker thread, with DSP in `plugin/dsp` (block peak map and 3-pole Niemitalo smoothing).
- Web bridge `web-app/src/bridge/daw.js`:
  - follows the DAW clock only while it plays, and extrapolates the playhead from bpm and timestamp;
  - coalesces messages to one per frame;
  - finds the key with `pickKey()` (Krumhansl profiles, 24 s of PCM, minor preferred, confidence shown, manual override).

## Presentation
- **Reader** (default): a still page; only the readings and the playhead move, and no animation loops run.
- **Animated: …** turns the motion props back on. The Live setup card appears on first open.
- The DAW panel fades after 2.5 s idle. H toggles it, Esc closes Preview, and Preview and recording hide the overlays.
- The Layer preview panel (`ui/layerpreview.js`) shows 160 px crops at 5 fps, is DOM-only and never appears in renders.

## Record
- Records offscreen with `app.renderFrame`, then `captureStream`, then MediaRecorder (mp4/avc1 when available).
- Sizes: 1080x1920 / 1920x1080 at 16 Mbps, or 4K at 48 Mbps; 30 or 60 fps.
- Output goes to `~/Movies/U2C Studio`, the last 10 are listed, and Show in Finder runs `open -R`.
- The DAW window is a layer (hero, background or corner; opacity and blend) and is drawn into the recording.

## Build and ship
- Run `python3 tools/u2c.py test`. The only known failure is the font-404 console check.
- CI (`.github/workflows/plugin.yml`, macos-15):
  - `cargo xtask bundle-universal`, then `plugin/tools/bundle_mac.py` (moduleinfo.json, Icon.icns, version keys);
  - then `codesign -s -` and `codesign --verify --deep --strict`.
- Mac zip: take the CI artifact `u2c-studio-macOS` and add `plugin/install-mac.command`. The installer uses sudo, removes quarantine and installs U2C Send too.
- Poll CI with `gh api "repos/philipmadupro-ship-it/BEATMAKING-VISUALS/actions/runs?branch=vst-plugin&per_page=1"`.
- Low disk: run `cargo clean`.

## Rules
- The repo is public, so never commit:
  - audio or MP4s;
  - fonts (Akira, Synkopy);
  - binaries;
  - FL `references.txt` or any other third-party data.
- Keep crates light. Helpers are Python stdlib or Rust only.

## Store connection
Crate: `plugin/u2c-store/` (Rust, blocking `ureq`, no async runtime, `README.md`). HTTP contract: beatstore `docs/plugin-api.md` (store migrations 206, 207, 210 must be applied there).

### In the plugin
`plugin/src/store.rs` owns the connection (one worker job at a time, state pushed over the WebSocket as `{t:"store"}`); the panel is the **Store** group in `web-app/src/bridge/daw.js`. The store is `https://u2cstore.vercel.app` (`U2C_STORE_URL` overrides it for tests). Only the page the plugin serves itself may use these messages, the token never reaches that page, and nothing is sent or resumed without a press. The panel stays hidden with a plugin too old to answer `store_hello`. A bounce goes page -> plugin in 1 MB chunks into a temporary folder that is removed after the upload.

### Threading (non-negotiable)
- Every store call runs on a **worker thread**: never the audio thread (it must never block or allocate) and never the GUI thread.
- Progress is a callback `(done, total)`; cancel through the shared flag passed to `wait_for_link`.

### Sign in (once per computer)
`Client::start_link("FL Studio on <PC>")` -> show `user_code`, open `verification_uri_complete` -> the producer approves on `/link` -> `wait_for_link` polls at `interval` (202 pending, 429 slow_down = back off, 200 token once, 403 denied, 410 expired/used). Save with `token_store::save` (OS keychain, feature `keychain` on by default). Never write the token into the FL project, a preset, a log or a crash report.

### Send
- `send_beat(path, &BeatInfo { bpm: Some(host_tempo), .. })`: presign -> PUT -> register. A new beat is a **draft** (never listed until the producer prices it on the dashboard). `replace` / `--replace <track id>` makes it the next version (old audio stays in the version history). Only send what the DAW knows for sure (project tempo); the store analyses the rest, and a bad field is dropped, not fatal.
- `send_video(track_id, mp4, &VideoInfo { aspect, length_s, look, stage, public })`: same three calls as `u2c.py push`. Default `public: false` unless the producer ticked it.

### Record: what applies to a live recording
A live recording is a different product from a rendered preview: it captures what the plugin draws in real time. Rules that still apply: 1080p (or 4K) at 30/60 fps constant frame rate, the DAW's own bounce as the audio (not a resampled capture), -14 LUFS / <= -1 dBTP measured after, and the sync test does not apply (nothing is scheduled), so review by filmstrip and a mute-watch. For a delivery-grade video, bounce the beat and render it natively instead (u2c-video-generation).

### Terminal (test without FL)
```
cd plugin && cargo build --release -p u2c-store
target/release/u2c-store --store https://<store> login
target/release/u2c-store send-beat "Night Shift 140 Fm.wav" --bpm 140 --key F --scale minor --video ns.mp4 --aspect 9:16 --length 30 --look player --stage rubedo
target/release/u2c-store tracks night
```
Exit codes: 0 ok, 1 error, 3 not signed in / token refused, 4 sign-in not finished.

### Changing the crate
- Keep the HTTP shape in step with `docs/plugin-api.md`; a new field is optional on both sides.
- `cargo build` and `cargo test` once each; `cargo clippy` if installed. No new async runtime, no telemetry.
- Supported bounce formats are the store's (wav, mp3, flac, aiff, m4a, ogg; <= 500 MB): check size before presigning.

### Done checklist
- [ ] No store call on the audio or GUI thread.
- [ ] Token only in the keychain; nothing secret in logs.
- [ ] CLI round trip works against a dev store (login, send-beat, tracks) or the step is reported as not run.
