#[cfg(all(test, debug_assertions))]
mod tests;
use anyhow::{Context, Result, bail, ensure};
use desktop_core::{
    profile::{self, Profile},
    transport,
};
use futures_util::{StreamExt, TryStreamExt};
use reqwest::{Certificate, Client, Method, Response, cookie::Jar, redirect::Policy};
use serde_json::{Value, json};
use std::net::TcpStream;
use std::{
    io::{BufRead, BufReader, Read},
    path::Path,
    sync::Arc,
    time::Duration,
};
use tokio::runtime::Runtime;
use tokio_util::{
    io::{StreamReader, SyncIoBridge},
    sync::CancellationToken,
};
use tungstenite::{Message, WebSocket, protocol::CloseFrame, stream::MaybeTlsStream};
use uuid::Uuid;
#[path = "account/browser.rs"]
mod browser;
mod cache;
pub(crate) mod code;
pub(crate) mod conversations;
mod cookies;
pub(crate) mod integrations;
mod portraits;
pub(crate) mod productivity;
pub mod server;
pub(crate) mod transcript;
pub use browser::BrowserLogin;

enum Admission {
    Stream(Response),
    Receipt(&'static str),
}

pub enum Login {
    SignedIn(Value),
    Challenge(String),
}

#[derive(Debug)]
struct SessionExpired;

impl std::fmt::Display for SessionExpired {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Sign in again")
    }
}
impl std::error::Error for SessionExpired {}

pub fn session_expired(e: &anyhow::Error) -> bool {
    e.is::<SessionExpired>()
}

#[derive(Debug)]
pub struct Socket {
    inner: WebSocket<MaybeTlsStream<TcpStream>>,
    _shutdown: Arc<TcpStream>,
    stop: CancellationToken,
}

impl Socket {
    #[cfg(test)]
    pub(crate) fn loopback(inner: WebSocket<MaybeTlsStream<TcpStream>>) -> Result<Self> {
        let MaybeTlsStream::Plain(tcp) = inner.get_ref() else {
            bail!("Expected a loopback test socket")
        };
        ensure!(tcp.peer_addr()?.ip().is_loopback(), "Expected loopback");
        Ok(Self {
            _shutdown: Arc::new(tcp.try_clone()?),
            inner,
            stop: CancellationToken::new(),
        })
    }

    fn check(&self) -> tungstenite::Result<()> {
        if self.stop.is_cancelled() {
            return Err(tungstenite::Error::ConnectionClosed);
        }
        Ok(())
    }

    pub fn get_mut(&mut self) -> &mut MaybeTlsStream<TcpStream> {
        self.inner.get_mut()
    }

    pub fn send(&mut self, message: Message) -> tungstenite::Result<()> {
        self.check()?;
        self.inner.send(message)
    }

    pub fn read(&mut self) -> tungstenite::Result<Message> {
        self.check()?;
        let frame = self.inner.read()?;
        // The TLS and WebSocket buffers can still contain data after shutdown.
        self.check()?;
        Ok(frame)
    }

    pub fn close(&mut self, frame: Option<CloseFrame>) -> tungstenite::Result<()> {
        self.check()?;
        self.inner.close(frame)
    }
}

type Frames = BufReader<Box<dyn Read + Send>>;

pub struct Previews {
    receiver: std::sync::mpsc::Receiver<String>,
    stop: CancellationToken,
}
impl Previews {
    pub fn try_iter(&self) -> impl Iterator<Item = String> + '_ {
        self.receiver
            .try_iter()
            .filter(|_| !self.stop.is_cancelled())
    }
}
impl Drop for Previews {
    fn drop(&mut self) {
        self.stop.cancel();
    }
}

#[derive(Clone)]
pub struct Workspace {
    client: Client,
    runtime: Arc<Runtime>,
    base: String,
    pub fixture: bool,
    local_ca: Option<rustls::pki_types::CertificateDer<'static>>,
    jar: Arc<cookies::WorkspaceCookies>,
    scope: Option<Arc<cache::Scope>>,
    account: String,
}

