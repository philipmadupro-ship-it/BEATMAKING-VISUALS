//! The plugin's connection to the U2C Beatstore: sign in with a code, send a bounce as a draft beat, send its video.
//! Nothing here runs unless the producer presses a button in the DAW panel. Every network or keychain call is made on
//! a worker thread, one at a time; the page polls nothing, the WebSocket pushes `{t:"store", ...}` when the state changes.
//! The token stays in this process and the OS keychain: it is never sent to the page.

use serde_json::{json, Value};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{Mutex, MutexGuard};
use u2c_store::{token_store, BeatInfo, Client, Error, VideoInfo};

const STORE: &str = "https://u2cstore.vercel.app";
const AUDIO: [&str; 7] = ["wav", "mp3", "flac", "aif", "aiff", "m4a", "ogg"];
const MAX_BOUNCE: u64 = 500 * 1024 * 1024;

struct State {
    seq: u64,
    /// `out` (not signed in), `code` (waiting for the approval in the browser), `in`.
    phase: &'static str,
    code: String,
    url: String,
    name: String,
    msg: String,
    error: bool,
    pct: Option<u8>,
    tracks: Value,
    track: Value,
    token: Option<String>,
}

static STATE: Mutex<State> = Mutex::new(State {
    seq: 1,
    phase: "out",
    code: String::new(),
    url: String::new(),
    name: String::new(),
    msg: String::new(),
    error: false,
    pct: None,
    tracks: Value::Null,
    track: Value::Null,
    token: None,
});
static BUSY: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

fn state() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

fn update(f: impl FnOnce(&mut State)) {
    let mut s = state();
    f(&mut s);
    s.seq += 1;
}

fn say(msg: impl Into<String>, error: bool) {
    let msg = msg.into();
    update(|s| {
        s.msg = msg;
        s.error = error;
    });
}

/// The state for the page if it changed since `seen`.
pub fn json_if_newer(seen: u64) -> Option<(u64, String)> {
    let s = state();
    (s.seq != seen).then(|| {
        let j = json!({"t": "store", "state": s.phase, "code": s.code, "url": s.url, "name": s.name, "msg": s.msg,
            "error": s.error, "pct": s.pct, "tracks": s.tracks, "track": s.track});
        (s.seq, j.to_string())
    })
}

fn base() -> String {
    std::env::var("U2C_STORE_URL").ok().filter(|u| !u.is_empty()).unwrap_or_else(|| STORE.into())
}

fn client() -> Client {
    let c = Client::new(&base());
    match state().token.clone() {
        Some(t) => c.with_token(t),
        None => c,
    }
}

/// Run one job on a worker thread; a second press while one runs is ignored.
fn job(f: impl FnOnce() -> Result<(), Error> + Send + 'static) -> bool {
    if BUSY.swap(true, Relaxed) {
        return false;
    }
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            BUSY.store(false, Relaxed);
        }
    }
    std::thread::spawn(move || {
        let _done = Done;
        if let Err(e) = f() {
            let revoked = matches!(e, Error::Api { status: 401, .. });
            if revoked {
                forget_token();
            }
            let canceled = matches!(e, Error::Link(u2c_store::LinkEnd::Canceled));
            update(|s| {
                s.pct = None;
                s.code.clear();
                s.phase = if s.token.is_some() { "in" } else { "out" };
                s.msg = if canceled {
                    String::new()
                } else if revoked {
                    "The store signed this computer out. Connect again.".into()
                } else {
                    let m = e.to_string();
                    let mut c = m.chars();
                    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
                };
                s.error = !canceled;
            });
        }
    });
    true
}

fn load_token() -> Option<String> {
    if cfg!(test) { None } else { token_store::load(&base()) }
}
fn save_token(t: &str) -> bool {
    if cfg!(test) { true } else { token_store::save(&base(), t) }
}
fn forget_token() {
    if !cfg!(test) {
        token_store::forget(&base());
    }
    update(|s| s.token = None);
}

fn signed_in(c: &Client) -> Result<(), Error> {
    let me = c.me()?;
    update(|s| {
        s.phase = "in";
        s.code.clear();
        s.name = me.producer.display_name.clone().unwrap_or_default();
        s.msg.clear();
        s.error = false;
    });
    // the beats a bounce can be a new version of; without the list, "New beat" still works
    if let Ok(list) = c.tracks("", 50) {
        update(|s| s.tracks = list.into_iter().map(|t| json!({"id": t.id, "title": t.title})).collect());
    }
    Ok(())
}

/// Use the token of an earlier sign-in, if this computer has one. `Ok(false)` = there is none.
fn resume() -> Result<bool, Error> {
    if state().token.is_none() {
        let t = load_token();
        update(|s| s.token = t);
    }
    if state().token.is_none() {
        return Ok(false);
    }
    signed_in(&client())?;
    Ok(true)
}

