use super::*;

#[derive(Clone)]
enum Target {
    Chat(String),
    Member(String),
    Team(String),
    Action(fn(&mut State)),
}

impl State {
    pub fn toggle_search(&mut self) {
        if self.nav.overlay == Overlay::Search {
            self.escape();
            return;
        }
        if !self.in_workspace() {
            return;
        }
        self.nav.overlay = Overlay::Search;
        self.nav.search = TextEdit::default();
        self.nav.picked = 0;
        self.nav.members.clear();
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let (owner, team, generation) = (self.user.clone(), self.team.clone(), self.generation);
        std::thread::spawn(move || {
            let reply = api.get(&format!("/teams/{team}/members?includeRemoved=false"));
            handle.update(move |s, _| {
                if s.team != team
                    || s.user != owner
                    || generation != s.generation
                    || s.nav.overlay != Overlay::Search
                {
                    return;
                }
                match reply {
                    Ok(mut data) => {
                        if let Some(members) = data["members"].as_array_mut() {
                            members.retain(|m| m["removedAt"].is_null() && id(&m["id"]).is_ok());
                            s.nav.members = std::mem::take(members);
                        }
                    }
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    Err(_) => (),
                }
            });
        });
    }
    fn results(&self) -> Vec<(String, Target)> {
        let q = self.nav.search.text.trim().to_lowercase();
        let mut results = Vec::new();
        for chat in &self.rows {
            let name = title(chat);
            if name.to_lowercase().contains(&q)
                || chat["lastMessage"]["text"]
                    .as_str()
                    .is_some_and(|t| t.to_lowercase().contains(&q))
            {
                results.push((
                    name.into(),
                    Target::Chat(chat["sessionId"].as_str().unwrap().into()),
                ));
            }
        }
        for (name, action) in [
            ("Settings", State::open_settings as fn(&mut State)),
            ("Preferences", State::open_preferences),
            ("Members", State::open_members),
            ("Computers & runtimes", State::open_computers),
            ("New window", crate::platform::new_window),
            ("Inbox", State::go_inbox),
            ("Board", |s| s.page(Surface::Board)),
            ("Marketplace", |s| s.page(Surface::Marketplace)),
            ("Files", |s| s.navigate_tab(Page::Files)),
            ("New tab", State::new_tab),
            ("Toggle sidebar", State::toggle_sidebar),
            ("Keyboard shortcuts", State::shortcuts),
        ] {
            if tr(name).to_lowercase().contains(&q) || name.to_lowercase().contains(&q) {
                results.push((tr(name).into(), Target::Action(action)));
            }
        }
        for team in &self.teams {
            if team["id"] != self.team
                && let Some(name) = team["name"]
                    .as_str()
                    .filter(|x| x.to_lowercase().contains(&q))
            {
                results.push((
                    tr("Switch to {team}").replace("{team}", name),
                    Target::Team(team["id"].as_str().unwrap().into()),
                ))
            }
        }
        if !q.is_empty() {
            for m in &self.nav.members {
                if let Some(name) = m["name"].as_str().or(m["username"].as_str())
                    && [name, m["username"].as_str().unwrap_or("")]
                        .iter()
                        .any(|x| x.to_lowercase().contains(&q))
                {
                    results.push((
                        name.to_owned(),
                        Target::Member(m["id"].as_str().unwrap().into()),
                    ));
                }
            }
        }
        results
    }
    fn choose(&mut self, target: Target) {
        self.nav.overlay = Overlay::None;
        self.nav.drawer = false;
        match target {
            Target::Chat(id) => self.open(id),
            Target::Member(id) => {
                if let Some(sid) = self
                    .rows
                    .iter()
                    .find(|r| r["faces"][0]["id"] == id && r["group"] != true)
                    .and_then(|r| r["sessionId"].as_str())
                {
                    self.open(sid.into())
                } else {
                    self.open_members();
                }
            }
            Target::Team(team) => self.select_team(team),
            Target::Action(action) => action(self),
        }
    }
}

