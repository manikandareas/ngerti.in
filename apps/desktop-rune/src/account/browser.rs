// The workspace cookie exchange mirrors Tauri's workspace_login.rs, separate from /v1 renewal.
use super::*;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::Url;
use ring::{
    digest,
    rand::{SecureRandom, SystemRandom},
};
use std::{
    io::Write,
    net::TcpListener,
    sync::atomic::{AtomicBool, Ordering},
    time::Instant,
};

pub enum BrowserLogin {
    Social(&'static str),
    Passkey(String),
}

fn random() -> Result<String> {
    let mut bytes = [0; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| anyhow::anyhow!("Secure random source unavailable"))?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

pub(super) fn opaque(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn callback(text: &str, host: &str, state: &str) -> Option<Result<String>> {
    let mut lines = text.split_once("\r\n\r\n")?.0.split("\r\n");
    let target = lines
        .next()?
        .strip_prefix("GET /callback?")?
        .strip_suffix(" HTTP/1.1")?;
    let mut hosts = lines
        .filter_map(|line| line.split_once(':'))
        .filter(|(key, _)| key.eq_ignore_ascii_case("host"));
    if hosts.next()?.1.trim() != host || hosts.next().is_some() || target.contains(['#', ' ']) {
        return None;
    }
    let url = Url::parse(&format!("http://{host}/callback?{target}")).ok()?;
    let mut valid = false;
    let mut result = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "state" if !valid && value == state => valid = true,
            "code" if result.is_none() && opaque(&value) => result = Some(Ok(value.into_owned())),
            "error" if result.is_none() && value == "sign_in_failed" => {
                result = Some(Err(anyhow::anyhow!("Sign-in cancelled")))
            }
            _ => return None,
        }
    }
    result.filter(|_| valid)
}

fn receive(listener: TcpListener, state: &str, cancel: &AtomicBool) -> Result<String> {
    let deadline = Instant::now() + Duration::from_secs(300);
    let host = listener.local_addr()?.to_string();
    listener.set_nonblocking(true)?;
    loop {
        ensure!(!cancel.load(Ordering::Relaxed), "Sign-in cancelled");
        ensure!(Instant::now() < deadline, "Sign-in timed out");
        let mut socket = match listener.accept() {
            Ok((socket, _)) => socket,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            }
            Err(e) => return Err(e.into()),
        };
        socket.set_nonblocking(false)?;
        socket.set_write_timeout(Some(Duration::from_secs(1)))?;
        let until = deadline.min(Instant::now() + Duration::from_secs(2));
        let mut bytes = [0; 8192];
        let mut len = 0;
        while len < bytes.len() && !bytes[..len].windows(4).any(|w| w == b"\r\n\r\n") {
            let remaining = until.saturating_duration_since(Instant::now());
            if remaining.is_zero() || cancel.load(Ordering::Relaxed) {
                break;
            }
            socket.set_read_timeout(Some(remaining))?;
            match socket.read(&mut bytes[len..]) {
                Ok(0) | Err(_) => break,
                Ok(n) => len += n,
            }
        }
        let result = std::str::from_utf8(&bytes[..len])
            .ok()
            .and_then(|text| callback(text, &host, state));
        let (status, message) = if result.is_some() {
            ("200 OK", "You can return to Ngertiin.")
        } else {
            ("400 Bad Request", "Invalid callback.")
        };
        let _ = write!(
            socket,
            "HTTP/1.1 {status}\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{message}",
            message.len()
        );
        if let Some(result) = result {
            ensure!(
                Instant::now() < deadline && !cancel.load(Ordering::Relaxed),
                "Sign-in cancelled"
            );
            return result;
        }
    }
}

impl Workspace {
    fn origin(&self) -> &str {
        self.base.strip_suffix("/_workspace").unwrap()
    }

