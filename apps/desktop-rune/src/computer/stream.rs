use super::{rfb::Decoder, *};
use crate::client::Socket;
use base64::{Engine, engine::general_purpose::STANDARD};
use mio::{Events, Interest, Poll, Token, Waker};
use std::{
    io::ErrorKind,
    net::{Shutdown, TcpStream},
    sync::{Arc, Mutex, mpsc},
    time::Instant,
};
use tungstenite::stream::MaybeTlsStream;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(super) enum Lease {
    #[default]
    Watching,
    Asking,
    Held,
    Releasing,
    Busy,
    Unsupported,
}
pub(super) enum Command {
    Take,
    Release,
    Input(Vec<u8>),
}
pub(super) struct Viewer {
    pub key: Uuid,
    pub lease: Lease,
    pub image: Option<image::Image>,
    tx: mpsc::SyncSender<(Instant, Command)>,
    wake: Waker,
    stop: Arc<Mutex<Option<TcpStream>>>,
}
impl Drop for Viewer {
    fn drop(&mut self) {
        // Interrupt a blocked read/write without waiting behind queued input.
        if let Some(tcp) = self.stop.lock().unwrap().take() {
            let _ = tcp.shutdown(Shutdown::Both);
        }
    }
}
pub(super) struct Stream {
    socket: Socket,
    readiness: mio::net::TcpStream,
    pub decoder: Decoder,
    pub lease: Lease,
    pending: Option<Instant>,
    last_frame: Instant,
    pinged: bool,
}
impl Stream {
    pub fn connect(api: &Workspace, team: &str, target: &Target) -> Result<Self> {
        let path = format!("/teams/{team}/runtime-desktop/{}", target.route);
        let display = if let Some(display) = target.display {
            display
        } else {
            api.post(&path, json!({}))?["display"]
                .as_u64()
                .context("Display unavailable")?
        };
        ensure!(display <= 65535, "Invalid display number");
        let route = format!("/streams{path}/{display}");
        // The host publishes a new display lock on a 300 ms debounce. Retry only the
        // read-only upgrade, never the open request or an input command.
        let mut socket = match api.workspace_socket(&route) {
            Err(error)
                if target.display.is_none()
                    && error.downcast_ref::<tungstenite::http::StatusCode>()
                        == Some(&tungstenite::http::StatusCode::NOT_FOUND) =>
            {
                std::thread::sleep(Duration::from_millis(550));
                api.workspace_socket(&route)?
            }
            result => result?,
        };
        let MaybeTlsStream::Rustls(tls) = socket.get_mut() else {
            anyhow::bail!("Expected HTTPS")
        };
        tls.sock.set_read_timeout(Some(Duration::from_millis(35)))?;
        tls.sock.set_write_timeout(Some(Duration::from_secs(2)))?;
        tls.sock.set_nodelay(true)?;
        let readiness = mio::net::TcpStream::from_std(tls.sock.try_clone()?);
        Ok(Self {
            readiness,
            socket,
            decoder: Decoder::new(display == 0),
            lease: Lease::Watching,
            pending: Some(Instant::now()),
            last_frame: Instant::now(),
            pinged: false,
        })
    }
    pub fn send(&mut self, cmd: Command) -> Result<()> {
        let take = match cmd {
            Command::Input(bytes) => {
                ensure!(self.lease == Lease::Held, "Control not granted");
                self.socket.send(STANDARD.encode(bytes).into())?;
                return Ok(());
            }
            Command::Take => {
                ensure!(
                    self.pending.is_none() && matches!(self.lease, Lease::Watching | Lease::Busy)
                );
                self.lease = Lease::Asking;
                true
            }
            Command::Release => {
                ensure!(self.lease == Lease::Held);
                self.lease = Lease::Releasing;
                false
            }
        };
        self.pending = Some(Instant::now());
        self.socket.send(
            json!({"t":"control","owner":if take{"human"}else{"agent"},"confirm":true})
                .to_string()
                .into(),
        )?;
        Ok(())
    }
    // None means that both the TLS and WebSocket receive buffers are drained.
    pub fn read(&mut self) -> Result<Option<bool>> {
        ensure!(
            self.pending
                .is_none_or(|t| t.elapsed() < Duration::from_secs(25)),
            "Display timed out"
        );
        // Static desktops may not send pixels for hours. A missed pong ends
        // this viewer instead of retaining control over a half-open connection.
        let quiet = self.last_frame.elapsed();
        ensure!(quiet < Duration::from_secs(10), "Display unreachable");
        if quiet >= Duration::from_secs(4) && !self.pinged {
            self.socket
                .send(tungstenite::Message::Ping(Default::default()))?;
            self.pinged = true;
        }
        // Tell Mio when to rearm the socket, including on Windows.
        let frame = match self.readiness.try_io(|| match self.socket.read() {
            Err(tungstenite::Error::Io(err)) => Err(err),
            result => Ok(result),
        }) {
            Err(e) if matches!(e.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock) => {
                return Ok(None);
            }
            result => result??,
        };
        self.last_frame = Instant::now();
        self.pinged = false;
        if frame.is_ping() || frame.is_pong() {
            return Ok(Some(false));
        }
        ensure!(frame.is_text(), "Display connection ended");
        ensure!(
            frame.len() <= 256 * 1024,
            "Oversized display message ({} bytes)",
            frame.len()
        );
        let data = frame.to_text()?;
        if data.starts_with('{') {
            let ack: Value = serde_json::from_str(data)?;
            ensure!(ack["t"] == "control");
            self.lease = match (self.lease, ack["owner"].as_str()) {
                (Lease::Asking, Some("human")) => Lease::Held,
                (Lease::Asking, Some("busy")) => Lease::Busy,
                (Lease::Asking, Some("unsupported")) => Lease::Unsupported,
                (Lease::Releasing, Some("agent")) => Lease::Watching,
                _ => anyhow::bail!("Unexpected control reply"),
            };
            self.pending = None;
            return Ok(Some(false));
        }
        let changed = self.decoder.push(&STANDARD.decode(data)?, |v| {
            self.socket.send(STANDARD.encode(v).into())?;
            Ok(())
        })?;
        if changed && self.lease == Lease::Watching {
            self.pending = None;
        }
        Ok(Some(changed))
    }
}

