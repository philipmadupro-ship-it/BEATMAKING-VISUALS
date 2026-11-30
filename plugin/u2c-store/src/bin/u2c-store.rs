//! `u2c-store`: the plugin's store connection from a terminal. Same calls as
//! the plugin, so a producer (or a test) can check the whole path without FL Studio.
//!
//!   u2c-store login                       sign in with a code (approve it at /link)
//!   u2c-store whoami
//!   u2c-store tracks [search]
//!   u2c-store send-beat FILE [--title T] [--bpm N] [--key C --scale minor] [--replace TRACK]
//!                            [--video MP4 --aspect 9:16 --length 30 [--look player --stage rubedo] [--public]]
//!   u2c-store send-video TRACK MP4 --aspect 9:16 --length 30 [--look L] [--stage S] [--public]
//!   u2c-store logout
//!
//! The store is `--store URL` or `U2C_STORE_URL`. The token comes from `U2C_TOKEN`,
//! else the OS keychain (where `login` saves it).

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::atomic::AtomicBool;
use u2c_store::{token_store, BeatInfo, Client, Error, VideoInfo};

struct Args {
    pos: Vec<String>,
    flags: Vec<(String, Option<String>)>,
}
impl Args {
    fn parse() -> Args {
        let mut pos = Vec::new();
        let mut flags = Vec::new();
        let mut it = std::env::args().skip(1).peekable();
        while let Some(a) = it.next() {
            if let Some(name) = a.strip_prefix("--") {
                let value = match it.peek() {
                    Some(v) if !v.starts_with("--") && name != "public" => it.next(),
                    _ => None,
                };
                flags.push((name.to_owned(), value));
            } else {
                pos.push(a);
            }
        }
        Args { pos, flags }
    }
    fn get(&self, k: &str) -> Option<&str> {
        self.flags.iter().find(|(n, _)| n == k).and_then(|(_, v)| v.as_deref())
    }
    fn has(&self, k: &str) -> bool {
        self.flags.iter().any(|(n, _)| n == k)
    }
}

fn progress(label: &str) -> impl FnMut(u64, u64) + '_ {
    let mut last = u64::MAX;
    move |sent, total| {
        let pct = if total == 0 { 100 } else { sent * 100 / total };
        if pct != last {
            last = pct;
            eprint!("\r{label} {pct:>3}%");
            let _ = std::io::stderr().flush();
            if sent >= total {
                eprintln!();
            }
        }
    }
}

fn video_info(a: &Args) -> Result<VideoInfo, Error> {
    let aspect = a.get("aspect").unwrap_or("9:16").to_owned();
    if aspect != "9:16" && aspect != "16:9" {
        return Err(Error::BadInput("--aspect is 9:16 or 16:9".into()));
    }
    let length_s = a.get("length").and_then(|v| v.parse().ok()).ok_or_else(|| Error::BadInput("--length SECONDS is needed for a video".into()))?;
    Ok(VideoInfo {
        aspect,
        length_s,
        look: a.get("look").map(str::to_owned),
        stage: a.get("stage").map(str::to_owned),
        public: a.has("public"),
    })
}

fn run() -> Result<(), Error> {
    let a = Args::parse();
    let store = a
        .get("store")
        .map(str::to_owned)
        .or_else(|| std::env::var("U2C_STORE_URL").ok())
        .ok_or_else(|| Error::BadInput("set --store URL or U2C_STORE_URL".into()))?;
    let mut client = Client::new(&store);
    if let Some(t) = std::env::var("U2C_TOKEN").ok().or_else(|| token_store::load(&store)) {
        client = client.with_token(t);
    }
    let cmd = a.pos.first().map(String::as_str).unwrap_or("help");
    match cmd {
        "login" => {
            let host = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| "this computer".into());
            let start = client.start_link(a.get("name").unwrap_or(&format!("U2C plugin on {host}")))?;
            println!("Code: {}", start.user_code);
            println!("Open {} and approve it (signed in as the producer).", start.verification_uri_complete);
            let token = client.wait_for_link(&start, &AtomicBool::new(false))?;
            if a.has("print-token") {
                println!("{token}");
            } else if token_store::save(&store, &token) {
                println!("Signed in. Token saved in the OS keychain.");
            } else {
                println!("Signed in, but the keychain is not available here. Set U2C_TOKEN={token}");
            }
            let me = client.me()?;
            println!("Store: {} ({})", me.store_url, me.producer.display_name.unwrap_or_else(|| "producer".into()));
        }
        "whoami" => {
            let me = client.me()?;
            println!("{} · {}", me.producer.display_name.unwrap_or_else(|| "producer".into()), me.store_url);
        }
        "tracks" => {
            for t in client.tracks(a.pos.get(1).map(String::as_str).unwrap_or(""), 20)? {
                println!(
                    "{}  {:<32} {:>5}  {:<4} {}",
                    t.id,
                    t.title.unwrap_or_default(),
                    t.bpm.map(|b| format!("{b:.0}")).unwrap_or_default(),
                    t.key.unwrap_or_default(),
                    if t.store_listed.unwrap_or(false) { "listed" } else { "draft" }
                );
            }
        }
        "send-beat" => {
            let file = PathBuf::from(a.pos.get(1).ok_or_else(|| Error::BadInput("send-beat FILE".into()))?);
            let info = BeatInfo {
                title: a.get("title").map(str::to_owned),
                bpm: a.get("bpm").and_then(|v| v.parse().ok()),
                key: a.get("key").map(str::to_owned),
                scale: a.get("scale").map(str::to_owned),
                replace_track_id: a.get("replace").map(str::to_owned),
            };
            let sent = client.send_beat(&file, &info, &mut progress("beat "))?;
            println!(
                "{} \"{}\" {}",
                if sent.version.is_some() { "New version of" } else { "Draft beat" },
                sent.track.title.clone().unwrap_or_default(),
                sent.track.id
            );
            println!("Library: {}", sent.links.library);
            if let Some(video) = a.get("video") {
                let viz = client.send_video(&sent.track.id, &PathBuf::from(video), &video_info(&a)?, &mut progress("video"))?;
                println!("Video {} {}", viz.id, if viz.is_public { "on the store page" } else { "saved (not public)" });
            }
            println!("Video editor: {}", sent.links.visualizer);
        }
        "send-video" => {
            let track = a.pos.get(1).ok_or_else(|| Error::BadInput("send-video TRACK MP4".into()))?;
            let file = PathBuf::from(a.pos.get(2).ok_or_else(|| Error::BadInput("send-video TRACK MP4".into()))?);
            let viz = client.send_video(track, &file, &video_info(&a)?, &mut progress("video"))?;
            println!("Video {} {}", viz.id, if viz.is_public { "on the store page" } else { "saved (not public)" });
        }
        "logout" => {
            token_store::forget(&store);
            println!("Signed out on this computer. Revoke the token in Settings → Access tokens to stop it everywhere.");
        }
        _ => {
            println!("{}", include_str!("u2c-store.rs").lines().skip(3).take(10).map(|l| l.trim_start_matches("//!")).collect::<Vec<_>>().join("\n"));
        }
    }
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("u2c-store: {e}");
            ExitCode::from(match e {
                Error::NotSignedIn => 3,
                Error::Link(_) => 4,
                Error::Api { status: 401 | 403, .. } => 3,
                _ => 1,
            })
        }
    }
}
