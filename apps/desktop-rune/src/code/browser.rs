//! Project browser frames belong to exactly one live tab. Never retain a
//! protected frame, pass arbitrary URLs to the host OS, or replay input.
use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rune::{Pixels, SurfaceFit, Tx};
use std::{io::ErrorKind, sync::mpsc, time::Instant};
use tungstenite::stream::MaybeTlsStream;

mod avi;

pub(super) struct Browser {
    id: Uuid,
    tx: mpsc::SyncSender<Command>,
    control: Arc<()>,
    pending: Option<bool>,
    _active: Arc<()>,
    ready: bool,
    task: bool,
    agent: bool,
    protected: bool,
    address: String,
    size: (u32, u32),
    image: Option<(Arc<[u8]>, Pixels)>,
    recording: Option<avi::Movie>,
    video: Option<Arc<[u8]>>,
}

// Dropping a control token invalidates queued input before the worker sends
// it. Never replay a keystroke after a handoff, navigation or refused command.
struct Command {
    control: std::sync::Weak<()>,
    value: Value,
}

impl Command {
    fn current(self) -> Option<Value> {
        (self.control.strong_count() > 0).then_some(self.value)
    }
}

fn decode_frame(event: &mut Value) -> Result<Option<(Arc<[u8]>, Pixels)>> {
    let source = event["image"].take();
    let Some(data) = source.as_str().filter(|_| event["sensitive"] == false) else {
        return Ok(None);
    };
    ensure!(
        ["width", "height"].iter().all(|key| event[*key]
            .as_u64()
            .is_some_and(|v| (1..=4096).contains(&v))),
        "Invalid browser dimensions"
    );
    let bytes = Arc::<[u8]>::from(STANDARD.decode(data)?);
    ensure!(bytes.starts_with(&[255, 216, 255]), "Expected JPEG");
    let pixels = files::decode(bytes.clone())?;
    Ok(Some((bytes, pixels)))
}

impl Browser {
    fn new(task: bool) -> (Self, mpsc::Receiver<Command>) {
        let (tx, rx) = mpsc::sync_channel(24);
        (
            Self {
                id: Uuid::new_v4(),
                tx,
                _active: Arc::new(()),
                control: Arc::new(()),
                pending: None,
                ready: false,
                task,
                agent: false,
                protected: false,
                address: String::new(),
                size: (0, 0),
                image: None,
                recording: None,
                video: None,
            },
            rx,
        )
    }

    fn can_input(&self) -> bool {
        self.ready && self.pending.is_none() && !self.agent && !self.protected
    }

    fn input(&mut self, value: Value) -> bool {
        let handoff = value["type"] == "handoff";
        if handoff {
            if !self.ready
                || !self.task
                || self.pending.is_some()
                || self.protected
                || value["agent"].as_bool() != Some(!self.agent)
            {
                return false;
            }
            self.control = Arc::new(());
        } else if !self.can_input() {
            return false;
        }
        let command = Command {
            control: Arc::downgrade(&self.control),
            value,
        };
        if self.tx.try_send(command).is_err() {
            return false;
        }
        if handoff {
            self.pending = Some(!self.agent);
        }
        true
    }

    fn record(&mut self) {
        if !self.protected
            && self.recording.is_none()
            && self.video.is_none()
            && let Some((jpeg, _)) = &self.image
        {
            self.recording = Some(avi::Movie::new(self.size, jpeg));
        }
    }

    fn change_control(&mut self, agent: bool) {
        self.control = Arc::new(());
        self.pending = None;
        self.agent = agent;
    }

