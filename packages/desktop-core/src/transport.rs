//! Both desktop entry points select one origin and one trust configuration.
//! The caller owns authentication and any explicit, bounded read retry.
use crate::profile::{Profile, server_origin};
use anyhow::{Result, ensure};
use std::time::Duration;

pub fn client(profile: &Profile) -> Result<reqwest::ClientBuilder> {
    let origin = &profile.server_origin;
    let https = origin.is_empty() || server_origin(origin)?.scheme() == "https";
    let mut builder = reqwest::Client::builder()
        .https_only(https)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(5));
    if let Some(path) = &profile.server_certificate {
        builder =
            builder.add_root_certificate(reqwest::Certificate::from_pem(&std::fs::read(path)?)?);
    }
    Ok(builder)
}

pub fn workspace_url(origin: &str, path: &str) -> Result<url::Url> {
    server_origin(origin)?;
    ensure!(
        path.starts_with('/')
            && !path.contains('#')
            && valid_path(path.split('?').next().unwrap_or_default()),
        "Invalid workspace path."
    );
    Ok(url::Url::parse(&format!("{origin}/_workspace{path}"))?)
}

pub(crate) fn valid_path(path: &str) -> bool {
    let Ok(decoded) = percent_encoding::percent_decode_str(path).decode_utf8() else {
        return false;
    };
    !decoded.starts_with("//")
        && !decoded.contains(['\\', '\0', '%'])
        && !decoded.chars().any(char::is_control)
        && !decoded.split('/').any(|part| matches!(part, "." | ".."))
        && path.split('/').count() == decoded.split('/').count()
}

#[test]
fn workspace_routes_stay_under_the_selected_origin() -> Result<()> {
    let origin = "https://workspace.example.test";
    let url = workspace_url(origin, "/agent/conversations?teamId=abc&sort=activity")?;
    assert_eq!(url.origin().ascii_serialization(), origin);
    assert_eq!(url.path(), "/_workspace/agent/conversations");
    assert_eq!(url.query(), Some("teamId=abc&sort=activity"));
    for path in [
        "https://other.example.test",
        "//other.example.test",
        "/../auth",
        "/%2e%2e/auth",
        "/%252e%252e/auth",
        "/a%2fb",
        "/a%5cb",
        "/a#b",
    ] {
        assert!(workspace_url(origin, path).is_err(), "{path}");
    }
    Ok(())
}
