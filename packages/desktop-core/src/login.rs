use url::Url;

pub fn provider_options(available: &str, oidc: Option<&[u8]>) -> Vec<(&'static str, String)> {
    let oidc = oidc
        .and_then(|v| std::str::from_utf8(v).ok())
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 100 && !s.chars().any(char::is_control))
        .unwrap_or("Single sign-on");
    [("google", "Google"), ("apple", "Apple"), ("oidc", oidc)]
        .into_iter()
        .filter(|(provider, _)| available.split(',').any(|s| s.trim() == *provider))
        .map(|(provider, name)| (provider, name.to_owned()))
        .collect()
}

pub fn opaque(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

pub enum LoginReturn {
    Cancelled,
    Code(String),
}

/// Both shells must bind a one-time result to the exact registered loopback
/// redirect and state. Each owns its listener, host checks and cancellation.
pub fn login_callback(raw: &str, expected: &Url, state: &str) -> Option<LoginReturn> {
    let url = Url::parse(raw).ok()?;
    if url.origin() != expected.origin()
        || url.path() != expected.path()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let mut has_state = false;
    let mut result = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "state" if !has_state && value == state => has_state = true,
            "code" if result.is_none() && opaque(&value) => {
                result = Some(LoginReturn::Code(value.into_owned()))
            }
            "error" if result.is_none() && value == "sign_in_failed" => {
                result = Some(LoginReturn::Cancelled)
            }
            _ => return None,
        }
    }
    result.filter(|_| has_state)
}

#[test]
fn providers_and_callbacks_reject_unadvertised_or_ambiguous_values() {
    assert_eq!(
        provider_options("unsupported,oidc,oidc", Some(b"Example\nName")),
        [("oidc", String::from("Single sign-on"))]
    );
    let expected = Url::parse("http://127.0.0.1:3001/callback").unwrap();
    let valid = format!("{expected}?state=one&code={}", "c".repeat(43));
    assert!(matches!(
        login_callback(&valid, &expected, "one"),
        Some(LoginReturn::Code(_))
    ));
    for bad in [
        format!("{valid}&state=one"),
        format!("{valid}&error=sign_in_failed"),
        valid.replace("3001", "3002"),
        valid.replace("one", "other"),
    ] {
        assert!(login_callback(&bad, &expected, "one").is_none());
    }
}
