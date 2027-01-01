mod devices;
pub(crate) mod find;
mod navigation;
mod overlays;
mod panels;
mod preferences;
mod project;
mod session;
pub(crate) use session::session_shortcut;
mod sidebar;
use super::*;
use crate::{
    design::{self, Palette, chat_avatar, icon, label},
    i18n::tr,
};
pub use navigation::Navigation;
pub(crate) use navigation::Surface;
use navigation::{Layout, Overlay, Page};
pub use overlays::preferences;
pub(crate) use preferences::{Activity, EditQueue, Reading};
use rune::{Color, El, Key, ScrollSpec, col, el, row, spacer, text_input};
use view::title;

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Preferences {
    team: String,
    theme: String,
    locale: String,
    collapsed: bool,
    mod_send: bool,
    previews: bool,
    tasks: preferences::Tasks,
}
impl State {
    pub(crate) fn on_surface(&self, surface: &Surface) -> bool {
        self.in_workspace() && self.nav.surface.current() == surface && self.editor.is_none()
    }
    pub(crate) fn viewing_integrations(&self) -> bool {
        self.on_surface(&Surface::Marketplace)
    }
    fn leave_surface(&mut self) {
        if self.on_surface(&Surface::Computer) {
            self.clear_website_access();
        }
        self.disconnect_display();
        self.clear_integration_key();
        self.close_code();
    }
    fn in_workspace(&self) -> bool {
        !self.user.is_empty()
            && !self.team.is_empty()
            && !self.nav.settings
            && !self.platform.suspended()
    }

