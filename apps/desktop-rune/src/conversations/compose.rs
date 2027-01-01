use super::*;
use crate::design::{Palette, label};
use rune::{Chord, El, Key, KeyEvent, Tx, row, spacer};
use workspace::EditQueue;

#[derive(Default)]
pub(super) struct Editing {
    confirm: bool,
    discarded: Option<(Instant, TextEdit)>,
    recall: Option<(usize, Draft, String)>,
}

pub(crate) fn poll(s: &mut State, tx: &mut Tx) -> bool {
    let editing = &mut s.conversations.editing;
    if let Some((deadline, _)) = &editing.discarded {
        if let Some(delay) = deadline.checked_duration_since(Instant::now()) {
            tx.wake_after(delay);
        } else {
            editing.discarded = None;
            return true;
        }
    }
    false
}

pub(crate) fn controls(s: &State, p: &Palette) -> Option<El> {
    let editing = &s.conversations.editing;
    let bar = row().gap(5.).w_full().center_y();
    if editing.confirm {
        return Some(
            bar.child(label(tr("Discard this draft?"), 13., 500., p.ink).wrap())
                .child(spacer())
                .child(p.button("Cancel", |s| s.conversations.editing.confirm = false))
                .child(p.button("Discard", State::discard_draft)),
        );
    }
    if editing.discarded.is_some() && s.edit.text.is_empty() {
        return Some(
            bar.child(label(tr("Draft discarded"), 13., 500., p.muted))
                .child(spacer())
                .child(p.button("Undo", State::undo_discard)),
        );
    }
    None
}

impl State {
    pub(crate) fn suggestion(&self) -> Option<&str> {
        if !self.nav.tasks.suggestions
            || self.edit.is_composing()
            || !self.edit.text.is_empty()
            || self.turn_active()
            || self.awaiting_admission()
            || self.attachment.is_some()
            || self.busy
            || self.chat["readOnly"] == true
            || self.chat["kind"] == "channel"
        {
            return None;
        }
        self.chat["promptSuggestion"]
            .as_str()
            .filter(|text| !text.trim().is_empty() && text.len() <= 4096)
    }

    pub(crate) fn cancel_discard(&mut self) -> bool {
        std::mem::take(&mut self.conversations.editing.confirm)
    }

    pub(crate) fn discard_draft(&mut self) {
        if self.edit.is_composing()
            || self.edit.text.is_empty()
            || self.awaiting_admission()
            || self.chat["readOnly"] == true
            || self.busy
        {
            return;
        }
        let editing = &mut self.conversations.editing;
        if self.nav.tasks.confirm_discard && !editing.confirm {
            editing.confirm = true;
            return;
        }
        editing.confirm = false;
        editing.recall = None;
        editing.discarded = Some((Instant::now() + Duration::from_secs(5), self.edit.clone()));
        self.edit.replace_text("");
        self.save_draft();
    }

    fn undo_discard(&mut self) {
        if self.awaiting_admission() || !self.edit.text.is_empty() || self.edit.is_composing() {
            return;
        }
        if let Some((deadline, mut edit)) = self.conversations.editing.discarded.take()
            && Instant::now() <= deadline
        {
            edit.focused = self.edit.focused;
            self.edit = edit;
            self.save_draft();
        }
    }

    pub(crate) fn paste_links(&mut self, text: &str) -> bool {
        if !self.nav.tasks.links
            || self.chat["kind"] == "channel"
            || self.awaiting_admission()
            || self.busy
            || self.edit.is_composing()
            || self.chat["readOnly"] == true
        {
            return false;
        }
        let Some(api) = &self.api else {
            return false;
        };
        let prefix = format!("{}/teams/{}/", api.conversation_origin(), self.team);
        // Leave the bytes unchanged. A chip only changes how Rune selects the link.
        if !text.split_whitespace().any(|v| v.starts_with(&prefix)) {
            return false;
        }
        let mut rest = text;
        for url in text
            .split_whitespace()
            .filter(|v| v.starts_with(&prefix) && v.len() <= 2048)
        {
            let Some((before, after)) = rest.split_once(url) else {
                continue;
            };
            if !before.is_empty() {
                self.edit.insert(before);
            }
            self.edit.insert_pill("prompt-link", url);
            rest = after;
        }
        if !rest.is_empty() {
            self.edit.insert(rest);
        }
        true
    }

