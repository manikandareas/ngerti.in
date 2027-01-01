use super::*;
use rune::Tx;
use rune_kit::{
    ControlSize, FindBar, Kit, Markdown,
    markdown::{Case, Highlight},
    search::Fold,
};

const LIMIT: usize = 1000;
const BAR: &str = "conversation-find";

#[derive(Default)]
pub(super) struct Find {
    input: TextEdit,
    committed: String,
    active: usize,
}

pub(crate) fn history_key(s: &State) -> String {
    let key = format!("history-{}", s.chat["sessionId"]);
    s.transcript
        .cursor()
        .map_or_else(|| key.clone(), |cursor| format!("{key}-page-{cursor}"))
}

fn mark(index: usize) -> String {
    format!("transcript-match-{index}")
}

impl State {
    pub fn find_in_conversation(&mut self) {
        if !self.in_workspace()
            || self.nav.has_overlay()
            || self.nav.expanded
            || self.terminal.is_some()
            || self.editor.is_some()
            || !matches!(self.nav.surface.current(), Surface::Chat(_))
        {
            return;
        }
        // At compact widths the dock can completely replace the conversation.
        if let Some(handle) = &self.handle {
            handle.update(|_, tx| {
                tx.read_elements(|s: &mut State, elements, tx| {
                    if elements
                        .iter()
                        .any(|e| e.key.as_deref() == Some("composer") && !e.exiting && !e.inert)
                        && !elements
                            .iter()
                            .any(|e| e.focused && e.path.split('/').any(|k| k == "dock"))
                    {
                        s.show_find();
                        tx.focus_when_shown(BAR, false);
                    }
                });
            });
        } else {
            self.show_find();
        }
    }

    fn show_find(&mut self) {
        let find = self.nav.find.get_or_insert_with(Find::default);
        if !find.input.is_composing() {
            find.input.set_selection(0, find.input.text.len());
        }
    }

    pub(super) fn dismiss_find(&mut self) {
        if self
            .nav
            .find
            .as_ref()
            .is_some_and(|f| !f.input.is_composing())
        {
            self.nav.find = None;
            if let Some(handle) = &self.handle {
                handle.update(|_, tx| tx.focus("composer", false));
            }
        }
    }

    fn find_changed(&mut self, tx: &mut Tx) {
        let history = history_key(self);
        let Some(find) = &mut self.nav.find else {
            return;
        };
        if find.input.is_composing() || find.committed == find.input.text {
            return;
        }
        find.active = 0;
        find.committed.clone_from(&find.input.text);
        if find.committed.is_empty() {
            return;
        }
        // Read all mounted marks together, including offscreen ones. Start with
        // the first at or below the visible fold, or the last one above it.
        let query = find.committed.clone();
        tx.read_highlights_after_layout(
            history.clone(),
            (0..LIMIT).map(mark),
            move |s: &mut State, batch, tx| {
                if history != history_key(s) {
                    return;
                }
                let Some(f) = s
                    .nav
                    .find
                    .as_mut()
                    .filter(|f| f.committed == query && !f.input.is_composing())
                else {
                    return;
                };
                let hits = batch.highlights;
                if let Some(index) = hits
                    .iter()
                    .position(|r| r.as_ref().is_some_and(|r| r.bottom() > 0.))
                    .or_else(|| hits.iter().rposition(Option::is_some))
                {
                    f.active = index;
                    tx.release_stick_bottom(&history);
                    tx.scroll_center_in_instant(history, mark(index));
                }
            },
        );
    }
}

// Apply the very same projection that draws the transcript. There is no
// separate search over session JSON, unrendered tool parts or the composer.
pub(crate) struct Transcript<'a> {
    kit: &'a Kit,
    query: &'a str,
    active: usize,
    count: usize,
}

impl<'a> Transcript<'a> {
    pub(crate) fn new(s: &'a State, kit: &'a Kit) -> Self {
        let find = s.nav.find.as_ref();
        Self {
            kit,
            query: find.map_or("", |f| &f.committed),
            active: find.map_or(0, |f| f.active),
            count: 0,
        }
    }

    pub(crate) fn plain(&mut self, text: &str, line: El) -> El {
        if self.query.is_empty() || self.count == LIMIT {
            return line;
        }
        let ranges = Fold::default().find(text, self.query);
        line.text_highlights(ranges.into_iter().take(LIMIT - self.count).map(|range| {
            let index = self.count;
            self.count += 1;
            self.kit
                .find_highlight(range, index == self.active)
                .key(mark(index))
        }))
    }

    pub(crate) fn markdown(&mut self, text: &str) -> El {
        self.document(text, Markdown::borrowed())
    }

    pub(crate) fn streaming(&mut self, text: &str) -> El {
        self.document(
            text,
            Markdown::borrowed()
                .key("live-reply")
                .streaming(true)
                .streaming_motion(false),
        )
    }

