mod scope;
#[cfg(all(test, debug_assertions))]
mod tests;

use anyhow::{Context, Result, bail, ensure};
use desktop_core::{
    profile::{self, Profile},
    transport,
};
use futures_util::{StreamExt, TryStreamExt};
use reqwest::{Client, Method, Response, cookie::Jar, redirect::Policy};
use scope::Scope;
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Read},
    net::TcpStream,
    path::{Path, PathBuf},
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

pub struct Socket {
    inner: WebSocket<MaybeTlsStream<TcpStream>>,
    _shutdown: Arc<TcpStream>,
    stop: CancellationToken,
}

impl Socket {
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

#[derive(Debug)]
pub struct Rejected;
impl std::fmt::Display for Rejected {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Sign in to continue.")
    }
}
impl std::error::Error for Rejected {}

#[derive(Clone)]
pub struct Workspace {
    client: Client,
    base: String,
    jar: Arc<Jar>,
    account: String,
    runtime: Arc<Runtime>,
    scope: Arc<Scope>,
    visible: Arc<std::sync::atomic::AtomicBool>,
}

pub fn id(value: &Value) -> Result<&str> {
    identifier(value.as_str().context("Missing workspace identifier")?)
}

fn identifier(s: &str) -> Result<&str> {
    ensure!(
        !s.is_empty()
            && s.len() <= 200
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-')),
        "Invalid workspace identifier"
    );
    Ok(s)
}

// Bot sessions include private orchestration. Keep only their visible DM channels.
fn visible_conversation(value: &Value) -> bool {
    value["kind"] == "channel" || value["avatar"].is_null() || value["avatar"] == ""
}

impl Workspace {
    fn profile(root: &Path) -> Result<Profile> {
        ensure!(
            root.is_absolute()
                && root
                    .file_name()
                    .and_then(|v| v.to_str())
                    .is_some_and(|v| v.starts_with("ngertiin-parity-"))
                && root.canonicalize()? == root,
            "Expected the disposable desktop fixture"
        );
        profile::prepare_home(root)?;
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

    // Only the reference profile supplies the fixture origin. Rune owns a
    // separate workspace cookie and never starts a second device supervisor.
    pub fn anonymous(root: &Path) -> Result<Self> {
        Self::connect(&Self::profile(root)?, Duration::from_secs(30))
    }

    fn connect(profile: &Profile, timeout: Duration) -> Result<Self> {
        let jar = Arc::new(Jar::default());
        let client = transport::client(profile)?
            .tls_built_in_root_certs(false)
            .cookie_provider(jar.clone())
            .timeout(timeout)
            .build()?;
        Ok(Self {
            client,
            base: format!("{}/_workspace", profile.server_origin),
            jar,
            account: format!("{}/{}", profile.server_origin, profile.manager_id),
            runtime: Arc::new(
                tokio::runtime::Builder::new_multi_thread()
                    .worker_threads(2)
                    .enable_all()
                    .build()?,
            ),
            scope: Arc::default(),
            visible: Arc::new(std::sync::atomic::AtomicBool::new(true)),
        })
    }

    pub fn open(root: &Path) -> Result<Self> {
        let api = Self::anonymous(root)?;
        #[cfg(all(target_os = "macos", not(test)))]
        if let Ok(bytes) = security_framework::passwords::get_generic_password(
            "in.ngertiin.rune.fixture",
            &api.account,
        ) {
            api.jar
                .add_cookie_str(std::str::from_utf8(&bytes)?, &api.base.parse()?);
        }
        Ok(api)
    }

    pub fn visible(&self) -> bool {
        self.visible.load(std::sync::atomic::Ordering::Relaxed)
    }

    pub fn set_visible(&self, visible: bool) {
        self.visible
            .store(visible, std::sync::atomic::Ordering::Relaxed);
    }

    pub fn same_scope(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.scope, &other.scope)
    }

    pub fn same_profile(&self, root: &Path) -> Result<bool> {
        let profile = Self::profile(root)?;
        Ok(self.account == format!("{}/{}", profile.server_origin, profile.manager_id))
    }