fn connect() -> Result<(), Error> {
    CANCEL.store(false, Relaxed);
    say("Connecting to the store", false);
    match resume() {
        Ok(true) => return Ok(()),
        Ok(false) => {}
        Err(Error::Api { status: 401, .. }) => forget_token(),   // revoked or expired: sign in again
        Err(e) => return Err(e),
    }
    let mut c = Client::new(&base());
    let start = c.start_link(&format!("U2C Studio on {}", computer()))?;
    if CANCEL.load(Relaxed) {
        return Err(Error::Link(u2c_store::LinkEnd::Canceled));
    }
    let url = own_url(&start.verification_uri_complete).unwrap_or_default();
    update(|s| {
        s.phase = "code";
        s.code = start.user_code.clone();
        s.url = url.clone();
        s.msg.clear();
        s.error = false;
    });
    open_url(&url);
    let token = c.wait_for_link(&start, &CANCEL)?;
    let kept = save_token(&token);
    update(|s| s.token = Some(token));
    signed_in(&c)?;
    if !kept {
        say("Connected until the DAW closes: this computer's keychain refused to keep the sign-in.", false);
    }
    Ok(())
}

/// `store_connect`, `store_open`, `store_cancel`, `store_signout`.
pub fn command(kind: &str) {
    match kind {
        "store_connect" => {
            job(connect);
        }
        "store_cancel" => CANCEL.store(true, Relaxed),
        "store_open" => {
            let url = state().url.clone();
            open_url(&url);
        }
        "store_signout" => {
            job(|| {
                forget_token();
                update(|s| {
                    s.phase = "out";
                    s.name.clear();
                    s.tracks = Value::Null;
                    s.track = Value::Null;
                    s.msg = "Signed out on this computer.".into();
                    s.error = false;
                });
                Ok(())
            });
        }
        _ => {}
    }
}

/// A bounce arriving from the page in chunks, kept in its own temporary folder until it is sent (or dropped).
pub struct Bounce {
    dir: PathBuf,
    path: PathBuf,
    file: std::fs::File,
    size: u64,
    failed: bool,
}

impl Bounce {
    pub fn begin(name: &str) -> Option<Bounce> {
        static N: AtomicU64 = AtomicU64::new(0);
        let ext = Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
        if !AUDIO.contains(&ext.as_str()) {
            say("Choose an audio file: WAV, MP3, FLAC, AIFF, M4A or OGG.", true);
            return None;
        }
        let stem: String = Path::new(name).file_stem().and_then(|s| s.to_str()).unwrap_or("").chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).take(60).collect();
        let dir = std::env::temp_dir().join(format!("u2c-bounce-{}-{}", std::process::id(), N.fetch_add(1, Relaxed)));
        let path = dir.join(format!("{}.{ext}", if stem.is_empty() { "beat" } else { &stem }));
        match std::fs::create_dir_all(&dir).and_then(|_| std::fs::File::create(&path)) {
            Ok(file) => Some(Bounce { dir, path, file, size: 0, failed: false }),
            Err(e) => {
                say(format!("Could not prepare the file: {e}"), true);
                None
            }
        }
    }
    pub fn write(&mut self, b: &[u8]) {
        self.size += b.len() as u64;
        if self.size > MAX_BOUNCE || self.file.write_all(b).is_err() {
            self.failed = true;
        }
    }
}
impl Drop for Bounce {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn text(v: &Value, max: usize) -> Option<String> {
    let s: String = v.as_str()?.trim().chars().filter(|c| !c.is_control()).take(max).collect();
    (!s.is_empty()).then_some(s)
}

fn progress() -> impl FnMut(u64, u64) {
    let mut last = None;
    move |sent, total| {
        let p = (sent * 100 / total.max(1)).min(100) as u8;
        if last != Some(p) {
            last = Some(p);
            update(|s| s.pct = Some(p));
        }
    }
}

/// Send a bounce. It lands as an unlisted draft, or as the next version of `replace`.
pub fn send_beat(mut b: Bounce, v: &Value) {
    if b.failed || b.size == 0 || b.file.flush().is_err() {
        return say("That file is empty, over 500 MB, or could not be read.", true);
    }
    let info = BeatInfo {
        title: text(&v["title"], 120),
        bpm: v["bpm"].as_f64().filter(|x| (20.0..=400.0).contains(x)),
        key: text(&v["key"], 3),
        scale: text(&v["scale"], 5),
        replace_track_id: text(&v["replace"], 36),
    };
    let new = info.replace_track_id.is_none();
    let started = job(move || {
        update(|s| {
            s.pct = Some(0);
            s.msg = "Sending the beat".into();
            s.error = false;
        });
        let sent = client().send_beat(&b.path, &info, &mut progress())?;
        update(|s| {
            s.pct = None;
            s.track = json!({"id": sent.track.id, "title": sent.track.title});
            s.url = own_url(&sent.links.library).unwrap_or_default();
            s.msg = if new { "Sent. It is a draft in your library: set its price there to list it." } else { "Sent as the next version." }.into();
        });
        Ok(())
    });
    if !started {
        say("Something is still being sent. Try again when it is done.", true);
    }
}

/// Send a recorded MP4 to a beat. It is never made public from here.
pub fn send_video(path: PathBuf, v: &Value) {
    let is_mp4 = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("mp4"));
    let (Some(track), true, true) = (text(&v["track"], 36), is_mp4, path.is_file()) else {
        return say("Record an MP4 and pick the beat it belongs to first.", true);
    };
    let info = VideoInfo {
        aspect: if v["aspect"] == "16:9" { "16:9" } else { "9:16" }.into(),
        length_s: v["length"].as_f64().unwrap_or(0.0).clamp(0.1, 600.0),
        look: text(&v["look"], 40),
        stage: text(&v["stage"], 40),
        public: false,
    };
    let started = job(move || {
        update(|s| {
            s.pct = Some(0);
            s.msg = "Sending the video".into();
            s.error = false;
        });
        client().send_video(&track, &path, &info, &mut progress())?;
        update(|s| {
            s.pct = None;
            s.msg = "Video sent. It stays private until you switch it on in the store.".into();
        });
        Ok(())
    });
    if !started {
        say("Something is still being sent. Try again when it is done.", true);
    }
}

