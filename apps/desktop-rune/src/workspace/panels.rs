use super::*;

pub(super) fn listing_url(surface: &Surface, team: &str) -> String {
    match surface {
        Surface::Inbox => format!(
            "/agent/conversations?teamId={team}&scope=team&pendingDecision=true&includeOnboarding=true&archived=exclude&limit=100"
        ),
        Surface::Board => format!("/agent/boards?teamId={team}"),
        Surface::Marketplace => {
            format!("/teams/{team}/composio-connectors/catalog?group=apps&page=0")
        }
        _ => unreachable!(),
    }
}

impl Page {
    fn listing(self) -> Option<Surface> {
        match self {
            Page::Inbox => Some(Surface::Inbox),
            Page::Board => Some(Surface::Board),
            Page::Marketplace => Some(Surface::Marketplace),
            _ => None,
        }
    }
}

impl State {
    pub(super) fn load_dock(&mut self) {
        self.nav.dock_request = None;
        self.nav.dock_listing = None;
        self.nav.follow = None;
        let Some(page) = self
            .nav
            .dock()
            .filter(|d| d.open)
            .and_then(|d| d.selected())
            .map(|t| *t.current())
        else {
            return;
        };
        if page.project() {
            self.load_project_tab(page);
            return;
        }
        let url = if page == Page::Desktop {
            "/agent/devices".to_owned()
        } else if let Some(surface) = page.listing() {
            listing_url(&surface, &self.team)
        } else {
            return;
        };
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        // A dock read must not take over the conversation stream. Navigation and scope
        // resets discard the request ID, so late results cannot replace a newer page.
        let token = Uuid::new_v4();
        self.nav.dock_request = Some(token);
        std::thread::spawn(move || {
            let data = api.get(&url);
            handle.update(move |s, _| {
                if s.nav.dock_request != Some(token) {
                    return;
                }
                s.nav.dock_request = None;
                match data {
                    Ok(data) => s.nav.dock_listing = Some((page, data)),
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    Err(e) => {
                        s.nav.dock_listing = None;
                        s.notice = e.to_string();
                    }
                }
            })
        });
    }
}

