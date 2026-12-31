#![forbid(unsafe_code)]
mod attachment;
mod client;
mod media;
#[cfg(target_os = "macos")]
mod preview;
mod terminal;
mod view;

use anyhow::{Context, Result, ensure};
use client::{Workspace, id, message};
use rune::{App, AppHandle, AppSpec, TextEdit};
use rune_kit::diff::{DiffMode, DiffState, FileDiff};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{path::PathBuf, time::Duration};
use uuid::Uuid;

#[derive(Default, Serialize, Deserialize)]
struct Draft {
    text: String,
    anchor: usize,
    focus: usize,
    mentions: Vec<(usize, usize, String)>,
}
impl Draft {
    fn capture(edit: &TextEdit) -> Self {
        Self {
            text: edit.text.clone(),
            anchor: edit.anchor,
            focus: edit.focus,
            mentions: edit
                .pills()
                .map(|(r, id)| (r.start, r.end, id.to_owned()))
                .collect(),
        }
    }
    fn restore(self) -> TextEdit {
        let mut edit = TextEdit::new(&self.text);
        for (start, end, id) in self.mentions {
            if let Some(label) = self.text.get(start..end) {
                edit.replace_with_pill(start..end, id, label)
            }
        }
        edit.set_selection(self.anchor, self.focus);
        edit
    }
}
const NOTES: &str = "Paper · Ink · 雪\n";
fn changes(value: &str) -> DiffState {
    let mut d = DiffState::new(vec![FileDiff::from_texts("notes.txt", NOTES, value)]);
    d.set_mode(DiffMode::Split);
    d
}
struct State {
    #[cfg(target_os = "macos")]
    preview: Option<preview::Preview>,
    handle: Option<AppHandle<Self>>,
    root: Option<PathBuf>,
    api: Option<Workspace>,
    email: TextEdit,
    code: TextEdit,
    requested: bool,
    user: String,
    sample_team: Option<String>,
    teams: Vec<Value>,
    team: String,
    rows: Vec<Value>,
    chat: Value,
    edit: TextEdit,
    dark: bool,
    busy: bool,
    notice: String,
    partial: String,
    stream: String,
    reconnect: std::sync::Arc<std::sync::atomic::AtomicBool>,
    approval: Option<Value>,
    pending: Option<Value>,
    terminal: Option<terminal::Terminal>,
    media: Option<media::Media>,
    editor: Option<TextEdit>,
    diff: DiffState,
    original: String,
    attachment: Option<PathBuf>,
    upload: Option<Value>,
    queue_busy: bool,
    generation: u64,
}
impl Default for State {
    fn default() -> Self {
        Self {
            #[cfg(target_os = "macos")]
            preview: None,
            handle: None,
            root: None,
            api: None,
            email: TextEdit::default(),
            code: TextEdit::default(),
            requested: false,
            user: String::new(),
            sample_team: None,
            teams: vec![],
            team: String::new(),
            rows: vec![],
            chat: Value::Null,
            edit: TextEdit::default(),
            dark: false,
            busy: false,
            notice: String::new(),
            partial: String::new(),
            stream: String::new(),
            reconnect: Default::default(),
            approval: None,
            pending: None,
            terminal: None,
            media: None,
            editor: None,
            diff: changes(NOTES),
            original: NOTES.into(),
            attachment: None,
            upload: None,
            queue_busy: false,
            generation: 0,
        }
    }
}

