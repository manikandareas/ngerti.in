use super::*;

pub(super) const LINKS: &[(&str, Page, &str, &str)] = &[
    ("Personal", Page::Profile, "Profile", "circle-user-round"),
    (
        "Personal",
        Page::Preferences,
        "Preferences",
        "sliders-horizontal",
    ),
    ("Personal", Page::Devices, "Security", "user-lock"),
    ("Personal", Page::Credentials, "Credentials", "key-round"),
    ("Bots", Page::Instructions, "Instructions", "file-text"),
    ("Bots", Page::Memories, "Memories", "brain"),
    ("Bots", Page::Computers, "Computers", "monitor"),
    ("Bots", Page::Usage, "Usage", "chart-no-axes-combined"),
    ("Bots", Page::Providers, "AI Providers", "key-round"),
    ("Workspace", Page::General, "General", "settings"),
    ("Workspace", Page::Members, "Members", "users"),
    ("Workspace", Page::Archived, "Archived", "archive"),
    ("Workspace", Page::Teams, "Teams", "layout-grid"),
];

fn visible(key: &str, team: Option<&Value>) -> bool {
    match key {
        "Audit log"
        | "Export ZIP"
        | "New connections"
        | "Allowed email domains"
        | "Share new connections with everyone in the team" => {
            team.is_some_and(|t| t["role"] == "ADMINISTRATOR")
        }
        "Leave workspace" => team.is_some_and(|t| t["isOwner"] == false),
        "Delete workspace" => team.is_some_and(|t| t["isOwner"] == true),
        _ => true,
    }
}

pub(super) fn matches(
    page: Page,
    name: &'static str,
    query: &str,
    team: Option<&Value>,
) -> Option<Vec<&'static str>> {
    if !page.visible(team) {
        return None;
    }
    if query.is_empty() {
        return Some(Vec::new());
    }
    let matches = |s: &'static str| tr(s).to_lowercase().contains(query);
    let hits: Vec<_> = page
        .keywords()
        .iter()
        .copied()
        .filter(|key| visible(key, team) && matches(key))
        .collect();
    (!hits.is_empty() || tr(name).to_lowercase().contains(query)).then_some(hits)
}

pub(super) fn hit(p: &Palette, page: Page, key: &'static str) -> El {
    p.control(tr(key))
        .key(format!("settings-row-{}-{key}", page as u8))
        .w_full()
        .gap(6.)
        .px(6.)
        .py(4.)
        .radius(6.)
        .child(rune::el().w(18.))
        .child(
            label(tr(key), 12., 400., p.secondary)
                .wrap()
                .min_w(0.)
                .grow(1.),
        )
        .on_press(move |s: &mut State| select(s, page, Some(key)))
}

pub(super) fn select(s: &mut State, page: Page, key: Option<&'static str>) {
    if s.busy || s.queue_busy {
        return;
    }
    s.nav.drawer = false;
    if let Some(key) = key {
        match page {
            Page::Preferences => {
                s.nav.appearance_tab = match key {
                    "Appearance" | "Theme" | "Language" | "App icon" => 0,
                    "Keyboard shortcuts" | "Code shortcuts" => 2,
                    _ => 1,
                };
                if let Some(handle) = &s.handle {
                    handle.update(move |_, tx| tx.scroll_center(format!("preference-{key}")));
                }
            }
            Page::General if key == "Audit log" => return s.open_team_audit(),
            Page::Instructions => s
                .account
                .sections
                .instruction_scope(key == "Team instructions"),
            _ => {}
        }
    }
    s.settings_target(page, key)
}

pub(super) fn first(s: &mut State) {
    let query = s.account.filter.text.trim().to_lowercase();
    let team = s.teams.iter().find(|t| t["id"] == s.team);
    for &(_, page, name, _) in LINKS {
        if let Some(hits) = matches(page, name, &query, team) {
            select(s, page, hits.first().copied());
            break;
        }
    }
}

impl State {
    pub(crate) fn settings_search_key(
        &mut self,
        event: &rune::KeyEvent,
        tx: &mut rune::Tx,
    ) -> bool {
        if !self.nav.settings
            || self.account.onboarding()
            || self.platform.suspended()
            || self.popup.is_some()
            || tx.key_repeat()
        {
            return false;
        }
        if tx.focused() == Some("settings-search")
            && event.key == rune::Key::Escape
            && !self.account.filter.text.is_empty()
            && !self.account.filter.is_composing()
        {
            self.account.filter = TextEdit::default();
            return true;
        }
        if !tx.text_focused()
            && self.nav.recording.is_none()
            && rune::Chord::parse("/").unwrap().matches_tx(event, tx)
        {
            tx.read_elements(|s: &mut State, elements, tx| {
                if !s.nav.settings {
                    return;
                }
                s.nav.drawer = !elements
                    .iter()
                    .any(|e| e.key.as_deref() == Some("settings-search") && !e.exiting && !e.inert);
                tx.focus_when_shown("settings-search", true);
            });
            return true;
        }
        false
    }

    pub(crate) fn team_label(&self, team: &Value) -> String {
        let name = team["name"].as_str().unwrap_or("Workspace");
        if self
            .teams
            .iter()
            .any(|t| t["name"] == name && t["id"] != team["id"])
        {
            let id = string(&team["id"]);
            format!(
                "{name} · {}",
                id.get(id.len().saturating_sub(8)..).unwrap_or(id)
            )
        } else {
            name.to_owned()
        }
    }
}