impl Viewer {
    pub fn queue(&self, command: Command) -> bool {
        self.tx.try_send((Instant::now(), command)).is_ok() && self.wake.wake().is_ok()
    }
    pub fn open(
        api: Workspace,
        team: String,
        target: Target,
        handle: AppHandle<State>,
    ) -> Result<Self> {
        let mut poll = Poll::new()?;
        let wake = Waker::new(poll.registry(), Token(0))?;
        let key = Uuid::new_v4();
        let (tx, rx) = mpsc::sync_channel::<(Instant, Command)>(24);
        let stop = Arc::new(Mutex::new(None));
        let weak = Arc::downgrade(&stop);
        std::thread::spawn(move || {
            let result = (|| -> Result<()> {
                if weak.strong_count() == 0 {
                    return Ok(());
                }
                let mut stream = Stream::connect(&api, &team, &target)?;
                let MaybeTlsStream::Rustls(tls) = stream.socket.get_mut() else {
                    anyhow::bail!("Expected HTTPS")
                };
                let Some(stop) = weak.upgrade() else {
                    return Ok(());
                };
                *stop.lock().unwrap() = Some(tls.sock.try_clone()?);
                drop(stop);
                tls.sock.set_nonblocking(true)?;
                poll.registry()
                    .register(&mut stream.readiness, Token(1), Interest::READABLE)?;
                let mut events = Events::with_capacity(2);
                let mut mounted = false;
                while weak.strong_count() != 0 {
                    while let Ok((sent, cmd)) = rx.try_recv() {
                        ensure!(
                            sent.elapsed() < Duration::from_millis(400),
                            "Display input expired"
                        );
                        if weak.strong_count() == 0 {
                            return Ok(());
                        }
                        stream.send(cmd)?;
                    }
                    let before = stream.lease;
                    let Some(changed) = stream.read()? else {
                        // Wake on either local input or network data. The timeout
                        // only services heartbeats on a completely static display.
                        match poll.poll(&mut events, Some(Duration::from_secs(1))) {
                            Err(e) if e.kind() == ErrorKind::Interrupted => {}
                            result => result?,
                        }
                        continue;
                    };
                    let image = (changed && !mounted).then(|| {
                        mounted = true;
                        stream.decoder.image.clone()
                    });
                    let lease = stream.lease;
                    if image.is_some() || before != lease {
                        handle.update(move |s, tx| {
                            if let Some(v) = s.computer.viewer.as_mut().filter(|v| v.key == key) {
                                tx.instant();
                                if before != lease && v.lease == before {
                                    v.lease = lease;
                                }
                                if image.is_some() {
                                    v.image = image;
                                }
                            }
                        })
                    }
                }
                Ok(())
            })();
            if let Err(err) = result {
                handle.update(move |s, _| {
                    if s.computer.viewer.as_ref().is_some_and(|v| v.key == key) {
                        s.disconnect_display();
                        if client::session_expired(&err) {
                            s.expire_session()
                        } else {
                            s.notice =
                                "Display disconnected. Check access and reopen to view.".into();
                        }
                    }
                })
            }
        });
        Ok(Self {
            key,
            wake,
            tx,
            lease: Lease::Watching,
            image: None,
            stop,
        })
    }
}

#[cfg(test)]
impl State {
    pub(crate) fn hold_test_display(&mut self) -> Result<(TcpStream, TcpStream)> {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
        let worker = TcpStream::connect(listener.local_addr()?)?;
        let (peer, _) = listener.accept()?;
        peer.set_read_timeout(Some(Duration::from_secs(1)))?;
        self.computer.viewer = Some(Viewer {
            key: Uuid::new_v4(),
            lease: Lease::Held,
            image: None,
            tx: mpsc::sync_channel(1).0,
            wake: Waker::new(Poll::new()?.registry(), Token(0))?,
            stop: Arc::new(Mutex::new(Some(worker.try_clone()?))),
        });
        Ok((worker, peer))
    }
}

#[test]
fn escape_closes_the_transport_even_when_the_worker_still_holds_it() -> Result<()> {
    use std::io::Read;
    let mut state = State::default();
    let (_worker, mut peer) = state.hold_test_display()?;
    state.escape();
    assert!(!state.viewing_display());
    assert_eq!(peer.read(&mut [0])?, 0);
    Ok(())
}

#[test]
fn delayed_input_cannot_retarget_another_viewer() -> Result<()> {
    let mut state = State::default();
    let _previous = state.hold_test_display()?;
    let stale = state.computer.viewer.as_ref().unwrap().key;
    state.disconnect_display();
    let _current = state.hold_test_display()?;
    let (tx, rx) = mpsc::sync_channel(1);
    state.computer.viewer.as_mut().unwrap().tx = tx;
    state.control(stale, Command::Input(pointer(20, 35, 1)));
    state.control(stale, Command::Release);
    assert!(matches!(rx.try_recv(), Err(mpsc::TryRecvError::Empty)));
    assert_eq!(state.computer.viewer.as_ref().unwrap().lease, Lease::Held);
    Ok(())
}
