//! Keep the desktop command IDs and defaults aligned with web codeBindings.ts.
use super::*;
use rune::{Chord, Key, KeyEvent, KeyPlatform, Keybind, Tx};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Command {
    Launcher,
    Files,
    Search,
    Terminal,
    Details,
    Diff,
    Actions,
    History,
    Links,
    Pulls,
    Browser,
    Device,
    Subagents,
    Chats,
    Attempts,
    Jobs,
    Usage,
}

use Command::*;
const COMMANDS: &[(Command, &str, &str)] = &[
    (Launcher, "Open workspace launcher", "mod+shift+k"),
    (Files, "Find file in project", "mod+p"),
    (Search, "Search project contents", "mod+shift+f"),
    (
        Terminal,
        "Toggle terminal",
        if cfg!(target_os = "macos") {
            "ctrl+`"
        } else {
            "mod+`"
        },
    ),
    (Details, "Toggle task details", ""),
    (Diff, "Review changes", ""),
    (Actions, "Project actions", ""),
    (History, "History", ""),
    (Links, "Linked PRs and issues", ""),
    (Pulls, "Pull requests", ""),
    (Browser, "Browser", ""),
    (Device, "Device", ""),
    (Subagents, "Subagents", ""),
    (Chats, "Side chats", ""),
    (Attempts, "Compare attempts", ""),
    (Jobs, "Jobs", ""),
    (Usage, "Usage and health", ""),
];
impl Command {
    pub(super) fn name(self) -> &'static str {
        tr(COMMANDS.iter().find(|(id, _, _)| *id == self).unwrap().1)
    }
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub(crate) struct Bindings(BTreeMap<Command, String>);

fn valid(combo: &str) -> bool {
    let Some((mods, letter)) = combo.rsplit_once('+') else {
        return false;
    };
    let mods = mods.strip_suffix("+shift").unwrap_or(mods);
    let mods = mods.strip_suffix("+alt").unwrap_or(mods);
    (mods == "mod" || cfg!(target_os = "macos") && matches!(mods, "ctrl" | "ctrl+mod"))
        && letter.len() == 1
        && (letter.as_bytes()[0].is_ascii_lowercase() || letter == "`")
}

impl Bindings {
    fn get(&self, command: Command) -> &str {
        self.0
            .get(&command)
            .map(String::as_str)
            .unwrap_or_else(|| COMMANDS.iter().find(|(id, _, _)| *id == command).unwrap().2)
    }
    fn conflict(&self, command: Command, combo: &str) -> Option<&'static str> {
        if combo.is_empty() {
            return None;
        }
        if !valid(combo) {
            return Some("Use a letter or backquote with a shortcut modifier.");
        }
        let key = Chord::parse(combo).ok()?;
        for &(id, name, _) in COMMANDS {
            if id != command
                && Chord::parse(self.get(id))
                    .is_ok_and(|other| other.same_keys(&key, KeyPlatform::current()))
            {
                return Some(name);
            }
        }
        crate::platform::reserved(&key)
    }
    pub(crate) fn validate(&mut self) {
        if COMMANDS
            .iter()
            .any(|&(id, _, _)| self.conflict(id, self.get(id)).is_some())
        {
            self.0.clear();
        }
    }
    fn label(&self, command: Command) -> String {
        self.get(command)
            .parse::<Keybind>()
            .ok()
            .filter(|v| !v.chords().is_empty())
            .map(|v| v.label())
            .unwrap_or_else(|| tr("Unassigned").into())
    }
}

pub(crate) fn record(s: &mut State, event: &KeyEvent, tx: &mut Tx) -> bool {
    let Some(command) = s.nav.recording else {
        return false;
    };
    if !s.nav.settings || s.platform.suspended() || s.nav.has_overlay() {
        s.nav.recording = None;
        return false;
    }
    if tx.key_repeat() {
        return true;
    }
    if event.key == Key::Escape {
        s.nav.recording = None;
        s.notice.clear();
        return true;
    }
    let mods = event.mods;
    let mut combo = String::new();
    if cfg!(target_os = "macos") && mods.ctrl {
        combo.push_str("ctrl+");
    }
    if mods.cmd {
        combo.push_str("mod+");
    }
    if combo.is_empty() || (!cfg!(target_os = "macos") && mods.logo) {
        return true;
    }
    if mods.alt {
        combo.push_str("alt+");
    }
    if mods.shift {
        combo.push_str("shift+");
    }
    // Match the same layout-aware keys at capture and dispatch, including non-Latin IMEs.
    let Some(combo) = ('a'..='z')
        .chain(['`'])
        .map(|c| format!("{combo}{c}"))
        .find(|key| Chord::parse(key).is_ok_and(|key| key.matches_tx(event, tx)))
    else {
        return true;
    };
    if let Some(name) = s.nav.tasks.bindings.conflict(command, &combo) {
        s.notice = format!("{} · {}", tr("Already assigned"), tr(name));
    } else {
        s.notice.clear();
        s.nav.tasks.bindings.0.insert(command, combo);
        s.nav.recording = None;
        s.save_preferences();
    }
    true
}