pub fn id(value: &Value) -> Result<&str> {
    let s = value.as_str().context("Missing workspace identifier")?;
    ensure!(
        !s.is_empty()
            && s.len() <= 200
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-')),
        "Invalid workspace identifier"
    );
    Ok(s)
}

impl Workspace {
    // The disposable test home and its CA must never be treated as a saved server profile.
    pub fn validate_root(root: &Path) -> Result<()> {
        ensure!(
            root.is_absolute()
                && root
                    .file_name()
                    .and_then(|v| v.to_str())
                    .is_some_and(|v| v.starts_with("ngertiin-parity-"))
                && root.canonicalize()? == root,
            "Expected the disposable desktop fixture"
        );
        profile::prepare_home(root)
    }

    fn profile(root: &Path) -> Result<Profile> {
        Self::validate_root(root)?;
        let home = root.join("Private account with spaces");
        ensure!(home.is_dir(), "Missing reference profile");
        profile::prepare_home(&home)?;
        let profile = Profile::load(&home)?;
        let url = profile::server_origin(&profile.server_origin)?;
        let ca = root.join("ca.pem");
        ensure!(
            url.scheme() == "https"
                && url.host_str() == Some("127.0.0.1")
                && url.port().is_some_and(|port| port != 0)
                && profile.server_certificate.as_ref() == Some(&ca)
                && ca.symlink_metadata()?.is_file(),
            "Expected the fixture's loopback HTTPS server and certificate"
        );
        Ok(profile)
    }

    pub fn open(root: &Path) -> Result<Self> {
        let profile = Self::profile(root)?;
        let pem = std::fs::read(root.join("ca.pem"))?;
        Self::connect(
            &profile.server_origin,
            Some(&pem),
            &profile.manager_id,
            true,
        )
    }

    pub fn same_profile(&self, root: &Path) -> Result<bool> {
        use rustls::pki_types::{CertificateDer, pem::PemObject};
        let profile = Self::profile(root)?;
        let ca = CertificateDer::from_pem_slice(&std::fs::read(root.join("ca.pem"))?)?;
        Ok(
            self.account == format!("{}/{}", profile.server_origin, profile.manager_id)
                && self.local_ca.as_ref() == Some(&ca),
        )
    }