    pub fn providers(&self) -> Result<Vec<(&'static str, String)>> {
        let reply = self
            .client
            .get(format!("{}/auth/social/login", self.origin()))
            .timeout(Duration::from_secs(10))
            .send()?;
        if reply.status() == 503 {
            let info: Value = serde_json::from_reader(reply.take(8192))?;
            ensure!(
                info["error"]["code"] == "provider_unavailable",
                "Sign-in server unavailable"
            );
            return Ok(Vec::new());
        }
        let headers = reply.headers();
        ensure!(
            reply.status() == 200
                && headers
                    .get("x-ngertiin-social-login")
                    .is_some_and(|v| v == "1"),
            "Missing sign-in options"
        );
        let available = headers
            .get("x-ngertiin-social-providers")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();
        let oidc = headers
            .get("x-ngertiin-social-oidc-name")
            .and_then(|v| std::str::from_utf8(v.as_bytes()).ok())
            .map(str::trim)
            .filter(|name| {
                !name.is_empty() && name.len() <= 100 && !name.chars().any(char::is_control)
            })
            .unwrap_or("Single sign-on");
        Ok([("google", "Google"), ("apple", "Apple"), ("oidc", oidc)]
            .into_iter()
            .filter(|(key, _)| available.split(',').any(|value| value.trim() == *key))
            .map(|(key, label)| (key, label.to_string()))
            .collect())
    }

    pub fn security_status(&self) -> Result<Value> {
        let response = self.send(Method::GET, "/auth/mfa", None)?;
        if response.status() == 404 {
            return Ok(Value::Null);
        }
        Ok(Self::checked(response)?.json()?)
    }

    fn passkey_url(&self, data: &Value, enroll: bool) -> Result<Url> {
        let origin = data["origin"].as_str().context("Missing passkey origin")?;
        ensure!(
            passkey_origin_matches(self.origin(), origin),
            "Unexpected passkey origin"
        );
        let handle = data["handle"]
            .as_str()
            .filter(|id| opaque(id))
            .context("Missing passkey handle")?;
        let mut url = Url::parse(&format!("{origin}/_workspace/desktop-passkey"))?;
        if enroll {
            url.set_fragment(Some(&format!("add.{handle}")));
        } else {
            url.set_fragment(Some(handle));
        }
        Ok(url)
    }