    pub fn restore_workspace(&mut self) {
        let Some(root) = self.root.clone() else {
            return;
        };
        let user = self.user.clone();
        self.run(move |_, _| {
            flush_writes();
            let mut prefs = std::fs::read(root.join(format!("preferences-{user}.json")))
                .ok()
                .and_then(|b| serde_json::from_slice::<Preferences>(&b).ok())
                .unwrap_or_default();
            if prefs.theme.is_empty() {
                prefs.theme =
                    std::fs::read_to_string(root.join(format!("theme-{user}"))).unwrap_or_default();
            }
            if prefs.team.is_empty()
                && let Ok(saved) = std::fs::read_to_string(root.join(format!("rune-{user}")))
            {
                prefs.team = saved.split('/').next().unwrap_or_default().into();
            }
            if prefs.locale.is_empty() {
                prefs.locale = std::env::var("LANG").unwrap_or_default();
            }
            let locale = i18n::load(&prefs.locale);
            Ok(Box::new(move |s| {
                i18n::select(locale);
                s.dark = prefs.theme == "ink";
                s.nav.system = !matches!(prefs.theme.as_str(), "paper" | "ink");
                s.nav.collapsed = prefs.collapsed;
                s.nav.mod_send = prefs.mod_send;
                s.nav.previews = prefs.previews;
                s.nav.tasks = prefs.tasks;
                s.nav.tasks.bindings.validate();
                if let Some(t) = s
                    .teams
                    .iter()
                    .find(|t| t["id"] == prefs.team)
                    .or_else(|| s.teams.first())
                {
                    s.select_team(t["id"].as_str().unwrap().to_owned());
                }
            }))
        })
    }
    pub(crate) fn save_preferences(&mut self) {
        for handle in self.peers() {
            let (user, root) = (self.user.clone(), self.root.clone());
            let (system, dark, mod_send, previews) = (
                self.nav.system,
                self.dark,
                self.nav.mod_send,
                self.nav.previews,
            );
            let tasks = self.nav.tasks.clone();
            handle.update(move |s, _| {
                if s.user != user || s.root != root || user.is_empty() {
                    return;
                }
                if !previews && s.nav.previews {
                    platform::clear_notifications(s);
                }
                s.nav.system = system;
                s.dark = dark;
                s.nav.mod_send = mod_send;
                s.nav.previews = previews;
                s.nav.tasks = tasks;
                s.store_preferences();
            });
        }
        self.store_preferences();
    }
    fn store_preferences(&self) {
        if self.secondary_window() {
            return;
        }
        let Some(root) = self.root.as_ref().filter(|_| !self.user.is_empty()) else {
            return;
        };
        let prefs = Preferences {
            team: self.team.clone(),
            locale: i18n::LANGUAGES[i18n::current()].0.into(),
            theme: if self.nav.system {
                "system"
            } else if self.dark {
                "ink"
            } else {
                "paper"
            }
            .into(),
            collapsed: self.nav.collapsed,
            mod_send: self.nav.mod_send,
            previews: self.nav.previews,
            tasks: self.nav.tasks.clone(),
        };
        self.save_later(root.join(format!("preferences-{}.json", self.user)), prefs);
    }
    pub fn select_team(&mut self, team: String) {
        if self.busy
            || self.queue_busy
            || team.is_empty()
            || !self.teams.iter().any(|t| t["id"] == team)
        {
            return;
        }
        let Some(root) = self.root.clone() else {
            return;
        };
        let user = self.user.clone();
        let start_at = self.nav.start_at.take();
        if self.team != team {
            self.save();
            self.leave_turn();
            self.portraits = Default::default();
            self.clear_team_settings();
            self.leave_code_workspace();
            self.computer = Default::default();
            self.productivity = Default::default();
            self.integrations = Default::default();
            self.close_code();
            platform::clear_notifications(self);
            self.nav = Navigation {
                system: self.nav.system,
                collapsed: self.nav.collapsed,
                mod_send: self.nav.mod_send,
                previews: self.nav.previews,
                tasks: self.nav.tasks.clone(),
                ..Default::default()
            };
            self.attachment = None;
            self.upload = None;
            self.pending = None;
            self.chat = Value::Null;
            self.rows.clear();
            self.edit = TextEdit::default();
            self.approval = None;
            self.team = team.clone();
        }
        if let Some(api) = self.api.as_mut() {
            api.select_scope(&user, &team);
        }
        self.window_scope_changed();
        self.run(move |api, _| {
            let rows = api.cached_chats(&team)?;
            let mut layout = Layout::load(&root, &user, &team, &rows);
            if layout.session.is_none()
                && let Ok(saved) = std::fs::read_to_string(root.join(format!("rune-{user}")))
                && let Some((t, sid)) = saved.split_once('/')
                && t == team
            {
                layout.session = Some(sid.into())
            }
            if start_at.is_some() {
                layout.session = start_at;
            }
            let selected = rows
                .iter()
                .find(|r| r["sessionId"].as_str() == layout.session.as_deref())
                .or_else(|| rows.first())
                .and_then(|r| r["sessionId"].as_str())
                .map(str::to_owned);
            Ok(Box::new(move |s| {
                s.rows = rows;
                s.nav.layout = layout;
                s.store_preferences();
                if let Some(id) = selected {
                    s.open(id)
                } else {
                    s.leave_turn();
                    s.nav.visit(Surface::Empty);
                    s.chat = Value::Null;
                }
            }))
        })
    }
    pub fn open(&mut self, sid: String) {
        self.open_after_admission(sid, None)
    }
    pub(crate) fn open_after_admission(&mut self, sid: String, stream: Option<String>) {
        if self.busy || self.queue_busy || !self.rows.iter().any(|r| r["sessionId"] == sid) {
            return;
        }
        self.save();
        let team = self.team.clone();
        let user = self.user.clone();
        let root = self.root.clone();
        self.run(move |api, _| {
            let chat = if stream.is_some() {
                api.thread(&team, &sid)?
            } else {
                api.cached_thread(&team, &sid)?
            };
            flush_writes();
            let mut draft = storage::load(
                root.as_deref().context("No workspace directory")?,
                &user,
                &team,
                &sid,
            )?;
            Ok(Box::new(move |s| {
                s.leave_surface();
                s.nav.activate(&sid);
                s.nav.settings = false;
                if s.chat["sessionId"] != sid {
                    s.leave_turn();
                    s.attachment = None;
                    s.upload = None;
                    if let Some(current) = s.window_draft(&sid) {
                        draft = current;
                    }
                    s.unconfirmed = draft.unconfirmed.take();
                    s.turn.waiting = draft.waiting.take();
                    s.edit = draft.restore();
                }
                s.chat = chat;
                if s.unconfirmed.is_some() && !s.turn_active() {
                    s.reconcile();
                } else {
                    s.restore_admitted_turn(stream.as_deref());
                }
                s.load_dock();
                s.save_workspace();
            }))
        })
    }
    pub fn go_flow(&mut self) {
        self.leave_surface();
        if let Some(sid) = self.chat["sessionId"].as_str() {
            self.nav.activate(sid)
        } else {
            self.nav.visit(Surface::Empty)
        }
    }
    fn restore_composer_focus(&self) {
        if self.composing_here()
            && let Some(handle) = &self.handle
        {
            handle.update(|s, tx| {
                if s.composing_here()
                    && !s.nav.has_overlay()
                    && s.nav.find.is_none()
                    && s.terminal.is_none()
                    && s.preview.is_none()
                {
                    tx.focus("composer", false);
                }
            });
        }
    }

