---
name: u2c-ai-assets
description: Extra media for a U2C video: the voice tag (offline Piper via tools/voice.py, or ElevenLabs on request), synthesised lab SFX (tools/sfx.py), and cover images (your own, or Higgsfield on request). Covers credit rules, where files live, mixing them under the master without breaking -14 LUFS / -1 dBTP, and what never goes in the public repo. Use when a video needs a voice line, sound effects, or a cover.
---
# U2C AI and audio assets

## Order of preference
1. The producer's own files (cover art, a recorded tag).
2. Offline tools in this repo: free, deterministic, no approval needed.
3. Paid generation (Higgsfield, ElevenLabs): only when asked, with the cost said first.

## Voice tag
- Offline: `python3 tools/voice.py --title "ATELMANSION 3" --dur 34 --out voice.wav [--at1 0.6 --at2 3.0 --line1 ... --line2 ...]`. Model at `U2C_VOICE` (default `/home/user/research/voices/...onnx`, local only). Lab treatment (HP 180 Hz, LP 7 kHz, light comp, short room) is built in; 48 kHz stereo.
- ElevenLabs: voice_id only from `creative_list_voices`; generations_count at its default; one call per line, never repeated to retry (a failure is reported, not re-billed). Voice IDs and generated voice stay out of the repo.
- Lines are timed in composition seconds but must END on the grid: the last word before the cursor click / bar 1.

## SFX
`python3 tools/sfx.py --events events.json --dur 34 --out sfx.wav [--gain-db -14]`. Kinds: swell, bleep, type, chirp, whir, lock, boot (seeded, no samples, no licences). Peaks land 1 frame after the picture event; take event times from `schedule()`, never by ear. No whoosh, chime, sparkle, glitch.
Pixabay / media-use samples: local only, never committed (licence forbids re-hosting).

## Mixing rule
`clipdata.py` masters the beat once. Voice and SFX sit UNDER it: mix, then measure with `ffmpeg -af ebur128=peak=true`: -14 LUFS +-1, true peak <= -1 dBTP. If it fails, lower the extras; never re-master or limit the beat again.

## Covers
- `python3 tools/u2c.py covers DIR|IMG...` installs up to 5 (slot 0 = the beat cover, centre-cropped to 1024 px). `--web` writes into `web-app/assets/covers`, which is public: do not commit private covers.
- Higgsfield: placeholders for slots 1-4 only, user-initiated. Estimate first, batch independent jobs, `jobs_wait`, never re-run a job to retry. No generated video inside the film.
- No real third-party logos, artist likenesses or trademarked UI in a cover.

## Done checklist
- [ ] Paid calls only on request, cost stated, no retries.
- [ ] Final mix measured: -14 LUFS +-1, <= -1 dBTP (paste the numbers).
- [ ] No generated media, voice IDs, models or samples in `git status`.
