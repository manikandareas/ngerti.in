use super::*;
pub(crate) mod compose;
use crate::i18n::tr;
use std::time::Instant;

#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) struct Recipient {
    pub id: String,
    pub name: String,
    pub bot: bool,
    pub detail: String,
}

impl Recipient {
    pub fn person(row: &Value) -> Option<Self> {
        if row["deactivated"] == true {
            return None;
        }
        Some(Self {
            id: id(&row["id"]).ok()?.into(),
            name: row["name"]
                .as_str()
                .filter(|v| !v.is_empty())
                .or(row["email"].as_str())?
                .to_owned(),
            detail: row["username"]
                .as_str()
                .or(row["email"].as_str())
                .unwrap_or("")
                .to_owned(),
            bot: false,
        })
    }
    pub fn bot(row: &Value) -> Option<Self> {
        Some(Self {
            id: id(&row["sessionId"]).ok()?.into(),
            name: row["title"]
                .as_str()
                .filter(|v| !v.is_empty())
                .unwrap_or("Bot")
                .to_owned(),
            detail: row["agentRuntime"]
                .as_str()
                .or(row["provider"].as_str())
                .unwrap_or("Bot")
                .to_owned(),
            bot: true,
        })
    }
    pub fn is_dm(&self, row: &Value) -> bool {
        row["kind"] == "channel"
            && row["group"] != true
            && row["faces"].as_array().is_some_and(|v| {
                v.len() == 1 && v[0]["id"] == self.id && v[0]["agent"].is_object() == self.bot
            })
    }
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Picker {
    #[default]
    Search,
    Direct,
    Group,
    Mention,
    Archive,
}

#[derive(Default)]
pub(crate) struct Conversations {
    pub picker: Picker,
    pub people: Vec<Recipient>,
    pub selected: Vec<Recipient>,
    pub title: TextEdit,
    pub loading: bool,
    pub request: Option<Uuid>,
    pub archive: Option<(String, String)>,
    pub paths: Vec<PathBuf>,
    pub pasted: Option<std::sync::Arc<[u8]>>,
    pub voice: Option<media::Voice>,
    pub draft_due: Option<Instant>,
    editing: compose::Editing,
    pub ime_commit: Option<Instant>,
}

// XIM can deliver a committed preedit followed by the physical Return that
// confirmed it. Consume that one press before the text field or shortcuts
// handle it. Some IMEs consume the release too, so bound the lifetime.
pub(crate) fn confirm_ime(s: &mut State, event: &rune::KeyEvent, tx: &mut rune::Tx) -> bool {
    let commit = s.conversations.ime_commit.take();
    tx.focused() == Some("composer")
        && event.key == rune::Key::Enter
        && commit.is_some_and(|at| at.elapsed() < Duration::from_millis(60))
}

pub(crate) fn release_ime(s: &mut State, _: &rune::KeyEvent, _: &mut rune::Tx) -> bool {
    s.conversations.ime_commit = None;
    false
}

impl State {
    pub(crate) fn reset_composer(&mut self) {
        self.conversations = Default::default();
        self.attachment = None;
        self.upload = None;
    }
    pub(crate) fn ready_to_send(&mut self) -> bool {
        if self.conversations.voice.is_some()
            || self.nav.settings
            || self.nav.has_overlay()
            || self.platform.suspended()
        {
            return false;
        }
        if self.attachment.is_some() && self.upload.is_none() {
            self.notice = tr("Retry or remove the attachment first.").into();
            return false;
        }
        !self.edit.text.trim().is_empty() || self.upload.is_some()
    }

    pub(crate) fn start_channel(&mut self, group: bool, people: Vec<Recipient>) {
        if self.busy || self.queue_busy || people.is_empty() || self.team.is_empty() {
            return;
        }
        if !group
            && let Some(sid) = self
                .rows
                .iter()
                .find(|row| people[0].is_dm(row))
                .and_then(|v| v["sessionId"].as_str())
        {
            self.open(sid.to_owned());
            return;
        }
        let team = self.team.clone();
        let title = if group {
            self.conversations.title.text.trim().to_owned()
        } else {
            String::new()
        };
        self.run(move |api, _| {
            let key = api.open_or_create_channel(&team, group, &title, &people)?;
            let mut rows = api.chats(&team)?;
            if !rows.iter().any(|row| row["sessionId"] == key) {
                rows.insert(0, api.thread(&team, &key)?);
            }
            Ok(Box::new(move |s| {
                if s.team == team {
                    s.rows = rows;
                    s.open(key);
                }
            }))
        })
    }

