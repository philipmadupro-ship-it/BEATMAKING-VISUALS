# u2c-store

The store connection for the U2C DAW plugin (FL Studio): sign in with a code,
send a beat bounce (as a draft, or as a new version of a beat), send its video.
Rust, blocking (`ureq`), no async runtime. The store side and the full HTTP
contract are in the Beatstore repo: `docs/plugin-api.md`.

## In the plugin
Add it as a dependency (path or git) and call it from a **worker thread**,
never the audio thread or the GUI thread:

```rust
use u2c_store::{token_store, BeatInfo, Client, VideoInfo};

let store = "https://your-store.example";
let mut client = Client::new(store);
match token_store::load(store) {
    Some(t) => client = client.with_token(t),
    None => {
        let start = client.start_link("FL Studio on Studio-PC")?;
        // show start.user_code, open start.verification_uri_complete
        let token = client.wait_for_link(&start, &cancel_flag)?;
        token_store::save(store, &token);
    }
}
let sent = client.send_beat(bounce_path, &BeatInfo { bpm: Some(host_tempo), ..Default::default() }, &mut |done, total| { /* progress bar */ })?;
client.send_video(&sent.track.id, mp4_path, &VideoInfo { aspect: "9:16".into(), length_s: 30.0, look: Some("player".into()), stage: Some("rubedo".into()), public: true }, &mut |_, _| {})?;
```

The token lives in the OS keychain (feature `keychain`, on by default), never
in the FL project or a preset. Signing in again from another computer makes a
second token; each shows in the store under Settings → Access tokens.

## From a terminal
`cargo build --release -p u2c-store` (in `plugin/`) gives `target/release/u2c-store`, which does the same
calls (useful to test without FL Studio):

```
u2c-store --store https://your-store.example login
u2c-store send-beat "Night Shift 140 Fm.wav" --bpm 140 --key F --scale minor \
          --video night-shift.mp4 --aspect 9:16 --length 30 --look player --stage rubedo --public
u2c-store send-beat "Night Shift v2.wav" --replace <track id>
u2c-store tracks night
```

Exit codes: 0 ok, 1 error, 3 not signed in / token refused, 4 sign-in not finished.