    fn connect(origin: &str, ca: Option<&[u8]>, profile: &str, fixture: bool) -> Result<Self> {
        use rustls::pki_types::{CertificateDer, pem::PemObject};
        let jar = Arc::new(cookies::WorkspaceCookies::new(origin));
        let mut client = Client::builder()
            .https_only(true)
            .retry(reqwest::retry::never())
            .redirect(Policy::none())
            .cookie_provider(jar.clone())
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(30));
        let local_ca = ca.map(CertificateDer::from_pem_slice).transpose()?;
        if let Some(ca) = ca {
            client = client
                .no_proxy()
                .tls_built_in_root_certs(false)
                .add_root_certificate(Certificate::from_pem(ca)?);
        }
        let api = Self {
            client: client.build()?,
            runtime: Arc::new(
                tokio::runtime::Builder::new_multi_thread()
                    .worker_threads(2)
                    .enable_all()
                    .build()?,
            ),
            base: format!("{origin}/_workspace"),
            fixture,
            local_ca,
            jar,
            scope: None,
            account: format!("{origin}/{profile}"),
        };
        #[cfg(all(target_os = "macos", not(test)))]
        match security_framework::passwords::get_generic_password(
            api.keychain_service(),
            &api.account,
        ) {
            Ok(bytes) => {
                for record in std::str::from_utf8(&bytes)?.lines() {
                    api.jar.add_cookie_str(record, &api.base.parse()?);
                }
            }
            Err(error) if error.code() == -25300 => {}
            Err(_) => bail!("Could not open the saved session in Keychain"),
        }
        Ok(api)
    }

    #[cfg(all(target_os = "macos", not(test)))]
    fn keychain_service(&self) -> &'static str {
        if self.fixture {
            "in.ngertiin.rune.fixture"
        } else {
            "in.ngertiin.rune.workspace"
        }
    }

    pub fn server_label(&self) -> &str {
        self.base
            .trim_start_matches("https://")
            .trim_end_matches("/_workspace")
    }

    fn workspace_cookies(&self) -> Result<Vec<(String, String, &'static str)>> {
        use reqwest::cookie::CookieStore;
        let url = format!("{}/auth/accounts", self.base).parse()?;
        let Some(header) = self.jar.cookies(&url) else {
            return Ok(Vec::new());
        };
        Ok(header
            .to_str()?
            .split("; ")
            .filter_map(|pair| {
                let (name, value) = pair.split_once('=')?;
                let path = desktop_core::workspace_cookie_path(name)?;
                Some((name.to_owned(), value.to_owned(), path))
            })
            .collect())
    }

    // Called only by the serialized restore operation after /auth/me rejects the active session.
    // Parked sessions for other accounts must survive this rejection.
    pub fn forget_expired(&self) -> Result<()> {
        let cookies = self.workspace_cookies()?;
        let Some((_, active, _)) = cookies
            .iter()
            .find(|(name, _, _)| name == "ngertiin_session")
        else {
            return Ok(());
        };
        let url = self.base.parse()?;
        for (name, value, path) in &cookies {
            if value == active {
                self.jar.add_cookie_str(
                    &format!("{name}=; Path={path}; Secure; HttpOnly; Max-Age=0"),
                    &url,
                );
            }
        }
        #[cfg(all(target_os = "macos", not(test)))]
        self.persist_session()?;
        Ok(())
    }

    // Store only server-issued workspace cookies, keeping parked accounts off non-auth requests.
    #[cfg(all(target_os = "macos", not(test)))]
    fn persist_session(&self) -> Result<()> {
        use security_framework::passwords::{delete_generic_password, set_generic_password};
        let records: Vec<_> = self
            .workspace_cookies()?
            .into_iter()
            .map(|(name, value, path)| {
                format!("{name}={value}; Path={path}; Secure; HttpOnly; SameSite=Strict")
            })
            .collect();
        let service = self.keychain_service();
        if records.is_empty() {
            if let Err(e) = delete_generic_password(service, &self.account) {
                ensure!(e.code() == -25300, "Could not clear the saved session")
            }
        } else {
            set_generic_password(service, &self.account, records.join("\n").as_bytes())?;
        }
        Ok(())
    }

    fn stop_token(&self) -> CancellationToken {
        self.scope
            .as_ref()
            .map(|s| s.stop.clone())
            .unwrap_or_default()
    }

    fn wait<T>(&self, operation: impl Future<Output = Result<T>>) -> Result<T> {
        let stop = self.stop_token();
        self.runtime.block_on(async {
            tokio::select! {
                biased;
                _ = stop.cancelled() => bail!("Workspace changed"),
                result = operation => {
                    ensure!(!stop.is_cancelled(), "Workspace changed");
                    result
                }
            }
        })
    }

    fn execute(&self, request: reqwest::RequestBuilder) -> Result<Response> {
        self.wait(async { Ok(request.send().await?) })
    }

    fn check_team(&self, team: &str) -> Result<()> {
        ensure!(
            self.scope
                .as_ref()
                .is_none_or(|s| s.current() && s.team == team),
            "Workspace changed"
        );
        Ok(())
    }

    pub fn delay(&self, duration: Duration) -> Result<()> {
        self.wait(async {
            tokio::time::sleep(duration).await;
            Ok(())
        })
    }

    fn json(&self, r: Response) -> Result<Value> {
        self.wait(async {
            if r.status() == 204 || r.content_length() == Some(0) {
                return Ok(Value::Null);
            }
            Ok(r.json().await?)
        })
    }

    fn reader(&self, response: Response, stop: CancellationToken) -> Frames {
        let stream = response
            .bytes_stream()
            .map_err(std::io::Error::other)
            .take_until(stop.cancelled_owned());
        let reader = StreamReader::new(Box::pin(stream));
        BufReader::new(Box::new(SyncIoBridge::new_with_handle(
            reader,
            self.runtime.handle().clone(),
        )))
    }

    fn read_body(&self, response: Response) -> Frames {
        self.reader(response, self.stop_token())
    }

    fn send(&self, method: Method, path: &str, body: Option<&Value>) -> Result<Response> {
        let route = path.split('?').next().unwrap_or_default();
        let url = transport::workspace_url(self.conversation_origin(), path)?;
        if let Some(rest) = route.strip_prefix("/teams/") {
            // Discovery and joining belong to the account, before team selection.
            let discovery = rest == "discoverable"
                || rest
                    .strip_prefix("discoverable/")
                    .and_then(|v| v.strip_suffix("/join"))
                    .is_some_and(|v| !v.is_empty() && !v.contains('/'));
            if !discovery {
                self.check_team(rest.split('/').next().unwrap_or_default())?;
            }
        }
        for (_, team) in url.query_pairs().filter(|(name, _)| name == "teamId") {
            self.check_team(&team)?;
        }
        if let Some(team) = body.and_then(|v| v.get("teamId")).filter(|v| !v.is_null()) {
            self.check_team(id(team)?)?;
        }
        let current = || self.scope.as_ref().is_none_or(|s| s.current());
        ensure!(current(), "Workspace changed");
        let send = || {
            let mut request = self.client.request(method.clone(), url.clone());
            if let Some(data) = body {
                request = request.json(data);
            }
            if route == "/agent/chat" || route.ends_with("/agent-changes") {
                request = request.header("Accept", "text/event-stream");
            }
            let client = if route == "/auth/native/session/redeem" {
                "desktop-login"
            } else {
                "workspace"
            };
            self.execute(request.header("x-ngertiin-client", client))
        };
        // Invalidate on both sides of a write, including an indeterminate transport failure.
        if method != Method::GET {
            self.invalidate_reads();
        }
        let result = cache::transmit(&method, path, send, |error| {
            current()
                && error
                    .downcast_ref::<reqwest::Error>()
                    .is_some_and(cache::unanswered)
        });
        if method != Method::GET {
            self.invalidate_reads();
        }
        let response = result.context("Workspace unavailable")?;
        #[cfg(all(target_os = "macos", not(test)))]
        if path.starts_with("/auth/")
            && response
                .cookies()
                .any(|c| desktop_core::workspace_cookie_path(c.name()).is_some())
        {
            self.persist_session()?;
        }
        Ok(response)
    }

    fn checked(&self, response: Response) -> Result<Response> {
        use crate::i18n::tr;
        let status = response.status();
        if status == 401 {
            let info: Value = self.json(response).unwrap_or_default();
            match info["error"]["code"].as_str() {
                Some("invalid_mfa_code") => bail!("{}", tr("That code didn’t work")),
                Some("mfa_challenge_expired") => bail!("This verification has expired. Try again."),
                _ => return Err(SessionExpired.into()),
            }
        }
        if !status.is_success() {
            let info: Value = self.json(response).unwrap_or_default();
            let message = match info["error"]["code"].as_str() {
                Some("reauth_required") if info["error"]["details"]["method"] == "mfa" => {
                    "Open Security and choose Confirm it’s you, then try again."
                }
                Some("reauth_required" | "session_required") => "Sign in again to continue",
                Some("mfa_setup_expired") => "Start setting up two-factor authentication again.",
                Some("mfa_too_many_attempts") => "Too many attempts. Try again shortly.",
                Some("invalid_passkey") => "That passkey didn’t work",
                Some("passkey_unavailable") => "Passkeys need the registered HTTPS workspace.",
                Some("passkey_challenge_expired") => "Start adding the passkey again.",
                Some("too_many_passkeys") => "Remove a passkey before adding another.",
                _ => "",
            };
            if !message.is_empty() {
                bail!("{}", tr(message));
            }
            bail!(
                "Workspace {status} ({})",
                info["error"]["code"].as_str().unwrap_or("request failed")
            )
        }
        Ok(response)
    }

    fn request(&self, path: &str, body: Option<&Value>) -> Result<Response> {
        let method = if body.is_some() {
            Method::POST
        } else {
            Method::GET
        };
        self.checked(self.send(method, path, body)?)
    }

    pub fn get(&self, path: &str) -> Result<Value> {
        self.json(self.request(path, None)?)
    }

    pub fn change(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value> {
        let r = self.checked(self.send(method, path, body.as_ref())?)?;
        self.json(r)
    }

    pub fn post(&self, path: &str, body: Value) -> Result<Value> {
        self.change(Method::POST, path, Some(body))
    }

    pub fn authenticate(&self, path: &str, body: Value) -> Result<Login> {
        let r = self.send(Method::POST, path, Some(&body))?;
        if !r.status().is_success() {
            let info: Value = self.json(r).unwrap_or_default();
            let error = &info["error"];
            match error["code"].as_str() {
                Some("mfa_required") => {
                    let token = error["details"]["mfaToken"]
                        .as_str()
                        .filter(|t| browser::opaque(t))
                        .context("Invalid sign-in challenge")?;
                    return Ok(Login::Challenge(token.to_string()));
                }
                Some("mfa_challenge_expired") => bail!("This sign-in has expired. Sign in again."),
                _ => bail!("That code didn’t work"),
            }
        }
        ensure!(
            r.cookies()
                .any(|c| c.name() == "ngertiin_session" && !c.value().is_empty()),
            "No workspace session"
        );
        let user = self.json(r)?;
        id(&user["id"])?;
        Ok(Login::SignedIn(user))
    }

    #[cfg(test)]
    pub fn login(&self, email: &str, code: &str) -> Result<Value> {
        match self.authenticate(
            "/auth/email/verify-code",
            json!({"email":email,"code":code}),
        )? {
            Login::SignedIn(user) => Ok(user),
            Login::Challenge(_) => bail!("Second factor required"),
        }
    }

    pub fn sign_out(&self) -> Result<()> {
        let mut logout = self.clone();
        logout.clear_scope();
        let result = logout.send(Method::DELETE, "/auth/sessions/current", None);
        // Retire the local account even if remote revocation could not be confirmed.
        let local = logout.forget_expired();
        let r = result.context("Server sign-out unconfirmed")?;
        ensure!(
            r.status().is_success() || r.status() == 401,
            "Server sign-out unconfirmed"
        );
        local
    }

    pub fn chats(&self, team: &str) -> Result<Vec<Value>> {
        self.visible_chats(team)
    }

    pub fn thread(&self, team: &str, sid: &str) -> Result<Value> {
        self.read_thread(team, sid, true)
    }

    pub(crate) fn cached_thread(&self, team: &str, sid: &str) -> Result<Value> {
        self.read_thread(team, sid, false)
    }

    fn read_thread(&self, team: &str, sid: &str, force: bool) -> Result<Value> {
        let path = format!("/agent/conversations/{sid}?teamId={team}&tail=60&window=1");
        self.snapshot(
            team,
            &format!("thread/{sid}"),
            cache::Kind::Thread,
            force,
            || {
                // The server bounds the message window. Leave room for conversation metadata.
                let mut bytes = Vec::new();
                const LIMIT: u64 = 8 * 1024 * 1024;
                self.read_body(self.request(&path, None)?)
                    .take(LIMIT + 1)
                    .read_to_end(&mut bytes)?;
                ensure!(bytes.len() as u64 <= LIMIT, "Conversation too large");
                let v: Value = serde_json::from_slice(&bytes)?;
                ensure!(
                    v["sessionId"] == sid
                        && v["teamId"] == team
                        && (v["kind"] == "channel"
                            || v["avatar"].as_str().is_none_or(str::is_empty)),
                    "Conversation unavailable"
                );
                Ok(v)
            },
        )
    }

    pub fn delivery(&self, team: &str, sid: &str, message: &str) -> Result<(Value, bool)> {
        self.check_team(team)?;
        // A restored draft can outlive the snapshot fetched on startup.
        self.invalidate_reads();
        let chat = self.thread(team, sid)?;
        let contains = |value: &Value| -> Result<bool> {
            Ok(value["messages"]
                .as_array()
                .context("Missing messages")?
                .iter()
                .any(|m| m["id"] == message))
        };
        if contains(&chat)? {
            return Ok((chat, true));
        }
        if chat["kind"] != "channel" {
            let queue = self.get(&format!("/agent/conversations/{sid}/queue?teamId={team}"))?;
            ensure!(
                queue["control"]["reason"] != "delivery_unknown"
                    && queue["control"]["settling"] != true,
                "Delivery still unconfirmed. Check again later."
            );
            if contains(&queue)? {
                return Ok((chat, true));
            }
            // A queued message can move to history between the two reads.
            let chat = self.thread(team, sid)?;
            let found = contains(&chat)?;
            ensure!(
                found || chat.get("activeRun").is_some_and(Value::is_null),
                "Delivery still unconfirmed. Check again later."
            );
            return Ok((chat, found));
        }
        Ok((chat, false))
    }

    pub fn previews(&self, team: &str, sid: &str, bot: String) -> Result<Previews> {
        self.check_team(team)?;
        let stop = self.stop_token().child_token();
        let mut reader = self.reader(
            self.request(&format!("/teams/{team}/agent-changes"), None)?,
            stop.clone(),
        );
        let guard = stop.clone();
        let (tx, rx) = std::sync::mpsc::sync_channel(16);
        let sid = sid.to_owned();
        std::thread::spawn(move || {
            while let Ok(Some(event)) = read_frame(&mut reader) {
                if stop.is_cancelled() {
                    break;
                }
                let preview = &event["replyPreview"];
                if event["sessionId"] != sid || preview["botId"] != bot {
                    continue;
                }
                if let Some(text) = preview["text"].as_str()
                    && tx.try_send(text.to_owned()).is_err()
                {
                    break;
                }
            }
        });
        Ok(Previews {
            receiver: rx,
            stop: guard,
        })
    }

    pub fn upload(&self, team: &str, name: &str, data: Vec<u8>) -> Result<Value> {
        self.upload_body(team, name, data.len(), data.into())
    }

    fn upload_body(
        &self,
        team: &str,
        name: &str,
        size: usize,
        data: reqwest::Body,
    ) -> Result<Value> {
        self.upload_batch(team, vec![(name.into(), size, data)])
    }

    pub fn terminal(
        &self,
        team: &str,
        sid: &str,
        binding: &Value,
        terminal: &str,
        attach: bool,
    ) -> Result<Socket> {
        let mut url = reqwest::Url::parse(&self.base)?;
        url.query_pairs_mut()
            .append_pair("expectedWorkspace", &binding.to_string())
            .append_pair("terminalId", terminal)
            .append_pair("cols", "80")
            .append_pair("rows", "24")
            .append_pair("shell", "sh")
            .append_pair("after", "0")
            .append_pair("attach", if attach { "1" } else { "0" });
        self.workspace_socket(&format!(
            "/streams/teams/{team}/project-terminal/{sid}?{}",
            url.query().unwrap_or_default()
        ))
    }

    pub(crate) fn workspace_socket(&self, path: &str) -> Result<Socket> {
        use reqwest::cookie::CookieStore;
        use rustls::{ClientConfig, RootCertStore};
        use std::net::ToSocketAddrs;
        use tungstenite::{Connector, client::IntoClientRequest, client_tls_with_config};
        let route = path.split('?').next().unwrap_or_default();
        let team = route
            .strip_prefix("/streams/teams/")
            .and_then(|v| v.split_once('/'))
            .context("Expected a team stream")?
            .0;
        ensure!(
            desktop_core::valid_path(route) && !team.is_empty() && !path.contains('#'),
            "Invalid stream route"
        );
        let current = || {
            self.scope
                .as_ref()
                .is_some_and(|s| s.current() && s.team == team)
        };
        ensure!(current(), "Workspace changed");
        let url = reqwest::Url::parse(&format!("{}{path}", self.base))?;
        ensure!(
            url.scheme() == "https"
                && url
                    .as_str()
                    .starts_with(&format!("{}/streams/teams/", self.base)),
            "Unexpected stream origin"
        );
        let mut roots = RootCertStore::empty();
        if let Some(ca) = &self.local_ca {
            roots.add(ca.clone())?;
        } else {
            ensure!(!self.fixture, "Missing fixture CA");
            roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        }
        // Keep the same explicit provider as the pinned reqwest client.
        #[allow(deprecated)]
        let provider = rustls::crypto::ring::default_provider();
        let tls = Arc::new(
            ClientConfig::builder_with_provider(provider.into())
                .with_safe_default_protocol_versions()?
                .with_root_certificates(roots)
                .with_no_client_auth(),
        );

        let mut request = url
            .as_str()
            .replacen("https:", "wss:", 1)
            .into_client_request()?;
        request
            .headers_mut()
            .insert("cookie", self.jar.cookies(&url).context("Sign in again")?);
        request
            .headers_mut()
            .insert("origin", url.origin().ascii_serialization().parse()?);
        let addr = (
            url.host_str().context("Missing server")?,
            url.port_or_known_default().context("Missing port")?,
        );
        let tcp = addr
            .to_socket_addrs()?
            .find_map(|a| TcpStream::connect_timeout(&a, Duration::from_secs(5)).ok())
            .context("Cannot connect to server")?;
        tcp.set_read_timeout(Some(Duration::from_secs(10)))?;
        tcp.set_write_timeout(Some(Duration::from_secs(5)))?;
        ensure!(current(), "Workspace changed");
        let scope = self.scope.as_ref().context("Workspace changed")?;
        let shutdown = scope.register(&tcp)?;
        let (socket, _) = client_tls_with_config(request, tcp, None, Some(Connector::Rustls(tls)))
            .map_err(|error| match error {
                tungstenite::HandshakeError::Failure(tungstenite::Error::Http(response)) => {
                    anyhow::Error::msg(response.status()).context("Stream handshake failed")
                }
                _ => anyhow::anyhow!("Stream handshake failed"),
            })?;
        ensure!(current(), "Workspace changed");
        Ok(Socket {
            inner: socket,
            _shutdown: shutdown,
            stop: scope.stop.clone(),
        })
    }
    #[cfg(test)]
    pub fn stream(&self, body: &Value, event: impl FnMut(Value)) -> Result<()> {
        self.stream_with_reconnect(body, &Default::default(), event)
    }

    pub(crate) fn admit(&self, body: &Value) -> Result<bool> {
        let reply = self.request("/agent/chat", Some(body))?;
        Ok(matches!(
            self.receipt(body, reply)?,
            Admission::Receipt("queued")
        ))
    }

    fn receipt(&self, body: &Value, r: Response) -> Result<Admission> {
        let stream = id(&body["streamId"])?;
        if r.status() == 202 {
            let receipt = self.json(r)?;
            let kind = match receipt["status"].as_str() {
                Some("queued") if receipt["streamId"] == stream => "queued",
                Some("accepted")
                    if receipt["streamId"] == stream && receipt["sessionId"] == body["id"] =>
                {
                    "accepted"
                }
                Some("started") if receipt["sessionId"] == body["id"] => "accepted",
                Some("preparing") => {
                    bail!("The task is still being prepared. Check delivery before sending again.")
                }
                _ => bail!("Unconfirmed submission. Check delivery before sending again."),
            };
            return Ok(Admission::Receipt(kind));
        }
        ensure!(
            r.headers()
                .get("content-type")
                .is_some_and(|v| v.as_bytes().starts_with(b"text/event-stream")),
            "Missing reply stream"
        );
        Ok(Admission::Stream(r))
    }

    pub fn stream_with_reconnect(
        &self,
        body: &Value,
        cancelled: &std::sync::atomic::AtomicBool,
        mut event: impl FnMut(Value),
    ) -> Result<()> {
        self.check_team(id(&body["teamId"])?)?;
        id(&body["id"])?;
        id(&body["streamId"])?;
        let mut offset = body["resumeFrom"].as_u64().unwrap_or(0);
        for attempt in 0..3 {
            ensure!(
                !cancelled.load(std::sync::atomic::Ordering::Relaxed),
                "Detached"
            );
            let resume = json!({"teamId":body["teamId"],"streamId":body["streamId"],"id":body["id"],"messages":[],"resume":true,"resumeFrom":offset});
            let r = match self.request(
                "/agent/chat",
                Some(if attempt == 0 { body } else { &resume }),
            ) {
                Ok(r) => r,
                Err(e) if e.is::<reqwest::Error>() && attempt < 2 => {
                    self.delay(Duration::from_millis(300))?;
                    continue;
                }
                Err(e) => return Err(e),
            };
            let mut reader = match self.receipt(body, r)? {
                Admission::Stream(r) => self.read_body(r),
                Admission::Receipt(kind) => {
                    event(json!({"type":kind}));
                    return Ok(());
                }
            };
            let mut resumed = attempt > 0;
            loop {
                ensure!(
                    !cancelled.load(std::sync::atomic::Ordering::Relaxed),
                    "Detached"
                );
                let frame = match read_frame(&mut reader) {
                    Ok(Some(frame)) => frame,
                    Ok(None) => break,
                    Err(e) if e.is::<std::io::Error>() => break,
                    Err(e) => return Err(e),
                };
                self.check_team(id(&body["teamId"])?)?;
                offset += 1;
                let kind = frame["type"].as_str().unwrap_or_default();
                if kind == "error" {
                    bail!("The run failed. Refresh the conversation.")
                }
                let done = matches!(
                    kind,
                    "atlas-stream-done" | "atlas-turn-complete" | "atlas-turn-paused"
                );
                if resumed {
                    event(json!({"type":"resumed"}));
                    resumed = false;
                }
                event(frame);
                if done {
                    return Ok(());
                }
            }
            drop(reader);
            // A disconnect can follow admission. Reattach with the same ID, never resend.
            self.delay(Duration::from_millis(300))?;
        }
        bail!("Stream interrupted. Refresh to check the saved result.")
    }
}

