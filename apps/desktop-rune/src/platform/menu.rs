use super::*;
use rune::{Chord, Key, KeyEvent, MenuItem};

// The menu and the keyboard fallback dispatch the same action, including on Linux.
type Command = (&'static str, &'static str, &'static str, fn(&mut State));
const COMMANDS: &[Command] = &[
    ("", "Settings…", "mod+,", |s| {
        if s.nav.settings {
            s.close_settings()
        } else {
            s.open_settings()
        }
    }),
    ("", "Team settings", "mod+shift+,", |s| {
        if s.nav.settings {
            s.close_settings()
        } else {
            s.open_team_settings()
        }
    }),
    ("File", "Message a Bot", "mod+n", State::new_chat),
    ("File", "New window", "mod+shift+n", new_window),
    ("File", "New tab", "mod+t", State::new_tab),
    ("File", "Close tab", "mod+w", State::close_tab),
    (
        "File",
        "Reopen closed tab",
        "mod+shift+t",
        State::reopen_tab,
    ),
    (
        "View",
        "Search Bots, tasks and people",
        "mod+k",
        State::toggle_search,
    ),
    (
        "View",
        "Find in conversation",
        "mod+f",
        State::find_in_conversation,
    ),
    (
        "View",
        "Computers & runtimes",
        "mod+shift+e",
        State::open_computers,
    ),
    ("View", "Toggle sidebar", "mod+b", State::toggle_sidebar),
    (
        "View",
        "Toggle task summary or Bot details",
        "mod+i",
        State::toggle_secondary,
    ),
    (
        "View",
        "Toggle workspace panel",
        "mod+j",
        State::toggle_dock,
    ),
    (
        "View",
        "Expand / restore workspace panel",
        "mod+shift+enter",
        State::toggle_expanded,
    ),
    ("View", "Reload", "mod+r", State::refresh),
    ("View", "Actual Size", "mod+0", |s| s.platform.set_zoom(100)),
    ("View", "Zoom In", "mod+=", |s| step_zoom(s, 10)),
    ("View", "Zoom Out", "mod+-", |s| step_zoom(s, -10)),
    ("Window", "Previous tab", "mod+shift+[", |s| s.cycle_tab(-1)),
    ("Window", "Next tab", "mod+shift+]", |s| s.cycle_tab(1)),
    (
        "Window",
        "Back",
        if cfg!(target_os = "macos") {
            "mod+["
        } else {
            "alt+left"
        },
        |s| s.history(-1),
    ),
    (
        "Window",
        "Forward",
        if cfg!(target_os = "macos") {
            "mod+]"
        } else {
            "alt+right"
        },
        |s| s.history(1),
    ),
    ("Help", "Keyboard shortcuts", "mod+/", State::shortcuts),
];
static KEYS: LazyLock<Vec<Chord>> = LazyLock::new(|| {
    COMMANDS
        .iter()
        .map(|c| Chord::parse(c.2).unwrap())
        .collect()
});

pub(crate) fn reserved(key: &Chord) -> Option<&'static str> {
    let same = |c: &Chord| key.same_keys(c, rune::KeyPlatform::current());
    if let Some(index) = KEYS.iter().position(same) {
        return Some(COMMANDS[index].1);
    }
    [
        "mod+q",
        "mod+h",
        "mod+m",
        "mod+z",
        "mod+shift+z",
        "mod+y",
        "mod+v",
        "mod+shift+v",
        "mod+x",
        "mod+a",
        "mod+c",
        "mod+s",
        "mod+shift+s",
        "mod+l",
        "mod+o",
        "mod+alt+c",
        "mod+alt+r",
        "mod+shift+a",
        "mod+shift+c",
        "mod+shift+u",
        "ctrl+shift+m",
        "ctrl+mod+f",
    ]
    .into_iter()
    .any(|text| same(&Chord::parse(text).unwrap()))
    .then_some("System or editing shortcut")
}