pub(crate) fn bindings(s: &State, p: &Palette, narrow: bool) -> El {
    let mut body = col().w_full().gap(6.).child(
        controls()
            .child(label(tr("Code shortcuts"), 15., 600., p.ink))
            .child(spacer())
            .child(p.button("Reset", |s| {
                s.nav.recording = None;
                s.notice.clear();
                s.nav.tasks.bindings = Default::default();
                s.save_preferences();
            })),
    );
    body=body.child(label(if cfg!(target_os="macos") {
        tr("Choose a shortcut, then press ⌘ or Control with a letter or backquote. Escape cancels.")
    }else{
        tr("Choose a shortcut, then press Ctrl with a letter or backquote. Escape cancels.")
    },12.,400.,p.muted).wrap());
    for &(id, _, _) in COMMANDS {
        let recording = s.nav.recording == Some(id);
        let binding = &s.nav.tasks.bindings;
        let key = if recording {
            tr("Press keys…").into()
        } else {
            binding.label(id)
        };
        let buttons = row()
            .center_y()
            .gap(5.)
            .child(
                p.button_raw(&key, move |s| {
                    s.notice.clear();
                    s.nav.recording = (!recording).then_some(id);
                })
                .key(format!("bind-{id:?}"))
                .label(format!("{} · {key}", id.name()))
                .border(1., if recording { p.focus } else { p.line }),
            )
            .child(
                p.button("Clear", move |s| {
                    s.nav.recording = None;
                    s.notice.clear();
                    s.nav.tasks.bindings.0.insert(id, String::new());
                    s.save_preferences();
                })
                .disabled(binding.get(id).is_empty()),
            );
        let name = label(id.name(), 13., 500., p.ink).wrap().min_w(0.);
        let line = if narrow {
            col().w_full().gap(3.).child(name)
        } else {
            row().w_full().center_y().gap(6.).child(name.grow(1.))
        };
        body = body.child(line.child(buttons));
        if recording && !s.notice.is_empty() {
            body = body.child(label(&s.notice, 12., 500., p.ink).wrap().role("status"));
        }
    }
    body
}

pub(crate) fn shortcut(s: &mut State, event: &KeyEvent, tx: &mut Tx) -> bool {
    if !event.mods.cmd && !event.mods.ctrl {
        return false;
    }
    let chat = s.chat["workspace"]["projectId"].is_string()
        && s.on_surface(&workspace::Surface::Chat(
            string(&s.chat["sessionId"]).into(),
        ));
    if !s.on_surface(&workspace::Surface::Code) && !chat {
        return false;
    }
    let Some(&(command, _, _)) = COMMANDS.iter().find(|(id, _, _)| {
        Chord::parse(s.nav.tasks.bindings.get(*id)).is_ok_and(|key| key.matches_tx(event, tx))
    }) else {
        return false;
    };
    if !tx.key_repeat() && !s.busy && !s.queue_busy {
        if chat {
            s.open_project_tool(command)
        } else {
            tx.instant();
            s.execute_code(command)
        }
    }
    true
}

impl State {
    pub(crate) fn open_project_tool(&mut self, command: Command) {
        if self.busy || self.queue_busy || !self.chat["workspace"]["projectId"].is_string() {
            return;
        }
        if command == Details {
            return self.toggle_secondary();
        }
        if self.code_workspace.dirty()
            && self
                .code_workspace
                .project
                .as_ref()
                .is_some_and(|p| self.chat["sessionId"] != p.sid)
        {
            self.notice = tr("Save or discard your edits before changing tasks.").into();
            return;
        }
        self.code_workspace.pending = Some(command);
        self.page(workspace::Surface::Code);
    }
    pub(super) fn execute_code(&mut self, command: Command) {
        let c = &mut self.code_workspace;
        if c.file.as_ref().is_some_and(files::File::conflicted) {
            return;
        }
        if command == Terminal && self.terminal.is_some() {
            self.terminal = None;
            return;
        }
        self.stop_code_streams();
        if self.code_workspace.project.is_none() {
            self.code_workspace.panel = Panel::Tasks;
            return;
        }
        match command {
            Files | Search => {
                self.code_workspace.panel = Panel::Files;
                self.code_workspace.content_search = command == Search;
                let query = &mut self.code_workspace.query;
                query.set_selection(0, query.text.len());
                if let Some(handle) = &self.handle {
                    handle.update(|_, tx| tx.focus("file-query", true));
                }
            }
            Terminal => self.start_terminal(self.code_workspace.project.clone()),
            Browser => self.code_workspace.panel = Panel::Browser,
            Diff => self.open_git(),
            History => self.show_history(),
            Launcher => self.code_workspace.panel = Panel::Launcher,
            Device => self.page(workspace::Surface::Computer),
            Details if self.code_workspace.panel == Panel::Tool(Details) => {
                self.code_workspace.panel = Panel::Files
            }
            _ => self.show_tool(command),
        }
    }
}

pub(super) fn launcher(s: &State, p: &Palette) -> El {
    let mut body = scroll().child(label(tr("Workspace tools"), 16., 600., p.ink));
    for &(id, _, _) in &COMMANDS[1..] {
        let key = s.nav.tasks.bindings.label(id);
        body = body.child(
            controls()
                .child(
                    p.button_raw(id.name(), move |s| s.execute_code(id))
                        .key(format!("launch-{id:?}")),
                )
                .child(spacer())
                .child(label(&key, 12., 400., p.muted)),
        );
    }
    body
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bindings_match_code_defaults_and_reject_conflicts() {
        let mut keys = Bindings::default();
        for &(id, _, combo) in COMMANDS {
            assert_eq!(keys.conflict(id, combo), None, "{combo}");
        }
        assert!(keys.conflict(History, "mod+p").is_some());
        assert!(keys.conflict(History, "mod+c").is_some());
        assert!(keys.conflict(History, "mod+shift+n").is_some());
        assert!(keys.conflict(History, "q").is_some());
        keys.0.insert(History, "mod+alt+d".into());
        keys.validate();
        assert_eq!(keys.get(History), "mod+alt+d");
        keys.0.insert(Files, "mod+alt+d".into());
        keys.validate();
        assert_eq!(keys.get(Files), "mod+p");
    }
}