    pub fn register_passkey(
        &self,
        cancel: &AtomicBool,
        open: impl FnOnce(String) -> Result<()>,
    ) -> Result<()> {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))?;
        let state = random()?;
        let reply = self.post(
            "/auth/mfa/passkeys/options",
            json!({
                "redirectUri":format!("http://{}/callback",listener.local_addr()?),
                "clientState": state
            }),
        )?;
        let url = self.passkey_url(&reply, true)?;
        ensure!(!cancel.load(Ordering::Relaxed), "Registration cancelled");
        open(url.into())?;
        let code = receive(listener, &state, cancel)?;
        ensure!(!cancel.load(Ordering::Relaxed), "Registration cancelled");
        let result = self.post(
            "/auth/mfa/passkeys",
            json!({
                "handle":reply["handle"],"desktopCode":code,"name":"Ngertiin Desktop"
            }),
        )?;
        ensure!(
            result["passkey"]["id"].is_string(),
            "Could not add the passkey"
        );
        Ok(())
    }

    pub fn browser_login(
        &self,
        selection: BrowserLogin,
        cancel: &AtomicBool,
        open: impl FnOnce(String) -> Result<()>,
    ) -> Result<Login> {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))?;
        let redirect = format!("http://{}/callback", listener.local_addr()?);
        let state = random()?;
        let register = |path: &str, body: Value| -> Result<Value> {
            let reply = self
                .client
                .post(format!("{}{path}", self.origin()))
                .timeout(Duration::from_secs(10))
                .json(&body)
                .send()?;
            if reply.status() == 409 && path == "/auth/mfa/desktop" {
                bail!(
                    "Passkeys need the registered HTTPS workspace. Use your authenticator or a recovery code."
                )
            }
            ensure!(reply.status() == 201, "Sign-in registration failed");
            let data: Value = serde_json::from_reader(reply.take(8192))?;
            ensure!(
                data["handle"].as_str().is_some_and(opaque),
                "Invalid sign-in handle"
            );
            Ok(data)
        };
        let (url, path, mut body, key) = match selection {
            BrowserLogin::Social(provider) => {
                ensure!(
                    self.providers()?.iter().any(|(name, _)| *name == provider),
                    "Unknown provider"
                );
                let verifier = random()?;
                let challenge =
                    URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, verifier.as_bytes()));
                let data = register(
                    "/auth/native/session",
                    json!({"redirectUri":redirect,"clientState":state,"codeChallenge":challenge,"codeChallengeMethod":"S256"}),
                )?;
                let mut url =
                    Url::parse(&format!("{}/auth/social/{provider}/start", self.origin()))?;
                url.query_pairs_mut()
                    .append_pair("handle", data["handle"].as_str().unwrap());
                (
                    url,
                    "/auth/native/session/redeem",
                    json!({"handle":data["handle"],"codeVerifier":verifier}),
                    "code",
                )
            }
            BrowserLogin::Passkey(token) => {
                ensure!(opaque(&token), "Invalid MFA challenge");
                let data = register(
                    "/auth/mfa/desktop",
                    json!({"redirectUri":redirect,"clientState":state,"mfaToken":token}),
                )?;
                let url = self.passkey_url(&data, false)?;
                (
                    url,
                    "/auth/mfa/verify",
                    json!({"mfaToken":token}),
                    "desktopCode",
                )
            }
        };
        ensure!(!cancel.load(Ordering::Relaxed), "Sign-in cancelled");
        open(url.into())?;
        body[key] = receive(listener, &state, cancel)?.into();
        self.authenticate(path, body)
    }
}

#[test]
fn only_a_bound_single_use_return_is_accepted() {
    let state = random().unwrap();
    let code = random().unwrap();
    let host = "127.0.0.1:33633";
    let request =
        format!("GET /callback?code={code}&state={state} HTTP/1.1\r\nHost: {host}\r\n\r\n");
    assert_eq!(callback(&request, host, &state).unwrap().unwrap(), code);
    for bad in [
        request.replace(&state, "stale"),
        request.replace("callback", "other"),
        request.replace(host, "localhost:33633"),
        request.replace(" HTTP/", &format!("&code={code} HTTP/")),
        request.replace(" HTTP/", "&error=sign_in_failed HTTP/"),
        request.replace("Host:", &format!("Host: {host}\r\nHost:")),
        request.replace(" HTTP/", "#fragment HTTP/"),
    ] {
        assert!(callback(&bad, host, &state).is_none());
    }
    assert!(
        callback(
            &request.replace(&format!("code={code}"), "error=sign_in_failed"),
            host,
            &state
        )
        .unwrap()
        .is_err()
    );
}

fn passkey_origin_matches(base: &str, expected: &str) -> bool {
    if !base.starts_with("https://") {
        return false;
    }
    base == expected
        || base.strip_prefix("https://127.0.0.1:").is_some_and(|port| {
            port.parse::<u16>().is_ok_and(|value| value != 0)
                && expected.strip_prefix("https://localhost:") == Some(port)
        })
}

#[test]
fn enrollment_and_sign_in_only_open_the_trusted_workspace() {
    let local = "https://127.0.0.1:13400";
    assert!(passkey_origin_matches(local, "https://localhost:13400"));
    assert!(passkey_origin_matches(
        "https://workspace.example.test",
        "https://workspace.example.test"
    ));
    for other in [
        "https://localhost:13401",
        "http://localhost:13400",
        "https://example.test",
        "https://localhost:13400/redirect",
    ] {
        assert!(!passkey_origin_matches(local, other));
    }
}