type Update = Box<dyn FnOnce(&mut State) + Send>;
impl State {
    fn run(
        &mut self,
        job: impl FnOnce(Workspace, AppHandle<State>) -> Result<Update> + Send + 'static,
    ) {
        if self.busy || self.queue_busy {
            return;
        }
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        self.busy = true;
        self.generation += 1;
        let generation = self.generation;
        self.notice.clear();
        std::thread::spawn(move || {
            let result = job(api, handle.clone());
            handle.update(move |s, _| {
                if s.generation != generation {
                    return;
                }
                s.busy = false;
                s.approval = None;
                s.stream.clear();
                s.partial.clear();
                match result {
                    Ok(apply) => apply(s),
                    Err(e) => {
                        s.notice = e.to_string();
                        s.pending = None
                    }
                }
            })
        });
    }
    fn start(&mut self) {
        let Some(root) = self.root.as_ref() else {
            return;
        };
        let root = root.clone();
        let Some(handle) = self.handle.clone() else {
            return;
        };
        self.busy = true;
        std::thread::spawn(move || {
            let result = Workspace::open(&root);
            handle.update(move |s, _| {
                s.busy = false;
                match result {
                    Ok(api) => {
                        s.api = Some(api);
                        s.restore()
                    }
                    Err(e) => s.notice = e.to_string(),
                }
            })
        });
    }
    fn restore(&mut self) {
        self.run(|api, _| {
            let user = match api.get("/auth/me") {
                Ok(v) => v,
                Err(e) if e.to_string().contains("401 Unauthorized") => {
                    return Ok(Box::new(|_| {}));
                }
                Err(e) => return Err(e),
            };
            Self::enter(api, user)
        });
    }
    fn login(&mut self) {
        let email = self.email.text.trim().to_owned();
        if !email.ends_with("@example.test") {
            self.notice = "Use a disposable @example.test account.".into();
            return;
        }
        let code = self.code.text.trim().to_owned();
        let verify = self.requested;
        self.run(move |api, _| {
            if !verify {
                api.post("/auth/email/request-code", json!({"email":email}))?;
                return Ok(Box::new(|s| s.requested = true));
            }
            let user = api.login(&email, &code)?;
            Self::enter(api, user)
        });
    }
    fn enter(api: Workspace, user: Value) -> Result<Update> {
        let owner = id(&user["id"])?.to_owned();
        let teams = api.get("/teams")?["teams"]
            .as_array()
            .context("Missing teams")?
            .clone();
        for team in &teams {
            id(&team["id"])?;
        }
        Ok(Box::new(move |s| {
            s.user = owner;
            // Only the fixture owner in the seeded workspace can read the shared sample directory.
            if user["email"] == "rune@example.test" {
                s.sample_team = teams
                    .iter()
                    .find(|t| t["name"] == "Orbit Lab")
                    .and_then(|t| t["id"].as_str())
                    .map(str::to_owned);
            }
            s.teams = teams;
            s.dark = s
                .root
                .as_ref()
                .and_then(|p| std::fs::read(p.join(format!("theme-{}", s.user))).ok())
                .is_none_or(|b| b != b"paper");
            s.code = TextEdit::default();
            s.requested = false;
            let saved = s
                .root
                .as_ref()
                .and_then(|p| std::fs::read_to_string(p.join(format!("rune-{}", s.user))).ok());
            let team = saved
                .as_deref()
                .and_then(|v| v.split_once('/'))
                .map(|x| x.0)
                .unwrap_or_default();
            if let Some(t) = s
                .teams
                .iter()
                .find(|t| t["id"] == team)
                .or_else(|| s.teams.first())
            {
                s.select_team(t["id"].as_str().unwrap().to_owned());
            } else {
                s.notice = "Create a workspace in the reference client first.".into()
            }
        }))
    }
    fn theme(&mut self) {
        self.dark = !self.dark;
        if let Some(root) = &self.root
            && std::fs::write(
                root.join(format!("theme-{}", self.user)),
                if self.dark { "ink" } else { "paper" },
            )
            .is_err()
        {
            self.notice = "Theme could not be saved.".into()
        }
    }
    fn sign_out(&mut self) {
        self.close_code();
        self.save();
        self.run(|api, _| {
            api.sign_out()?;
            Ok(Box::new(|s| {
                *s = Self {
                    root: s.root.take(),
                    handle: s.handle.take(),
                    dark: s.dark,
                    ..Default::default()
                };
                s.start();
            }))
        })
    }
    fn select_team(&mut self, team: String) {
        if self.busy || self.queue_busy || team.is_empty() {
            return;
        }
        self.close_code();
        self.attachment = None;
        self.upload = None;
        self.save();
        self.chat = Value::Null;
        self.rows.clear();
        self.edit = TextEdit::default();
        self.approval = None;
        self.team = team.clone();
        self.run(move |api, _| {
            let rows = api.chats(&team)?;
            Ok(Box::new(move |s| {
                s.rows = rows;
                let saved = s
                    .root
                    .as_ref()
                    .and_then(|p| std::fs::read_to_string(p.join(format!("rune-{}", s.user))).ok());
                let selected = s
                    .rows
                    .iter()
                    .find(|r| {
                        saved.as_deref()
                            == Some(&format!("{}/{}", team, r["sessionId"].as_str().unwrap()))
                    })
                    .or_else(|| s.rows.first());
                if let Some(r) = selected {
                    s.open(r["sessionId"].as_str().unwrap().to_owned())
                }
            }))
        });
    }
    fn draft_file(&self) -> Option<PathBuf> {
        Some(self.root.as_ref()?.join(format!(
            "draft-{}-{}-{}.json",
            self.user,
            self.team,
            self.chat["sessionId"].as_str()?
        )))
    }
    fn save(&self) {
        if let Some(path) = self.draft_file()
            && let Err(e) = save_draft(&path, &self.edit)
        {
            eprintln!("Draft save failed: {}", e.kind())
        }
    }
    fn open(&mut self, sid: String) {
        if self.busy || self.queue_busy {
            return;
        }
        self.save();
        let team = self.team.clone();
        self.run(move |api, _| {
            let chat = api.thread(&team, &sid)?;
            Ok(Box::new(move |s| {
                s.chat = chat;
                s.approval = None;
                s.attachment = None;
                s.upload = None;
                s.edit = s
                    .draft_file()
                    .and_then(|p| std::fs::read(p).ok())
                    .and_then(|b| serde_json::from_slice::<Draft>(&b).ok())
                    .unwrap_or_default()
                    .restore();
                if let Some(root) = &s.root
                    && std::fs::write(
                        root.join(format!("rune-{}", s.user)),
                        format!("{team}/{sid}"),
                    )
                    .is_err()
                {
                    s.notice = "Could not save the active conversation.".into()
                }
            }))
        });
    }
    fn close_code(&mut self) {
        #[cfg(target_os = "macos")]
        {
            self.preview = None
        }
        self.terminal = None;
        self.media = None;
        self.editor = None;
    }
    fn show_code(&mut self) {
        self.terminal = None;
        if self.sample_team.as_ref() != Some(&self.team) || self.editor.is_some() || self.busy {
            return;
        }
        let Some(root) = &self.root else { return };
        let path = root.join("Project/notes.txt");
        match read_notes(&path) {
            Ok(text) => {
                self.diff = changes(&text);
                self.editor = Some(TextEdit::new(&text));
                self.original = text
            }
            Err(e) => self.notice = e.to_string(),
        }
    }
    fn save_code(&mut self) {
        let (Some(root), Some(edit)) = (&self.root, &self.editor) else {
            return;
        };
        let path = root.join("Project/notes.txt");
        if !read_notes(&path).is_ok_and(|data| data == self.original) {
            self.notice = "File changed on disk. Reopen it before saving.".into();
            return;
        }
        let temporary = path.with_extension(Uuid::new_v4().to_string());
        match std::fs::write(&temporary, &edit.text)
            .and_then(|()| std::fs::rename(temporary, &path))
        {
            Ok(()) => {
                self.original = edit.text.clone();
                self.notice = "Saved notes.txt".into()
            }
            Err(_) => self.notice = "Could not save notes.txt.".into(),
        }
    }
    fn attach(&mut self, path: PathBuf) {
        if self.sample_team.as_ref() != Some(&self.team)
            || self.queue_busy
            || self.busy
            || self.chat.is_null()
            || self.chat["readOnly"] == true
        {
            return;
        }
        let Some(root) = self.root.clone() else {
            return;
        };
        self.attachment = Some(path.clone());
        self.upload = None;
        let team = self.team.clone();
        self.run(move |api, _| {
            let (name, data) = attachment::pack(&root, &path)?;
            let upload = api.upload(&team, &name, data)?;
            Ok(Box::new(move |s| s.upload = Some(upload)))
        })
    }
    fn submit(&mut self) {
        if self.queue_busy
            || self.api.is_none()
            || self.edit.is_composing()
            || self.chat["readOnly"] == true
            || self.approval.is_some()
        {
            return;
        }
        if self.busy {
            if !self.stream.is_empty() && !self.partial.is_empty() {
                self.enqueue()
            }
            return;
        }
        if self.edit.text.trim().is_empty() && self.upload.is_none() {
            return;
        }
        if self.attachment.is_some() && self.upload.is_none() {
            self.notice = "Retry or remove the attachment first.".into();
            return;
        }
        let Ok(sid) = id(&self.chat["sessionId"]).map(str::to_owned) else {
            return;
        };
        let team = self.team.clone();
        let mut msg = message(&self.edit.text);
        if let Some(data) = &self.upload {
            msg["parts"]
                .as_array_mut()
                .unwrap()
                .push(json!({"type":"data-attachment","data":data}))
        }
        self.pending = Some(msg.clone());
        if self.chat["kind"] == "channel" {
            let mut payload = channel_payload(&self.edit, &msg["id"]);
            if let Some(upload) = &self.upload {
                payload["upload"] = upload["groupId"].clone()
            }
            let bot = self.chat["agentSessionIds"]
                .as_array()
                .and_then(|ids| ids.first())
                .filter(|_| self.chat["group"] != true)
                .and_then(Value::as_str)
                .map(str::to_owned);
            self.run(move |api, handle| {
                let reader = bot.and_then(|bot| api.previews(&team, &sid, bot).ok());
                api.post(
                    &format!("/agent/conversations/{sid}/channel-messages?teamId={team}"),
                    payload,
                )?;
                handle.update(|s, _| s.accept());
                let mut chat = api.thread(&team, &sid)?;
                for _ in 0..24 {
                    if let Some(preview) = reader.as_ref().and_then(|r| r.try_iter().last()) {
                        handle.update(move |s, _| s.partial = preview)
                    }
                    let messages = chat["messages"]
                        .as_array()
                        .context("Missing channel messages")?;
                    if let Some(i) = messages.iter().position(|v| v["id"] == msg["id"])
                        && messages[i + 1..]
                            .iter()
                            .any(|v| v["metadata"]["sender"]["type"] == "agent")
                    {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(250));
                    chat = api.thread(&team, &sid)?;
                }
                Ok(Box::new(move |s| s.settle(chat)))
            })
        } else {
            self.task(msg, false)
        }
    }
    fn accept(&mut self) {
        self.edit = TextEdit::default();
        self.attachment = None;
        self.upload = None;
        self.save()
    }
    fn settle(&mut self, chat: Value) {
        if let Some(row) = self
            .rows
            .iter_mut()
            .find(|r| r["sessionId"] == chat["sessionId"])
        {
            row["lastMessage"] = chat["lastMessage"].clone()
        }
        self.chat = chat;
        self.pending = None;
    }
    fn turn(&self, msg: Value) -> Value {
        let mut body = json!({"teamId":self.team,"id":self.chat["sessionId"],"streamId":Uuid::new_v4().to_string(),"messages":[msg],"clientCapabilities":{"serverQueue":true}});
        for key in ["agentRuntime", "runtimeId"] {
            if self.chat[key].is_string() {
                body[key] = self.chat[key].clone()
            }
        }
        body
    }
    fn enqueue(&mut self) {
        if self.queue_busy || self.edit.text.trim().is_empty() {
            return;
        }
        let Some(api) = self.api.clone() else { return };
        let Some(handle) = self.handle.clone() else {
            return;
        };
        let body = self.turn(message(&self.edit.text));
        self.queue_busy = true;
        std::thread::spawn(move || {
            let mut queued = false;
            let result = api.stream(&body, |frame| queued |= frame["type"] == "queued");
            handle.update(move |s, _| {
                if s.chat["sessionId"] != body["id"] || s.team != body["teamId"] {
                    return;
                }
                s.queue_busy = false;
                match result {
                    Ok(()) => {
                        s.accept();
                        s.notice = if queued {
                            "Queued"
                        } else {
                            "Sent. Refresh to see the reply."
                        }
                        .into()
                    }
                    Err(e) => s.notice = e.to_string(),
                }
            })
        });
    }
    fn task(&mut self, msg: Value, decision: bool) {
        let mut body = self.turn(msg);
        self.stream = body["streamId"].as_str().unwrap().to_owned();
        if decision {
            body["resumeReason"] = json!("approval-decision");
            body["continueAfterInterruption"] = json!(true)
        }
        self.reconnect = Default::default();
        let reconnect = self.reconnect.clone();
        self.run(move |api, handle| {
            let mut tools = std::collections::HashMap::new();
            let mut admitted = decision;
            api.stream_with_reconnect(&body, &reconnect, |frame| {
                let kind = frame["type"].as_str();
                if !admitted
                    && matches!(
                        kind,
                        Some(
                            "queued"
                                | "text-delta"
                                | "tool-input-available"
                                | "atlas-turn-complete"
                        )
                    )
                {
                    admitted = true;
                    handle.update(|s, _| s.accept());
                }
                if kind == Some("tool-input-available") {
                    if let Some(call) = frame["toolCallId"].as_str() {
                        tools.insert(call.to_owned(), frame);
                    }
                    return;
                }
                let tool = frame["toolCallId"]
                    .as_str()
                    .filter(|_| kind == Some("tool-approval-request"))
                    .and_then(|call| tools.remove(call));
                let stream = body["streamId"].clone();
                handle.update(move |s, _| {
                    if s.stream != stream {
                        return;
                    }
                    match frame["type"].as_str() {
                        Some("text-delta") => s.partial.push_str(
                            frame["delta"]
                                .as_str()
                                .or(frame["textDelta"].as_str())
                                .unwrap_or_default(),
                        ),
                        Some("queued") => s.notice = "Queued".into(),
                        Some("fixture-resumed") => s.notice = "Stream resumed".into(),
                        Some("tool-approval-request") => {
                            if let Some(tool) =
                                tool.filter(|t| approval_message(t, &frame, false).is_ok())
                            {
                                s.approval = Some(json!({"tool":tool,"request":frame}))
                            } else {
                                s.notice = "Unsupported approval. Stop this test run.".into()
                            }
                        }
                        _ => (),
                    }
                })
            })?;
            let chat = api.thread(id(&body["teamId"])?, id(&body["id"])?)?;
            Ok(Box::new(move |s| s.settle(chat)))
        })
    }
    fn stop(&mut self) {
        if self.stream.is_empty() {
            return;
        }
        let stream = self.stream.clone();
        let Some(api) = self.api.clone() else { return };
        let handle = self.handle.clone().unwrap();
        self.notice = "Stopping…".into();
        std::thread::spawn(move || {
            let result = api.post(&format!("/agent/chat/{stream}/abort"), json!({}));
            handle.update(move |s, _| {
                if s.stream == stream {
                    s.notice = if result
                        .is_ok_and(|r| matches!(r["status"].as_str(), Some("local" | "forwarded")))
                    {
                        "Stop requested"
                    } else {
                        "Stop unconfirmed"
                    }
                    .into()
                }
            });
        });
    }
    fn answer(&mut self, approved: bool) {
        let Some(a) = self.approval.take() else {
            return;
        };
        if self.stream.is_empty() || self.chat["canRespondToRun"] == false {
            return;
        }
        if let Ok(msg) = approval_message(&a["tool"], &a["request"], approved) {
            self.busy = false;
            self.task(msg, true)
        }
    }
}