    pub fn toggle_sidebar(&mut self) {
        if !self.in_workspace() {
            return;
        }
        self.nav.collapsed = !self.nav.collapsed;
        self.nav.drawer = false;
        self.save_preferences()
    }
    pub fn toggle_secondary(&mut self) {
        if !self.in_workspace() {
            return;
        }
        if self.nav.dock_open() {
            self.toggle_dock()
        }
        self.nav.devices = None;
        self.nav.secondary = !self.nav.secondary;
    }
    pub fn open_settings(&mut self) {
        if self.user.is_empty() {
            return;
        }
        self.nav.overlay = Overlay::None;
        self.nav.find = None;
        self.nav.drawer = false;
        self.disconnect_display();
        self.stop_code_streams();
        self.clear_integration_key();
        self.clear_website_access();
        self.nav.settings = true;
        self.open_account()
    }
    pub fn close_settings(&mut self) {
        self.account.leave_settings();
        if self.viewing_credentials() {
            self.clear_website_access()
        }
        self.nav.settings = false;
        self.nav.recording = None;
        self.clear_security();
        self.clear_provider_key();
        self.nav.drawer = false;
        self.nav.overlay = Overlay::None;
    }
    pub fn shortcuts(&mut self) {
        if self.user.is_empty() {
            return;
        }
        self.nav.overlay = Overlay::Shortcuts;
    }
    pub fn escape(&mut self) {
        if self.preview.is_some() {
            crate::preview::close(self);
            return;
        }
        if self.viewing_display() {
            self.disconnect_display();
            return;
        }
        if self.nav.overlay != Overlay::None {
            self.nav.overlay = Overlay::None
        } else if self.nav.drawer {
            self.nav.drawer = false
        } else if self.nav.settings {
            if !self.account.dismiss_dialog() {
                self.close_settings()
            }
        } else if self.composing_here() && (self.cancel_queue_edit() || self.cancel_discard()) {
        } else if self.nav.find.is_some() {
            self.dismiss_find()
        } else if self.nav.expanded {
            self.nav.expanded = false
        } else if self.nav.secondary {
            self.nav.secondary = false
        } else if self.nav.dock_open() {
            self.toggle_dock()
        } else if self.editor.is_some() {
            self.close_code()
        } else if !self.stream.is_empty() {
            self.stop()
        }
    }
    pub fn cycle_session(&mut self, step: i32) {
        if !self.in_workspace() || self.rows.is_empty() {
            return;
        }
        let i = self
            .rows
            .iter()
            .position(|row| row["sessionId"] == self.chat["sessionId"])
            .unwrap_or_default();
        let next = (i as i32 + step).rem_euclid(self.rows.len() as i32) as usize;
        if let Some(id) = self.rows[next]["sessionId"].as_str() {
            self.open(id.to_owned())
        }
    }
    pub fn cycle_attention(&mut self, step: i32) {
        if !self.in_workspace() || self.busy || self.queue_busy {
            return;
        }
        let team = self.team.clone();
        let current = self.chat["sessionId"].clone();
        self.run(move |api, _| {
            let pending = api.get(&panels::listing_url(&Surface::Inbox, &team))?;
            let items = pending["conversations"]
                .as_array()
                .context("Missing inbox")?;
            let targets: Vec<_> = items
                .iter()
                .filter(|v| v["isOwner"] == true)
                .filter_map(|v| id(&v["sessionId"]).ok().map(str::to_owned))
                .collect();
            Ok(Box::new(move |s| {
                let n = s.rows.len() as i32;
                let i = s
                    .rows
                    .iter()
                    .position(|r| r["sessionId"] == current)
                    .map_or(if step > 0 { -1 } else { 0 }, |i| i as i32);
                let next = (1..=n)
                    .map(|j| (i + step * j).rem_euclid(n) as usize)
                    .filter_map(|j| s.rows[j]["sessionId"].as_str())
                    .find(|sid| targets.iter().any(|id| id == sid));
                if let Some(sid) = next {
                    s.open(sid.to_owned());
                } else {
                    s.notice = tr("You're all caught up").into();
                }
            }))
        });
    }