pub(super) fn capture(s: &mut State, event: &KeyEvent, tx: &mut Tx) -> bool {
    crate::conversations::confirm_ime(s, event, tx)
        || crate::code::record(s, event, tx)
        || s.settings_search_key(event, tx)
        || crate::conversations::compose::capture(s, event, tx)
}

fn step_zoom(s: &mut State, delta: i16) {
    s.platform
        .set_zoom(s.platform.prefs.zoom.saturating_add_signed(delta));
}

fn perform(s: &mut State, index: usize) {
    let (_, _, shortcut, action) = COMMANDS[index];
    if s.platform.suspended() || s.edit.is_composing() || s.popup.is_some() {
        return;
    }
    if s.preview.is_some() && !matches!(shortcut, "mod+0" | "mod+=" | "mod+-") {
        if shortcut == "mod+w" {
            crate::preview::close(s);
        }
        return;
    }
    if matches!(shortcut, "mod+0" | "mod+=" | "mod+-") {
        action(s);
    } else if !s.user.is_empty() && !s.account.onboarding() {
        if s.nav.settings && matches!(shortcut, "mod+n" | "mod+k") {
            s.close_settings();
        }
        action(s)
    }
}

pub(super) fn items() -> Vec<MenuItem<State>> {
    let mut items = vec![
        MenuItem::new(tr("Show Workspace"), |s: &mut State, _| {
            if let Some(handle) = &s.handle {
                handle.open();
            }
        })
        .id("show"),
    ];
    for (i, &(menu, label, key, _)) in COMMANDS.iter().enumerate() {
        let mut item = MenuItem::with_action(tr(label), move |s, _| perform(s, i))
            .id(key)
            .key_equivalent(key.parse().unwrap())
            .keys_first();
        if !menu.is_empty() {
            item = item.menu(menu)
        }
        items.push(item);
    }
    items.push(
        MenuItem::new(tr("Toggle Full Screen"), |_, tx| tx.toggle_full_screen())
            .id("fullscreen")
            .menu("View")
            .key_equivalent(
                if cfg!(target_os = "macos") {
                    "ctrl+mod+f"
                } else {
                    "f11"
                }
                .parse()
                .unwrap(),
            ),
    );
    items.push(
        MenuItem::new(tr("Reconnect Workspace"), |s: &mut State, _| {
            if !s.platform.suspended() && !s.user.is_empty() {
                s.check_session();
            }
        })
        .id("reconnect")
        .menu("Development"),
    );
    items.push(
        MenuItem::new(tr("Open Data Folder"), |s: &mut State, tx| {
            if !s.platform.suspended()
                && let Some(root) = s.platform.path.as_deref().and_then(Path::parent)
                && tx.open_path(root).is_err()
            {
                s.notice = tr("Could not open the data folder.").into();
            }
        })
        .id("data")
        .menu("Development"),
    );
    items
}

fn conversation_command(s: &State, event: &KeyEvent, tx: &mut Tx) -> bool {
    let matches = |key: &str| Chord::parse(key).unwrap().matches_tx(event, tx);
    let copy = matches("mod+alt+c");
    let approve = matches("mod+enter");
    if !copy && (s.approval.is_none() || !(approve || matches("mod+backspace"))) {
        return false;
    }
    // A narrow window, another page or a maximized dock may cover this thread.
    tx.read_elements(move |s: &mut State, elements, tx| {
        if s.platform.suspended()
            || !elements
                .iter()
                .any(|e| e.key.as_deref() == Some("composer") && !e.exiting && !e.inert)
        {
            return;
        }
        if !copy {
            s.answer(approve);
            return;
        }
        if let Some(messages) = s.chat["messages"].as_array() {
            for msg in messages.iter().rev().filter(|m| m["role"] == "assistant") {
                let text: String = msg["parts"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|p| p["type"] == "text")
                    .filter_map(|p| p["text"].as_str())
                    .collect();
                if !text.is_empty() {
                    tx.copy(text);
                    break;
                }
            }
        }
    });
    true
}