fn read_notes(path: &std::path::Path) -> Result<String> {
    ensure!(
        path.canonicalize()? == path && path.is_file() && path.metadata()?.len() <= 1024 * 1024,
        "Invalid fixture file"
    );
    Ok(std::fs::read_to_string(path)?)
}
fn channel_payload(edit: &TextEdit, id: &Value) -> Value {
    let mut mentions = Vec::new();
    for (_, id) in edit.pills() {
        if !mentions.contains(&id) {
            mentions.push(id);
        }
    }
    let mut payload = json!({"text":edit.text,"id":id});
    if !mentions.is_empty() {
        payload["mentions"] = json!(mentions)
    }
    payload
}

fn approval_message(tool: &Value, request: &Value, approved: bool) -> Result<Value> {
    ensure!(
        tool["toolCallId"] == request["toolCallId"]
            && tool["toolName"] == "Read the fixture"
            && tool["input"] == json!({"path":"fixture.txt"}),
        "Unexpected test action"
    );
    for key in ["toolCallId", "approvalId"] {
        ensure!(
            request[key]
                .as_str()
                .is_some_and(|v| !v.is_empty() && v.len() <= 512),
            "Missing approval identifier"
        );
    }
    Ok(
        json!({"id":Uuid::new_v4().to_string(),"role":"assistant","parts":[{
            "type":"dynamic-tool","toolName":tool["toolName"],"state":"approval-responded","input":tool["input"],
            "toolCallId":request["toolCallId"],"approval":{"id":request["approvalId"],"approved":approved}
        }]}),
    )
}

