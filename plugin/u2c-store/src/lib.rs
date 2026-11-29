//! U2C Beatstore client for the U2C DAW plugin.
//!
//! Everything here is optional for the plugin: it works offline, and these
//! calls only run when the producer presses a button. Blocking on purpose:
//! call it from a worker thread, NEVER from the audio thread or the GUI thread.
//!
//! The contract is the store's `docs/plugin-api.md`:
//! 1. [`Client::start_link`] + [`Client::wait_for_link`]: sign in with a code the producer approves at `/link`.
//! 2. [`Client::send_beat`]: presign → PUT → register; a new beat lands as a draft (never listed), or as a new version.
//! 3. [`Client::send_video`]: the same three calls for the rendered MP4, optionally shown on the store page.

use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

pub mod token_store;

const USER_AGENT: &str = concat!("u2c-store/", env!("CARGO_PKG_VERSION"));

#[derive(Debug)]
pub enum Error {
    /// The store answered with an error status; `message` is its `error` field.
    Api { status: u16, message: String },
    /// No connection, DNS, TLS…
    Network(String),
    Io(io::Error),
    /// Signing in did not finish: denied, expired, already used, or canceled.
    Link(LinkEnd),
    NotSignedIn,
    BadInput(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkEnd {
    Denied,
    Expired,
    Used,
    Canceled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Api { status, message } => write!(f, "store said {status}: {message}"),
            Error::Network(m) => write!(f, "could not reach the store: {m}"),
            Error::Io(e) => write!(f, "{e}"),
            Error::Link(LinkEnd::Denied) => write!(f, "sign-in was refused in the browser"),
            Error::Link(LinkEnd::Expired) => write!(f, "the code expired; start again"),
            Error::Link(LinkEnd::Used) => write!(f, "that code was already used; start again"),
            Error::Link(LinkEnd::Canceled) => write!(f, "sign-in canceled"),
            Error::NotSignedIn => write!(f, "not signed in to the store"),
            Error::BadInput(m) => write!(f, "{m}"),
        }
    }
}
impl std::error::Error for Error {}
impl From<io::Error> for Error {
    fn from(e: io::Error) -> Self {
        Error::Io(e)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

fn from_ureq(e: ureq::Error) -> Error {
    match e {
        ureq::Error::Status(status, resp) => {
            let message = resp
                .into_json::<serde_json::Value>()
                .ok()
                .and_then(|v| v.get("error").and_then(|m| m.as_str()).map(str::to_owned))
                .unwrap_or_else(|| "request failed".into());
            Error::Api { status, message }
        }
        ureq::Error::Transport(t) => Error::Network(t.to_string()),
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct LinkStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub verification_uri_complete: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Poll {
    Pending,
    SlowDown,
    Approved { token: String, expires_at: Option<String> },
    Ended(LinkEnd),
}

#[derive(Debug, Clone, Deserialize)]
pub struct Me {
    pub producer: Producer,
    pub store_url: String,
    pub library_url: String,
}
#[derive(Debug, Clone, Deserialize)]
pub struct Producer {
    pub display_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Track {
    pub id: String,
    pub title: Option<String>,
    pub bpm: Option<f64>,
    pub key: Option<String>,
    pub scale: Option<String>,
    pub duration_seconds: Option<f64>,
    pub store_listed: Option<bool>,
}

/// What the plugin knows about the bounce. Everything is optional; the store
/// fills the rest from the file name and its own analysis.
#[derive(Debug, Clone, Default)]
pub struct BeatInfo {
    pub title: Option<String>,
    /// The DAW project tempo: exact, so better than any detection.
    pub bpm: Option<f64>,
    /// `C`, `F#`, `Bb`…
    pub key: Option<String>,
    /// `major` or `minor`.
    pub scale: Option<String>,
    /// Send as the next version of this track instead of a new draft beat.
    pub replace_track_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BeatSent {
    pub track: SentTrack,
    pub version: Option<String>,
    pub links: BeatLinks,
}
#[derive(Debug, Clone, Deserialize)]
pub struct SentTrack {
    pub id: String,
    pub title: Option<String>,
    pub store_listed: Option<bool>,
}
#[derive(Debug, Clone, Deserialize)]
pub struct BeatLinks {
    pub library: String,
    pub visualizer: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct VideoInfo {
    /// `9:16` or `16:9`.
    pub aspect: String,
    pub length_s: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub look: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    /// Put it on the beat's public store page right away (off by default: the MP4 has the full audio).
    #[serde(skip)]
    pub public: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Visualizer {
    pub id: String,
    #[serde(rename = "isPublic", default)]
    pub is_public: bool,
}

#[derive(Debug, Deserialize)]
struct Presigned {
    #[serde(rename = "uploadId")]
    upload_id: String,
    #[serde(rename = "uploadUrl")]
    upload_url: String,
    #[serde(default)]
    headers: std::collections::BTreeMap<String, String>,
}

/// Progress of an upload: `(bytes sent, total bytes)`.
pub type Progress<'a> = &'a mut dyn FnMut(u64, u64);

pub struct Client {
    base: String,
    token: Option<String>,
    agent: ureq::Agent,
}

impl Client {
    /// `base` is the store's origin, e.g. `https://beats.example.com`.
    pub fn new(base: &str) -> Self {
        let agent = ureq::AgentBuilder::new()
            .user_agent(USER_AGENT)
            .timeout_connect(Duration::from_secs(10))
            .timeout_read(Duration::from_secs(120))
            .build();
        Client { base: base.trim_end_matches('/').to_owned(), token: None, agent }
    }

    pub fn with_token(mut self, token: impl Into<String>) -> Self {
        self.token = Some(token.into());
        self
    }

    pub fn token(&self) -> Option<&str> {
        self.token.as_deref()
    }

    pub fn base(&self) -> &str {
        &self.base
    }

    fn url(&self, path: &str) -> String {
        if path.starts_with("http://") || path.starts_with("https://") {
            path.to_owned()
        } else {
            format!("{}{}", self.base, path)
        }
    }

    fn authed(&self, method: &str, path: &str) -> Result<ureq::Request> {
        let token = self.token.as_deref().ok_or(Error::NotSignedIn)?;
        Ok(self.agent.request(method, &self.url(path)).set("Authorization", &format!("Bearer {token}")))
    }

    // ── sign in ───────────────────────────────────────────────────────────

    /// Ask the store for a sign-in code. Show `user_code` and open `verification_uri_complete`.
    pub fn start_link(&self, client_name: &str) -> Result<LinkStart> {
        self.agent
            .post(&self.url("/api/plugin/link"))
            .send_json(serde_json::json!({ "client_name": client_name }))
            .map_err(from_ureq)?
            .into_json()
            .map_err(Error::Io)
    }

    /// One poll. Call every `interval` seconds until it is not `Pending`.
    pub fn poll_link(&self, device_code: &str) -> Result<Poll> {
        let res = self
            .agent
            .post(&self.url("/api/plugin/link/poll"))
            .send_json(serde_json::json!({ "device_code": device_code }));
        let (status, body) = match res {
            Ok(r) => (r.status(), r.into_json::<serde_json::Value>().unwrap_or_default()),
            Err(ureq::Error::Status(s, r)) => (s, r.into_json::<serde_json::Value>().unwrap_or_default()),
            Err(e) => return Err(from_ureq(e)),
        };
        let field = |k: &str| body.get(k).and_then(|v| v.as_str()).map(str::to_owned);
        Ok(match (status, field("status").as_deref()) {
            (200, Some("approved")) => match field("token") {
                Some(token) => Poll::Approved { token, expires_at: field("expires_at") },
                None => return Err(Error::Api { status, message: "no token in answer".into() }),
            },
            (202, _) | (409, Some("pending")) => Poll::Pending,
            (429, _) => Poll::SlowDown,
            (403, _) => Poll::Ended(LinkEnd::Denied),
            (410, Some("used")) => Poll::Ended(LinkEnd::Used),
            (410, _) => Poll::Ended(LinkEnd::Expired),
            (s, _) => return Err(Error::Api { status: s, message: field("error").unwrap_or_else(|| "sign-in failed".into()) }),
        })
    }

    /// Poll until approved (returns the token and keeps it on this client),
    /// refused, expired, or `cancel` is set. Blocks; run it on a worker thread.
    pub fn wait_for_link(&mut self, start: &LinkStart, cancel: &AtomicBool) -> Result<String> {
        let deadline = Instant::now() + Duration::from_secs(start.expires_in);
        let mut interval = Duration::from_secs(start.interval.max(1));
        loop {
            let until = Instant::now() + interval;
            while Instant::now() < until {
                if cancel.load(Ordering::Relaxed) {
                    return Err(Error::Link(LinkEnd::Canceled));
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            if Instant::now() > deadline {
                return Err(Error::Link(LinkEnd::Expired));
            }
            match self.poll_link(&start.device_code)? {
                Poll::Pending => {}
                Poll::SlowDown => interval += Duration::from_secs(2),
                Poll::Approved { token, .. } => {
                    self.token = Some(token.clone());
                    return Ok(token);
                }
                Poll::Ended(end) => return Err(Error::Link(end)),
            }
        }
    }

    // ── reads ─────────────────────────────────────────────────────────────

    pub fn me(&self) -> Result<Me> {
        self.authed("GET", "/api/plugin/me")?.call().map_err(from_ureq)?.into_json().map_err(Error::Io)
    }

    /// The producer's own tracks, newest first; `query` filters by title.
    pub fn tracks(&self, query: &str, limit: u32) -> Result<Vec<Track>> {
        #[derive(Deserialize)]
        struct R {
            tracks: Vec<Track>,
        }
        let r: R = self
            .authed("GET", "/api/plugin/tracks")?
            .query("q", query)
            .query("limit", &limit.to_string())
            .call()
            .map_err(from_ureq)?
            .into_json()
            .map_err(Error::Io)?;
        Ok(r.tracks)
    }

    // ── uploads ───────────────────────────────────────────────────────────

    fn put_file(&self, signed: &Presigned, path: &Path, progress: Progress) -> Result<()> {
        let file = File::open(path)?;
        let total = file.metadata()?.len();
        let reader = Counting { inner: file, sent: 0, total, progress };
        let same_origin = !signed.upload_url.starts_with("http") || signed.upload_url.starts_with(&self.base);
        let mut req = if same_origin {
            // Local development: the store itself takes the bytes, with the token.
            self.authed("PUT", &signed.upload_url)?
        } else {
            // A presigned bucket URL: no Authorization (it would be refused).
            self.agent.put(&signed.upload_url)
        };
        req = req.timeout(Duration::from_secs(30 * 60)).set("Content-Length", &total.to_string());
        for (k, v) in &signed.headers {
            req = req.set(k, v);
        }
        req.send(reader).map_err(from_ureq)?;
        Ok(())
    }

    /// Send a bounce (wav, mp3, flac, aiff, m4a, ogg). A new beat lands as a
    /// draft in the library; with `replace_track_id` it is the track's next version.
    pub fn send_beat(&self, path: &Path, info: &BeatInfo, progress: Progress) -> Result<BeatSent> {
        let file_name = file_name(path)?;
        let size = std::fs::metadata(path)?.len();
        let signed: Presigned = self
            .authed("POST", "/api/plugin/beats/presign")?
            .send_json(serde_json::json!({ "file_name": file_name, "size_bytes": size }))
            .map_err(from_ureq)?
            .into_json()
            .map_err(Error::Io)?;
        self.put_file(&signed, path, progress)?;

        let mut analysis = serde_json::Map::new();
        if let Some(b) = info.bpm {
            analysis.insert("bpm".into(), b.into());
        }
        if let Some(k) = &info.key {
            analysis.insert("key".into(), k.clone().into());
        }
        if let Some(s) = &info.scale {
            analysis.insert("scale".into(), s.clone().into());
        }
        let mut body = serde_json::json!({ "upload_id": signed.upload_id, "file_name": file_name });
        if let Some(t) = &info.title {
            body["title"] = t.clone().into();
        }
        if !analysis.is_empty() {
            body["analysis"] = analysis.into();
        }
        if let Some(id) = &info.replace_track_id {
            body["replace_track_id"] = id.clone().into();
        }
        self.authed("POST", "/api/plugin/beats")?
            .send_json(body)
            .map_err(from_ureq)?
            .into_json()
            .map_err(Error::Io)
    }

    /// Send a rendered MP4 to a track, and optionally show it on the store page.
    pub fn send_video(&self, track_id: &str, path: &Path, info: &VideoInfo, progress: Progress) -> Result<Visualizer> {
        if !is_uuid(track_id) {
            return Err(Error::BadInput("not a track id".into()));
        }
        let size = std::fs::metadata(path)?.len();
        let signed: Presigned = self
            .authed("POST", &format!("/api/tracks/{track_id}/visualizer/presign"))?
            .send_json(serde_json::json!({ "size_bytes": size }))
            .map_err(from_ureq)?
            .into_json()
            .map_err(Error::Io)?;
        self.put_file(&signed, path, progress)?;
        let mut body = serde_json::to_value(info).map_err(|e| Error::BadInput(e.to_string()))?;
        body["upload_id"] = signed.upload_id.into();
        body["source"] = "studio-plugin".into();
        #[derive(Deserialize)]
        struct R {
            visualizer: Visualizer,
        }
        let mut viz = self
            .authed("POST", &format!("/api/tracks/{track_id}/visualizer"))?
            .send_json(body)
            .map_err(from_ureq)?
            .into_json::<R>()
            .map_err(Error::Io)?
            .visualizer;
        if info.public {
            self.authed("PATCH", &format!("/api/tracks/{track_id}/visualizer/{}", viz.id))?
                .send_json(serde_json::json!({ "is_public": true }))
                .map_err(from_ureq)?;
            viz.is_public = true;
        }
        Ok(viz)
    }
}

struct Counting<'a, R> {
    inner: R,
    sent: u64,
    total: u64,
    progress: Progress<'a>,
}
impl<R: Read> Read for Counting<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.sent += n as u64;
        (self.progress)(self.sent, self.total);
        Ok(n)
    }
}

fn file_name(path: &Path) -> Result<String> {
    path.file_name()
        .and_then(|n| n.to_str())
        .map(str::to_owned)
        .ok_or_else(|| Error::BadInput("the file has no name".into()))
}

fn is_uuid(s: &str) -> bool {
    s.len() == 36
        && s.chars().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == '-' } else { c.is_ascii_hexdigit() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uuid_check() {
        assert!(is_uuid("40000000-0000-4000-8000-0000000000a1"));
        assert!(!is_uuid("../../etc/passwd"));
    }

    #[test]
    fn urls() {
        let c = Client::new("http://localhost:3000/");
        assert_eq!(c.url("/api/plugin/me"), "http://localhost:3000/api/plugin/me");
        assert_eq!(c.url("https://r2.example/x"), "https://r2.example/x");
    }

    #[test]
    fn no_token_is_not_signed_in() {
        let c = Client::new("http://localhost:1");
        assert!(matches!(c.me(), Err(Error::NotSignedIn)));
    }
}
