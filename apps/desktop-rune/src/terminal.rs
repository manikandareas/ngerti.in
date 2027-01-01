//! The live probe and the window use the same scoped project terminal transport.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use rune::{Color, El, GridRow, Key, KeyEvent, TextStyle, Tx, grid};
use std::{io::ErrorKind, rc::Rc, sync::mpsc, thread};
use tungstenite::stream::MaybeTlsStream;

const CW: f32 = 8.;
const CH: f32 = 18.;

pub struct Terminal {
    id: Uuid,
    _active: std::sync::Arc<()>,
    parser: vt100::Parser,
    tx: mpsc::SyncSender<Value>,
    ready: bool,
    pub status: String,
}

impl State {
    pub fn open_terminal(&mut self) {
        if self.sample_team.as_ref() == Some(&self.team) {
            self.start_terminal(None);
        }
    }
    pub(crate) fn start_terminal(&mut self, project: Option<client::code::Project>) {
        if self.busy
            || self.terminal.is_some()
            || project.as_ref().is_some_and(|p| p.team != self.team)
        {
            return;
        }
        let (root, Some(api), Some(handle)) =
            (self.root.clone(), self.api.clone(), self.handle.clone())
        else {
            return;
        };
        #[cfg(target_os = "macos")]
        {
            self.preview = None;
        }
        self.media = None;
        self.notice.clear();
        let team = self.team.clone();
        let user = self.user.clone();
        let (tx, rx) = mpsc::sync_channel(64);
        let key = Uuid::new_v4();
        let active = std::sync::Arc::new(());
        let live = std::sync::Arc::downgrade(&active);
        self.terminal = Some(Terminal {
            id: key,
            _active: active,
            parser: parser(),
            tx,
            ready: false,
            status: "Connecting…".into(),
        });
        thread::spawn(move || {
            let result = (|| -> Result<()> {
                let (sid, binding) = if let Some(project) = project {
                    project.verify(&api)?;
                    (project.sid, project.binding)
                } else {
                    let root = root.context("Missing local checkout")?;
                    let sid = std::fs::read_to_string(root.join(format!("checkout-{team}")))
                        .context("Run check in the fixture console first.")?;
                    Uuid::parse_str(&sid)?;
                    let chat = api.thread(&team, &sid)?;
                    let ws = &chat["workspace"];
                    let devices = api.get("/agent/devices")?;
                    let device = id(&devices["devices"][0]["deviceId"])?;
                    ensure!(
                        ws["state"] == "ready"
                            && chat["runtimeId"] == format!("local_{user}_{device}_opencode")
                            && chat["readOnly"] != true,
                        "Project is not ready on this computer."
                    );
                    let binding = json!({"workspaceId":id(&ws["workspaceId"])?,"path":ws["path"],"computer":{"deviceId":device,"ownerId":user}});
                    (sid, binding)
                };
                if live.strong_count() == 0 {
                    return Ok(());
                }
                let mut replay = false;
                loop {
                    let mut socket =
                        api.terminal(&team, &sid, &binding, &key.to_string(), replay)?;
                    let MaybeTlsStream::Rustls(tls) = socket.get_mut() else {
                        anyhow::bail!("Expected TLS")
                    };
                    tls.sock.set_read_timeout(Some(Duration::from_millis(40)))?;
                    tls.sock.set_write_timeout(Some(Duration::from_secs(5)))?;
                    let mut sequence = 0;
                    loop {
                        // Closing a workspace discards unsent keystrokes even when
                        // they were already queued behind a slow display update.
                        if live.strong_count() == 0 {
                            let _ = socket.send(json!({"type":"terminate"}).to_string().into());
                            return Ok(());
                        }
                        match rx.try_recv() {
                            Ok(v) if v["type"] == "detach" => {
                                socket.send(v.to_string().into())?;
                                let _ = socket.close(None);
                                thread::sleep(Duration::from_millis(500));
                                replay = true;
                                break;
                            }
                            Ok(v) => socket.send(v.to_string().into())?,
                            Err(mpsc::TryRecvError::Disconnected) => {
                                socket.send(json!({"type":"terminate"}).to_string().into())?;
                                return Ok(());
                            }
                            Err(mpsc::TryRecvError::Empty) => (),
                        }
                        let frame = match socket.read() {
                            Err(tungstenite::Error::Io(e))
                                if matches!(
                                    e.kind(),
                                    ErrorKind::WouldBlock | ErrorKind::TimedOut
                                ) =>
                            {
                                continue;
                            }
                            v => v?,
                        };
                        ensure!(
                            !frame.is_close() && frame.len() <= 32768,
                            "Terminal disconnected."
                        );
                        if !frame.is_text() {
                            continue;
                        }
                        let f: Value = serde_json::from_str(frame.to_text()?)?;
                        let exit = f["type"] == "exit";
                        let bytes = match f["type"].as_str() {
                            Some("ready" | "exit") => vec![],
                            Some("gap") => b"\r\n[Earlier output is unavailable]\r\n".to_vec(),
                            Some("data") => {
                                let n = f["sequence"].as_u64().context("Missing sequence")?;
                                if n <= sequence {
                                    continue;
                                }
                                sequence = n;
                                STANDARD.decode(f["data"].as_str().context("Missing data")?)?
                            }
                            Some("busy" | "expired" | "error") => {
                                anyhow::bail!("Terminal unavailable. Reopen the project.")
                            }
                            _ => continue,
                        };
                        let data = f["type"] == "data";
                        let (done, drawn) = mpsc::sync_channel(1);
                        handle.update(move |s, _| {
                            let Some(t) = s.terminal.as_mut().filter(|t| t.id == key) else {
                                return;
                            };
                            if exit {
                                t.ready = false;
                                t.status = format!("Exited · {}", f["code"]);
                            } else if f["type"] == "ready" {
                                t.ready = true;
                                t.status = if replay { "Reconnected" } else { "Connected" }.into();
                                t.send_size();
                            } else {
                                t.parser.process(&bytes)
                            }
                            let _ = done.send(());
                        });
                        if exit {
                            return Ok(());
                        }
                        if drawn.recv_timeout(Duration::from_secs(6)).is_err() {
                            let _ = socket.send(json!({"type":"terminate"}).to_string().into());
                            return Ok(());
                        }
                        if data {
                            socket.send(
                                json!({"type":"ack","sequence":sequence}).to_string().into(),
                            )?
                        }
                    }
                }
            })();
            if let Err(e) = result {
                handle.update(move |s, _| {
                    if let Some(t) = s.terminal.as_mut().filter(|t| t.id == key) {
                        t.ready = false;
                        t.status = if e.to_string().starts_with("Run check") {
                            e.to_string()
                        } else {
                            "Disconnected · reopen the project".into()
                        };
                    }
                })
            }
        });
    }
}