fn save_draft(path: &std::path::Path, edit: &TextEdit) -> std::io::Result<()> {
    let temp = path.with_extension(Uuid::new_v4().to_string());
    let mut options = std::fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options.create_new(true).write(true).open(&temp)?;
    serde_json::to_writer(&file, &Draft::capture(edit))?;
    file.sync_all()?;
    std::fs::rename(temp, path)
}

fn scene(s: &mut State) {
    s.dark = false;
    s.user = "local".into();
    s.team = "fixture".into();
    s.sample_team = Some(s.team.clone());
    s.teams = vec![json!({"id":"fixture","name":"Orbit Lab"})];
    s.rows = vec![
        json!({"sessionId":"one","title":"Dara"}),
        json!({"sessionId":"two","title":"Bily"}),
    ];
    s.chat = json!({"sessionId":"one","title":"Dara","messages":[message("Please check the launch notes.")]});
}
fn main() {
    let spec = AppSpec {
        poll: Some(media::poll),
        scenes: &[
            ("paper", scene),
            ("ink", |s| {
                scene(s);
                s.dark = true
            }),
            ("code", |s| {
                scene(s);
                s.editor = Some(TextEdit::new("Paper · Ink · 雪景\n"));
                s.diff = changes("Paper · Ink · 雪景\n")
            }),
        ],
        ..AppSpec::new("Ngertiin Rune", (1280., 900.), State::default, view::render)
    };
    let app = App::new(spec);
    let handle = app.handle();
    let root = std::env::var_os("NGERTIIN_RUNE_FIXTURE").map(PathBuf::from);
    let mut app = app
        .init(move || State {
            handle: Some(handle),
            root,
            dark: true,
            ..Default::default()
        })
        .on_close(|s, _| s.save())
        .on_quit(|s, _| s.save());
    let ui = app.handle();
    app = app.on_ready(move |_| ui.update(|s, _| s.start()));
    #[cfg(target_os = "macos")]
    let app = app.titlebar(rune::Titlebar::new(48.)).chrome(rune::Chrome {
        full_size_content: true,
        traffic_lights: Some((19., 24.)),
        drag_regions: true,
    });
    app.run();
}