pub fn on_key(s: &mut State, event: &KeyEvent, tx: &mut Tx) -> bool {
    if s.popup.is_some() {
        if event.key == Key::Escape {
            s.popup = None;
            tx.resolve_popup_menu(None);
            return true;
        }
        return false;
    }
    if s.platform.suspended() || (tx.focused() == Some("composer") && s.edit.is_composing()) {
        return false;
    }
    let matches = |key: &str| Chord::parse(key).unwrap().matches_tx(event, tx);
    if matches("f11") && !cfg!(target_os = "macos")
        || cfg!(target_os = "macos") && matches("ctrl+mod+f")
    {
        if !tx.key_repeat() {
            tx.toggle_full_screen();
        }
        return true;
    }
    if matches("mod+q") {
        tx.quit();
        return true;
    }
    if matches("mod+shift+=") || matches("mod+plus") {
        if !tx.key_repeat() {
            step_zoom(s, 10)
        }
        return true;
    }
    if let Some(index) = KEYS.iter().position(|key| key.matches_tx(event, tx)) {
        if !tx.key_repeat() {
            perform(s, index);
        }
        return true;
    }
    if s.preview
        .as_ref()
        .is_some_and(|v| v.belongs_to(tx.window_key()))
    {
        if matches("esc") {
            crate::preview::close(s);
            return true;
        }
        return false;
    }
    if s.user.is_empty() || s.account.onboarding() || tx.key_repeat() {
        return false;
    }
    if matches("esc") {
        s.escape();
        return true;
    }
    if crate::workspace::session_shortcut(s, event, tx) {
        return true;
    }
    if s.nav.settings || s.nav.has_overlay() {
        return false;
    }
    if crate::code::shortcut(s, event, tx) {
        return true;
    }
    if tx.focused() == Some("terminal-grid") {
        return false;
    }
    let matches = |key: &str| Chord::parse(key).unwrap().matches_tx(event, tx);
    if matches("mod+shift+u") && s.nav.tasks.voice && s.composing_here() {
        if s.conversations.voice.is_some() {
            s.voice_stop()
        } else {
            s.voice_start()
        }
        return true;
    }
    if let Key::Command(c @ '1'..='9') = event.key
        && event.mods.alt
        && event.mods.cmd
        && !event.mods.shift
        && s.composing_here()
    {
        return s.choose_answer(c as usize - '1' as usize);
    }
    if s.nav.mod_send
        && s.approval.is_none()
        && tx.focused() == Some("composer")
        && matches("mod+enter")
    {
        s.submit();
        return true;
    }
    if matches!(event.key, Key::PageUp | Key::PageDown)
        && event.mods == rune::Mods::default()
        && tx.focused() == Some("composer")
    {
        tx.scroll_page(
            crate::workspace::find::history_key(s),
            if event.key == Key::PageDown { 1 } else { -1 },
        );
        return true;
    }
    if let Key::Command(c @ '1'..='9') = event.key
        && !event.mods.alt
        && !event.mods.shift
        && (!cfg!(target_os = "macos") || !event.mods.ctrl)
    {
        s.select_tab(if c == '9' {
            usize::MAX
        } else {
            c as usize - '1' as usize
        });
    } else if matches("alt+shift+up") {
        s.cycle_attention(-1)
    } else if matches("alt+shift+down") {
        s.cycle_attention(1)
    } else if matches("alt+up") {
        s.cycle_session(-1)
    } else if matches("alt+down") {
        s.cycle_session(1)
    } else if matches(if cfg!(target_os = "macos") {
        "ctrl+1"
    } else {
        "alt+1"
    }) {
        s.go_flow()
    } else if matches(if cfg!(target_os = "macos") {
        "ctrl+2"
    } else {
        "alt+2"
    }) {
        s.go_board()
    } else if matches(if cfg!(target_os = "macos") {
        "ctrl+3"
    } else {
        "alt+3"
    }) {
        s.go_inbox()
    } else {
        return conversation_command(s, event, tx);
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn focus_cycles_only_through_rendered_regions() {
        let mut s = State::default();
        crate::scene(&mut s);
        let mut rt = rune::Runtime::new(s, crate::view::render, (720., 500.), rune::Env::default());
        rt.frame(0.);
        rt.update(|_, tx| tx.focus("sidebar-search", true));
        rt.frame(0.);
        for (reverse, expected) in [(false, "composer"), (true, "sidebar-search")] {
            rt.key(KeyEvent {
                key: Key::Function(6),
                mods: rune::Mods {
                    shift: reverse,
                    ..Default::default()
                },
            });
            rt.frame(0.);
            assert!(
                rt.elements()
                    .iter()
                    .any(|e| e.focused && e.key.as_deref() == Some(expected)),
                "{expected}"
            );
        }
        rt.update(|s, _| s.new_tab());
        rt.frame(0.);
        rt.key(KeyEvent::from(Key::Function(6)));
        rt.frame(0.);
        assert!(
            rt.elements()
                .iter()
                .any(|e| e.focused && e.key.as_deref() == Some("dock-new"))
        );
    }

    #[test]
    fn copy_exports_only_visible_reply_text_and_shortcuts_skip_hidden_threads() {
        let mut s = State::default();
        crate::scene(&mut s);
        s.chat["messages"] = serde_json::json!([{
            "role": "assistant",
            "parts": [
                {"type":"reasoning","text":"internal"},
                {"type":"text","text":"visible"},
                {"type":"dynamic-tool","input":"internal"}
            ]
        }]);
        let mut rt = rune::Runtime::new(s, crate::view::render, (720., 500.), rune::Env::default());
        rt.frame(0.);
        let copy = KeyEvent {
            key: Key::Command('c'),
            mods: rune::Mods::CMD | rune::Mods::ALT,
        };
        rt.update(|s, tx| assert!(on_key(s, &copy, tx)));
        rt.frame(0.);
        assert_eq!(rt.take_copy_request().as_deref(), Some("visible"));

        rt.update(|s, _| {
            s.approval = Some(serde_json::json!({}));
            s.new_tab();
        });
        rt.frame(0.);
        assert!(rt.find("composer").is_none());
        rt.update(|s, tx| {
            assert!(on_key(s, &copy, tx));
            assert!(on_key(
                s,
                &KeyEvent {
                    key: Key::Enter,
                    mods: rune::Mods::CMD
                },
                tx
            ));
        });
        rt.frame(0.);
        assert!(rt.take_copy_request().is_none());
        assert!(rt.state.approval.is_some());
    }

    #[test]
    fn alternate_send_binding_keeps_plain_return_in_the_draft() {
        let mut s = State::default();
        crate::scene(&mut s);
        s.nav.mod_send = true;
        s.edit = rune::TextEdit::new("First line");
        let mut rt = rune::Runtime::new(s, crate::view::render, (900., 700.), rune::Env::default());
        rt.frame(0.);
        rt.update(|_, tx| tx.focus("composer", false));
        rt.frame(0.);
        rt.key(KeyEvent::from(Key::Enter));
        rt.frame(0.);
        assert_eq!(rt.state.edit.text, "First line\n");
        rt.state.reset_account();
        assert!(!rt.state.nav.mod_send && !rt.state.nav.previews);
    }

    #[test]
    fn commands_have_native_and_keyboard_bindings_and_bounded_zoom() {
        assert_eq!(items().len(), KEYS.len() + 4);
        let mut s = State::default();
        for (shortcut, expected) in [("mod+-", 0.5), ("mod+=", 2.), ("mod+0", 1.)] {
            let command = COMMANDS.iter().position(|c| c.2 == shortcut).unwrap();
            for _ in 0..25 {
                perform(&mut s, command);
            }
            assert_eq!(s.platform.zoom(), expected);
        }
    }
}