fn parser() -> vt100::Parser {
    vt100::Parser::new(24.try_into().unwrap(), 80.try_into().unwrap(), 2000)
}

fn ink(c: vt100::Color, default: u32) -> Color {
    let rgb = |r: u8, g: u8, b: u8| u32::from_be_bytes([0, r, g, b]);
    let ansi = [
        0x171717, 0xef6461, 0x58ce89, 0xf4c76b, 0x79a8ff, 0xdf8bf1, 0x5fdcdf, 0xd6d6d6, 0x747474,
        0xff9393, 0x82eea5, 0xffdc90, 0x94bbff, 0xedb0ff, 0x89edff, 0xffffff,
    ];
    Color::srgb(match c {
        vt100::Color::Default => default,
        vt100::Color::Rgb(r, g, b) => rgb(r, g, b),
        vt100::Color::Idx(n @ 0..=15) => ansi[n as usize],
        vt100::Color::Idx(n @ 16..=231) => {
            let v = n - 16;
            let p = |a: u8| if a == 0 { 0 } else { 55 + 40 * a };
            rgb(p(v / 36), p(v / 6 % 6), p(v % 6))
        }
        vt100::Color::Idx(n) => {
            let v = 8 + (n - 232) * 10;
            rgb(v, v, v)
        }
    })
}

