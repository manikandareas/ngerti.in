//! Host-independent workspace policy. The host owns its session store, transport,
//! OS callbacks, runtime supervisor and device authority.
#![forbid(unsafe_code)]

mod login;
use anyhow::{Result, ensure};
pub use login::{LoginReturn, login_callback, opaque, provider_options};
use url::{Host, Url};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum OriginPolicy {
    Https,
    DevelopmentLoopback,
}

/// Store one canonical origin. Only the development host can opt into local HTTP.
pub fn server_origin(value: &str, policy: OriginPolicy) -> Result<Url> {
    let url = Url::parse(value)?;
    let local_development = cfg!(debug_assertions)
        && policy == OriginPolicy::DevelopmentLoopback
        && url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.port().is_some();
    ensure!(
        (url.scheme() == "https" || local_development)
            && url.origin().ascii_serialization() == value
            && url.username().is_empty()
            && url.password().is_none(),
        "Select a canonical HTTPS server."
    );
    Ok(url)
}

/// Validate the path before URL parsing can normalize it. The query is separate.
pub fn valid_path(path: &str) -> bool {
    let Ok(decoded) = percent_encoding::percent_decode_str(path).decode_utf8() else {
        return false;
    };
    path.starts_with('/')
        && !decoded.starts_with("//")
        && !decoded.contains(['\\', '\0', '%'])
        && !decoded.chars().any(char::is_control)
        && !decoded.split('/').any(|part| matches!(part, "." | ".."))
        && path.split('/').count() == decoded.split('/').count()
}

pub fn workspace_account_path(path: &str) -> bool {
    path == "/_workspace/auth/accounts" || path.starts_with("/_workspace/auth/accounts/")
}

pub fn send_parked_accounts(path: &str) -> bool {
    workspace_account_path(path) || path == "/_workspace/auth/sessions/current"
}

pub fn workspace_cookie_path(name: &str) -> Option<&'static str> {
    if name == "ngertiin_session" {
        return Some("/_workspace");
    }
    let id = name.strip_prefix("ngertiin_account_")?;
    (!id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')))
    .then_some("/_workspace/auth")
}

pub enum CookieTarget {
    Https,
    Loopback,
}

/// Never inherit a server-supplied parent domain or a broader path. Preserve
/// the expiry attributes so logout and account removal still delete cookies.
pub fn workspace_cookie(value: &str, target: CookieTarget) -> Option<String> {
    let mut parts = value.split(';').map(str::trim);
    let pair = parts.next()?;
    let (name, _) = pair.split_once('=')?;
    let path = workspace_cookie_path(name)?;
    let mut cookie = format!("{pair}; Path={path}; HttpOnly; SameSite=Strict");
    if matches!(target, CookieTarget::Https) {
        cookie.push_str("; Secure");
    }
    for attribute in parts {
        let Some((name, _)) = attribute.split_once('=') else {
            continue;
        };
        if name.eq_ignore_ascii_case("max-age") || name.eq_ignore_ascii_case("expires") {
            cookie.push_str("; ");
            cookie.push_str(attribute);
        }
    }
    Some(cookie)
}

/// A signed upload uses a dedicated credential-free client with redirects disabled.
/// The fixture's isolated object store is the only cleartext destination.
pub fn safe_upload_url(raw: &str, fixture: bool) -> bool {
    let Ok(url) = Url::parse(raw) else {
        return false;
    };
    if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return false;
    }
    if fixture {
        return url.scheme() == "http"
            && url.host_str() == Some("127.0.0.1")
            && url.port().is_some_and(|p| p != 0)
            && url.path().starts_with("/files-");
    }
    url.scheme() == "https"
        && url.path() != "/"
        && match url.host() {
            Some(Host::Domain(host)) => {
                !host.trim_end_matches('.').ends_with(".localhost")
                    && host.trim_end_matches('.') != "localhost"
            }
            Some(Host::Ipv4(ip)) => !ip.is_loopback() && !ip.is_unspecified(),
            Some(Host::Ipv6(ip)) => {
                !ip.is_loopback()
                    && !ip.is_unspecified()
                    && ip
                        .to_ipv4_mapped()
                        .is_none_or(|v| !v.is_loopback() && !v.is_unspecified())
            }
            None => false,
        }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profiles_have_one_origin_and_an_explicit_development_policy() {
        assert!(server_origin("https://example.test:8123", OriginPolicy::Https).is_ok());
        for invalid in [
            "https://u@example.test",
            "https://example.test/#frag",
            "https://example.test?a",
            "https://example.test:443",
            "https://example.test/path",
            "http://127.0.0.1:8000",
        ] {
            assert!(server_origin(invalid, OriginPolicy::Https).is_err());
        }
        assert_eq!(
            server_origin("http://127.0.0.1:8000", OriginPolicy::DevelopmentLoopback).is_ok(),
            cfg!(debug_assertions)
        );
        assert!(server_origin("http://localhost:8000", OriginPolicy::DevelopmentLoopback).is_err());
    }

    #[test]
    fn workspace_routes_and_account_cookies_stay_within_their_boundary() {
        for invalid in [
            "relative",
            "//other.test",
            "/a/../b",
            "/a/%2e%2e",
            "/a%2fb",
            "/a%255cb",
            "/a%00",
        ] {
            assert!(!valid_path(invalid));
        }
        assert!(valid_path("/_workspace/teams/one/conversations"));
        assert_eq!(
            workspace_cookie_path("ngertiin_account_a-b_c"),
            Some("/_workspace/auth")
        );
        assert_eq!(
            workspace_cookie_path("ngertiin_session"),
            Some("/_workspace")
        );
        for invalid in ["other", "ngertiin_account_", "ngertiin_account_bad/name"] {
            assert_eq!(workspace_cookie_path(invalid), None);
        }
    }

    #[test]
    fn fixture_and_remote_stores_never_overlap() {
        let fixture = "http://127.0.0.1:8888/files-test/group";
        let remote = "https://storage.example/file?signature=temporary";
        assert!(safe_upload_url(fixture, true));
        assert!(!safe_upload_url(fixture, false));
        assert!(safe_upload_url(remote, false));
        assert!(!safe_upload_url(remote, true));
        for invalid in [
            "https://user@storage.example/file",
            "https://127.0.0.1/file",
            "https://[::1]/file",
            "https://storage.example/file#fragment",
            "http://storage.example/file",
        ] {
            assert!(!safe_upload_url(invalid, false));
        }
    }
}
