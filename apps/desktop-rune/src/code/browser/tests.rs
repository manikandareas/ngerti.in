//! Drive the production frame and input loop with a disposable local peer.
use super::*;
use std::net::{TcpListener, TcpStream};
use tungstenite::{WebSocket, protocol::Role};

const JPEG: &[u8] = include_bytes!("../../computer/red.jpg");

fn host(mut socket: WebSocket<TcpStream>) -> Result<()> {
    let send = |socket: &mut WebSocket<TcpStream>, event: Value| -> Result<()> {
        socket.send(event.to_string().into())?;
        Ok(())
    };
    send(&mut socket, json!({"type":"ready","restored":false}))?;
    let mut sharing = false;
    let mut navigate = false;
    let mut clicks = 0;
    let mut shared = 0;
    let mut typed = false;
    let mut released = false;
    loop {
        let incoming = socket.read()?;
        let input: Value = serde_json::from_str(incoming.to_text()?)?;
        match string(&input["type"]) {
            "resize" => ensure!(input["width"] == 1024 && input["height"] == 640),
            "capture" => {
                let url = if navigate {
                    "https://example.test/demo"
                } else {
                    "about:blank"
                };
                let frame = json!({"type":"frame","image":STANDARD.encode(JPEG),"width":16,"height":16,
                    "url":url,"agent":sharing,"sensitive":released});
                send(&mut socket, frame)?;
            }
            "navigate" => {
                ensure!(!sharing && input["url"] == "https://example.test/demo");
                navigate = true;
            }
            "click" => {
                ensure!(navigate && !sharing && input["x"] == 2 && input["y"] == 3);
                clicks += 1;
            }
            "text" => {
                ensure!(!sharing && input["text"] == "雪");
                typed = true;
            }
            "handoff" => {
                ensure!(typed && clicks == 1);
                if input["agent"] == true {
                    shared += 1;
                    if shared == 1 {
                        send(&mut socket, json!({"type":"error","message":"refused"}))?;
                        continue;
                    }
                    sharing = true;
                } else {
                    ensure!(sharing);
                    sharing = false;
                    released = true;
                }
                send(&mut socket, json!({"type":"control","agent":sharing}))?;
            }
            "end" => {
                ensure!(released && !sharing && shared == 2);
                return Ok(());
            }
            unexpected => anyhow::bail!("Unexpected browser input {unexpected}"),
        }
    }
}

#[test]
fn browser_socket_round_trip_records_only_visible_frames_and_releases_control() -> Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let client = TcpStream::connect(listener.local_addr()?)?;
    client.set_read_timeout(Some(Duration::from_millis(40)))?;
    let (peer, _) = listener.accept()?;
    peer.set_read_timeout(Some(Duration::from_secs(3)))?;
    let worker =
        std::thread::spawn(move || host(WebSocket::from_raw_socket(peer, Role::Server, None)));
    let socket = WebSocket::from_raw_socket(MaybeTlsStream::Plain(client), Role::Client, None);
    let (b, rx) = Browser::new(true);
    let id = b.id;
    let weak = Arc::downgrade(&b._active);
    let mut s = State::default();
    s.code_workspace.browser = Some(b);
    let mut step = 0;
    let start = Instant::now();
    let socket = client::Socket::loopback(socket)?;
    pump(socket, rx, weak, true, |event, image| {
        assert!(start.elapsed() < Duration::from_secs(6));
        s.browser_event(id, &event, image);
        let b = s.code_workspace.browser.as_mut().unwrap();
        match (step, string(&event["type"])) {
            (0, "frame") => {
                assert!(b.image.is_some());
                b.record();
                s.code_workspace.address = TextEdit::new("https://example.test/demo");
                navigate(&mut s);
                step = 1;
            }
            (1, "frame") if b.address == "https://example.test/demo" => {
                b.finish();
                let avi = b.video.as_deref().unwrap();
                assert_eq!(&avi[..4], b"RIFF");
                assert!(avi.windows(JPEG.len()).any(|bytes| bytes == JPEG));
                assert!(b.input(json!({"type":"click","x":2,"y":3})));
                assert!(b.input(json!({"type":"text","text":"雪"})));
                step = 2;
            }
            (2, "frame") => {
                assert!(b.input(json!({"type":"text","text":"cancelled"})));
                assert!(b.input(json!({"type":"handoff","agent":true})));
                assert!(!b.input(json!({"type":"text","text":"pending"})));
                step = 3;
            }
            (3, "error") => {
                assert!(b.can_input() && !s.notice.is_empty());
                assert!(b.input(json!({"type":"handoff","agent":true})));
                step = 4;
            }
            (4, "control") => {
                assert!(b.agent && !b.input(json!({"type":"click","x":1,"y":1})));
                assert!(b.input(json!({"type":"handoff","agent":false})));
                step = 5;
            }
            (5, "control") => {
                assert!(b.can_input());
                step = 6;
            }
            (6, "frame") if b.protected => {
                assert!(b.video.is_none() && b.image.is_none() && b.address.is_empty());
                assert!(!b.input(json!({"type":"text","text":"hidden"})));
                step = 7;
                s.stop_code_streams();
            }
            _ => {}
        }
        true
    })?;
    worker.join().unwrap()?;
    assert_eq!(step, 7);
    Ok(())
}