impl Terminal {
    fn send(&mut self, v: Value) {
        if self.ready && self.tx.try_send(v).is_err() {
            self.status = "Input unavailable".into()
        }
    }
    pub fn reconnect(&mut self) {
        if self.ready && self.tx.try_send(json!({"type":"detach"})).is_ok() {
            self.ready = false;
            self.status = "Reconnecting…".into();
            let size = self.parser.screen().size();
            self.parser = parser();
            self.parser.set_size(size.0, size.1)
        }
    }
    fn send_size(&mut self) {
        let (rows, cols) = self.parser.screen().size();
        self.send(json!({"type":"resize","rows":rows,"cols":cols}))
    }
    fn input(&mut self, data: &str) {
        if !self.ready || data.is_empty() {
            return;
        }
        if data.len() > 8192 {
            self.status = "Input exceeds 8 KiB".into();
            return;
        }
        self.parser.screen_mut().set_scrollback(0);
        self.send(json!({"type":"input","data":data}))
    }
    pub fn paste(&mut self, text: &str) {
        if text.chars().any(char::is_control) {
            self.status = "Paste one line without control characters".into();
        } else {
            self.input(text)
        }
    }
    pub fn heading(&self) -> String {
        let screen = self.parser.screen();
        let (rows, cols) = screen.size();
        let mut title = format!("Project terminal · {} · {cols} × {rows}", self.status);
        if screen.scrollback() > 0 {
            title.push_str(&format!(" · {} lines up", screen.scrollback()));
        }
        title
    }
    fn key(&mut self, ev: &KeyEvent) -> bool {
        let data = match &ev.key {
            Key::Text(t)
                if ev.mods.ctrl && t.len() == 1 && t.as_bytes()[0].is_ascii_alphabetic() =>
            {
                ((t.as_bytes()[0] & 31) as char).to_string()
            }
            Key::Command(c) if ev.mods.ctrl && c.is_ascii_alphabetic() => {
                ((*c as u8 & 31) as char).to_string()
            }
            Key::Text(t) if !ev.mods.cmd => t.clone(),
            Key::Enter => "\r".into(),
            Key::Tab => "\t".into(),
            Key::Escape => "\x1b".into(),
            Key::Backspace => "\x7f".into(),
            Key::Delete => "\x1b[3~".into(),
            Key::Left | Key::Right | Key::Up | Key::Down | Key::Home | Key::End => {
                let mode = if self.parser.screen().application_cursor() {
                    'O'
                } else {
                    '['
                };
                let code = match ev.key {
                    Key::Up => 'A',
                    Key::Down => 'B',
                    Key::Right => 'C',
                    Key::Left => 'D',
                    Key::Home => 'H',
                    _ => 'F',
                };
                format!("\x1b{mode}{code}")
            }
            _ => return false,
        };
        self.input(&data);
        true
    }
    fn click(&mut self, x: f32, y: f32) {
        let screen = self.parser.screen();
        if screen.scrollback() == 0
            && screen.mouse_protocol_mode() != vt100::MouseProtocolMode::None
            && screen.mouse_protocol_encoding() == vt100::MouseProtocolEncoding::Sgr
        {
            let (rows, cols) = screen.size();
            let x = (x / CW) as u16 + 1;
            let y = (y / CH) as u16 + 1;
            if x <= cols.get() && y <= rows.get() {
                self.input(&format!("\x1b[<0;{x};{y}M\x1b[<0;{x};{y}m"))
            }
        }
    }
    pub fn view(&self) -> El {
        let screen = self.parser.screen();
        let (rows, cols) = screen.size();
        let style = TextStyle::new(13., 400.).mono().lh(CH);
        let mut lines = Vec::with_capacity(rows.get() as usize);
        for y in 0..rows.get() {
            let mut reading = String::new();
            let mut line = GridRow::new("", vec![], style);
            for x in 0..cols.get() {
                let Some(c) = screen.cell(y, x) else { continue };
                if c.is_wide_continuation() {
                    continue;
                }
                let w = if c.is_wide() { 2 } else { 1 };
                let mut fg = ink(c.fgcolor(), 0xeeeeee);
                let mut bg = ink(c.bgcolor(), 0x151515);
                if c.inverse() {
                    std::mem::swap(&mut fg, &mut bg)
                }
                if c.bgcolor() != vt100::Color::Default || c.inverse() {
                    line = line.fill(x, x + w, bg)
                }
                reading.push_str(if c.contents().is_empty() {
                    " "
                } else {
                    c.contents()
                });
                if !c.contents().is_empty() {
                    line = line.cell(x, w, c.contents().to_owned(), style, fg)
                }
            }
            lines.push(Rc::new(line.reading_line(reading.trim_end().to_owned())))
        }
        let mut panel = grid(cols.get(), CW, CH, lines)
            .key("terminal-grid")
            .role("terminal")
            .label("Project terminal")
            .w_full()
            .grow(1.)
            .min_h(0.)
            .fill(Color::srgb(0x151515))
            .focusable(true)
            .focus_on_press()
            .on_key_preview(|s: &mut State, ev, _| s.terminal.as_mut().is_some_and(|t| t.key(ev)))
            .on_press(|s: &mut State, tx: &mut Tx| {
                tx.focus("terminal-grid", false);
                if let (Some(t), Some(p)) = (&mut s.terminal, tx.press_point()) {
                    t.click(p.x, p.y)
                }
            })
            .on_wheel(|s: &mut State, e, _| {
                if let Some(t) = &mut s.terminal {
                    let scr = t.parser.screen_mut();
                    let n = (e.dy.abs() / CH).ceil() as usize;
                    let at = scr.scrollback();
                    scr.set_scrollback(if e.dy < 0. {
                        at.saturating_sub(n)
                    } else {
                        at.saturating_add(n)
                    });
                }
                true
            })
            .on_layout(|s: &mut State, [_, _, w, h]| {
                if let Some(t) = &mut s.terminal {
                    let size = (
                        ((h / CH) as u16).clamp(2, 100).try_into().unwrap(),
                        ((w / CW) as u16).clamp(10, 240).try_into().unwrap(),
                    );
                    if t.parser.screen().size() != size {
                        t.parser.set_size(size.0, size.1);
                        t.send_size()
                    }
                }
            });
        let (y, x) = screen.cursor_position();
        if self.ready && !screen.hide_cursor() && screen.scrollback() == 0 {
            panel = panel.grid_caret(x, y).grid_caret_color(Color::WHITE)
        }
        panel
    }
}

#[test]
fn grid_decodes_colors_and_pointer_and_rejects_input_during_replay() {
    let (tx, rx) = mpsc::sync_channel(4);
    let mut t = Terminal {
        id: Uuid::new_v4(),
        _active: Default::default(),
        parser: parser(),
        tx,
        ready: true,
        status: String::new(),
    };
    t.parser
        .process("\x1b[32m雪\x1b[0m\x1b[?1000h\x1b[?1006h".as_bytes());
    let c = t.parser.screen().cell(0, 0).unwrap();
    assert!(c.is_wide() && c.fgcolor() == vt100::Color::Idx(2));
    t.click(20., 30.);
    assert_eq!(rx.recv().unwrap()["data"], "\x1b[<0;3;2M\x1b[<0;3;2m");
    t.paste("echo 雪");
    assert_eq!(rx.recv().unwrap()["data"], "echo 雪");
    t.paste("echo x\n");
    t.paste("\x03");
    assert!(rx.try_recv().is_err());
    t.reconnect();
    t.input("ignored");
    assert_eq!(rx.recv().unwrap()["type"], "detach");
    assert!(rx.try_recv().is_err());
}