    fn receive(&mut self, frame: &Value, image: Option<(Arc<[u8]>, Pixels)>) {
        let address = string(&frame["url"]);
        let protected = frame["sensitive"] != false;
        let agent = frame["agent"] != false;
        if self.agent != agent
            || self.protected != protected
            || self.address != address
            || self.pending == Some(agent)
        {
            self.change_control(agent);
        }
        self.protected = protected;
        if self.protected || self.address != address {
            self.image = None;
        }
        if self.protected {
            self.recording = None;
            self.video = None;
        }
        self.address = if self.protected {
            String::new()
        } else {
            address.into()
        };
        if self.protected {
            return;
        }
        if let Some(image) = image {
            self.size = (
                frame["width"].as_u64().unwrap_or(0) as u32,
                frame["height"].as_u64().unwrap_or(0) as u32,
            );
            self.image = Some(image);
        }
        if let (Some(movie), Some((jpeg, _))) = (&mut self.recording, &self.image)
            && !movie.push(self.size, jpeg)
        {
            self.finish();
        }
    }

    fn finish(&mut self) {
        if let Some(movie) = self.recording.take() {
            self.video = movie.finish()
        }
    }
}

impl State {
    pub(crate) fn stop_code_streams(&mut self) {
        self.terminal = None;
        self.code_workspace.browser = None;
        self.code_workspace.playback = None;
        self.code_workspace.join = None;
        self.code_workspace.address = TextEdit::default();
        self.code_workspace.keyboard = TextEdit::default();
    }

    fn browser_input(&mut self, data: Value) {
        if let Some(b) = &mut self.code_workspace.browser {
            if !b.input(data) {
                self.notice = "Browser input was not sent.".into();
            } else if b.pending.is_some() {
                self.code_workspace.keyboard = TextEdit::default();
            }
        }
    }

    fn browser_event(&mut self, id: Uuid, event: &Value, image: Option<(Arc<[u8]>, Pixels)>) {
        let c = &mut self.code_workspace;
        let Some(b) = c.browser.as_mut().filter(|b| b.id == id) else {
            return;
        };
        let before = Arc::downgrade(&b.control);
        match event["type"].as_str() {
            Some("ready") => b.ready = true,
            Some("control") => b.change_control(event["agent"] != false),
            Some("error") => {
                b.change_control(b.agent);
                self.notice = "Browser command refused. Check control and task permissions.".into();
            }
            Some("frame") => {
                let old = b.address.clone();
                b.receive(event, image);
                if old != b.address || b.protected {
                    c.address = TextEdit::new(&b.address)
                }
            }
            _ => return,
        }
        if before.strong_count() == 0 {
            c.keyboard = TextEdit::default();
        }
    }

    fn start_browser(&mut self, task: bool) {
        let (Some(api), Some(handle), Some(t)) = (
            self.api.clone(),
            self.handle.clone(),
            self.code_workspace.project.clone(),
        ) else {
            return;
        };
        if t.team != self.team || self.code_workspace.browser.is_some() {
            return;
        }
        let (browser, rx) = Browser::new(task);
        let id = browser.id;
        let weak = Arc::downgrade(&browser._active);
        self.code_workspace.browser = Some(browser);
        let dark = self.dark;
        std::thread::spawn(move || {
            let result = (|| -> Result<()> {
                let mut url = reqwest::Url::parse(api.conversation_origin())?;
                url.query_pairs_mut()
                    .append_pair("tab", &id.to_string())
                    .append_pair("profile", if task { "task" } else { "private" })
                    .append_pair("expectedWorkspace", &t.binding.to_string());
                let path = format!(
                    "/streams/teams/{}/project-browser/{}?{}",
                    t.team,
                    t.sid,
                    url.query().unwrap_or_default()
                );
                if weak.strong_count() == 0 {
                    return Ok(());
                }
                let mut socket = api.workspace_socket(&path)?;
                let MaybeTlsStream::Rustls(tls) = socket.get_mut() else {
                    anyhow::bail!("Expected encrypted stream")
                };
                tls.sock.set_read_timeout(Some(Duration::from_millis(40)))?;
                tls.sock.set_write_timeout(Some(Duration::from_secs(3)))?;
                pump(socket, rx, weak, dark, |event, image| {
                    let (ack, drawn) = mpsc::sync_channel(1);
                    handle.update(move |s, _| {
                        s.browser_event(id, &event, image);
                        let _ = ack.send(());
                    });
                    drawn.recv_timeout(Duration::from_secs(4)).is_ok()
                })
            })();
            handle.update(move |s, _| {
                if s.code_workspace
                    .browser
                    .as_ref()
                    .is_some_and(|b| b.id == id)
                {
                    s.code_workspace.browser = None;
                    s.code_workspace.keyboard = TextEdit::default();
                    s.code_workspace.address = TextEdit::default();
                    if result.is_err() {
                        s.notice = "Browser disconnected. Reopen the task to retry.".into()
                    }
                }
            })
        });
    }
}

