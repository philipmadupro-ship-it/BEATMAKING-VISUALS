---
name: u2c-daw-plugin
description: The U2C DAW plugin (VST3 / CLAP in FL Studio) and its store connection, the Rust crate plugin/u2c-store: device sign-in with a code, sending a bounce as a draft or a new version, sending its video, the token in the OS keychain, the u2c-store CLI and its exit codes, and live Record from the plugin. Use when working on the plugin, the crate, or when a video or beat should come straight from the DAW.
---
# U2C DAW plugin

Crate: `plugin/u2c-store/` (Rust, blocking `ureq`, no async runtime, `README.md`). HTTP contract: beatstore `docs/plugin-api.md` (store migrations 206, 207, 210 must be applied there). The plugin GUI / Record code is not in this repo; if a task needs it, ask where it lives instead of guessing.

## Threading (non-negotiable)
- Every store call runs on a **worker thread**: never the audio thread (it must never block or allocate) and never the GUI thread.
- Progress is a callback `(done, total)`; cancel through the shared flag passed to `wait_for_link`.

## Sign in (once per computer)
`Client::start_link("FL Studio on <PC>")` -> show `user_code`, open `verification_uri_complete` -> the producer approves on `/link` -> `wait_for_link` polls at `interval` (202 pending, 429 slow_down = back off, 200 token once, 403 denied, 410 expired/used). Save with `token_store::save` (OS keychain, feature `keychain` on by default). Never write the token into the FL project, a preset, a log or a crash report.

## Send
- `send_beat(path, &BeatInfo { bpm: Some(host_tempo), .. })`: presign -> PUT -> register. A new beat is a **draft** (never listed until the producer prices it on the dashboard). `replace` / `--replace <track id>` makes it the next version (old audio stays in the version history). Only send what the DAW knows for sure (project tempo); the store analyses the rest, and a bad field is dropped, not fatal.
- `send_video(track_id, mp4, &VideoInfo { aspect, length_s, look, stage, public })`: same three calls as `u2c.py push`. Default `public: false` unless the producer ticked it.

## Record from the plugin
A live recording is a different product from a rendered preview: it captures what the plugin draws in real time. Rules that still apply: 1080p (or 4K) at 30/60 fps constant frame rate, the DAW's own bounce as the audio (not a resampled capture), -14 LUFS / <= -1 dBTP measured after, and the sync test does not apply (nothing is scheduled), so review by filmstrip and a mute-watch. For a delivery-grade video, bounce the beat and render it natively instead (u2c-video-generation).

## Terminal (test without FL)
```
cd plugin/u2c-store && cargo build --release
target/release/u2c-store --store https://<store> login
target/release/u2c-store send-beat "Night Shift 140 Fm.wav" --bpm 140 --key F --scale minor --video ns.mp4 --aspect 9:16 --length 30 --look player --stage rubedo
target/release/u2c-store tracks night
```
Exit codes: 0 ok, 1 error, 3 not signed in / token refused, 4 sign-in not finished.

## Changing the crate
- Keep the HTTP shape in step with `docs/plugin-api.md`; a new field is optional on both sides.
- `cargo build` and `cargo test` once each; `cargo clippy` if installed. No new async runtime, no telemetry.
- Supported bounce formats are the store's (wav, mp3, flac, aiff, m4a, ogg; <= 500 MB): check size before presigning.

## Done checklist
- [ ] No store call on the audio or GUI thread.
- [ ] Token only in the keychain; nothing secret in logs.
- [ ] CLI round trip works against a dev store (login, send-beat, tracks) or the step is reported as not run.