#[test]
fn draft_round_trip_preserves_selection_and_mention() {
    let mut e = TextEdit::default();
    e.insert_pill("agent-1", "@Dara");
    e.paste(" 雪");
    e.ime(&rune::Ime::Preedit("に".into(), None, vec![]));
    assert!(e.is_composing());
    assert!(!Draft::capture(&e).text.contains('に'));
    e.ime(&rune::Ime::Commit("日本".into()));
    assert_eq!(e.text, "@Dara 雪日本");
    e.undo();
    assert_eq!(e.text, "@Dara 雪");
    e.set_selection(e.text.len(), 6);
    let bytes = serde_json::to_vec(&Draft::capture(&e)).unwrap();
    let mut restored = serde_json::from_slice::<Draft>(&bytes).unwrap().restore();
    assert_eq!((restored.anchor, restored.focus), (e.anchor, e.focus));
    assert_eq!(
        channel_payload(&restored, &json!("test")),
        json!({"id":"test","text":"@Dara 雪","mentions":["agent-1"]})
    );
    restored.set_selection(restored.text.len(), restored.text.len());
    restored.insert_pill("agent-1", "@Dara");
    assert_eq!(
        channel_payload(&restored, &json!("test"))["mentions"],
        json!(["agent-1"])
    );
}

