//! Debug-only loopback HTTP peers exercise the real client without a workspace,
//! accounts or a keyring. Each request uses its own connection.
use super::*;
use std::{
    io::{ErrorKind, Write},
    net::TcpListener,
    sync::mpsc,
    thread,
    time::Instant,
};
use tungstenite::protocol::Role;

const WAIT: Duration = Duration::from_secs(4);
const CHAT: &str = "/agent/chat";

struct Peer(TcpListener);

impl Peer {
    fn bind() -> Result<Self> {
        let tcp = TcpListener::bind(("127.0.0.1", 0))?;
        tcp.set_nonblocking(true)?;
        Ok(Self(tcp))
    }

    fn profile(&self) -> Result<Profile> {
        Ok(Profile {
            server_origin: format!("http://{}", self.0.local_addr()?),
            manager_id: Uuid::new_v4().to_string(),
            version: 2,
            server_certificate: None,
            initial_path: None,
            project_root: std::path::PathBuf::new(),
            ui_port: 4321,
        })
    }

    fn client(&self, timeout: Duration) -> Result<Workspace> {
        let profile = self.profile()?;
        let mut api = transcript::test_workspace();
        api.fixture = true;
        api.base = format!("{}/_workspace", profile.server_origin);
        api.client = transport::client(&profile)?.timeout(timeout).build()?;
        api.select_scope("owner", "team");
        Ok(api)
    }

    fn request(&self, method: &str, path: &str) -> Result<(TcpStream, Vec<u8>)> {
        let deadline = Instant::now() + WAIT;
        let socket = loop {
            match self.0.accept() {
                Ok((socket, _)) => break socket,
                Err(e) if e.kind() == ErrorKind::WouldBlock && Instant::now() < deadline => {
                    thread::sleep(Duration::from_millis(2));
                }
                Err(e) => return Err(e).context("Missing test request"),
            }
        };
        socket.set_nonblocking(false)?;
        socket.set_read_timeout(Some(WAIT))?;
        let mut reader = BufReader::new(socket);
        let mut first = String::new();
        reader.read_line(&mut first)?;
        let prefix = if path.starts_with("/files-") {
            ""
        } else {
            "/_workspace"
        };
        assert_eq!(first, format!("{method} {prefix}{path} HTTP/1.1\r\n"));
        let mut len = 0;
        loop {
            let mut line = String::new();
            ensure!(reader.read_line(&mut line)? > 0, "Incomplete headers");
            if line == "\r\n" {
                break;
            }
            if let Some(size) = line.to_ascii_lowercase().strip_prefix("content-length: ") {
                len = size.trim().parse()?;
            }
        }
        let mut body = vec![0; len];
        reader.read_exact(&mut body)?;
        Ok((reader.into_inner(), body))
    }

    fn idle(&self) {
        assert_eq!(self.0.accept().unwrap_err().kind(), ErrorKind::WouldBlock);
    }
}

fn reply(mut socket: TcpStream, status: u16, body: &str) -> Result<()> {
    write!(
        socket,
        "HTTP/1.1 {status} Test\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )?;
    Ok(())
}

fn events(socket: &mut TcpStream, data: &str) -> Result<()> {
    write!(
        socket,
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{data}"
    )?;
    Ok(())
}

fn closed(mut socket: TcpStream) -> Result<()> {
    let mut byte = [0];
    match socket.read(&mut byte) {
        Ok(0) => Ok(()),
        Err(e)
            if matches!(
                e.kind(),
                ErrorKind::ConnectionReset | ErrorKind::ConnectionAborted
            ) =>
        {
            Ok(())
        }
        _ => bail!("Stale connection stayed open or received input"),
    }
}

fn turn() -> Value {
    json!({"id":"chat","streamId":"run","teamId":"team","messages":[message("one")]})
}

#[test]
fn a_get_retries_once_only_before_response_and_never_on_timeout() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    for success in [true, false] {
        let api = api.clone();
        let job = thread::spawn(move || api.get("/teams"));
        drop(peer.request("GET", "/teams")?);
        let (socket, _) = peer.request("GET", "/teams")?;
        if success {
            reply(socket, 200, r#"{"ok":true}"#)?;
        } else {
            drop(socket);
        }
        let result = job.join().unwrap();
        if success {
            assert_eq!(result?["ok"], true);
        } else {
            assert!(result.is_err());
        }
        peer.idle();
    }
    for (status, body) in [(401, "{}"), (503, "{}"), (200, "bad JSON")] {
        let api = api.clone();
        let job = thread::spawn(move || api.get("/teams"));
        reply(peer.request("GET", "/teams")?.0, status, body)?;
        let error = job.join().unwrap().unwrap_err();
        assert_eq!(session_expired(&error), status == 401);
        peer.idle();
    }
    let quick = peer.client(Duration::from_millis(300))?;
    let job = thread::spawn(move || quick.get("/teams"));
    let (unanswered, _) = peer.request("GET", "/teams")?;
    let error = job.join().unwrap().unwrap_err();
    assert!(error.downcast_ref::<reqwest::Error>().unwrap().is_timeout());
    closed(unanswered)?;
    peer.idle();
    Ok(())
}

#[test]
fn losing_a_mutation_response_never_resends_the_write() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    for method in [Method::POST, Method::PUT, Method::DELETE] {
        api.snapshot("team", "sidebar", cache::Kind::Workspace, false, || {
            Ok(json!("before"))
        })?;
        let client = api.clone();
        let verb = method.clone();
        let job = thread::spawn(move || client.send(verb, "/action", Some(&json!({"value":3}))));
        let (socket, data) = peer.request(method.as_str(), "/action")?;
        assert_eq!(serde_json::from_slice::<Value>(&data)?, json!({"value":3}));
        drop(socket);
        assert!(job.join().unwrap().is_err());
        assert!(!api.visible_reads_fresh(None, None));
        peer.idle();
    }
    Ok(())
}