    pub fn go_board(&mut self) {
        self.close_settings();
        self.page(Surface::Board)
    }
    pub fn go_inbox(&mut self) {
        self.page(Surface::Inbox)
    }
    pub(crate) fn page(&mut self, surface: Surface) {
        if !self.in_workspace() || self.busy || self.queue_busy {
            return;
        }
        match &surface {
            Surface::Chat(sid) => return self.open(sid.clone()),
            Surface::Empty => return self.go_flow(),
            _ => {}
        }
        self.leave_surface();
        self.nav.visit(surface.clone());
        self.nav.listing = Value::Null;
        let url = match surface {
            Surface::Board => return self.open_productivity(),
            Surface::Marketplace => return self.open_integrations(),
            Surface::Code => return self.open_code_workspace(),
            Surface::Computer => return self.open_computer(),
            _ => panels::listing_url(&surface, &self.team),
        };
        let team = self.team.clone();
        self.run(move |api, _| {
            let data = api.cached_listing(&team, &url)?;
            Ok(Box::new(move |s| s.nav.listing = data))
        });
    }
    // Foreground reads never take over a running turn, editor, local draft or navigation.
    pub(crate) fn refresh_visible_workspace(&mut self) {
        if !self.in_workspace() || !self.platform.foreground() || self.busy || self.turn_active() {
            return;
        }
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let surface = self.nav.surface.current().clone();
        match surface {
            Surface::Board => return self.refresh_productivity_if_stale(),
            Surface::Marketplace => return self.refresh_integrations_if_stale(),
            Surface::Code | Surface::Computer => return,
            _ => {}
        }
        let sid = match &surface {
            Surface::Chat(key) => Some(key.clone()),
            _ => None,
        };
        let team = self.team.clone();
        let listing = match &surface {
            Surface::Chat(_) | Surface::Empty => None,
            _ => Some(panels::listing_url(&surface, &team)),
        };
        if api.visible_reads_fresh(sid.as_deref(), listing.as_deref()) {
            return;
        }
        let user = self.user.clone();
        let generation = self.generation;
        let foreground = self.account.foreground;
        std::thread::spawn(move || {
            let result = (|| -> Result<_> {
                let rows = api.cached_chats(&team)?;
                let chat = sid
                    .as_deref()
                    .filter(|id| rows.iter().any(|r| r["sessionId"] == *id))
                    .map(|id| api.cached_thread(&team, id))
                    .transpose()?;
                let data = listing
                    .as_deref()
                    .map(|url| api.cached_listing(&team, url))
                    .transpose()?;
                Ok((rows, chat, data))
            })();
            handle.update(move |s, _| {
                if s.generation != generation
                    || s.account.foreground != foreground
                    || s.user != user
                    || s.team != team
                    || s.busy
                    || s.turn_active()
                    || !s.in_workspace()
                    || !s.platform.foreground()
                    || s.nav.surface.current() != &surface
                {
                    return;
                }
                match result {
                    Ok((rows, chat, data)) => {
                        s.rows = rows;
                        if let Some(chat) = chat {
                            s.chat = chat;
                            s.restore_turn();
                        } else if matches!(surface, Surface::Chat(_)) {
                            // The current account can no longer see the selected conversation.
                            s.save();
                            s.leave_turn();
                            s.close_code();
                            s.chat = Value::Null;
                            s.edit = TextEdit::default();
                            s.nav.visit(Surface::Empty);
                            if let Some(api) = &s.api {
                                api.invalidate_reads();
                            }
                        }
                        if let Some(data) = data {
                            s.nav.listing = data;
                        }
                    }
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    Err(e) => s.notice = e.to_string(),
                }
            });
        });
    }

