use super::*;
use std::path::Path;

const NO_SESSION: &str = "__no-session__";
const MAIN_DOCK: &str = "__main-page-dock__";
const HISTORY_LIMIT: usize = 50;
const BUCKET_LIMIT: usize = 20;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum Page {
    #[serde(rename = "team.new-tab")]
    New,
    #[serde(rename = "team.inbox")]
    Inbox,
    #[serde(rename = "team.board")]
    Board,
    #[serde(rename = "team.marketplace")]
    Marketplace,
    #[serde(rename = "team.files")]
    Files,
    #[serde(rename = "team.browser")]
    Browser,
    #[serde(rename = "team.computers")]
    Desktop,
    #[serde(rename = "team.details")]
    Details,
    #[serde(rename = "code.changes")]
    Changes,
    #[serde(rename = "code.links")]
    Links,
    #[serde(rename = "code.subagents")]
    Subagents,
    #[serde(other)]
    Unknown,
}
impl Page {
    pub(super) fn name(self) -> &'static str {
        tr(match self {
            Self::New | Self::Unknown => "New tab",
            Self::Inbox => "Inbox",
            Self::Board => "Board",
            Self::Marketplace => "Marketplace",
            Self::Files => "Files",
            Self::Browser => "Browser",
            Self::Desktop => "Computers",
            Self::Details => "Details",
            Self::Changes => "Changes",
            Self::Links => "Linked PRs and issues",
            Self::Subagents => "Subagents",
        })
    }
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) enum Surface {
    Code,
    Computer,
    #[default]
    Empty,
    Chat(String),
    Inbox,
    Board,
    Marketplace,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct History<T> {
    nav_history: Vec<T>,
    pub(super) nav_history_index: usize,
}
impl<T: PartialEq> History<T> {
    pub(super) fn new(entry: T) -> Self {
        Self {
            nav_history: vec![entry],
            nav_history_index: 0,
        }
    }
    pub(super) fn current(&self) -> &T {
        &self.nav_history[self.nav_history_index]
    }
    pub(super) fn push(&mut self, entry: T) {
        if self.current() == &entry {
            return;
        }
        self.nav_history.truncate(self.nav_history_index + 1);
        self.nav_history.push(entry);
        if self.nav_history.len() > HISTORY_LIMIT {
            self.nav_history.remove(0);
        }
        self.nav_history_index = self.nav_history.len() - 1;
    }
    pub(super) fn target(&self, step: i32) -> Option<usize> {
        let n = self.nav_history_index.checked_add_signed(step as isize)?;
        (n < self.nav_history.len()).then_some(n)
    }
    pub(super) fn at(&self, i: usize) -> &T {
        &self.nav_history[i]
    }
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Dock {
    key: String,
    pub(super) tabs: Vec<History<Page>>,
    pub(super) active_index: usize,
    #[serde(skip)]
    pub(super) open: bool,
}
impl Dock {
    fn restore(&mut self) {
        // Restore passive views only. PTYs, display leases and pending input have no serializable page.
        let mut active = None;
        for (index, mut tab) in std::mem::take(&mut self.tabs).into_iter().enumerate() {
            if tab.nav_history.is_empty() || tab.nav_history.len() > HISTORY_LIMIT {
                continue;
            }
            let cursor = tab.nav_history_index.min(tab.nav_history.len() - 1);
            if tab.nav_history[cursor] == Page::Unknown {
                continue;
            }
            tab.nav_history_index = tab.nav_history[..cursor]
                .iter()
                .filter(|x| **x != Page::Unknown)
                .count();
            tab.nav_history.retain(|x| *x != Page::Unknown);
            if index == self.active_index {
                active = Some(self.tabs.len());
            }
            self.tabs.push(tab);
        }
        self.active_index = active.unwrap_or(0);
        self.open = false;
    }
    pub(super) fn selected(&self) -> Option<&History<Page>> {
        self.tabs.get(self.active_index)
    }
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Layout {
    user: String,
    team: String,
    pub(super) session: Option<String>,
    docks: Vec<Dock>,
}
impl Layout {
    fn path(root: &Path, user: &str, team: &str) -> PathBuf {
        root.join(format!("tabs-v1.{user}.{team}.json"))
    }
    pub(super) fn load(root: &Path, user: &str, team: &str, rows: &[Value]) -> Self {
        flush_writes();
        let path = Self::path(root, user, team);
        let mut layout = std::fs::symlink_metadata(&path)
            .ok()
            .filter(|m| m.is_file() && m.len() <= 4 * 1024 * 1024)
            .and_then(|_| std::fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice::<Self>(&bytes).ok())
            .filter(|scope| scope.user == user && scope.team == team)
            .unwrap_or_else(|| Self {
                user: user.into(),
                team: team.into(),
                ..Self::default()
            });
        layout.docks.retain_mut(|dock| {
            dock.restore();
            !dock.tabs.is_empty()
                && (matches!(dock.key.as_str(), NO_SESSION | MAIN_DOCK)
                    || rows.iter().any(|r| r["sessionId"] == dock.key))
        });
        layout
            .docks
            .drain(..layout.docks.len().saturating_sub(BUCKET_LIMIT));
        layout
    }
}

#[derive(Default, Clone, Copy, PartialEq)]
pub(super) enum Overlay {
    #[default]
    None,
    Search,
    Account,
    Shortcuts,
    Rename,
    Model,
    Language,
}
pub struct Navigation {
    pub settings: bool,
    pub(crate) start_at: Option<String>,
    pub system: bool,
    pub collapsed: bool,
    pub mod_send: bool,
    pub previews: bool,
    pub(crate) tasks: preferences::Tasks,
    pub(crate) recording: Option<crate::code::Command>,
    pub(crate) automatic_titles: Option<bool>,
    pub secondary: bool,
    pub expanded: bool,
    pub(crate) drawer: bool,
    pub(super) overlay: Overlay,
    pub(super) session: session::SessionPanel,
    pub(super) devices: Option<devices::Panel>,
    pub(super) search: TextEdit,
    pub(super) find: Option<find::Find>,
    pub(super) picked: usize,
    pub(super) members: Vec<Value>,
    pub(super) dock_listing: Option<(Page, Value)>,
    pub(super) dock_request: Option<Uuid>,
    pub(super) surface: History<Surface>,
    pub(super) layout: Layout,
    pub(super) listing: Value,
    pub(crate) appearance_tab: usize,
    pub(super) closed: Vec<History<Page>>,
    pub(super) follow: Option<Uuid>,
    pub(super) since: time::OffsetDateTime,
}
impl Default for Navigation {
    fn default() -> Self {
        Self {
            settings: false,
            start_at: None,
            system: true,
            collapsed: false,
            mod_send: false,
            previews: false,
            tasks: Default::default(),
            recording: None,
            automatic_titles: None,
            secondary: false,
            expanded: false,
            drawer: false,
            overlay: Overlay::None,
            session: Default::default(),
            devices: None,
            search: Default::default(),
            find: None,
            picked: 0,
            members: vec![],
            dock_listing: None,
            dock_request: None,
            surface: History::new(Surface::Empty),
            layout: Layout::default(),
            listing: Value::Null,
            appearance_tab: 0,
            closed: vec![],
            follow: None,
            since: time::OffsetDateTime::now_utc(),
        }
    }
}
impl Navigation {
    pub fn has_overlay(&self) -> bool {
        self.overlay != Overlay::None || self.drawer
    }
    pub fn dock_open(&self) -> bool {
        self.dock().is_some_and(|d| d.open)
    }
    pub fn activate(&mut self, sid: &str) {
        self.layout.session = Some(sid.to_owned());
        self.visit(Surface::Chat(sid.to_owned()));
    }
    pub(super) fn visit(&mut self, surface: Surface) {
        self.find = None;
        self.devices = None;
        self.follow = None;
        self.since = time::OffsetDateTime::now_utc();
        self.dock_request = None;
        self.dock_listing = None;
        if self.surface.current() == &Surface::Empty {
            self.surface = History::new(surface)
        } else {
            self.surface.push(surface)
        }
        self.secondary = false;
        self.expanded = false;
        self.drawer = false;
        self.overlay = Overlay::None;
    }
    fn key(&self) -> &str {
        match self.surface.current() {
            Surface::Chat(id) => id,
            Surface::Empty => NO_SESSION,
            _ => MAIN_DOCK,
        }
    }
    pub(super) fn dock(&self) -> Option<&Dock> {
        self.layout.docks.iter().find(|d| d.key == self.key())
    }
    pub(super) fn dock_mut(&mut self) -> &mut Dock {
        let key = self.key().to_owned();
        let docks = &mut self.layout.docks;
        let dock = docks
            .iter()
            .position(|d| d.key == key)
            .map(|i| docks.remove(i))
            .unwrap_or_else(|| Dock {
                key,
                ..Default::default()
            });
        if docks.len() >= BUCKET_LIMIT {
            docks.remove(0);
        }
        docks.push(dock);
        docks.last_mut().unwrap()
    }
}
impl State {
    pub fn save_workspace(&self) {
        if self.secondary_window() {
            return;
        }
        let layout = &self.nav.layout;
        if let Some(root) = &self.root
            && !self.team.is_empty()
            && self.team == layout.team
            && self.user == layout.user
        {
            self.save_later(Layout::path(root, &self.user, &self.team), layout.clone());
        }
    }
    pub(super) fn insert_tab(&mut self, tab: History<Page>) {
        if !self.in_workspace() {
            return;
        }
        self.nav.secondary = false;
        let dock = self.nav.dock_mut();
        dock.tabs.push(tab);
        dock.active_index = dock.tabs.len() - 1;
        dock.open = true;
        self.save_workspace();
        self.load_dock()
    }
    pub fn new_tab(&mut self) {
        self.insert_tab(History::new(Page::New))
    }
    pub fn close_tab(&mut self) {
        if self.nav.settings || self.nav.has_overlay() {
            self.escape();
            return;
        }
        if let Some(dock) = self.nav.dock().filter(|d| d.open) {
            self.close_tab_at(dock.active_index)
        } else if self.terminal.is_some() {
            self.terminal = None;
        } else if let Some(handle) = &self.handle {
            handle.update(|_, tx| tx.request_user_close());
        }
    }
    pub(super) fn close_tab_at(&mut self, index: usize) {
        let dock = self.nav.dock_mut();
        if !dock.open || index >= dock.tabs.len() {
            return;
        }
        let tab = dock.tabs.remove(index);
        if index < dock.active_index || dock.active_index == dock.tabs.len() {
            dock.active_index = dock.active_index.saturating_sub(1);
        }
        dock.open = !dock.tabs.is_empty();
        if !dock.open {
            self.nav.expanded = false;
            self.restore_composer_focus();
        }
        if self.nav.closed.len() >= HISTORY_LIMIT {
            self.nav.closed.remove(0);
        }
        self.nav.closed.push(tab);
        self.save_workspace();
        self.load_dock()
    }
    pub(super) fn move_tab(&mut self, from: usize, to: usize) {
        let dock = self.nav.dock_mut();
        if !dock.open || from == to || from.max(to) >= dock.tabs.len() {
            return;
        }
        let tab = dock.tabs.remove(from);
        dock.tabs.insert(to, tab);
        let active = dock.active_index;
        dock.active_index = if active == from {
            to
        } else if from < active && active <= to {
            active - 1
        } else if to <= active && active < from {
            active + 1
        } else {
            active
        };
        self.save_workspace()
    }
    pub fn reopen_tab(&mut self) {
        if self.in_workspace()
            && let Some(tab) = self.nav.closed.pop()
        {
            self.insert_tab(tab)
        }
    }
    pub fn select_tab(&mut self, index: usize) {
        if !self.in_workspace() {
            return;
        }
        let dock = self.nav.dock_mut();
        let index = if index == usize::MAX {
            dock.tabs.len().saturating_sub(1)
        } else {
            index
        };
        if index >= dock.tabs.len() {
            return;
        }
        dock.active_index = index;
        dock.open = true;
        self.nav.secondary = false;
        self.save_workspace();
        self.load_dock()
    }
    pub fn cycle_tab(&mut self, step: i32) {
        if let Some(dock) = self.nav.dock().filter(|d| d.open) {
            self.select_tab(
                (dock.active_index as i32 + step).rem_euclid(dock.tabs.len() as i32) as usize,
            );
        }
    }
    pub fn toggle_dock(&mut self) {
        if !self.in_workspace() {
            return;
        }
        if self.nav.dock().is_none_or(|d| d.tabs.is_empty()) {
            self.new_tab();
            return;
        }
        let dock = self.nav.dock_mut();
        dock.open = !dock.open;
        self.nav.expanded = false;
        self.nav.secondary = false;
        if !self.nav.dock_open() {
            self.restore_composer_focus();
        }
        self.load_dock();
    }
    pub fn toggle_expanded(&mut self) {
        if self.nav.dock_open() {
            self.nav.expanded = !self.nav.expanded
        }
    }
    pub(super) fn navigate_tab(&mut self, page: Page) {
        if !self.nav.dock_open() {
            self.toggle_dock()
        }
        let dock = self.nav.dock_mut();
        if let Some(tab) = dock.tabs.get_mut(dock.active_index) {
            tab.push(page)
        }
        self.save_workspace();
        self.load_dock();
    }
    pub(super) fn tab_history(&mut self, step: i32) {
        let dock = self.nav.dock_mut();
        if let Some(tab) = dock.tabs.get_mut(dock.active_index)
            && let Some(i) = tab.target(step)
        {
            tab.nav_history_index = i;
            self.save_workspace();
            self.load_dock()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scoped_tab_history_survives_restart_without_live_sessions() {
        let mut state = State::default();
        scene(&mut state);
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        state.root = Some(dir.clone());
        state.nav.layout = Layout::load(&dir, "local", "fixture", &state.rows);
        state.new_tab();
        state.navigate_tab(Page::Files);
        state.navigate_tab(Page::Details);
        state.tab_history(-1);
        state.navigate_tab(Page::Browser);
        state.new_tab();
        state.navigate_tab(Page::Inbox);
        state.navigate_tab(Page::Board);
        state.navigate_tab(Page::Marketplace);
        state.close_tab();
        state.reopen_tab();
        state.cycle_tab(-1);
        state.nav.activate("two");
        state.new_tab();
        let loaded = Layout::load(&dir, "local", "fixture", &state.rows);
        assert_eq!(loaded.docks.len(), 2);
        assert_eq!(loaded.docks[0].tabs.len(), 2);
        assert_eq!(
            loaded.docks[0].selected().unwrap().nav_history,
            vec![Page::New, Page::Files, Page::Browser]
        );
        assert_eq!(
            loaded.docks[0].tabs[1].nav_history,
            vec![Page::New, Page::Inbox, Page::Board, Page::Marketplace]
        );
        assert!(loaded.docks.iter().all(|d| !d.open));
        assert!(
            Layout::load(&dir, "other", "fixture", &state.rows)
                .docks
                .is_empty()
        );
        assert!(
            Layout::load(&dir, "local", "other", &state.rows)
                .docks
                .is_empty()
        );
        let mut dock: Dock = serde_json::from_value(json!({"key":"one","tabs":[
            {"navHistory":["team.ssh-terminal"],"navHistoryIndex":0},
            {"navHistory":["team.new-tab","team.terminal","team.files"],"navHistoryIndex":999},
            {"navHistory":[],"navHistoryIndex":0},
            {"navHistory":["team.details"],"navHistoryIndex":0}],"activeIndex":1}))
        .unwrap();
        dock.restore();
        assert_eq!(dock.tabs.len(), 2);
        assert_eq!(*dock.selected().unwrap().current(), Page::Files);
        assert_eq!(dock.selected().unwrap().nav_history_index, 1);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