pub fn message(text: &str) -> Value {
    json!({"role":"user","id":Uuid::new_v4().to_string(),"parts":[{"type":"text","text":text}]})
}

fn read_frame(input: &mut impl BufRead) -> Result<Option<Value>> {
    const MAX: u64 = 8 * 1024 * 1024;
    let mut data = Vec::new();
    let mut budget = MAX;
    loop {
        let mut line = String::new();
        let n = input.by_ref().take(budget + 1).read_line(&mut line)? as u64;
        ensure!(n <= budget, "Event too large");
        if n == 0 {
            return Ok(None);
        }
        budget -= n;
        let line = line.trim_end_matches(['\n', '\r']);
        if let Some(value) = line.strip_prefix("data:") {
            data.push(value.trim_start().to_string())
        }
        if line.is_empty() {
            if data.is_empty() {
                budget = MAX;
                continue;
            }
            let value = data.join("\n");
            if value == "[DONE]" {
                return Ok(Some(json!({"type":"atlas-stream-done"})));
            }
            return Ok(Some(serde_json::from_str(&value)?));
        }
    }
}

#[test]
fn frames_are_bounded_and_preserve_unicode() {
    let mut r = BufReader::with_capacity(
        1,
        ": ping\r\n\r\ndata: {\r\ndata: \"text\":\"雪\"}\r\n\r\ndata: [DONE]\n\n".as_bytes(),
    );
    assert_eq!(read_frame(&mut r).unwrap().unwrap()["text"], "雪");
    assert_eq!(
        read_frame(&mut r).unwrap().unwrap()["type"],
        "atlas-stream-done"
    );
    assert!(read_frame(&mut &vec![65; 8388609][..]).is_err());
    assert!(id(&json!("../invalid")).is_err());
}

#[cfg(test)]
#[path = "fixture_test.rs"]
mod fixture_test;

#[cfg(test)]
#[path = "account/probe.rs"]
mod account_probe;

#[test]
fn sockets_reject_retired_scopes_and_invalid_stream_paths_before_connecting() {
    let mut api = transcript::test_workspace();
    assert_eq!(
        api.workspace_socket("/streams/teams/west/project-browser/b")
            .unwrap_err()
            .to_string(),
        "Workspace changed"
    );
    api.select_scope("owner", "west");
    for path in [
        "/streams/teams/east/project-browser/b",
        "/streams/teams/west/%2e%2e/other",
        "//example.com/streams/teams/west/b",
        "/streams/teams/west/project-browser/b#token",
    ] {
        assert!(matches!(
            api.workspace_socket(path).unwrap_err().to_string().as_str(),
            "Workspace changed" | "Expected a team stream" | "Invalid stream route"
        ));
    }
    let previous = api.clone();
    api.select_scope("owner", "east");
    assert_eq!(
        previous
            .workspace_socket("/streams/teams/west/project-browser/b")
            .unwrap_err()
            .to_string(),
        "Workspace changed"
    );
}