    pub fn refresh(&mut self) {
        if let Some(api) = &self.api {
            api.invalidate_reads();
        }
        if self.nav.settings {
            self.open_account()
        } else if self.nav.dock_open() && self.in_workspace() {
            self.load_dock()
        } else if self.in_workspace() {
            match self.nav.surface.current() {
                Surface::Chat(_) | Surface::Empty => self.select_team(self.team.clone()),
                Surface::Marketplace => self.refresh_integrations(),
                Surface::Code => self.open_code_workspace(),
                page => self.page(page.clone()),
            }
        }
    }
    pub fn history(&mut self, step: i32) {
        if !self.in_workspace() || self.busy || self.queue_busy {
            return;
        }
        if self.nav.dock_open()
            && self
                .nav
                .dock()
                .and_then(|d| d.selected())
                .and_then(|t| t.target(step))
                .is_some()
        {
            self.tab_history(step);
        } else if let Some(index) = self.nav.surface.target(step) {
            self.nav.surface.nav_history_index = index;
            self.page(self.nav.surface.at(index).clone())
        }
    }
}
pub fn render(s: &State, p: &Palette, w: f32, h: f32, scale: f32) -> El {
    let compact = w < 620.;
    let docked = s.nav.dock_open();
    let alone = (docked && s.nav.expanded) || (w < 760. && (docked || s.nav.secondary));
    let hidden = compact || s.nav.collapsed || alone || (w < 980. && (docked || s.nav.secondary));
    let side = if hidden {
        0.
    } else if w < 960. {
        222.
    } else {
        280.
    };
    let main = w - side - 16.;
    let panel = if alone {
        main
    } else if docked {
        (main * 0.5).clamp(300., 700.)
    } else if s.nav.secondary {
        300.
    } else {
        0.
    };
    let desk = if p.dark { p.sunken } else { p.canvas };
    let mut frame = row()
        .fill(desk)
        .key("workspace")
        .w_full()
        .grow(1.)
        .min_h(0.)
        .py(8.)
        .gap(8.);
    if !hidden {
        frame = frame.child(sidebar::sidebar(s, p, side))
    } else {
        frame = frame.child(el().key("left-margin").w(0.))
    }
    if !alone {
        let mut bar = row()
            .key("workspace-bar")
            .w_full()
            .h(44.)
            .px(12.)
            .gap(8.)
            .center_y()
            .window_drag();
        if hidden {
            bar = bar
                .child(el().key("window-controls").w(68. / s.platform.zoom()))
                .child(
                    p.icon_button("panel-left", "Toggle sidebar", move |s| {
                        if compact || s.nav.dock_open() || s.nav.secondary {
                            s.nav.drawer = true
                        } else {
                            s.toggle_sidebar()
                        }
                    })
                    .key("sidebar-toggle"),
                )
                .child(
                    p.icon_button("search", "Search", State::toggle_search)
                        .key("header-search"),
                );
        }
        let body = if s.editor.is_some()
            || matches!(s.nav.surface.current(), Surface::Chat(_) | Surface::Empty)
        {
            view::conversation(s, p, (main - panel - 48.).clamp(180., 684.), scale, bar)
        } else {
            panels::main_page(s, p, bar, main - panel, (h - 60.).max(0.))
        };
        frame = frame.child(body.key("main-pane").role("main"))
    }
    if docked {
        frame = frame.child(panels::dock(s, p, panel, alone))
    } else if s.nav.secondary {
        frame = frame.child(panels::secondary(s, p, panel, alone))
    }
    frame = frame.child(el().key("right-margin").w(0.));
    if s.nav.drawer && hidden {
        frame = frame.child(
            el().pin(Some(0.), Some(0.), Some(0.), Some(0.))
                .fill(Color::BLACK.alpha(0.22))
                .child(design::panel(
                    sidebar::sidebar(s, p, w.min(280.))
                        .fill(desk)
                        .modal(true, |s: &mut State| s.nav.drawer = false),
                )),
        );
    }
    frame
}