#[test]
fn only_a_matching_queue_receipt_confirms_a_queued_turn() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    for (receipt, expected) in [
        (json!({"status":"queued","streamId":"run"}), Some("queued")),
        (
            json!({"status":"accepted","streamId":"run","sessionId":"chat"}),
            Some("accepted"),
        ),
        (
            json!({"status":"started","sessionId":"chat"}),
            Some("accepted"),
        ),
        (json!({"status":"preparing"}), None),
        (json!({"status":"queued","streamId":"other"}), None),
        (json!({}), None),
    ] {
        let client = api.clone();
        let job = thread::spawn(move || {
            let mut status = None;
            let result = client.stream_with_reconnect(&turn(), &Default::default(), |event| {
                status = Some(event["type"].clone())
            });
            (result, status)
        });
        reply(peer.request("POST", CHAT)?.0, 202, &receipt.to_string())?;
        let (result, status) = job.join().unwrap();
        assert_eq!(result.is_ok(), expected.is_some());
        assert_eq!(status, expected.map(Value::from));
        peer.idle();
    }
    Ok(())
}

#[test]
fn reconnect_reads_the_same_run_from_its_cursor_without_replaying_admission() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    let body = turn();
    let first = body.clone();
    let job = thread::spawn(move || {
        let mut frames = vec![];
        api.stream_with_reconnect(&first, &Default::default(), |event| {
            frames.push(event["type"].clone())
        })?;
        Ok::<_, anyhow::Error>(frames)
    });
    let (socket, bytes) = peer.request("POST", CHAT)?;
    assert_eq!(serde_json::from_slice::<Value>(&bytes)?, body);
    drop(socket); // The original admission could already have succeeded.
    for cursor in 0..2 {
        let (mut socket, bytes) = peer.request("POST", CHAT)?;
        assert_eq!(
            serde_json::from_slice::<Value>(&bytes)?,
            json!({
                "id":"chat","streamId":"run","teamId":"team","messages":[],"resume":true,"resumeFrom":cursor
            })
        );
        events(
            &mut socket,
            if cursor == 0 {
                "data: {\"type\":\"text-delta\",\"delta\":\"雪\"}\n\n"
            } else {
                "data: [DONE]\n\n"
            },
        )?;
    }
    assert_eq!(
        job.join().unwrap()?,
        [
            "reconnecting",
            "resumed",
            "text-delta",
            "reconnecting",
            "resumed",
            "atlas-stream-done"
        ]
    );
    peer.idle();
    Ok(())
}

#[test]
fn switching_team_retires_cached_reads_active_streams_and_pending_requests() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(Duration::from_secs(20))?;
    let path = "/agent/conversations/chat?teamId=team&tail=60&window=1";
    api.snapshot("team", "sidebar", cache::Kind::Workspace, false, || {
        Ok(json!("old"))
    })?;
    let pending = api.clone();
    let get = thread::spawn(move || pending.get("/teams"));
    let (unanswered, _) = peer.request("GET", "/teams")?;
    let stream = api.clone();
    let (tx, rx) = mpsc::channel();
    let chat = thread::spawn(move || stream.stream(&turn(), |frame| tx.send(frame).unwrap()));
    let (mut socket, _) = peer.request("POST", CHAT)?;
    events(&mut socket, "data: {\"type\":\"text-delta\"}\n\n")?;
    assert_eq!(rx.recv_timeout(WAIT)?["type"], "text-delta");

    let mut next = api.clone();
    next.select_scope("owner", "other");
    assert!(!api.same_scope(&next));
    assert!(!api.visible_reads_fresh(None, None) && !next.visible_reads_fresh(None, None));
    closed(unanswered)?;
    closed(socket)?;
    assert!(get.join().unwrap().is_err());
    assert!(chat.join().unwrap().is_err());
    assert!(rx.try_recv().is_err());
    let mut retired = api.clone();
    retired.select_scope("owner", "team");
    assert!(retired.get("/teams").is_err());
    assert!(next.thread("team", "chat").is_err());
    assert!(next.get("/teams/team/agent-runtimes").is_err());
    assert!(next.post(path, json!({})).is_err());
    assert!(next.stream(&turn(), |_| unreachable!()).is_err());
    peer.idle();
    Ok(())
}