fn pump(
    mut socket: client::Socket,
    rx: mpsc::Receiver<Command>,
    weak: std::sync::Weak<()>,
    dark: bool,
    mut deliver: impl FnMut(Value, Option<(Arc<[u8]>, Pixels)>) -> bool,
) -> Result<()> {
    let mut ready = false;
    let mut last = Instant::now();
    let mut received = Instant::now();
    while weak.strong_count() > 0 {
        if let Ok(cmd) = rx.try_recv()
            && let Some(cmd) = cmd.current()
            && weak.strong_count() > 0
        {
            socket.send(cmd.to_string().into())?;
        }
        ensure!(
            received.elapsed() < Duration::from_secs(20),
            "No browser response"
        );
        if ready && last.elapsed() >= Duration::from_millis(180) {
            socket.send(json!({"type":"capture"}).to_string().into())?;
            last = Instant::now();
        }
        let message = match socket.read() {
            Err(tungstenite::Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) =>
            {
                continue;
            }
            other => other?,
        };
        ensure!(
            !message.is_close() && message.len() <= 8 * 1024 * 1024,
            "Browser disconnected"
        );
        if !message.is_text() {
            continue;
        }
        received = Instant::now();
        let mut event: Value = serde_json::from_str(message.to_text()?)?;
        let image = match event["type"].as_str() {
            Some("ready") => {
                ready = true;
                socket.send(
                    json!({"type":"resize","width":1024,"height":640,"dark":dark,"mobile":false})
                        .to_string()
                        .into(),
                )?;
                None
            }
            Some("control" | "error") => None,
            Some("frame") => decode_frame(&mut event)?,
            _ => continue,
        };
        if !deliver(event, image) {
            break;
        }
    }
    let _ = socket.send(json!({"type":"end"}).to_string().into());
    let _ = socket.close(None);
    Ok(())
}

fn navigate(s: &mut State) {
    let address = s.code_workspace.address.text.trim();
    if let Ok(url) = reqwest::Url::parse(address)
        && matches!(url.scheme(), "http" | "https")
        && url.username().is_empty()
        && url.password().is_none()
        && address.len() <= 4096
    {
        s.browser_input(json!({"type":"navigate","url":address}))
    } else {
        s.notice = "Enter an HTTP or HTTPS address without credentials.".into()
    }
}