pub fn overlay(s: &State, p: &Palette, w: f32, h: f32, root: El) -> El {
    overlays::overlay(s, p, w, h, root)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rune::{Env, Runtime};

    #[test]
    fn primary_controls_fit_the_window_at_desktop_zoom_limits() {
        for (w, h, scale) in [(720., 500., 1.), (1280., 900., 2.), (1920., 1080., 1.5)] {
            for zoom in [50, 100, 200] {
                for dark in [false, true] {
                    let mut s = State::default();
                    scene(&mut s);
                    s.nav.system = true;
                    s.platform.set_zoom(zoom);
                    let mut rt = Runtime::new(s, view::render, (w, h), Env::new(dark, scale));
                    for key in ["composer", "dock-new", "secondary-close"] {
                        rt.frame(0.);
                        rt.frame(0.5);
                        let (x, y) = rt.find(key).unwrap();
                        let (width, height) = rt.viewport();
                        assert!(
                            x > 0. && y > 0. && x < width && y < height,
                            "{key} ({x}, {y}) outside {w} x {h} at {zoom}%"
                        );
                        rt.update(|s, _| {
                            if key == "composer" {
                                s.new_tab()
                            } else {
                                s.toggle_secondary()
                            }
                        });
                    }
                }
            }
        }
    }

    #[test]
    fn dragging_and_closing_a_background_tab_preserve_the_selected_page() {
        let mut s = State::default();
        scene(&mut s);
        s.new_tab();
        s.navigate_tab(Page::Files);
        s.new_tab();
        s.navigate_tab(Page::Details);
        let mut rt = Runtime::new(s, view::render, (1280., 900.), Env::default());
        rt.frame(0.);
        rt.frame(0.5);
        let (x, y) = rt.find("dock-tab-0").unwrap();
        let (to, _) = rt.find("dock-tab-1").unwrap();
        rt.pointer_down(x, y);
        rt.pointer_move(x + 10., y);
        rt.pointer_move(to, y);
        rt.pointer_up(to, y);
        rt.frame(0.016);
        let dock = rt.state.nav.dock().unwrap();
        assert_eq!(dock.active_index, 0);
        assert_eq!(*dock.selected().unwrap().current(), Page::Details);
        rt.update(|s, _| s.close_tab_at(1));
        assert_eq!(
            *rt.state.nav.dock().unwrap().selected().unwrap().current(),
            Page::Details
        );
    }
}
