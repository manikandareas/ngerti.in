//! Keep parked accounts off ordinary workspace reads and every cookie off
//! public pages, portraits, and other origins. The Keychain stores only this jar.
use super::Jar;
use reqwest::{Url, cookie::CookieStore, header::HeaderValue};

pub(super) struct WorkspaceCookies {
    origin: String,
    inner: Jar,
}

impl WorkspaceCookies {
    pub(super) fn new(origin: &str) -> Self {
        Self {
            origin: origin.into(),
            inner: Jar::default(),
        }
    }

    pub(super) fn add_cookie_str(&self, record: &str, url: &Url) {
        if url.origin().ascii_serialization() == self.origin
            && let Some(cookie) =
                desktop_core::workspace_cookie(record, desktop_core::CookieTarget::Https)
        {
            self.inner.add_cookie_str(&cookie, url);
        }
    }
}

impl CookieStore for WorkspaceCookies {
    fn set_cookies(&self, headers: &mut dyn Iterator<Item = &HeaderValue>, url: &Url) {
        if !url.path().starts_with("/_workspace/auth/") {
            return;
        }
        for record in headers.filter_map(|h| h.to_str().ok()) {
            self.add_cookie_str(record, url);
        }
    }

    fn cookies(&self, url: &Url) -> Option<HeaderValue> {
        if !url.path().starts_with("/_workspace/")
            || url.origin().ascii_serialization() != self.origin
        {
            return None;
        }
        let header = self.inner.cookies(url)?;
        let mut selected = if desktop_core::send_parked_accounts(url.path()) {
            header
        } else {
            let active = header
                .to_str()
                .ok()?
                .split(';')
                .map(str::trim)
                .find(|pair| pair.starts_with("ngertiin_session="))?;
            HeaderValue::from_str(active).ok()?
        };
        selected.set_sensitive(true);
        Some(selected)
    }
}

#[test]
fn parked_sessions_only_reach_account_management_on_the_same_origin() {
    let origin = "https://accounts.example.test:8443";
    let jar = WorkspaceCookies::new(origin);
    let url = |path: &str| Url::parse(&format!("{origin}{path}")).unwrap();
    let auth = url("/_workspace/auth/email/verify-code");
    for record in [
        "ngertiin_session=a; Path=/",
        "ngertiin_account_first=b; Path=/",
        "other=c",
    ] {
        jar.add_cookie_str(record, &auth);
    }
    let all = jar.cookies(&url("/_workspace/auth/accounts")).unwrap();
    assert!(all.is_sensitive() && all.to_str().unwrap().contains("ngertiin_account_first=b"));
    for path in [
        "/_workspace/auth/me",
        "/_workspace/auth/accounts-extra",
        "/_workspace/agent/devices",
    ] {
        assert_eq!(jar.cookies(&url(path)).unwrap(), "ngertiin_session=a");
    }
    assert!(jar.cookies(&url("/avatars/hash.webp")).is_none());
    assert!(
        jar.cookies(&Url::parse("https://accounts.example.test/_workspace/auth/accounts").unwrap())
            .is_none()
    );
    jar.add_cookie_str("ngertiin_session=; Max-Age=0", &auth);
    assert!(jar.cookies(&auth).is_none());
    assert_eq!(
        jar.cookies(&url("/_workspace/auth/accounts")).unwrap(),
        "ngertiin_account_first=b"
    );
}
