use anyhow::{Context, Result, bail, ensure};
use reqwest::{
    Certificate,
    blocking::{Client, Response},
    cookie::Jar,
    redirect::Policy,
};
use serde_json::{Value, json};
use std::net::TcpStream;
use std::{
    io::{BufRead, BufReader, Read},
    path::Path,
    sync::Arc,
    time::Duration,
};
use tungstenite::{WebSocket, stream::MaybeTlsStream};
use uuid::Uuid;
pub type Socket = WebSocket<MaybeTlsStream<TcpStream>>;

#[derive(Clone)]
pub struct Workspace {
    client: Client,
    base: String,
    jar: Arc<Jar>,
    #[cfg(all(target_os = "macos", not(test)))]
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
    // Only a separate installed-fixture profile can opt into networking in this prototype.
    pub fn open(root: &Path) -> Result<Self> {
        ensure!(
            root.is_absolute()
                && root
                    .file_name()
                    .and_then(|v| v.to_str())
                    .is_some_and(|v| v.starts_with("ngertiin-parity-")),
            "Expected the disposable desktop fixture"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let info = root.symlink_metadata()?;
            ensure!(
                info.is_dir() && info.permissions().mode() & 0o077 == 0,
                "Expected a private fixture directory"
            );
        }
        let profile: Value = serde_json::from_reader(std::fs::File::open(
            root.join("Private account with spaces/profile.json"),
        )?)?;
        let origin = profile["serverOrigin"]
            .as_str()
            .context("Missing test origin")?;
        let port: u16 = origin
            .strip_prefix("https://127.0.0.1:")
            .context("Expected loopback HTTPS")?
            .parse()?;
        ensure!(
            port != 0 && origin == format!("https://127.0.0.1:{port}"),
            "Invalid test origin"
        );
        let ca = Certificate::from_pem(&std::fs::read(root.join("ca.pem"))?)?;
        let jar = Arc::new(Jar::default());
        let client = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .tls_built_in_root_certs(false)
            .add_root_certificate(ca)
            .cookie_provider(jar.clone())
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(30))
            .build()?;
        let api = Self {
            client,
            base: format!("{origin}/_workspace"),
            jar,
            #[cfg(all(target_os = "macos", not(test)))]
            account: format!("{origin}/{}", id(&profile["managerId"])?),
        };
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

    fn request(&self, path: &str, body: Option<&Value>) -> Result<Response> {
        let url = format!("{}{path}", self.base);
        let request = match body {
            Some(data) => self.client.post(url).json(data),
            None => self.client.get(url),
        };
        let request = if path == "/agent/chat" || path.ends_with("/agent-changes") {
            request.header("Accept", "text/event-stream")
        } else {
            request
        };
        let response = request
            .header("x-ngertiin-client", "workspace")
            .send()
            .context("Workspace unavailable")?;
        if !response.status().is_success() {
            let status = response.status();
            let info: Value = response.json().unwrap_or_default();
            bail!(
                "Workspace {status} ({})",
                info["error"]["code"].as_str().unwrap_or("request failed")
            )
        }
        Ok(response)
    }

    pub fn get(&self, path: &str) -> Result<Value> {
        Ok(self.request(path, None)?.json()?)
    }
    pub fn post(&self, path: &str, body: Value) -> Result<Value> {
        let r = self.request(path, Some(&body))?;
        if r.status() == 204 || r.content_length() == Some(0) {
            return Ok(Value::Null);
        }
        Ok(r.json()?)
    }

    pub fn login(&self, email: &str, code: &str) -> Result<Value> {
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
        Ok(r.json()?)
    }

    pub fn sign_out(&self) -> Result<()> {
        let r = self
            .client
            .delete(format!("{}/auth/sessions/current", self.base))
            .header("x-ngertiin-client", "workspace")
            .send()?;
        ensure!(
            r.status().is_success() || r.status() == 401,
            "Sign out failed"
        );
        #[cfg(all(target_os = "macos", not(test)))]
        if let Err(e) = security_framework::passwords::delete_generic_password(
            "in.ngertiin.rune.fixture",
            &self.account,
        ) {
            ensure!(e.code() == -25300, "Could not clear test session")
        }
        Ok(())
    }

