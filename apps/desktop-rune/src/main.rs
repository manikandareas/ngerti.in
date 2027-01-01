#![forbid(unsafe_code)]
mod account;
mod attachment;
mod client;
mod code;
mod computer;
mod conversations;
mod design;
mod integrations;
mod productivity;
mod transcript;
mod turn;
#[cfg(test)]
use turn::approval_message;
mod i18n;
mod media;
mod platform;
#[cfg(target_os = "macos")]
mod preview;
mod terminal;
mod view;
mod workspace;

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
    connection: client::server::Connection,
    portraits: design::Portraits,
    api: Option<Workspace>,
    platform: platform::Platform,
    account: account::Account,
    conversations: conversations::Conversations,
    transcript: transcript::Transcript,
    turn: turn::Turn,
    computer: computer::Computer,
    productivity: productivity::Productivity,
    integrations: integrations::Integrations,
    code_workspace: code::CodeWorkspace,
    nav: workspace::Navigation,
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
            connection: Default::default(),
            portraits: Default::default(),
            api: None,
            platform: Default::default(),
            account: Default::default(),
            conversations: Default::default(),
            transcript: Default::default(),
            turn: Default::default(),
            computer: Default::default(),
            productivity: Default::default(),
            integrations: Default::default(),
            code_workspace: Default::default(),
            nav: Default::default(),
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
                match result {
                    Ok(apply) => apply(s),
                    Err(e) if !s.user.is_empty() && client::session_expired(&e) => {
                        s.expire_session()
                    }
                    Err(e) => {
                        s.notice = e.to_string();
                    }
                }
            })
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
        self.save_workspace();
        if let Some(path) = self.draft_file() {
            self.save_later(path, Draft::capture(&self.edit));
        }
    }
    fn save_later(&self, path: PathBuf, snapshot: impl Serialize + Send + 'static) {
        let handle = self.handle.clone();
        let owner = self.user.clone();
        let team = self.team.clone();
        queue_write(move || {
            if let Err(e) = save_json(&path, &snapshot) {
                eprintln!("Could not save workspace state: {}", e.kind());
                if let Some(handle) = handle {
                    handle.update(move |s, _| {
                        if s.user == owner && s.team == team {
                            s.notice = i18n::tr("Could not save changes.").into();
                        }
                    });
                }
            }
        });
    }
    fn close_code(&mut self) {
        self.stop_code_streams();
        #[cfg(target_os = "macos")]
        {
            self.preview = None
        }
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

// Serialize snapshots so older writes cannot overwrite a more recent draft or tab layout.
fn queue_write(job: impl FnOnce() + Send + 'static) {
    use std::sync::{OnceLock, mpsc};
    type Job = Box<dyn FnOnce() + Send>;
    static WRITER: OnceLock<mpsc::SyncSender<Job>> = OnceLock::new();
    let writer = WRITER.get_or_init(|| {
        let (tx, rx) = mpsc::sync_channel::<Job>(16);
        std::thread::spawn(move || {
            for write in rx {
                write()
            }
        });
        tx
    });
    if let Err(job) = writer.send(Box::new(job)) {
        job.0();
    }
}

fn flush_writes() {
    let (tx, rx) = std::sync::mpsc::channel();
    queue_write(move || {
        let _ = tx.send(());
    });
    let _ = rx.recv();
}

fn save_json(path: &std::path::Path, value: &impl Serialize) -> std::io::Result<()> {
    let temp = path.with_extension(Uuid::new_v4().to_string());
    let mut options = std::fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options.create_new(true).write(true).open(&temp)?;
    let result = (|| {
        serde_json::to_writer(&file, value)?;
        file.sync_all()?;
        std::fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(temp);
    }
    result
}

fn scene(s: &mut State) {
    s.dark = false;
    s.nav.system = false;
    s.user = "local".into();
    s.team = "fixture".into();
    s.sample_team = Some(s.team.clone());
    s.teams = vec![json!({"id":"fixture","name":"Orbit Lab"})];
    s.rows = vec![
        json!({"sessionId":"one","title":"Dara","lastMessage":{"text":"Please check the launch notes."}}),
        json!({"sessionId":"two","title":"Bily","lastMessage":{"text":"Getting started"}}),
    ];
    s.nav.activate("one");
    s.chat = json!({"sessionId":"one","title":"Dara","messages":[message("Please check the launch notes.")]});
}
fn main() {
    let spec = AppSpec {
        families: (design::SANS, "ui-monospace"),
        poll: Some(platform::poll),
        on_key: Some(platform::on_key),
        min_size: Some((720., 500.)),
        scenes: &[
            ("paper", scene),
            ("ink", |s| {
                scene(s);
                s.dark = true
            }),
            ("search", |s| {
                scene(s);
                s.toggle_search();
            }),
            ("dock", |s| {
                scene(s);
                s.new_tab();
            }),
            ("settings", |s| {
                scene(s);
                s.nav.settings = true;
            }),
            ("preferences", |s| {
                scene(s);
                s.open_preferences();
            }),
            ("preferences-zoom", |s| {
                scene(s);
                s.platform.set_zoom(200);
                s.open_preferences();
            }),
            ("details", |s| {
                scene(s);
                s.toggle_secondary();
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
    let (connection, notice) = if root.is_none() && !rune::is_headless() {
        match client::server::Connection::load() {
            Ok(profile) => (profile, String::new()),
            Err(e) => (Default::default(), e.to_string()),
        }
    } else {
        Default::default()
    };
    let window_root = root
        .clone()
        .filter(|root| Workspace::validate_root(root).is_ok())
        .or_else(|| connection.home.clone());
    let app = app.init(move || State {
        handle: Some(handle),
        root,
        connection,
        notice,
        dark: true,
        ..Default::default()
    });
    #[cfg(target_os = "macos")]
    let app = app.titlebar(rune::Titlebar::new(48.)).chrome(rune::Chrome {
        full_size_content: true,
        traffic_lights: Some((19., 24.)),
        drag_regions: true,
    });
    platform::run(app, window_root.as_deref());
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
