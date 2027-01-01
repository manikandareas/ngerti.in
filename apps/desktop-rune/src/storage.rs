//! Ordered local state. Network workers wait for the message ID
//! to reach disk before submitting a draft, including a queued message.
use super::*;
use desktop_core::profile;
use std::{
    path::Path,
    sync::{OnceLock, mpsc},
};

type FileJob = Box<dyn FnOnce() + Send>;

// A single writer preserves the order of a draft, its acknowledgement and
// the next edit. A team switch can retire the network scope immediately.
#[derive(Default)]
struct Storage(OnceLock<mpsc::SyncSender<FileJob>>);
static WRITER: Storage = Storage(OnceLock::new());

pub(super) fn flush_writes() {
    let _ = WRITER.flush().wait();
}

pub(super) struct Saved(mpsc::Receiver<bool>);

impl Saved {
    pub(super) fn wait(self) -> Result<()> {
        ensure!(self.0.recv() == Ok(true), "Could not save the local draft.");
        Ok(())
    }

    pub(super) fn before_send(self) -> Result<()> {
        self.wait().context(NotSent)
    }
}

impl Storage {
    fn queue(&self, job: impl FnOnce() -> Result<()> + Send + 'static) -> Saved {
        let writer = self.0.get_or_init(|| {
            let (tx, rx) = mpsc::sync_channel::<FileJob>(8);
            std::thread::spawn(move || {
                for job in rx {
                    job();
                }
            });
            tx
        });
        let (done, result) = mpsc::channel();
        let _ = writer.send(Box::new(move || {
            let ok = job().is_ok();
            if !ok {
                eprintln!("Could not save local workspace state.");
            }
            let _ = done.send(ok);
        }));
        Saved(result)
    }

    pub(super) fn flush(&self) -> Saved {
        self.queue(|| Ok(()))
    }
}

#[derive(Debug)]
pub(super) struct NotSent;

impl std::fmt::Display for NotSent {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Could not save the draft. The message was not sent.")
    }
}

fn draft_name(owner: &str, team: &str, sid: &str) -> String {
    format!(
        "draft-{}.json",
        profile::scope_key(owner, &profile::scope_key(team, sid))
    )
}

pub(super) fn load(home: &Path, owner: &str, team: &str, sid: &str) -> Result<Draft> {
    let name = draft_name(owner, team, sid);
    let bytes = match desktop_core::files::read_beneath(home, Path::new(&name), 4 * 1024 * 1024) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            // The previous client used the three identifiers directly in the filename.
            let old = format!("draft-{owner}-{team}-{sid}.json");
            match desktop_core::files::read_beneath(home, Path::new(&old), 4 * 1024 * 1024) {
                Ok(bytes) => bytes,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Draft::default()),
                Err(_) => anyhow::bail!("Could not open the saved draft."),
            }
        }
        Err(_) => anyhow::bail!("Could not open the saved draft."),
    };
    serde_json::from_slice(&bytes).context("Could not restore the saved draft.")
}

impl State {
    pub(super) fn save_later(
        &self,
        path: PathBuf,
        value: impl Serialize + Send + 'static,
    ) -> Saved {
        let handle = self.handle.clone();
        let generation = self.generation;
        WRITER.queue(move || {
            let result = profile::write_private(&path, &value);
            if result.is_err()
                && let Some(handle) = handle
            {
                handle.update(move |s, _| {
                    if s.generation == generation {
                        s.notice = i18n::tr("Could not save changes.").into();
                    }
                });
            }
            result
        })
    }

    pub(super) fn save(&self) {
        self.save_workspace();
        self.save_draft();
    }

    pub(super) fn current_draft(&self) -> Draft {
        let mut draft = Draft::capture(&self.edit);
        draft.unconfirmed = self.unconfirmed.clone();
        draft.waiting = self.turn.waiting.clone();
        draft
    }

    pub(super) fn save_draft(&self) -> Saved {
        if let (Some(root), Ok(sid)) = (&self.root, id(&self.chat["sessionId"])) {
            let draft = self.current_draft();
            if !self.publish_draft(sid, &draft) {
                // A background window can close after another editor took over.
                // Skip its stale write and fail any send waiting on that write.
                let (done, result) = mpsc::channel();
                let _ = done.send(false);
                return Saved(result);
            }
            self.save_later(root.join(draft_name(&self.user, &self.team, sid)), draft)
        } else {
            WRITER.flush()
        }
    }

    pub(super) fn submission_failed(&mut self, error: anyhow::Error) {
        self.unconfirmed = None;
        self.turn.waiting = None;
        self.notice = error.to_string();
    }

    // A dropped connection can hide a successful admission. Keep the message ID
    // with the draft until the server acknowledges it, even across a restart.
    pub(super) fn track(&mut self, message: &Value) -> Saved {
        self.unconfirmed = message["id"].as_str().map(str::to_owned);
        if self.root.is_none() || id(&self.chat["sessionId"]).is_err() {
            return WRITER.queue(|| anyhow::bail!("Missing workspace draft location"));
        }
        self.save_draft()
    }
}

#[test]
fn a_pending_message_survives_reopening_only_its_original_thread() -> Result<()> {
    let home = std::env::temp_dir().join(format!("ngertiin-draft-{}", Uuid::new_v4()));
    profile::prepare_home(&home)?;
    let mut state = State {
        root: Some(home.clone()),
        user: "owner".into(),
        team: "orbit".into(),
        chat: json!({"sessionId":"chat"}),
        edit: TextEdit::new("日本"),
        ..State::default()
    };
    let saved = state.track(&json!({"id":"pending"}));
    state.team = "studio".into();
    state.edit = TextEdit::new("Another team");
    state.unconfirmed = None;
    state.save_draft().wait()?;
    saved.before_send()?;
    let draft = load(&home, "owner", "orbit", "chat")?;
    assert_eq!(draft.text, "日本");
    assert!(load(&home, "other", "orbit", "chat")?.text.is_empty());
    assert_eq!(draft.unconfirmed.as_deref(), Some("pending"));
    assert_eq!(load(&home, "owner", "studio", "chat")?.text, "Another team");
    assert!(load(&home, "owner", "orbit", "other")?.text.is_empty());
    state.team = "orbit".into();
    state.unconfirmed = None;
    state.edit = TextEdit::new("Next edit");
    state.save_draft().wait()?;
    let draft = load(&home, "owner", "orbit", "chat")?;
    assert!(draft.unconfirmed.is_none());
    assert_eq!(draft.text, "Next edit");
    std::fs::remove_dir_all(home)?;
    Ok(())
}

#[test]
fn a_failed_write_keeps_the_editor_available_without_submitting() {
    let mut state = State {
        root: Some(std::env::temp_dir().join(Uuid::new_v4().to_string())),
        team: "orbit".into(),
        chat: json!({"sessionId":"chat"}),
        edit: TextEdit::new("Keep this"),
        ..State::default()
    };
    let result = state.track(&message("Keep this")).before_send();
    state.submission_failed(result.unwrap_err());
    assert!(state.unconfirmed.is_none());
    assert_eq!(state.edit.text, "Keep this");
}