    pub fn chats(&self, team: &str) -> Result<Vec<Value>> {
        let mut rows = vec![];
        for kind in ["&kind=channel", ""] {
            let page=self.get(&format!("/agent/conversations?teamId={team}&scope=mine&archived=exclude&sort=activity&limit=100{kind}"))?;
            let items = page["conversations"]
                .as_array()
                .context("No conversations list")?;
            for entry in items {
                id(&entry["sessionId"])?;
                // Bot sessions include private orchestration. Display the DM channel only.
                if (entry["kind"] == "channel"
                    || entry["avatar"].as_str().is_none_or(str::is_empty))
                    && !rows
                        .iter()
                        .any(|r: &Value| r["sessionId"] == entry["sessionId"])
                {
                    rows.push(entry.clone())
                }
            }
        }
        Ok(rows)
    }

    pub fn thread(&self, team: &str, sid: &str) -> Result<Value> {
        let v = self.get(&format!("/agent/conversations/{sid}?teamId={team}"))?;
        ensure!(
            v["sessionId"] == sid
                && v["teamId"] == team
                && (v["kind"] == "channel" || v["avatar"].as_str().is_none_or(str::is_empty)),
            "Conversation unavailable"
        );
        Ok(v)
    }

    pub fn previews(
        &self,
        team: &str,
        sid: &str,
        bot: String,
    ) -> Result<std::sync::mpsc::Receiver<String>> {
        let mut reader =
            BufReader::new(self.request(&format!("/teams/{team}/agent-changes"), None)?);
        let (tx, rx) = std::sync::mpsc::sync_channel(16);
        let sid = sid.to_owned();
        std::thread::spawn(move || {
            while let Ok(Some(event)) = read_frame(&mut reader) {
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
        Ok(rx)
    }

    pub fn upload(&self, team: &str, name: &str, data: Vec<u8>) -> Result<Value> {
        self.upload_body(team, name, data.len(), data.into())
    }

    fn upload_body(
        &self,
        team: &str,
        name: &str,
        size: usize,
        data: reqwest::blocking::Body,
    ) -> Result<Value> {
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
            .timeout(Duration::from_secs(20))
            .build()?;
        storage
            .put(url)
            .body(data)
            .send()
            .and_then(Response::error_for_status)
            .map_err(|_| anyhow::anyhow!("Upload failed. Retry the attachment."))?;
        let result = self.post(&format!("{path}/{group_id}/finalize"), json!({}))?;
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
                .starts_with(&format!("{}/streams/teams/", self.base)),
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
        let tcp = TcpStream::connect(("127.0.0.1", url.port().unwrap()))?;
        tcp.set_read_timeout(Some(Duration::from_secs(10)))?;
        Ok(
            client_tls_with_config(request, tcp, None, Some(Connector::Rustls(tls)))
                .map_err(|_| anyhow::anyhow!("Stream handshake failed"))?
                .0,
        )
    }
    pub fn stream(&self, body: &Value, event: impl FnMut(Value)) -> Result<()> {
        self.stream_with_reconnect(body, &Default::default(), event)
    }

    pub fn stream_with_reconnect(
        &self,
        body: &Value,
        reconnect: &std::sync::atomic::AtomicBool,
        mut event: impl FnMut(Value),
    ) -> Result<()> {
        let mut offset = body["resumeFrom"].as_u64().unwrap_or(0);
        for attempt in 0..3 {
            let resume = json!({"teamId":body["teamId"],"streamId":body["streamId"],"id":body["id"],"messages":[],"resume":true,"resumeFrom":offset});
            let r = match self.request(
                "/agent/chat",
                Some(if attempt == 0 { body } else { &resume }),
            ) {
                Ok(r) => r,
                Err(e) if e.is::<reqwest::Error>() && attempt < 2 => {
                    std::thread::sleep(Duration::from_millis(300));
                    continue;
                }
                Err(e) => return Err(e),
            };
            if r.status() == 202 {
                event(json!({"type":"queued"}));
                return Ok(());
            }
            let mut reader = BufReader::new(r);
            let mut resumed = attempt > 0;
            loop {
                let frame = match read_frame(&mut reader) {
                    Ok(Some(frame)) => frame,
                    Ok(None) => break,
                    Err(e) if e.is::<std::io::Error>() => break,
                    Err(e) => return Err(e),
                };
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
            std::thread::sleep(Duration::from_millis(300));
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
