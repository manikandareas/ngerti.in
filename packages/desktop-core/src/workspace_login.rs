//! Browser sign-in for the workspace cookie, independent of /v1 renewal.
use crate::{
    native_auth::{listen_loopback, random},
    remote::Remote,
};
use anyhow::{Result, ensure};
use axum::{
    body::{Body, to_bytes},
    http::StatusCode,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use url::Url;

pub const PATH: &str = "/_workspace/desktop-login";
pub const REDEEM: &str = "/_workspace/auth/native/session/redeem";

#[derive(Serialize)]
pub struct OptionInfo {
    provider: &'static str,
    name: String,
}

async fn bounded<T: serde::de::DeserializeOwned>(response: reqwest::Response) -> Result<T> {
    let bytes = to_bytes(Body::from_stream(response.bytes_stream()), 8192)
        .await
        .map_err(|_| anyhow::anyhow!("Invalid sign-in response."))?;
    Ok(serde_json::from_slice(&bytes)?)
}

pub async fn providers(remote: &Remote) -> Result<Vec<OptionInfo>> {
    let reply = remote
        .client
        .get(format!("{}/auth/social/login", remote.origin))
        .timeout(Duration::from_secs(10))
        .send()
        .await?;
    if reply.status() == StatusCode::SERVICE_UNAVAILABLE {
        let error: serde_json::Value = bounded(reply).await?;
        ensure!(
            error["error"]["code"] == "provider_unavailable",
            "Sign-in server unavailable."
        );
        return Ok(Vec::new());
    }
    let headers = reply.headers();
    ensure!(
        reply.status() == StatusCode::OK
            && headers
                .get("x-ngertiin-social-login")
                .is_some_and(|v| v == "1"),
        "Missing sign-in options."
    );
    let available = headers
        .get("x-ngertiin-social-providers")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    let oidc = headers
        .get("x-ngertiin-social-oidc-name")
        .and_then(|v| std::str::from_utf8(v.as_bytes()).ok())
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 100 && !s.chars().any(char::is_control))
        .unwrap_or("Single sign-on");
    Ok([("google", "Google"), ("apple", "Apple"), ("oidc", oidc)]
        .into_iter()
        .filter(|(provider, _)| available.split(',').any(|s| s.trim() == *provider))
        .map(|(provider, name)| OptionInfo {
            provider,
            name: name.to_owned(),
        })
        .collect())
}

#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Selection {
    Social {
        provider: String,
    },
    Passkey {
        #[serde(rename = "mfaToken")]
        token: String,
    },
}

#[derive(Deserialize)]
struct PasskeyLogin {
    origin: String,
    handle: String,
}

#[derive(Deserialize)]
struct Registered {
    handle: String,
}

fn opaque(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

enum Return {
    Cancelled,
    Code(String),
}

fn callback(raw: &str, expected: &Url, state: &str) -> Option<Return> {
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
                result = Some(Return::Code(value.into_owned()))
            }
            "error" if result.is_none() && value == "sign_in_failed" => {
                result = Some(Return::Cancelled)
            }
            _ => return None,
        }
    }
    result.filter(|_| has_state)
}

/// Return a request for the cookie-issuing workspace endpoint. The webview
/// never sees the loopback exchange or the resulting bearer credential.
pub async fn authorize(
    remote: &Remote,
    selection: Selection,
    cancel: CancellationToken,
) -> Result<(&'static str, Body)> {
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await?;
    let redirect = Url::parse(&format!("http://{}/callback", listener.local_addr()?))?;
    let state = random()?;
    let (start, path, mut payload, code_field) = match selection {
        Selection::Social { provider } => {
            ensure!(
                providers(remote)
                    .await?
                    .iter()
                    .any(|p| p.provider == provider),
                "Unknown provider."
            );
            let verifier = random()?;
            let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
            let reply = remote.client.post(format!("{}/auth/native/session", remote.origin))
                .timeout(Duration::from_secs(10))
                .json(&json!({"redirectUri": redirect.as_str(), "codeChallenge": challenge, "codeChallengeMethod":"S256", "clientState": state}))
                .send().await?;
            ensure!(
                reply.status() == StatusCode::CREATED,
                "Sign-in registration failed."
            );
            let Registered { handle } = bounded(reply).await?;
            ensure!(opaque(&handle), "Invalid sign-in handle.");
            let mut start = Url::parse(&format!("{}/auth/social/{provider}/start", remote.origin))?;
            start.query_pairs_mut().append_pair("handle", &handle);
            (
                start,
                REDEEM,
                json!({"handle":handle, "codeVerifier":verifier}),
                "code",
            )
        }
        Selection::Passkey { token } => {
            ensure!(opaque(&token), "Invalid MFA challenge.");
            let reply = remote.client.post(format!("{}/auth/mfa/desktop", remote.origin))
                .timeout(Duration::from_secs(10))
                .json(&json!({"clientState": state, "redirectUri": redirect.as_str(), "mfaToken":token}))
                .send().await?;
            ensure!(
                reply.status() == StatusCode::CREATED,
                "Passkey sign-in is unavailable."
            );
            let PasskeyLogin { origin, handle } = bounded(reply).await?;
            let mut start = crate::profile::server_origin(&origin)?;
            ensure!(
                start.scheme() == "https" && opaque(&handle),
                "Invalid passkey sign-in."
            );
            start.set_path("/_workspace/desktop-passkey");
            start.set_fragment(Some(&handle));
            (
                start,
                "/_workspace/auth/mfa/verify",
                json!({"mfaToken": token}),
                "desktopCode",
            )
        }
    };
    ensure!(!cancel.is_cancelled(), "Sign-in cancelled.");
    let deadline = Instant::now() + Duration::from_secs(300);
    remote.launch_browser(start.into()).await?;
    let Return::Code(code) = listen_loopback(listener, cancel, deadline, |raw| {
        callback(raw, &redirect, &state)
    })
    .await?
    else {
        anyhow::bail!("Sign-in cancelled.")
    };
    payload[code_field] = code.into();
    Ok((path, Body::from(serde_json::to_vec(&payload)?)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_exact_native_return_and_distinguishes_provider_cancellation() {
        let target = Url::parse("http://127.0.0.1:31717/callback").unwrap();
        let state = random().unwrap();
        let code = random().unwrap();
        let valid = format!("{target}?code={code}&state={state}");
        assert!(matches!(callback(&valid, &target, &state), Some(Return::Code(v)) if v == code));
        for bad in [
            valid.replace("31717", "30717"),
            valid.replace("callback", "return"),
            valid.replace("127.0.0.1", "localhost"),
            valid.replace(&state, "old"),
            format!("{valid}&code={code}"),
            format!("{valid}&state={state}"),
            format!("{valid}#fragment"),
            format!("{valid}&error=sign_in_failed"),
            valid.replace(&code, "short"),
            format!("{target}?error=sign_in_failed"),
        ] {
            assert!(callback(&bad, &target, &state).is_none());
        }
        assert!(matches!(
            callback(
                &format!("{target}?error=sign_in_failed&state={state}"),
                &target,
                &state
            ),
            Some(Return::Cancelled)
        ));
    }
}
