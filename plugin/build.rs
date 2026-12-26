// Embeds the commit this plugin was built from (GIT_SHA), so it can tell when a newer release is published.
// Only a build of the release branch gets one. Every other build (a pull request, a local one) is "dev": it serves its
// own web app and never replaces it, or itself, with the older published version.
fn main() {
    let release = std::env::var("GITHUB_REF").is_ok_and(|r| r == "refs/heads/vst-plugin");
    let sha = std::env::var("GITHUB_SHA").ok().filter(|s| release && !s.trim().is_empty()).unwrap_or_else(|| "dev".into());
    println!("cargo:rustc-env=GIT_SHA={sha}");
    println!("cargo:rerun-if-env-changed=GITHUB_SHA");
    println!("cargo:rerun-if-env-changed=GITHUB_REF");
}