fn computer() -> String {
    let n = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).ok().filter(|s| !s.is_empty());
    n.unwrap_or_else(|| if cfg!(target_os = "macos") { "this Mac" } else { "this computer" }.into()).chars().take(40).collect()
}

/// A link of the store itself, made absolute. Anything else (another site, shell characters) is refused: it goes to the system's opener.
fn own_url(u: &str) -> Option<String> {
    let b = base();
    let b = b.trim_end_matches('/');
    let u = if u.starts_with('/') && !u.starts_with("//") { format!("{b}{u}") } else { u.to_owned() };
    let ok = u.strip_prefix(b).is_some_and(|r| r.starts_with('/')) && u.chars().all(|c| c.is_ascii_alphanumeric() || ":/?=._-".contains(c));
    ok.then_some(u)
}

fn open_url(url: &str) {
    if url.is_empty() || cfg!(test) {
        return;
    }
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("cmd").args(["/C", "start", "", url]).spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};
    use tungstenite::{client::IntoClientRequest, Message};

    const TRACK: &str = "40000000-0000-4000-8000-0000000000a1";

    /// A stand-in store: approves the code on the second poll, takes one upload.
    fn fake_store() -> (String, std::sync::mpsc::Receiver<(String, Option<String>, Vec<u8>)>) {
        let srv = tiny_http::Server::http("127.0.0.1:0").unwrap();
        let base = format!("http://{}", srv.server_addr().to_ip().unwrap());
        let (tx, rx) = std::sync::mpsc::channel();
        let b = base.clone();
        std::thread::spawn(move || {
            let mut polls = 0;
            for mut rq in srv.incoming_requests() {
                let mut body = Vec::new();
                let _ = std::io::Read::read_to_end(rq.as_reader(), &mut body);
                let auth = rq.headers().iter().find(|h| h.field.equiv("Authorization")).map(|h| h.value.to_string());
                let path = rq.url().split('?').next().unwrap().to_owned();
                let (code, res) = match path.as_str() {
                    "/api/plugin/link" => (200, json!({"device_code": "dev", "user_code": "ABCD-EFGH", "verification_uri": format!("{b}/link"), "verification_uri_complete": format!("{b}/link?code=ABCD-EFGH"), "expires_in": 60, "interval": 1})),
                    "/api/plugin/link/poll" => { polls += 1; if polls < 2 { (202, json!({"status": "pending"})) } else { (200, json!({"status": "approved", "token": "u2c_secret"})) } }
                    "/api/plugin/me" => (200, json!({"producer": {"display_name": "UCHE"}, "store_url": b, "library_url": b})),
                    "/api/plugin/beats/presign" => (200, json!({"uploadId": "up1", "uploadUrl": format!("{b}/put"), "method": "PUT", "headers": {}})),
                    "/api/plugin/tracks" => (200, json!({"tracks": [{"id": TRACK, "title": "Old one"}]})),
                    "/put" => (200, json!({})),
                    "/api/plugin/beats" => (201, json!({"track": {"id": TRACK, "title": "Night Shift", "store_listed": false}, "version": null, "links": {"library": format!("/library/{TRACK}"), "visualizer": "/v"}})),
                    _ => (404, json!({"error": "no"})),
                };
                let _ = tx.send((path, auth, body));
                let _ = rq.respond(tiny_http::Response::from_string(res.to_string()).with_status_code(code).with_header("Content-Type: application/json".parse::<tiny_http::Header>().unwrap()));
            }
        });
        (base, rx)
    }

    #[test]
    fn links_stay_on_the_store() {
        let _g = ENV.lock().unwrap_or_else(|e| e.into_inner());
        let b = base();
        assert_eq!(own_url("/library/x").unwrap(), format!("{b}/library/x"));
        assert!(own_url("https://evil.example/x").is_none());
        assert!(own_url(&format!("{b}.evil.example/x")).is_none());
        assert!(own_url(&format!("{b}/x&calc")).is_none());
        assert!(own_url("//evil.example").is_none());
    }

    /// `base()` reads the environment, so the tests that use it take turns.
    static ENV: Mutex<()> = Mutex::new(());

    #[test]
    fn sign_in_and_send_a_beat_over_the_websocket() {
        let _g = ENV.lock().unwrap_or_else(|e| e.into_inner());
        let (store, seen) = fake_store();
        std::env::set_var("U2C_STORE_URL", &store);
        let port = crate::server::servers().ws_port;
        let open = |origin: Option<&str>| {
            let mut rq = format!("ws://127.0.0.1:{port}").into_client_request().unwrap();
            if let Some(o) = origin { rq.headers_mut().insert("origin", o.parse().unwrap()); }
            tungstenite::connect(rq).unwrap().0
        };
        // only our own page gets the store: not a sandboxed one, another local server, or a client with no origin
        for origin in [Some("null"), Some("http://localhost:1"), None] {
            let mut other = open(origin);
            other.send(Message::Text(json!({"t": "store_hello"}).to_string())).unwrap();
            other.send(Message::Text(json!({"t": "store_connect"}).to_string())).unwrap();
            let t0 = Instant::now();
            while t0.elapsed() < Duration::from_millis(300) {
                if let Message::Text(t) = other.read().unwrap() { assert!(!t.contains("\"t\":\"store\"")); }
            }
        }
        assert!(seen.try_recv().is_err());

        let mut ws = open(Some(&format!("http://127.0.0.1:{}", crate::server::servers().http_port)));
        let until = |ws: &mut tungstenite::WebSocket<_>, f: &dyn Fn(&Value) -> bool| -> Value {
            let t0 = Instant::now();
            loop {
                assert!(t0.elapsed() < Duration::from_secs(15), "timed out");
                if let Message::Text(t) = ws.read().unwrap() {
                    assert!(!t.contains("u2c_secret"), "the token must never reach the page");
                    let v: Value = serde_json::from_str(&t).unwrap();
                    if v["t"] == "store" && f(&v) { return v; }
                }
            }
        };
        ws.send(Message::Text(json!({"t": "store_hello"}).to_string())).unwrap();
        until(&mut ws, &|v| v["state"] == "out");
        ws.send(Message::Text(json!({"t": "store_connect"}).to_string())).unwrap();
        assert_eq!(until(&mut ws, &|v| v["state"] == "code")["code"], "ABCD-EFGH");
        assert_eq!(until(&mut ws, &|v| v["state"] == "in")["name"], "UCHE");

        while BUSY.load(Relaxed) { std::thread::sleep(Duration::from_millis(5)); }
        ws.send(Message::Text(json!({"t": "store_file_begin", "name": "Night Shift.wav"}).to_string())).unwrap();
        ws.send(Message::Binary(b"RIFF".to_vec())).unwrap();
        ws.send(Message::Binary(b"data".to_vec())).unwrap();
        ws.send(Message::Text(json!({"t": "store_file_end", "title": "Night Shift", "bpm": 140.0}).to_string())).unwrap();
        let done = until(&mut ws, &|v| v["track"]["id"] == TRACK);
        assert_eq!(done["error"], false);
        assert_eq!(done["url"], format!("{store}/library/{TRACK}"));

        let calls: Vec<_> = seen.try_iter().collect();
        let put = calls.iter().find(|c| c.0 == "/put").unwrap();
        assert_eq!(put.2, b"RIFFdata");
        let reg = calls.iter().find(|c| c.0 == "/api/plugin/beats").unwrap();
        assert_eq!(reg.1.as_deref(), Some("Bearer u2c_secret"));
        let body: Value = serde_json::from_slice(&reg.2).unwrap();
        assert_eq!(body["title"], "Night Shift");
        assert_eq!(body["analysis"]["bpm"], 140.0);
        assert!(Bounce::begin("notes.txt").is_none());
        std::env::remove_var("U2C_STORE_URL");
    }
}