#[test]
fn retiring_an_account_closes_the_terminal_and_drops_buffered_previews() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    let client = TcpStream::connect(peer.0.local_addr()?)?;
    let server = peer.0.accept()?.0;
    server.set_nonblocking(false)?;
    server.set_read_timeout(Some(WAIT))?;
    let mut socket = Socket {
        _shutdown: api.scope.as_ref().unwrap().register(&client)?,
        inner: WebSocket::from_raw_socket(MaybeTlsStream::Plain(client), Role::Client, None),
        stop: api.stop_token().clone(),
    };
    let previews = Previews {
        latest: Arc::new(std::sync::Mutex::new(Some(Preview::Text(
            "previous team".into(),
        )))),
        stop: api.stop_token().child_token(),
    };
    api.scope.as_ref().unwrap().retire();
    assert!(previews.take().is_none());
    assert!(socket.send("stale input".into()).is_err());
    assert!(socket.read().is_err());
    closed(server)?;
    Ok(())
}

#[test]
fn dropping_previews_or_signing_out_interrupts_an_idle_preview_reader() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(Duration::from_secs(20))?;
    for logout in [false, true] {
        let client = api.clone();
        let job = thread::spawn(move || client.previews("team", "chat", "bot".into()));
        let (mut socket, _) = peer.request("GET", "/teams/team/agent-changes")?;
        events(
            &mut socket,
            "data: {\"sessionId\":\"chat\",\"replyPreview\":{\"id\":\"one\",\"botId\":\"bot\",\"text\":\"first\"}}\n\n",
        )?;
        let previews = job.join().unwrap()?;
        let deadline = Instant::now() + WAIT;
        loop {
            if let Some(frame) = previews.take() {
                assert!(matches!(frame, Preview::Text(value) if value == "first"));
                break;
            }
            ensure!(Instant::now() < deadline, "First preview timed out");
            thread::sleep(Duration::from_millis(10));
        }
        if logout {
            api.snapshot("team", "sidebar", cache::Kind::Workspace, false, || {
                Ok(json!("secret"))
            })?;
            let old = api.clone();
            let sign_out = thread::spawn(move || old.sign_out());
            let (request, _) = peer.request("DELETE", "/auth/sessions/current")?;
            closed(socket)?;
            assert!(!api.visible_reads_fresh(None, None));
            reply(request, 503, "{}")?;
            assert!(sign_out.join().unwrap().is_err());
            assert!(api.get("/teams").is_err());
        } else {
            drop(previews);
            closed(socket)?;
            assert!(!api.stop_token().is_cancelled());
        }
        peer.idle();
    }
    Ok(())
}

#[test]
fn the_foreground_uses_only_current_account_and_server_snapshots() -> Result<()> {
    let peer = Peer::bind()?;
    let mut api = peer.client(WAIT)?;
    let client = api.clone();
    let job = thread::spawn(move || {
        let rows = client.cached_chats("team")?;
        client.cached_thread("team", "chat")?;
        Ok::<_, anyhow::Error>(rows)
    });
    let (tcp, _) = peer.request("GET", "/agent/conversations?teamId=team&sidebar=true")?;
    reply(
        tcp,
        200,
        r#"{"pages":[{"conversations":[{"sessionId":"chat","teamId":"team","kind":"channel"},{"sessionId":"bot","avatar":"private"}]},{"conversations":[]},{"conversations":[]},{"conversations":[]}]}"#,
    )?;
    let path = "/agent/conversations/chat?teamId=team&tail=60&window=1";
    reply(
        peer.request("GET", path)?.0,
        200,
        r#"{"sessionId":"chat","teamId":"team","kind":"channel","title":"cached"}"#,
    )?;
    let rows = job.join().unwrap()?;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["sessionId"], "chat");
    assert!(api.visible_reads_fresh(Some("chat"), None));
    assert!(!api.visible_reads_fresh(Some("other"), None));
    assert_eq!(api.cached_chats("team")?, rows);
    assert_eq!(api.cached_thread("team", "chat")?["title"], "cached");
    peer.idle();

    api.clear_scope();
    api.select_scope("second", "team");
    assert!(!api.visible_reads_fresh(Some("chat"), None));
    let other = Peer::bind()?.client(WAIT)?;
    assert!(!other.visible_reads_fresh(Some("chat"), None));
    Ok(())
}