    fn recall(&mut self, up: bool) -> bool {
        if self.attachment.is_some() || self.edit.focus != self.edit.anchor {
            return false;
        }
        let cursor = &mut self.conversations.editing.recall;
        if cursor
            .as_ref()
            .is_some_and(|(_, _, text)| text != &self.edit.text)
        {
            *cursor = None;
        }
        if up && self.edit.focus != 0 || !up && self.edit.focus != self.edit.text.len() {
            return false;
        }
        let messages = self.chat["messages"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|msg| {
                let sender = &msg["metadata"]["sender"];
                msg["role"] == "user"
                    && msg["turnKind"] != "plan-approval"
                    && msg["turnOrigin"] != "autonomous"
                    && msg["metadata"]["source"] != "agent.resource"
                    && (sender["id"] == self.user && sender["type"] == "user"
                        || sender.is_null()
                            && self.chat["kind"] != "channel"
                            && self.chat["isOwner"] == true)
            })
            .filter_map(|m| {
                let text = m["parts"]
                    .as_array()?
                    .iter()
                    .filter(|part| part["type"] == "text")
                    .filter_map(|part| part["text"].as_str())
                    .collect::<String>();
                (!text.is_empty()).then_some(text)
            })
            .collect::<Vec<_>>();
        let index = cursor.as_ref().map_or(messages.len(), |v| v.0);
        if (up && index == 0) || (!up && cursor.is_none()) {
            return false;
        }
        let next = if up { index - 1 } else { index + 1 };
        let draft = cursor
            .take()
            .map(|(_, draft, _)| draft)
            .unwrap_or_else(|| Draft::capture(&self.edit));
        if let Some(text) = messages.get(next) {
            self.edit.replace_text(text);
            let at = if up { 0 } else { text.len() };
            self.edit.set_selection(at, at);
            *cursor = Some((next, draft, text.clone()));
        } else {
            draft.restore_into(&mut self.edit);
        }
        true
    }
}

pub(crate) fn capture(s: &mut State, event: &KeyEvent, tx: &mut Tx) -> bool {
    if tx.focused() != Some("composer")
        || !s.composing_here()
        || s.nav.has_overlay()
        || s.edit.is_composing()
        || s.awaiting_admission()
        || s.chat["readOnly"] == true
        || s.busy
    {
        return false;
    }
    let shortcut = match s.nav.tasks.edit_queue {
        EditQueue::AltUp => "alt+up",
        EditQueue::ModShiftUp => "mod+shift+up",
        EditQueue::Disabled => "",
    };
    if s.edit.focus == 0
        && s.edit.anchor == 0
        && Chord::parse(shortcut).is_ok_and(|k| k.matches_tx(event, tx))
        && !tx.key_repeat()
        && s.edit_queue(None)
    {
        return true;
    }
    if event.mods != rune::Mods::NONE {
        return false;
    }
    match event.key {
        Key::Tab if let Some(suggestion) = s.suggestion().map(str::to_owned) => {
            s.edit.insert(&suggestion);
            s.save_draft();
            true
        }
        Key::Up | Key::Down if s.recall(event.key == Key::Up) => {
            s.save_draft();
            true
        }
        _ => false,
    }
}

#[test]
fn draft_discard_preserves_selection_during_undo_and_stays_in_one_thread() {
    let mut state = State {
        edit: TextEdit::new("雪 · first"),
        ..Default::default()
    };
    state.edit.set_selection(3, 0);
    state.discard_draft();
    assert!(!state.edit.text.is_empty());
    state.discard_draft();
    assert!(state.edit.text.is_empty());
    state.undo_discard();
    assert_eq!((state.edit.anchor, state.edit.focus), (3, 0));
    state.nav.tasks.confirm_discard = false;
    state.discard_draft();
    state.leave_turn();
    state.undo_discard();
    assert!(state.edit.text.is_empty());
}