fn content(s: &State, p: &Palette, page: Page) -> El {
    let mut list = col()
        .key(format!("page-{page:?}"))
        .w_full()
        .min_h(0.)
        .grow(1.)
        .padding(14.)
        .gap(12.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    let data = s
        .nav
        .dock_listing
        .as_ref()
        .filter(|(key, _)| *key == page)
        .map(|(_, data)| data)
        .unwrap_or(&Value::Null);
    match page {
        Page::New | Page::Unknown => {
            list = list.child(label(tr("New tab"), 18., 600., p.ink));
            let mut pages = vec![
                (Page::Files, "folder"),
                (Page::Desktop, "monitor"),
                (Page::Details, "info"),
                (Page::Inbox, "inbox"),
                (Page::Board, "columns-3"),
                (Page::Marketplace, "store"),
                (Page::Browser, "layout-grid"),
            ];
            if matches!(s.nav.surface.current(), Surface::Chat(_))
                && s.chat["workspace"]["projectId"].is_string()
            {
                pages.extend([
                    (Page::Changes, "code"),
                    (Page::Links, "external-link"),
                    (Page::Subagents, "bot"),
                ]);
            }
            for (page, glyph) in pages {
                list = list.child(
                    row()
                        .key(format!("open-{page:?}"))
                        .role("button")
                        .label(page.name())
                        .focusable(true)
                        .w_full()
                        .h(42.)
                        .center_y()
                        .px(12.)
                        .gap(12.)
                        .radius(10.)
                        .hover_fill(p.hover)
                        .press(p.selected)
                        .focus_ring(2., 1., p.focus)
                        .child(icon(glyph, 18., p.secondary))
                        .child(label(page.name(), 14., 500., p.ink))
                        .child(spacer())
                        .child(icon("chevron-right", 14., p.muted))
                        .on_press(move |s: &mut State| s.navigate_tab(page)),
                );
            }
        }
        Page::Details => {
            if matches!(s.nav.surface.current(), Surface::Chat(_)) {
                list = list.child(design::office(p.dark)).child(
                    row()
                        .w_full()
                        .gap(10.)
                        .center_y()
                        .child(chat_avatar(s, &s.chat, 40., p.dark))
                        .child(
                            label(title(&s.chat), 16., 600., p.ink)
                                .min_w(0.)
                                .wrap()
                                .selectable(true),
                        ),
                );
                for face in s.chat["faces"].as_array().into_iter().flatten() {
                    if let Some(name) = face["name"].as_str() {
                        list = list.child(
                            row()
                                .w_full()
                                .gap(12.)
                                .center_y()
                                .child(icon(
                                    if face["agent"].is_object() {
                                        "bot"
                                    } else {
                                        "user"
                                    },
                                    16.,
                                    p.secondary,
                                ))
                                .child(label(name, 14., 400., p.ink).wrap().selectable(true)),
                        );
                    }
                }
                list = devices::section(s, p, list);
                if s.chat["readOnly"] == true {
                    list = list.child(label(tr("Read only"), 13., 500., p.muted))
                }
                list = list.child(
                    p.button("Files", |s| s.navigate_tab(Page::Files))
                        .w_full()
                        .border(1., p.line),
                );
            } else {
                let team = s.teams.iter().find(|t| t["id"] == s.team);
                if let Some(name) = team.and_then(|t| t["name"].as_str()) {
                    list = list.child(label(name, 16., 600., p.ink).wrap());
                }
                list = list.child(p.button("Settings", State::open_settings));
            }
        }
        Page::Files => {
            let mut count = 0;
            if matches!(s.nav.surface.current(), Surface::Chat(_)) {
                for msg in s.chat["messages"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|m| matches!(m["role"].as_str(), Some("assistant" | "user")))
                {
                    for part in msg["parts"].as_array().into_iter().flatten() {
                        let transfer = if part["type"] == "data-attachment" {
                            &part["data"]
                        } else {
                            part
                        };
                        if !matches!(
                            transfer["type"].as_str(),
                            Some("transfer-upload" | "transfer-download")
                        ) {
                            continue;
                        }
                        for file in transfer["files"].as_array().into_iter().flatten() {
                            let Some(name) = file["fileName"].as_str() else {
                                continue;
                            };
                            let copy = name.to_string();
                            count += 1;
                            list = list.child(
                                row()
                                    .w_full()
                                    .gap(8.)
                                    .center_y()
                                    .child(icon("file-text", 16., p.secondary))
                                    .child(
                                        label(name, 13., 500., p.ink)
                                            .grow(1.)
                                            .min_w(0.)
                                            .wrap()
                                            .selectable(true),
                                    )
                                    .child(p.button_base(tr("Copy")).on_press(
                                        move |_: &mut State, tx: &mut rune::Tx| {
                                            tx.copy(copy.clone())
                                        },
                                    )),
                            );
                        }
                    }
                }
            }
            if count == 0 {
                list = list.child(label(tr("No files yet"), 14., 400., p.muted).wrap());
            }
        }
        Page::Inbox | Page::Board | Page::Marketplace => {
            let (_, body) = listing(s, p, &page.listing().unwrap(), data, true);
            return p.scrollbar(body);
        }
        Page::Desktop => {
            if let Some(devices) = data["devices"].as_array() {
                for computer in devices {
                    let name = computer["label"]
                        .as_str()
                        .or(computer["name"].as_str())
                        .unwrap_or(tr("Computer"));
                    list = list.child(
                        row()
                            .w_full()
                            .center_y()
                            .gap(8.)
                            .child(icon("monitor", 18., p.secondary))
                            .child(label(name, 14., 500., p.ink).wrap().min_w(0.)),
                    );
                }
                if devices.is_empty() {
                    list = list.child(label(tr("No computers"), 14., 400., p.muted));
                }
            }
            list = list.child(p.button("View computer", |s| {
                s.toggle_dock();
                s.page(Surface::Computer);
            }));
            list = list.child(p.button("Computers & runtimes", State::open_computers));
            list = list.child(p.button(
                if s.nav.dock_request.is_some() {
                    "Loading…"
                } else {
                    "Refresh"
                },
                State::load_dock,
            ));
        }
        Page::Subagents | Page::Links | Page::Changes => {
            list = project::content(s, p, page, list, data)
        }
        Page::Browser => list = list.child(crate::preview::local_form(s, p)),
    }
    p.scrollbar(list)
}

pub(super) fn secondary(s: &State, p: &Palette, width: f32, alone: bool) -> El {
    design::DETAIL.apply(
        p.sheet_style(
            col()
                .key("details")
                .role("region")
                .label(tr("Details"))
                .w(width)
                .h_full()
                .child(
                    row()
                        .h(44.)
                        .center_y()
                        .px(12.)
                        .w_full()
                        .window_drag()
                        .child(el().w(if alone { 68. / s.platform.zoom() } else { 0. }))
                        .child(label(tr("Details"), 14., 500., p.ink))
                        .child(spacer())
                        .child(
                            p.icon_button("x", "Close", State::toggle_secondary)
                                .key("secondary-close"),
                        ),
                )
                .child(design::LOADED.apply(content(s, p, Page::Details))),
        ),
    )
}
pub(super) fn dock(s: &State, p: &Palette, width: f32, alone: bool) -> El {
    let dock = s.nav.dock().unwrap();
    let selected = dock.selected().unwrap();
    let mut tabs = row()
        .key("tab-strip")
        .role("tablist")
        .grow(1.)
        .min_w(0.)
        .gap(4.)
        .center_y()
        .scroll_xy();
    for (index, tab) in dock.tabs.iter().enumerate() {
        let active = index == dock.active_index;
        let slot = row()
            .key(format!("tab-slot-{index}"))
            .data(index)
            .center_y()
            .gap(2.)
            .radius(8.)
            .fill(if active {
                p.selected
            } else {
                Color::TRANSPARENT
            })
            .child(
                p.button_raw(tab.current().name(), move |s| s.select_tab(index))
                    .key(format!("dock-tab-{index}"))
                    .role("tab")
                    .a11y_selected(active)
                    .drag_threshold(5.)
                    .on_drag(move |_: &mut State, drag, tx| {
                        if drag.phase == rune::Phase::Up && !drag.cancelled() {
                            let [x, y] = drag.window_point();
                            tx.element_at_in("tab-strip", x, y, move |s: &mut State, hit, _| {
                                if let Some(target) = hit.and_then(|h| h.data::<usize>().copied()) {
                                    s.move_tab(index, target);
                                }
                            });
                        }
                    }),
            )
            .child(
                p.icon_button("x", "Close tab", move |s| s.close_tab_at(index))
                    .size(22., 22.),
            );
        tabs = tabs.child(slot);
    }
    let mut bar = row()
        .w_full()
        .h(44.)
        .px(8.)
        .gap(4.)
        .center_y()
        .window_drag();
    if alone {
        bar = bar.child(el().w(68. / s.platform.zoom()))
    }
    bar = bar
        .child(tabs)
        .child(
            p.icon_button("plus", "New tab", State::new_tab)
                .key("dock-new")
                .landmark_entry(),
        )
        .child(p.icon_button(
            "maximize-2",
            "Expand / restore workspace panel",
            State::toggle_expanded,
        ))
        .child(p.icon_button("panel-right", "Toggle workspace panel", State::toggle_dock));
    let mut history = row()
        .w_full()
        .px(10.)
        .gap(6.)
        .h(36.)
        .center_y()
        .child(
            p.icon_button("chevron-left", "Back", |s| s.tab_history(-1))
                .disabled(selected.target(-1).is_none()),
        )
        .child(
            p.icon_button("chevron-right", "Forward", |s| s.tab_history(1))
                .disabled(selected.target(1).is_none()),
        )
        .child(label(selected.current().name(), 13., 500., p.secondary));
    if selected.current().listing().is_some() {
        history =
            history
                .child(spacer())
                .child(p.icon_button("refresh-cw", "Refresh", State::load_dock));
    }
    design::panel(
        p.sheet_style(
            col()
                .key("dock")
                .role("complementary")
                .label(tr("Workspace panel"))
                .w(width)
                .h_full()
                .child(bar)
                .child(history)
                .child(content(s, p, *selected.current())),
        ),
    )
}

fn listing(
    s: &State,
    p: &Palette,
    surface: &Surface,
    data: &Value,
    dock: bool,
) -> (&'static str, El) {
    let (title, items, empty) = match surface {
        Surface::Inbox => ("Inbox", "conversations", "You're all caught up"),
        Surface::Board => ("Board", "boards", "No boards yet"),
        Surface::Marketplace => ("Marketplace", "items", "No apps found"),
        _ => unreachable!(),
    };
    let mut list = col()
        .key(format!("{}-{items}", if dock { "dock" } else { "main" }))
        .grow(1.)
        .min_h(0.)
        .w_full()
        .padding(20.)
        .gap(10.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    let mut count = 0;
    for item in data[items].as_array().into_iter().flatten() {
        if items == "conversations" && item["isOwner"] != true {
            continue;
        }
        let Some(name) = item["name"].as_str().or(item["title"].as_str()) else {
            continue;
        };
        let mut line = col()
            .w_full()
            .padding(12.)
            .gap(4.)
            .radius(10.)
            .border(1., p.line)
            .child(label(name, 14., 550., p.ink).wrap());
        if let Some(description) = item["description"].as_str() {
            line = line.child(
                label(description, 13., 400., p.secondary)
                    .wrap()
                    .max_lines(3),
            );
        }
        if items == "conversations"
            && let Some(sid) = item["sessionId"]
                .as_str()
                .filter(|sid| s.rows.iter().any(|r| r["sessionId"] == **sid))
        {
            let sid = sid.to_owned();
            line = line.child(p.button("Open", move |s| s.open(sid.clone())));
        }
        list = list.child(line);
        count += 1;
    }
    if count == 0 {
        let text = if (dock && s.nav.dock_request.is_some()) || (!dock && s.busy) {
            "Loading…"
        } else if data.is_null() {
            "Could not load data"
        } else {
            empty
        };
        list = list.center().child(label(tr(text), 14., 500., p.secondary));
    }
    (title, list)
}

pub(super) fn main_page(s: &State, p: &Palette, bar: El, w: f32, h: f32) -> El {
    let (title, body) = match s.nav.surface.current() {
        Surface::Board => ("Board", productivity::render(s, p, w, h)),
        Surface::Marketplace => ("Marketplace", integrations::render(s, p, w, h)),
        Surface::Code => ("Code", code::render(s, p, w, h)),
        Surface::Computer => ("Computer", computer::render(s, p, w, h)),
        surface => {
            let (title, list) = listing(s, p, surface, &s.nav.listing, false);
            (title, p.scrollbar(list))
        }
    };
    let header = bar
        .child(label(tr(title), 14., 550., p.ink))
        .child(spacer())
        .child(p.icon_button("refresh-cw", "Refresh", State::refresh));
    design::screen(
        p.sheet_style(
            col()
                .key(format!("screen-{title}"))
                .grow(1.)
                .min_w(0.)
                .h_full()
                .child(header)
                .child(body),
        ),
    )
}