#[test]
fn checking_delivery_uses_fresh_history_and_queue_without_admitting_a_message() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    let path = "/agent/conversations/chat?teamId=team&tail=60&window=1";
    let queue = "/agent/conversations/chat/queue?teamId=team";
    api.snapshot("team", "thread/chat", cache::Kind::Thread, false, || {
        Ok(json!({"messages":[{"id":"message"}]}))
    })?;
    for uncertain in [true, false] {
        let api = api.clone();
        let job = thread::spawn(move || api.delivery("team", "chat", "message"));
        reply(
            peer.request("GET", path)?.0,
            200,
            r#"{"sessionId":"chat","teamId":"team","messages":[]}"#,
        )?;
        let (socket, _) = peer.request("GET", queue)?;
        if uncertain {
            reply(
                socket,
                200,
                r#"{"control":{"reason":"delivery_unknown"},"messages":[]}"#,
            )?;
            assert!(job.join().unwrap().is_err());
        } else {
            reply(socket, 200, r#"{"messages":[]}"#)?;
            // The server dequeued the item between the two observations.
            reply(
                peer.request("GET", path)?.0,
                200,
                r#"{"sessionId":"chat","teamId":"team","messages":[{"id":"message"}]}"#,
            )?;
            assert!(job.join().unwrap()?.1);
        }
        peer.idle();
    }
    Ok(())
}

#[test]
fn a_lost_finalize_response_checks_the_same_transfer_without_a_second_upload() -> Result<()> {
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    let job = thread::spawn(move || api.upload("team", "test.txt", b"sample".to_vec()));
    let base = "/teams/team/file-transfers";
    let (start, _) = peer.request("POST", base)?;
    let url = format!("http://{}/files-sample", peer.0.local_addr()?);
    let group = json!({"groupId":"one","files":[{"fileName":"test.txt","uploadUrl":url}]});
    reply(start, 200, &group.to_string())?;
    let (upload, bytes) = peer.request("PUT", "/files-sample")?;
    assert_eq!(bytes, b"sample");
    reply(upload, 200, "")?;
    drop(peer.request("POST", &format!("{base}/one/finalize"))?);
    let (inspect, _) = peer.request("GET", &format!("{base}/one"))?;
    reply(
        inspect,
        200,
        r#"{"groupId":"one","status":"ready","files":[{"fileName":"test.txt","size":6,"status":"ready"}]}"#,
    )?;
    assert_eq!(job.join().unwrap()?["groupId"], "one");
    peer.idle();
    Ok(())
}

#[test]
fn delivery_checks_prior_pages_before_allowing_a_retry() -> Result<()> {
    let peer = Peer::bind()?;
    let client = peer.client(WAIT)?;
    let job = thread::spawn(move || client.delivery("team", "chat", "sent"));
    let (socket, _) = peer.request(
        "GET",
        "/agent/conversations/chat?teamId=team&tail=60&window=1",
    )?;
    reply(
        socket,
        200,
        r#"{"sessionId":"chat","teamId":"team","messagesFirstIndex":2,"messages":[{"id":"new"}]}"#,
    )?;
    let (socket, _) = peer.request(
        "GET",
        "/agent/conversations/chat/messages?teamId=team&before=2&limit=30&window=1",
    )?;
    reply(
        socket,
        200,
        r#"{"firstIndex":0,"messages":[{"id":"old"},{"id":"sent"}]}"#,
    )?;
    assert!(job.join().unwrap()?.1);
    peer.idle();
    Ok(())
}

#[test]
fn cancelling_an_offline_retry_never_resubmits_the_original_prompt() -> Result<()> {
    use std::sync::atomic::{AtomicBool, Ordering};
    let peer = Peer::bind()?;
    let api = peer.client(WAIT)?;
    let cancel = Arc::new(AtomicBool::new(false));
    let job = thread::spawn(move || {
        api.stream_with_reconnect(&turn(), &cancel, |event| {
            assert_eq!(event["type"], "reconnecting");
            cancel.store(true, Ordering::Release);
        })
    });
    drop(peer.request("POST", CHAT)?.0);
    assert!(job.join().unwrap().is_err());
    peer.idle();
    Ok(())
}