#[test]
fn only_the_expected_action_can_be_answered() {
    let mut tool =
        json!({"toolName":"Read the fixture","toolCallId":"call","input":{"path":"fixture.txt"}});
    let request = json!({"toolCallId":"call","approvalId":"acp:one"});
    assert_eq!(
        approval_message(&tool, &request, false).unwrap()["parts"][0]["approval"]["approved"],
        false
    );
    tool["input"]["path"] = json!("other.txt");
    assert!(approval_message(&tool, &request, true).is_err());
}

#[test]
fn recording_can_be_denied_or_discarded_without_accessing_a_device() {
    use rune::{Env, FakeMicrophone, MicPermission, Recorder, RecorderState, Runtime};
    let path = std::env::temp_dir().join(format!("ngertiin-discard-{}.wav", Uuid::new_v4()));
    let mut runtime = Runtime::new(
        (),
        |_, _| rune::el().size(48., 48.),
        (48., 48.),
        Env::default(),
    );
    runtime.frame(0.);
    let blocked =
        Recorder::to_file(&path).fake(FakeMicrophone::silence().permission(MicPermission::Denied));
    blocked.start();
    runtime.frame(0.1);
    assert!(!blocked.is_recording() && !path.exists());
    let rec = Recorder::to_file(&path).fake(FakeMicrophone::sine(440., 0.3));
    rec.start();
    runtime.frame(0.5);
    assert!(rec.is_recording() && rec.level().meter() > 0.);
    rec.cancel();
    assert_eq!(rec.state(), RecorderState::Idle);
    assert!(!path.exists());
}