    fn document(&mut self, text: &str, doc: Markdown) -> El {
        // Markdown links are styled only. Never resolve URLs or mount external content.
        let doc = doc.link_menu(false).selectable(true);
        if self.query.is_empty() || self.count == LIMIT {
            return doc.build_str(self.kit, text);
        }
        let ranges = Markdown::find(text, self.query, Case::Folded(Fold::default()));
        doc.highlights(ranges.into_iter().take(LIMIT - self.count).map(|range| {
            let index = self.count;
            self.count += 1;
            (
                range,
                Highlight::new()
                    .current_match(index == self.active)
                    .key(mark(index)),
            )
        }))
        .build_str(self.kit, text)
    }

    pub(crate) fn bar(&self, s: &State, p: &Palette, width: f32) -> Option<El> {
        let find = s.nav.find.as_ref()?;
        let count = self.count;
        let current = (self.active + 1).min(count);
        let suffix = if count == LIMIT { "+" } else { "" };
        let prompt = tr("Find in conversation");
        let bar = FindBar::new(&find.input)
            .key(BAR)
            .input_key("find-query")
            .status_key("find-count")
            .control_size(ControlSize::Small)
            .width(Some(width.clamp(256., 350.)))
            .label(prompt)
            .placeholder(prompt)
            .previous_label(tr("Previous match"))
            .next_label(tr("Next match"))
            .close_label(tr("Close find"))
            .autofocus()
            .matches(current.checked_sub(1), count)
            .status_text(format!("{current}/{count}{suffix}"))
            .on_edit_opt(|s: &mut State| s.nav.find.as_mut().map(|f| &mut f.input))
            .on_change(State::find_changed)
            .on_step(move |s: &mut State, forward, tx| {
                let Some(f) = s.nav.find.as_mut() else { return };
                if count == 0 || f.input.is_composing() {
                    return;
                }
                f.active = (f.active.min(count - 1) + if forward { 1 } else { count - 1 }) % count;
                let index = f.active;
                let history = history_key(s);
                tx.release_stick_bottom(&history);
                tx.scroll_center_in_instant(history, mark(index));
            })
            .on_close(|s: &mut State, tx| {
                s.nav.find = None;
                tx.focus("composer", false);
            })
            .build(self.kit);
        let mut panel = col().gap(4.).child(bar);
        if s.transcript.cursor().is_some()
            || s.chat["messagesFirstIndex"].as_u64().is_some_and(|n| n > 0)
        {
            panel = panel.child(
                label(
                    tr("Search covers the displayed messages only."),
                    11.,
                    400.,
                    p.muted,
                )
                .wrap(),
            );
        }
        Some(row().w_full().px(12.).child(spacer()).child(panel))
    }
}

#[test]
fn find_uses_rendered_messages_and_keeps_escape_local() {
    use rune::{Env, Ime, KeyEvent, Mods, Runtime};
    let mut s = State::default();
    scene(&mut s);
    s.edit = TextEdit::new("needle");
    s.chat["messages"] = json!([
        {"role":"system","parts":[{"type":"text","text":"needle"}]},
        {"role":"user","parts":[{"type":"text","text":"NEEDLE"}]},
        {"role":"assistant","parts":[{"type":"reasoning","text":"needle"},
             {"type":"text","text":"ne**edle** [link](https://needle.example)"}]}
    ]);
    s.find_in_conversation();
    let mut rt = Runtime::new(s, view::render, (1000., 700.), Env::default());
    rt.frame(0.);
    rt.update(|_, tx| tx.focus(BAR, false));
    rt.frame(0.);
    rt.ime(Ime::Preedit("needle".into(), None, Vec::new()));
    rt.frame(0.);
    assert!(rt.state.nav.find.as_ref().unwrap().committed.is_empty());
    rt.ime(Ime::Commit("needle".into()));
    rt.frame(0.);
    rt.frame(0.1);
    assert!(
        rt.elements()
            .iter()
            .any(|e| e.key.as_deref() == Some("find-count") && e.label.as_deref() == Some("1/2"))
    );
    for (shift, expected) in [(true, 1), (false, 0)] {
        rt.key(KeyEvent {
            key: Key::Enter,
            mods: Mods {
                shift,
                ..Default::default()
            },
        });
        rt.frame(0.);
        assert_eq!(rt.state.nav.find.as_ref().unwrap().active, expected);
    }
    rt.key(KeyEvent::from(Key::Escape));
    rt.frame(0.);
    assert!(rt.state.nav.find.is_none());
    assert_eq!(rt.state.edit.text, "needle");
    rt.state.find_in_conversation();
    rt.state.nav.activate("two");
    assert!(rt.state.nav.find.is_none());
}