    pub fn account_home(&self, root: &Path, owner: &str) -> PathBuf {
        root.join(format!("rune-{}", profile::scope_key(&self.account, owner)))
    }

    pub fn select(&self, owner: &str, team: &str) -> Result<Self> {
        identifier(owner)?;
        // A verified account without any team still needs its own scope.
        if !team.is_empty() {
            identifier(team)?;
        }
        ensure!(
            self.scope.owner.is_empty() || self.scope.owner == owner,
            "Account changed"
        );
        ensure!(self.scope.cancel(), "Workspace changed");
        Ok(Self {
            scope: Arc::new(Scope::new(owner, team)),
            ..self.clone()
        })
    }
    pub fn cancel(&self) {
        self.scope.cancel();
    }

    fn wait<T>(&self, operation: impl Future<Output = Result<T>>) -> Result<T> {
        self.runtime.block_on(async {
            tokio::select! {
                biased;
                _ = self.scope.stop.cancelled() => bail!("Workspace changed"),
                result = operation => {
                    self.scope.check()?;
                    result
                },
            }
        })
    }

    pub fn delay(&self, duration: Duration) -> Result<()> {
        self.wait(async {
            tokio::time::sleep(duration).await;
            Ok(())
        })
    }

    fn request(&self, path: &str, body: Option<&Value>) -> Result<Response> {
        let method = if body.is_some() {
            Method::POST
        } else {
            Method::GET
        };
        self.send(method, path, body)
    }

    fn send(&self, method: Method, path: &str, body: Option<&Value>) -> Result<Response> {
        let url = transport::workspace_url(self.base.strip_suffix("/_workspace").unwrap(), path)?;
        if let Some(rest) = url.path().strip_prefix("/_workspace/teams/") {
            self.check_team(rest.split('/').next().unwrap_or_default())?;
        }
        for (_, team) in url.query_pairs().filter(|(name, _)| name == "teamId") {
            self.check_team(&team)?;
        }
        if let Some(team) = body.and_then(|body| body.get("teamId")) {
            self.check_team(id(team)?)?;
        }
        let read = method == Method::GET;
        let events = path == "/agent/chat" || path.ends_with("/agent-changes");
        let mut request = self
            .client
            .request(method, url)
            .header("x-ngertiin-client", "workspace");
        if let Some(body) = body {
            request = request.json(body);
        }
        if events {
            request = request.header("Accept", "text/event-stream");
        }
        if !read {
            self.scope.invalidate();
        }
        let result = self.wait(async {
            let response = if read {
                // One retry for a transport failure before any response. Never
                // retry timeouts, status responses or any mutation.
                match request
                    .try_clone()
                    .context("Invalid read request")?
                    .send()
                    .await
                {
                    Err(e) if e.is_request() && !e.is_timeout() && e.status().is_none() => {
                        self.scope.check()?;
                        request.send().await
                    }
                    result => result,
                }
            } else {
                request.send().await
            }
            .context("Workspace unavailable")?;
            if !response.status().is_success() {
                let status = response.status();
                let info: Value = response.json().await.unwrap_or_default();
                let code = info["error"]["code"].as_str().unwrap_or("request failed");
                if status == 401 || code == "unauthorized" {
                    return Err(Rejected.into());
                }
                bail!("Workspace {status} ({code})")
            }
            Ok(response)
        });
        if !read {
            self.scope.invalidate();
        }
        result
    }

    fn json(&self, r: Response) -> Result<Value> {
        self.wait(async {
            if r.status() == 204 || r.content_length() == Some(0) {
                return Ok(Value::Null);
            }
            Ok(r.json().await?)
        })
    }