fn search(s: &State, p: &Palette, w: f32, h: f32) -> El {
    let prompt = tr("Search Bots, tasks, people or pages…");
    let input = text_input(&s.nav.search, design::font(15., 400.))
        .key("global-search")
        .single_line()
        .label(prompt)
        .placeholder(prompt, p.muted)
        .grow(1.)
        .min_w(0.)
        .h(42.)
        .color(p.ink)
        .on_mount_any(|tx| tx.focus("global-search", false))
        .on_edit(|s: &mut State| &mut s.nav.search)
        .on_input_change(|s: &mut State, tx| {
            s.nav.picked = 0;
            tx.scroll_to_instant("results", 0., 0.);
        })
        .on_input_key(|s: &mut State, event, tx| {
            if s.nav.search.is_composing() || !matches!(event.key, Key::Up | Key::Down) {
                return false;
            }
            let count = s.results().len();
            if count == 0 {
                return false;
            }
            s.nav.picked =
                (s.nav.picked + if event.key == Key::Down { 1 } else { count - 1 }) % count;
            tx.scroll_into_view(format!("result-{}", s.nav.picked));
            true
        })
        .on_submit(|s: &mut State, _| {
            if !s.nav.search.is_composing()
                && let Some((_, target)) = s.results().into_iter().nth(s.nav.picked)
            {
                s.choose(target)
            }
        });
    let mut list = col()
        .key("results")
        .w_full()
        .grow(1.)
        .min_h(0.)
        .gap(2.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    let results = s.results();
    if results.is_empty() {
        list = list.child(label(tr("No results"), 14., 400., p.muted).padding(12.));
    }
    for (i, (name, target)) in results.into_iter().enumerate() {
        let glyph = match &target {
            Target::Chat(_) => "messages-square",
            Target::Member(_) => "user",
            Target::Team(_) => "layout-grid",
            Target::Action(_) => "command",
        };
        let selected = i == s.nav.picked;
        let mut item = row()
            .key(format!("result-{i}"))
            .role("button")
            .label(name.clone())
            .focusable(true)
            .a11y_selected(selected)
            .h(40.)
            .w_full()
            .px(10.)
            .gap(10.)
            .center_y()
            .radius(8.)
            .fill(if selected {
                p.selected
            } else {
                Color::TRANSPARENT
            })
            .hover_fill(p.hover)
            .focus_ring(2., -2., p.focus)
            .child(icon(glyph, 16., p.secondary))
            .child(
                label(&name, 14., 500., p.ink)
                    .max_lines(1)
                    .grow(1.)
                    .min_w(0.),
            )
            .on_press(move |s: &mut State| s.choose(target.clone()));
        if selected {
            item = item
                .child(label(tr("Open"), 12., 400., p.muted))
                .child(label("↵", 14., 400., p.muted));
        }
        list = list.child(item)
    }
    design::modal(
        col()
            .key("palette")
            .role("dialog")
            .label(tr("Search"))
            .modal(true, dismiss)
            .w((w - 32.).min(620.))
            .h((h - 72.).min(500.))
            .padding(10.)
            .gap(8.)
            .fill(p.raised)
            .border(1., p.line)
            .radius(16.)
            .child(
                row()
                    .w_full()
                    .px(8.)
                    .center_y()
                    .gap(10.)
                    .child(icon("search", 18., p.secondary))
                    .child(input)
                    .child(p.icon_button("x", "Close", dismiss)),
            )
            .child(el().h(1.).w_full().fill(p.line))
            .child(p.scrollbar(list)),
    )
}

fn dismiss(s: &mut State) {
    s.nav.overlay = Overlay::None;
}
fn account_menu(s: &State, p: &Palette, height: f32) -> El {
    let mut pane = col()
        .key("account-selector")
        .role("dialog")
        .label(tr("Switch workspace"))
        .modal(true, dismiss)
        .w(242.)
        .max_h((height - 56.).max(140.))
        .gap(4.)
        .padding(8.)
        .radius(14.)
        .fill(p.raised)
        .border(1., p.line)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    for team in &s.teams {
        let id = team["id"].as_str().unwrap().to_owned();
        let active = id == s.team;
        let key = format!("team-{id}");
        let name = team["name"].as_str().unwrap_or("Workspace");
        pane = pane.child(
            p.button_raw(name, move |s| {
                dismiss(s);
                if !active {
                    s.select_team(id.clone())
                }
            })
            .key(key)
            .w_full()
            .a11y_selected(active)
            .fill(if active {
                p.selected
            } else {
                Color::TRANSPARENT
            }),
        );
    }
    design::dropdown(
        pane.child(el().w_full().h(1.).fill(p.line))
            .child(p.button("Settings", State::open_settings).w_full())
            .child(p.button("Keyboard shortcuts", State::shortcuts).w_full())
            .child(
                p.button("Sign out", |s| {
                    dismiss(s);
                    s.sign_out()
                })
                .w_full(),
            ),
    )
}

const SHORTCUTS: &[(&str, &str)] = &[
    ("Message a Bot", "⌘ N"),
    ("Search Bots, tasks and people", "⌘ K"),
    ("Find in conversation", "⌘ F"),
    ("Settings", "⌘ ,"),
    ("Toggle sidebar", "⌘ B"),
    ("Toggle workspace panel", "⌘ J"),
    ("Toggle task summary or Bot details", "⌘ I"),
    ("New window", "⇧ ⌘ N"),
    ("Computers & runtimes", "⇧ ⌘ E"),
    ("Team settings", "⇧ ⌘ ,"),
    ("New tab", "⌘ T"),
    ("Close tab", "⌘ W"),
    ("Reopen closed tab", "⇧ ⌘ T"),
    ("Previous / next tab", "⇧ ⌘ [ / ]"),
    ("Back / forward", "⌘ [ / ]"),
    ("Go to tab 1–8", "⌘ 1–8"),
    ("Go to last tab", "⌘ 9"),
    ("Switch Bot or task", "⌥ ↑ / ↓"),
    ("Bot or task needing you", "⌥ ⇧ ↑ / ↓"),
    ("Next / previous area", "F6 / ⇧ F6"),
    ("Sidebar row menu", "⇧ F10"),
    ("Expand / restore workspace panel", "⌘ ⇧ Enter"),
    ("Scroll conversation", "PageUp / PageDown"),
    ("Copy last reply", "⌘ ⌥ C"),
    ("Send message", "Enter"),
    ("New line", "⇧ Enter"),
    ("Close dialog or overlay", "Esc"),
    ("Zoom in / out", "⌘ + / −"),
    ("Reset zoom", "⌘ 0"),
    ("Keyboard shortcuts", "⌘ /"),
];
fn shortcuts(s: &State, p: &Palette) -> El {
    let mut list = col().w_full().gap(4.);
    for &(name, key) in SHORTCUTS {
        let key = if s.nav.mod_send && name == "Send message" {
            "⌘ Enter"
        } else {
            key
        };
        let key = if cfg!(target_os = "macos") {
            key.to_owned()
        } else if name == "Back / forward" {
            "Alt ← / →".into()
        } else {
            key.replace('⌘', "Ctrl")
                .replace('⌥', "Alt")
                .replace('⇧', "Shift")
        };
        list = list.child(
            row()
                .w_full()
                .h(36.)
                .center_y()
                .gap(10.)
                .child(
                    label(tr(name), 13., 400., p.ink)
                        .grow(1.)
                        .min_w(0.)
                        .max_lines(1),
                )
                .child(
                    label(&key, 13., 500., p.secondary)
                        .px(8.)
                        .py(4.)
                        .fill(p.sunken)
                        .radius(6.),
                ),
        );
    }
    list
}

pub(super) fn overlay(s: &State, p: &Palette, w: f32, h: f32, root: El) -> El {
    let layer = el().pin(Some(0.), Some(0.), Some(0.), Some(0.));
    let content = match s.nav.overlay {
        Overlay::None => return root,
        Overlay::Account => {
            layer.child(account_menu(s, p, h).pin(Some(16.), None, None, Some(56.)))
        }
        Overlay::Search => layer
            .center()
            .fill(Color::BLACK.alpha(0.22))
            .child(search(s, p, w, h)),
        Overlay::Shortcuts => layer
            .center()
            .fill(Color::BLACK.alpha(0.24))
            .child(design::modal(
                col()
                    .key("shortcuts")
                    .role("dialog")
                    .label(tr("Keyboard shortcuts"))
                    .modal(true, dismiss)
                    .w((w - 32.).min(560.))
                    .max_h(h - 48.)
                    .padding(18.)
                    .gap(10.)
                    .fill(p.raised)
                    .radius(16.)
                    .border(1., p.line)
                    .child(
                        row()
                            .w_full()
                            .center_y()
                            .child(label(tr("Keyboard shortcuts"), 17., 600., p.ink))
                            .child(spacer())
                            .child(p.icon_button("x", "Close", dismiss)),
                    )
                    .child(
                        p.scrollbar(
                            col()
                                .min_h(0.)
                                .w_full()
                                .scroll(ScrollSpec {
                                    stick_bottom: false,
                                })
                                .child(shortcuts(s, p)),
                        ),
                    ),
            )),
        Overlay::Language => {
            let mut menu = col()
                .key("language-select")
                .role("dialog")
                .label(tr("Language"))
                .modal(true, dismiss)
                .w(240.)
                .max_h(h - 32.)
                .scroll(ScrollSpec {
                    stick_bottom: false,
                })
                .padding(8.)
                .gap(2.)
                .radius(12.)
                .fill(p.raised)
                .border(1., p.line);
            for (i, &(code, name)) in i18n::LANGUAGES.iter().enumerate() {
                menu = menu.child(
                    p.button_raw(name, move |s| {
                        dismiss(s);
                        s.run(move |_, _| {
                            let locale = i18n::load(code);
                            Ok(Box::new(move |s| {
                                i18n::select(locale);
                                s.save_preferences();
                            }))
                        });
                    })
                    .a11y_selected(i18n::current() == i)
                    .w_full()
                    .fill(if i18n::current() == i {
                        p.selected
                    } else {
                        Color::TRANSPARENT
                    }),
                );
            }
            layer
                .center()
                .fill(Color::BLACK.alpha(0.18))
                .child(design::dropdown(menu))
        }
    };
    root.child(content)
}
pub fn preferences(s: &State, p: &Palette, narrow: bool) -> El {
    let mut tabs = if narrow {
        col().gap(2.)
    } else {
        row().gap(20.).scroll_xy()
    }
    .role("tablist")
    .w_full();
    for (i, name) in ["Appearance", "Tasks and messages", "Keyboard shortcuts"]
        .into_iter()
        .enumerate()
    {
        let active = s.nav.appearance_tab == i;
        tabs = tabs.child(
            p.control(tr(name))
                .role("tab")
                .on_press(move |s: &mut State| s.nav.appearance_tab = i)
                .a11y_selected(active)
                .h(34.)
                .child(
                    label(tr(name), 13., 500., if active { p.ink } else { p.muted }).max_lines(1),
                )
                .child(
                    el().h(2.)
                        .pin(Some(0.), None, Some(0.), Some(0.))
                        .fill(if active { p.ink } else { Color::TRANSPARENT }),
                ),
        );
    }
    let pair = |name, description: &'static str, control| {
        let mut info = col()
            .min_w(0.)
            .gap(3.)
            .child(label(tr(name), 13., 500., p.ink).wrap());
        if !description.is_empty() {
            info = info.child(label(tr(description), 12., 400., p.muted).wrap());
        }
        if narrow {
            col().w_full().gap(6.).child(info).child(control)
        } else {
            row()
                .w_full()
                .center_y()
                .gap(8.)
                .child(info.grow(1.))
                .child(control)
        }
    };
    let divider = || el().h(1.).w_full().fill(p.line);
    let mut body = col()
        .w_full()
        .padding(14.)
        .gap(14.)
        .radius(10.)
        .border(1., p.line)
        .fill(p.raised);
    match s.nav.appearance_tab {
        0 => {
            let mut theme = row().radius(8.).fill(p.sunken).padding(2.).scroll_xy();
            for (i, name) in ["System", "Light", "Dark"].into_iter().enumerate() {
                let active = if s.nav.system {
                    i == 0
                } else {
                    i == if s.dark { 2 } else { 1 }
                };
                theme = theme.child(
                    p.control(tr(name))
                        .on_press(move |s: &mut State| {
                            s.nav.system = i == 0;
                            s.dark = i == 2;
                            s.save_preferences()
                        })
                        .a11y_selected(active)
                        .px(9.)
                        .gap(6.)
                        .h(28.)
                        .radius(6.)
                        .fill(if active { p.sheet } else { Color::TRANSPARENT })
                        .child(icon(
                            ["monitor", "sun", "moon"][i],
                            14.,
                            if active { p.ink } else { p.muted },
                        ))
                        .child(
                            label(tr(name), 12.5, 500., if active { p.ink } else { p.muted })
                                .max_lines(1),
                        ),
                );
            }
            body = body
                .child(pair("Theme", "Follow the system, or keep one look.", theme))
                .child(divider())
                .child(pair(
                    "Language",
                    "Used for menus and messages in the app.",
                    p.button_raw(i18n::LANGUAGES[i18n::current()].1, |s| {
                        s.nav.overlay = Overlay::Language
                    })
                    .gap(6.)
                    .border(1., p.line)
                    .child(icon("chevron-down", 14., p.secondary)),
                ))
                .child(divider())
                .child(platform::icon_choices(s, p));
        }
        1 => {
            let enabled = s.platform.notifications_enabled();
            let control = if enabled {
                p.button("Disable", platform::disable_notifications)
            } else {
                p.button("Allow", platform::enable_notifications)
            };
            let choice = |names: [&'static str; 2], current: bool, select: fn(&mut State, bool)| {
                let mut group = row().radius(8.).fill(p.sunken).padding(2.).scroll_xy();
                for (i, name) in names.into_iter().enumerate() {
                    let active = current == (i == 1);
                    group = group.child(
                        p.button(name, move |s| {
                            select(s, i == 1);
                            s.save_preferences();
                        })
                        .a11y_selected(active)
                        .fill(if active {
                            p.sheet
                        } else {
                            Color::TRANSPARENT
                        }),
                    );
                }
                group
            };
            body = body
                .child(pair(
                    "System notifications",
                    s.platform.notification_status(),
                    control.border(1., p.line),
                ))
                .child(divider())
                .child(pair(
                    "Message previews",
                    "Private hides task names and message text.",
                    choice(["Private", "Show previews"], s.nav.previews, |s, on| {
                        if !on {
                            platform::clear_notifications(s);
                        }
                        s.nav.previews = on
                    }),
                ))
                .child(divider())
                .child(pair(
                    "Send message",
                    "",
                    choice(
                        [
                            "Enter",
                            if cfg!(target_os = "macos") {
                                "⌘ Enter"
                            } else {
                                "Ctrl + Enter"
                            },
                        ],
                        s.nav.mod_send,
                        |s, on| s.nav.mod_send = on,
                    ),
                ));
        }
        _ => body = body.child(shortcuts(s, p)),
    }
    col()
        .w_full()
        .gap(40.)
        .child(col().w_full().child(tabs).child(divider()))
        .child(body)
}