pub(super) fn render(s: &State, p: &Palette, w: f32, h: f32) -> El {
    let c = &s.code_workspace;
    let Some(b) = &c.browser else {
        return stack()
            .child(label(
                tr("Open a browser on the project computer."),
                14.,
                500.,
                p.ink,
            ))
            .child(crate::preview::local_form(s, p))
            .child(
                controls()
                    .child(p.button("Private browser", |s| s.start_browser(false)))
                    .child(p.button("Task browser", |s| s.start_browser(true))),
            );
    };
    let mut bar = controls().child(p.button("End browser", |s| s.stop_code_streams()));
    if !b.ready {
        return stack()
            .child(bar)
            .child(label(tr("Connecting…"), 13., 500., p.muted));
    }
    if b.pending.is_some() {
        bar = bar.child(label(tr("Waiting for control…"), 13., 500., p.muted));
    } else if b.task && !b.protected {
        let agent = b.agent;
        bar = bar.child(p.button(
            if agent {
                "Take back control"
            } else {
                "Give control to agent"
            },
            move |s| s.browser_input(json!({"type":"handoff","agent":!agent})),
        ));
    }
    if b.protected {
        return stack()
            .child(bar)
            .child(label(tr("Protected page hidden"), 13., 500., p.muted));
    }
    if b.can_input() {
        for (name, kind) in [
            ("Back", "back"),
            ("Forward", "forward"),
            ("Reload", "reload"),
        ] {
            bar = bar.child(p.button(name, move |s| s.browser_input(json!({"type":kind}))));
        }
        bar = bar
            .child(field(
                s,
                p,
                "project-url",
                "https://",
                |c| &c.address,
                |c| &mut c.address,
            ))
            .child(p.button("Go", navigate));
    }
    let mut root = stack().child(bar);
    if let Some((jpeg, image)) = &b.image {
        let (width, height) = b.size;
        if width == 0 || height == 0 {
            return root;
        }
        let scale = ((w - 48.).max(1.) / width as f32).min((h - 274.).max(1.) / height as f32);
        let mut frame = el()
            .size(width as f32 * scale, height as f32 * scale)
            .pixels_fit(image, SurfaceFit::Fit)
            .key("browser-frame");
        if b.can_input() {
            frame = frame
                .on_press(move |s: &mut State, tx: &mut Tx| {
                    if let Some(point) = tx.press_point() {
                        s.browser_input(json!({"type":"click","x":point.x/scale,"y":point.y/scale}))
                    }
                })
                .on_wheel(move |s: &mut State, e, _| {
                    s.browser_input(json!({
                        "type":"scroll","x":width/2,"y":height/2,
                        "dx":e.dx.clamp(-8192.,8192.),"dy":e.dy.clamp(-8192.,8192.)
                    }));
                    true
                });
        }
        root = root.child(stack().center().child(frame));
        let save_capture = |label, name: &str, bytes: Arc<[u8]>| {
            transfers::destination(
                &b.control,
                p,
                label,
                name,
                move |_| Ok(bytes.clone()),
                false,
            )
        };
        let mut tools = controls().child(save_capture("Screenshot", "preview.jpg", jpeg.clone()));
        if let Some(video) = &b.video {
            tools = tools
                .child(save_capture("Save video", "preview.avi", video.clone()))
                .child(p.button("Discard video", |s| {
                    if let Some(b) = &mut s.code_workspace.browser {
                        b.video = None
                    }
                }));
        } else if b.recording.is_some() {
            tools = tools.child(p.button("Stop recording", |s| {
                if let Some(b) = &mut s.code_workspace.browser {
                    b.finish()
                }
            }));
        } else {
            tools = tools.child(p.button("Record preview", |s| {
                if let Some(b) = &mut s.code_workspace.browser {
                    b.record()
                }
            }));
        }
        if b.can_input() {
            let keyboard = field(
                s,
                p,
                "browser-input",
                "Type on page",
                |c| &c.keyboard,
                |c| &mut c.keyboard,
            );
            tools = tools.child(keyboard).child(p.button("Type", |s| {
                let text = &s.code_workspace.keyboard.text;
                if text.is_empty() || text.len() > 4096 {
                    s.notice = "Enter up to 4096 bytes of text.".into();
                    return;
                }
                let data = json!({"type":"text","text":text});
                if s.code_workspace
                    .browser
                    .as_mut()
                    .is_some_and(|b| b.input(data))
                {
                    s.code_workspace.keyboard = TextEdit::default();
                } else {
                    s.notice = "Browser input was not sent.".into();
                }
            }));
            for key in ["Enter", "Tab", "Backspace", "Escape"] {
                tools = tools.child(p.button(key, move |s| {
                    s.browser_input(json!({
                        "type":"key","key":key,
                        "shift":false,"meta":false,"alt":false,"control":false
                    }))
                }));
            }
        }
        root = root.child(tools);
    }
    root
}

#[cfg(test)]
#[path = "browser/tests.rs"]
mod tests;