    pub(crate) fn insert_recipient(&mut self, choice: Recipient) {
        if self.edit.is_composing() || self.busy || self.queue_busy || self.chat["readOnly"] == true
        {
            return;
        }
        if choice.bot {
            // A single Bot owns the reply. Changing the chip changes the same draft.
            let old = self
                .edit
                .pills()
                .find(|(_, key)| key.starts_with("bot:"))
                .map(|(range, _)| range);
            if let Some(range) = old {
                self.edit.set_selection(range.start, range.end);
            }
        }
        let key = if choice.bot {
            format!("bot:{}", choice.id)
        } else {
            format!("person:{}", choice.id)
        };
        self.edit.insert_pill(key, &format!("@{}", choice.name));
        if !self.edit.text[self.edit.focus..].starts_with(char::is_whitespace) {
            self.edit.insert(" ");
        }
        self.save();
        if let Some(handle) = &self.handle {
            handle.update(|_, tx| tx.focus("composer", false));
        }
    }

    pub(crate) fn addressed_bot(&self) -> Result<Option<String>> {
        if self.chat["kind"] != "channel" {
            return Ok(None);
        }
        let members = self.chat["agentSessionIds"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        let mut selected = None;
        for (_, key) in self.edit.pills() {
            if let Some(person) = key.strip_prefix("person:") {
                id(&json!(person))?;
                continue;
            }
            let Some(bot) = key
                .strip_prefix("bot:")
                .or_else(|| members.iter().any(|v| v == key).then_some(key))
            else {
                ensure!(
                    key.len() == 24 && key.bytes().all(|b| b.is_ascii_hexdigit()),
                    "Choose the mention again"
                );
                continue;
            };
            ensure!(
                members.iter().any(|v| v == bot),
                "Choose a current Bot in this chat."
            );
            ensure!(
                selected.is_none_or(|id| id == bot),
                "Choose one Bot to answer this message."
            );
            selected = Some(bot);
        }
        if self.chat["group"] != true || !self.chat["external"].is_null() {
            ensure!(
                members.len() <= 1,
                "This chat can wake multiple Bots. Open a group to choose one."
            );
        }
        let bot = match (selected, members) {
            (Some(key), _) => Some(key),
            (_, []) => None,
            (_, [member]) => Some(id(member)?),
            _ => anyhow::bail!("Choose one Bot to answer this message."),
        };
        Ok(bot.map(str::to_owned))
    }

    pub(crate) fn addressed_payload(&self, msg: &Value, bot: Option<&str>) -> Value {
        let mut payload = channel_payload(&self.edit, msg);
        payload["expectedReplyAgentId"] = json!(bot);
        // The server resolves people from mentions[], and Bots from a durable
        // workspace permalink. Labels alone are ambiguous after a rename.
        if let Some(mentions) = payload.get_mut("mentions").and_then(Value::as_array_mut) {
            mentions.retain_mut(|item| {
                let Some(key) = item.as_str() else {
                    return false;
                };
                if let Some(person) = key.strip_prefix("person:") {
                    *item = json!(person);
                    return true;
                }
                Some(key) != bot && !key.starts_with("bot:")
            });
            if mentions.is_empty() {
                payload.as_object_mut().unwrap().remove("mentions");
            }
        }
        let Some(bot) = bot else { return payload };
        if self.chat["group"] == true
            && let Some(api) = &self.api
        {
            let link = format!(
                "{}/teams/{}/agent/{bot}?mention=bot",
                api.conversation_origin(),
                self.team
            );
            let mut text = self.edit.text.clone();
            let ranges: Vec<_> = self
                .edit
                .pills()
                .filter(|(_, key)| key.strip_prefix("bot:").unwrap_or(key) == bot)
                .map(|(r, _)| r)
                .collect();
            if ranges.is_empty() {
                text = format!("{link} {text}");
            } else {
                for range in ranges.into_iter().rev() {
                    // Preserve the spaces that already surround the chip.
                    // A boundary is only needed where adjoining text would
                    // become part of the permalink.
                    let mut replacement = String::new();
                    if range.start > 0 && !text[..range.start].ends_with(char::is_whitespace) {
                        replacement.push(' ');
                    }
                    replacement.push_str(&link);
                    if range.end < text.len() && !text[range.end..].starts_with(char::is_whitespace)
                    {
                        replacement.push(' ');
                    }
                    text.replace_range(range, &replacement);
                }
            }
            payload["text"] = text.trim().into();
        }
        payload
    }
}

#[test]
fn group_reply_selection_uses_member_identity_and_survives_draft_restore() {
    let mut s = State {
        chat: json!({"kind":"channel","group":true,"agentSessionIds":["a","b"]}),
        edit: TextEdit::new("Hey @River "),
        ..Default::default()
    };
    assert!(s.addressed_bot().is_err());
    s.edit.insert_pill("bot:b", "@River");
    s.edit = Draft::capture(&s.edit).restore();
    assert_eq!(s.addressed_bot().unwrap().as_deref(), Some("b"));
    s.edit.insert_pill("bot:a", "@River");
    assert!(s.addressed_bot().is_err());
    s.chat["agentSessionIds"] = json!(["a"]);
    assert!(s.addressed_bot().is_err());
    s.chat["group"] = false.into();
    s.edit = TextEdit::default();
    assert_eq!(s.addressed_bot().unwrap().as_deref(), Some("a"));
}

#[test]
fn ime_confirmation_and_selection_moves_preserve_the_draft() {
    let mut s = State::default();
    scene(&mut s);
    let mut rt = rune::Runtime::new(s, view::render, (900., 620.), rune::Env::default());
    rt.frame(0.);
    rt.ime(rune::Ime::Preedit("한".into(), None, vec![]));
    rt.frame(0.01);
    assert!(rt.state.edit.is_composing());
    assert!(Draft::capture(&rt.state.edit).text.is_empty());
    rt.ime(rune::Ime::Commit("한글".into()));
    rt.frame(0.02);
    rt.update(|s, tx| {
        assert!(s.conversations.ime_commit.is_some());
        // Keep frame rendering time out of the key-event interval.
        s.conversations.ime_commit = Some(Instant::now());
        let enter = rune::KeyEvent {
            key: rune::Key::Enter,
            mods: Default::default(),
        };
        assert!(confirm_ime(s, &enter, tx));
        assert!(!confirm_ime(s, &enter, tx));
        assert_eq!(s.edit.text, "한글");
        s.conversations.draft_due = None;
    });
    rt.key(rune::KeyEvent {
        key: rune::Key::Left,
        mods: rune::Mods::SHIFT,
    });
    rt.frame(0.03);
    assert!(rt.state.conversations.draft_due.is_some());
    let restored = Draft::capture(&rt.state.edit).restore();
    assert_eq!((restored.anchor, restored.focus), (6, 3));
}

#[test]
fn multiline_draft_resizes_in_place_and_uploads_do_not_steal_edits() {
    use rune::{Env, Ime, Runtime};
    let mut s = State::default();
    scene(&mut s);
    s.sample_team = None;
    s.chat["kind"] = "channel".into();
    s.chat["group"] = true.into();
    s.chat["agentSessionIds"] = json!(["a", "b"]);
    let mut rt = Runtime::new(s, view::render, (920., 620.), Env::default());
    rt.frame(0.);
    rt.update(|_, tx| assert_eq!(tx.focused(), Some("composer")));
    rt.update(|_, tx| tx.focus("choose-files", false));
    rt.frame(0.1);
    rt.update(|s, tx| {
        assert_eq!(tx.focused(), Some("choose-files"));
        s.nav.activate("two");
        s.chat["sessionId"] = "two".into();
    });
    rt.frame(0.15);
    rt.update(|_, tx| assert_eq!(tx.focused(), Some("composer")));
    let before = rt.find("composer-drop").unwrap().1;
    let actions = rt.find("composer-actions").unwrap().1;
    rt.ime(Ime::Commit("One\nTwo\nThree\nFour\nFive".into()));
    rt.frame(0.2);
    rt.frame(0.6);
    let after = rt.find("composer-drop").unwrap().1;
    assert!(after < before, "Adding lines expands upward");
    assert!((rt.find("composer-actions").unwrap().1 - actions).abs() < 2.);
    for key in [
        "choose-folder",
        "choose-files",
        "choose-mention",
        "voice-start",
        "send-message",
    ] {
        let (x, y) = rt.find(key).unwrap();
        assert!(x > 0. && x < 920. && y > 0. && y < 620.);
    }
    rt.update(|s, _| {
        s.busy = true;
        s.attachment = Some("report.pdf".into());
        s.conversations.paths = vec!["report.pdf".into()];
    });
    rt.frame(0.7);
    rt.ime(Ime::Commit(" still writing".into()));
    rt.frame(0.8);
    assert!(rt.state.edit.text.ends_with(" still writing"));
    rt.update(|s, _| {
        s.busy = false;
        assert!(!s.ready_to_send());
        s.upload = Some(json!({"groupId":"upload"}));
        assert!(s.ready_to_send());
        s.reset_composer();
        assert!(s.attachment.is_none() && s.upload.is_none());
        assert!(s.edit.text.ends_with(" still writing"));
    });
}