#[test]
fn private_browser_and_changed_pages_revoke_input_before_dispatch() {
    let (mut b, rx) = Browser::new(false);
    b.ready = true;
    assert!(!b.input(json!({"type":"handoff","agent":true})));
    assert!(b.input(json!({"type":"text","text":"draft"})));
    b.receive(
        &json!({"sensitive":true,"url":"private","agent":false}),
        None,
    );
    assert!(rx.try_recv().unwrap().current().is_none());
    assert!(b.protected && b.address.is_empty());
}

#[test]
#[ignore = "Run bun --no-env-file scripts/code-browser.ts with an isolated local Chromium"]
fn isolated_chromium_recording() -> Result<()> {
    let root = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_RUNE_BROWSER_FIXTURE")
            .context("Missing private test directory")?,
    );
    Workspace::validate_root(&root)?;
    let port = std::env::var("NGERTIIN_RUNE_BROWSER_PORT")?.parse::<u16>()?;
    let tab = Uuid::parse_str(&std::env::var("NGERTIIN_RUNE_BROWSER_TAB")?)?;
    let uri = format!("ws://127.0.0.1:{port}/view/{tab}");
    let (mut socket, _) = tungstenite::connect(uri)?;
    let MaybeTlsStream::Plain(local) = socket.get_mut() else {
        anyhow::bail!("Expected loopback fixture")
    };
    local.set_read_timeout(Some(Duration::from_millis(40)))?;
    local.set_write_timeout(Some(Duration::from_secs(3)))?;
    let (b, rx) = Browser::new(true);
    let weak = Arc::downgrade(&b._active);
    let id = b.id;
    let mut s = State::default();
    s.code_workspace.browser = Some(b);
    let origin = format!("http://127.0.0.1:{port}");
    let start = Instant::now();
    let mut step = 0;
    let mut frames = 0;
    let mut first = None;
    let socket = client::Socket::loopback(socket)?;
    pump(socket, rx, weak, false, |event, image| {
        assert!(
            start.elapsed() < Duration::from_secs(20),
            "Browser stalled at step {step}"
        );
        assert_ne!(
            event["type"], "error",
            "Browser command failed at step {step}"
        );
        s.browser_event(id, &event, image);
        let b = s.code_workspace.browser.as_mut().unwrap();
        match (step, string(&event["type"])) {
            (0, "ready") => {
                s.code_workspace.address = TextEdit::new(format!("{origin}/"));
                navigate(&mut s);
                step = 1;
            }
            (1, "frame") if b.address == format!("{origin}/") && b.image.is_some() => {
                assert_eq!(b.size, (1024, 640));
                first = b.image.as_ref().map(|entry| entry.0.clone());
                b.record();
                assert!(b.input(json!({"type":"click","x":100,"y":56})));
                assert!(b.input(json!({"type":"text","text":"Snow · 雪"})));
                step = 2;
            }
            (2, "frame") if b.address == format!("{origin}/typed") && b.image.is_some() => {
                frames += 1;
                if frames >= 5 {
                    b.finish();
                    let last = &b.image.as_ref().unwrap().0;
                    assert_ne!(first.as_ref().unwrap().as_ref(), last.as_ref());
                    let video = b.video.as_deref().unwrap();
                    transfers::write(&root.join("capture.avi"), video, || true).unwrap();
                    transfers::write(&root.join("frame.jpg"), last, || true).unwrap();
                    assert!(b.input(json!({"type":"handoff","agent":true})));
                    step = 3;
                }
            }
            (3, "control") if b.agent => {
                assert!(!b.input(json!({"type":"click","x":20,"y":20})));
                assert!(b.input(json!({"type":"handoff","agent":false})));
                step = 4;
            }
            (4, "control") if !b.agent => {
                assert!(b.input(json!({"type":"click","x":96,"y":158})));
                step = 5;
            }
            (5, "frame") if b.protected => {
                assert!(b.address.is_empty() && b.video.is_none() && b.image.is_none());
                assert!(!b.input(json!({"type":"text","text":"hidden"})));
                s.stop_code_streams();
                step = 6;
            }
            _ => {}
        }
        true
    })?;
    ensure!(step == 6, "Browser did not finish");
    eprintln!(
        "Verified real Chromium rendering, click, Unicode input, screenshot, recording, control handoff, reclaim and private-page suppression"
    );
    Ok(())
}