    pub fn get(&self, path: &str) -> Result<Value> {
        self.json(self.request(path, None)?)
    }
    pub fn post(&self, path: &str, body: Value) -> Result<Value> {
        self.json(self.request(path, Some(&body))?)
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

    pub fn login(&self, email: &str, code: &str) -> Result<Value> {
        ensure!(
            self.scope.owner.is_empty(),
            "Sign out before switching accounts"
        );
        let r = self.request(
            "/auth/email/verify-code",
            Some(&json!({"email":email,"code":code})),
        )?;
        #[cfg(all(target_os = "macos", not(test)))]
        {
            let cookie = r
                .cookies()
                .find(|c| c.name() == "ngertiin_session")
                .context("No workspace session")?;
            let record = format!(
                "ngertiin_session={}; Path=/_workspace; Secure; HttpOnly; SameSite=Strict",
                cookie.value()
            );
            security_framework::passwords::set_generic_password(
                "in.ngertiin.rune.fixture",
                &self.account,
                record.as_bytes(),
            )?;
        }
        self.json(r)
    }

    pub fn forget(&self) -> Result<()> {
        self.cancel();
        #[cfg(all(target_os = "macos", not(test)))]
        if let Err(e) = security_framework::passwords::delete_generic_password(
            "in.ngertiin.rune.fixture",
            &self.account,
        ) {
            ensure!(e.code() == -25300, "Could not clear test session")
        }
        Ok(())
    }

    pub fn sign_out(&self) -> Result<()> {
        // Retire the local scope even if the server cannot confirm revocation.
        // A failed keyring operation must still allow server revocation.
        let local = self.forget();
        let status = self
            .runtime
            .block_on(async {
                self.client
                    .delete(format!("{}/auth/sessions/current", self.base))
                    .header("x-ngertiin-client", "workspace")
                    .send()
                    .await
            })
            .context("Server sign-out unconfirmed")?
            .status();
        ensure!(
            status.is_success() || status == 401,
            "Server sign-out unconfirmed"
        );
        local
    }

    fn list_path(team: &str, kind: &str) -> String {
        format!(
            "/agent/conversations?teamId={team}&scope=mine&archived=exclude&sort=activity&limit=100{kind}"
        )
    }

    pub fn needs_refresh(&self, sid: Option<&str>) -> bool {
        let team = &self.scope.team;
        !["&kind=channel", ""]
            .iter()
            .all(|kind| self.scope.fresh(&Self::list_path(team, kind)))
            || sid.is_some_and(|sid| {
                !self
                    .scope
                    .fresh(&format!("/agent/conversations/{sid}?teamId={team}"))
            })
    }

    pub fn invalidate(&self) {
        self.scope.invalidate();
    }

    fn check_team(&self, team: &str) -> Result<()> {
        self.scope.check()?;
        ensure!(!team.is_empty() && self.scope.team == team, "Team changed");
        Ok(())
    }

    pub fn chats(&self, team: &str) -> Result<Vec<Value>> {
        self.check_team(team)?;
        let mut rows = vec![];
        for kind in ["&kind=channel", ""] {
            let path = Self::list_path(team, kind);
            let page = self.scope.snapshot(&path, || {
                let mut response = self.get(&path)?;
                let items = response["conversations"]
                    .as_array_mut()
                    .context("No conversations list")?;
                for item in items.iter() {
                    id(&item["sessionId"])?;
                    ensure!(
                        item.get("teamId").is_none_or(|id| id == team),
                        "Unexpected conversation team"
                    );
                }
                items.retain(visible_conversation);
                Ok(Value::Array(std::mem::take(items)))
            })?;
            let Value::Array(items) = page else {
                bail!("No conversations list")
            };
            for entry in items {
                if !rows
                    .iter()
                    .any(|r: &Value| r["sessionId"] == entry["sessionId"])
                {
                    rows.push(entry)
                }
            }
        }
        Ok(rows)
    }

    pub fn thread(&self, team: &str, sid: &str) -> Result<Value> {
        self.check_team(team)?;
        identifier(sid)?;
        let v = self.get(&format!("/agent/conversations/{sid}?teamId={team}"))?;
        ensure!(
            v["sessionId"] == sid && v["teamId"] == team && visible_conversation(&v),
            "Conversation unavailable"
        );
        Ok(v)
    }

    pub fn delivery(&self, team: &str, sid: &str, message: &str) -> Result<(Value, bool)> {
        self.check_team(team)?;
        // A restored draft can outlive the snapshot fetched on startup.
        self.invalidate();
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

    pub fn open_thread(&self, team: &str, sid: &str) -> Result<Value> {
        self.check_team(team)?;
        self.scope
            .snapshot(&format!("/agent/conversations/{sid}?teamId={team}"), || {
                self.thread(team, sid)
            })
    }

    pub fn previews(&self, team: &str, sid: &str, bot: String) -> Result<Previews> {
        self.check_team(team)?;
        let stop = self.scope.stop.child_token();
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
        self.check_team(team)?;
        let path = format!("/teams/{team}/file-transfers");
        let mime = match Path::new(name).extension().and_then(|ext| ext.to_str()) {
            Some("zip") => Some("application/zip"),
            Some("txt") => Some("text/plain"),
            _ => None,
        };
        let group = self.post(
            &path,
            json!({
                "direction":"upload",
                "files":[{"fileName":name,"size":size,"contentType":mime}]
            }),
        )?;
        let group_id = id(&group["groupId"])?;
        let url = reqwest::Url::parse(
            group["files"][0]["uploadUrl"]
                .as_str()
                .context("Missing upload URL")?,
        )?;
        ensure!(
            url.scheme() == "http"
                && url.host_str() == Some("127.0.0.1")
                && url.port().is_some()
                && url.username().is_empty()
                && url.password().is_none()
                && url.path().starts_with("/files-"),
            "Expected the disposable object store"
        );
        // Never forward workspace credentials or signed URLs to another origin.
        let storage = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .retry(reqwest::retry::never())
            .timeout(Duration::from_secs(20))
            .build()?;
        self.wait(async {
            storage
                .put(url)
                .header("content-length", size)
                .body(data)
                .send()
                .await
                .and_then(Response::error_for_status)
                .map_err(|_| anyhow::anyhow!("Upload failed. Retry the attachment."))?;
            Ok(())
        })?;
        let group_path = format!("{path}/{group_id}");
        let result = match self.post(&format!("{group_path}/finalize"), json!({})) {
            Ok(result) => result,
            Err(e) if e.is::<Rejected>() => return Err(e),
            // Finalization might have succeeded before the connection closed.
            // Inspect that transfer. Never repeat the PUT or finalize request.
            Err(_) => self
                .get(&group_path)
                .context("Could not confirm attachment status")?,
        };
        ensure!(
            result["status"] == "ready"
                && result["groupId"] == group_id
                && result["files"][0]["fileName"] == name,
            "File not ready"
        );
        let file = &result["files"][0];
        Ok(
            json!({"type":"transfer-upload","groupId":group_id,"status":"ready","files":[{"fileName":name,"status":file["status"],"size":file["size"]}]}),
        )
    }

    pub fn terminal(
        &self,
        root: &Path,
        team: &str,
        sid: &str,
        binding: &Value,
        terminal: &str,
        attach: bool,
    ) -> Result<Socket> {
        self.check_team(team)?;
        identifier(sid)?;
        let mut url = reqwest::Url::parse(&format!(
            "{}/streams/teams/{team}/project-terminal/{sid}",
            self.base
        ))?;
        url.query_pairs_mut()
            .append_pair("expectedWorkspace", &binding.to_string())
            .append_pair("terminalId", terminal)
            .append_pair("cols", "80")
            .append_pair("rows", "24")
            .append_pair("shell", "sh")
            .append_pair("after", "0")
            .append_pair("attach", if attach { "1" } else { "0" });
        self.socket(root, url)
    }

    fn socket(&self, root: &Path, url: reqwest::Url) -> Result<Socket> {
        use reqwest::cookie::CookieStore;
        use rustls::{
            ClientConfig, RootCertStore,
            pki_types::{CertificateDer, pem::PemObject},
        };

        use tungstenite::{Connector, client::IntoClientRequest, client_tls_with_config};

        self.scope.check()?;
        let mut roots = RootCertStore::empty();
        roots.add(CertificateDer::from_pem_file(root.join("ca.pem"))?)?;
        // Keep the same explicit provider as the pinned reqwest client.
        #[allow(deprecated)]
        let provider = rustls::crypto::ring::default_provider();
        let tls = Arc::new(
            ClientConfig::builder_with_provider(provider.into())
                .with_safe_default_protocol_versions()?
                .with_root_certificates(roots)
                .with_no_client_auth(),
        );

        ensure!(
            url.as_str()
                .starts_with(&format!("{}/streams/teams/{}/", self.base, self.scope.team)),
            "Unexpected fixture stream URL"
        );
        let mut request = url
            .as_str()
            .replacen("https:", "wss:", 1)
            .into_client_request()?;
        request
            .headers_mut()
            .insert("cookie", self.jar.cookies(&url).context("No test login")?);
        request
            .headers_mut()
            .insert("origin", url.origin().ascii_serialization().parse()?);
        let port = url.port().context("Missing fixture stream port")?;
        let tcp =
            TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(5))?;
        tcp.set_read_timeout(Some(Duration::from_secs(10)))?;
        tcp.set_write_timeout(Some(Duration::from_secs(10)))?;
        let shutdown = self.scope.register(&tcp)?;
        let (inner, _) = client_tls_with_config(request, tcp, None, Some(Connector::Rustls(tls)))
            .map_err(|_| anyhow::anyhow!("Stream handshake failed"))?;
        self.scope.check()?;
        Ok(Socket {
            inner,
            _shutdown: shutdown,
            stop: self.scope.stop.clone(),
        })
    }
    pub fn stream(&self, body: &Value, event: impl FnMut(Value)) -> Result<()> {
        self.stream_with_reconnect(body, &Default::default(), || {}, event)
    }

    pub fn stream_with_reconnect(
        &self,
        body: &Value,
        reconnect: &std::sync::atomic::AtomicBool,
        opened: impl FnOnce(),
        mut event: impl FnMut(Value),
    ) -> Result<()> {
        self.check_team(id(&body["teamId"])?)?;
        id(&body["id"])?;
        let stream = id(&body["streamId"])?;
        let mut opened = Some(opened);
        let mut offset = body["resumeFrom"].as_u64().unwrap_or(0);
        for attempt in 0..3 {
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
                    Some("preparing") => bail!(
                        "The task is still being prepared. Check delivery before sending again."
                    ),
                    _ => bail!("Unconfirmed submission. Check delivery before sending again."),
                };
                self.scope.check()?;
                event(json!({"type":kind}));
                return Ok(());
            }
            ensure!(
                r.headers()
                    .get("content-type")
                    .is_some_and(|value| value.as_bytes().starts_with(b"text/event-stream"))
                    && r.headers()
                        .get("x-atlas-stream-id")
                        .is_none_or(|value| value == stream),
                "Unexpected run stream"
            );
            if let Some(opened) = opened.take() {
                self.scope.check()?;
                opened();
            }
            let mut reader = self.reader(r, self.scope.stop.clone());
            let mut resumed = attempt > 0;
            loop {
                let frame = match read_frame(&mut reader) {
                    Ok(Some(frame)) => frame,
                    Ok(None) => break,
                    Err(e) if e.is::<std::io::Error>() => break,
                    Err(e) => return Err(e),
                };
                self.scope.check()?;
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
                    event(json!({"type":"fixture-resumed"}));
                    self.scope.check()?;
                    resumed = false;
                }
                event(frame);
                if done {
                    return Ok(());
                }
                if reconnect.swap(false, std::sync::atomic::Ordering::Relaxed) {
                    break;
                }
            }
            drop(reader);
            // A disconnect can follow admission. Reattach with the same ID, never resend.
            if attempt < 2 {
                self.delay(Duration::from_millis(300))?;
            }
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
#[path = "box_test.rs"]
mod box_test;
