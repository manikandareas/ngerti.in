use super::*;
use rune::{PopupItem, PopupMenu, Tx};

fn row_menu(s: &mut State, id: String, point: rune::PointerPress, tx: &mut Tx) {
    let generation = s.generation;
    let menu = PopupMenu::new()
        .item(PopupItem::new("open", tr("Open")).enabled(!s.busy && !s.queue_busy))
        .item(PopupItem::new("copy", tr("Copy name")))
        .item(PopupItem::new("link", tr("Copy link")))
        .item(
            PopupItem::new("rename", tr("Rename")).enabled(
                !s.busy
                    && !s.queue_busy
                    && s.rows
                        .iter()
                        .any(|r| r["sessionId"] == id && r["isOwner"] == true),
            ),
        )
        .item(PopupItem::new("archive", tr("Archive")).enabled(
            !s.busy
                && !s.queue_busy
                && (s.chat["sessionId"] != id || !s.turn_active())
                && s.rows.iter().any(|row| {
                    row["sessionId"] == id && (row["canArchive"] == true || row["isOwner"] == true)
                }),
        ));
    tx.popup_menu(menu, point, move |s: &mut State, picked, tx: &mut Tx| {
        if generation != s.generation || !s.in_workspace() {
            return;
        }
        let Some(chat) = s.rows.iter().find(|r| r["sessionId"] == id) else {
            return;
        };
        match picked {
            Some("open") => s.open(id.clone()),
            Some("copy") => tx.copy(title(chat).to_owned()),
            Some("link") => s.copy_chat_link(&id, tx),
            Some("rename") => s.rename_chat(id.clone()),
            Some("archive") => s.confirm_archive(id.clone(), title(chat).to_owned()),
            _ => {}
        }
    });
}

fn mode(p: &Palette, text: &'static str, active: bool, action: fn(&mut State)) -> El {
    row()
        .h(36.)
        .role("button")
        .label(tr(text))
        .a11y_selected(active)
        .focusable(true)
        .center_y()
        .focus_ring(2., 1., p.focus)
        .radius(6.)
        .cursor(rune::Cursor::Pointer)
        .child(label(
            tr(text),
            19.,
            600.,
            if active { p.ink } else { p.secondary },
        ))
        .on_press(action)
}

pub(super) fn sidebar(s: &State, p: &Palette, width: f32) -> El {
    let mut list = col()
        .key("sidebar-list")
        .w_full()
        .grow(1.)
        .min_h(0.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .gap(4.);
    for chat in &s.rows {
        let Some(sid) = chat["sessionId"].as_str().map(str::to_owned) else {
            continue;
        };
        let name = title(chat);
        let menu_id = sid.clone();
        let selected = matches!(s.nav.surface.current(), Surface::Chat(current) if current == &sid)
            && s.editor.is_none();
        let preview = chat["lastMessage"]["text"]
            .as_str()
            .or(chat["firstMessage"].as_str())
            .filter(|x| !x.is_empty())
            .unwrap_or_else(|| tr("No messages yet"));
        list = list.child(
            row()
                .key(format!("chat-{sid}"))
                .role("button")
                .label(name.to_owned())
                .a11y_selected(selected)
                .focusable(true)
                .focus_ring(2., -2., p.focus)
                .cursor(rune::Cursor::Pointer)
                .w_full()
                .h(60.)
                .px(12.)
                .gap(8.)
                .center_y()
                .radius(12.)
                .hover_fill(p.hover)
                .press(p.selected)
                .fill(if selected {
                    p.selected
                } else {
                    Color::TRANSPARENT
                })
                .child(chat_avatar(s, chat, 36., p.dark))
                .child(
                    col()
                        .grow(1.)
                        .min_w(0.)
                        .gap(1.)
                        .child(label(name, 14., 500., p.ink).max_lines(1))
                        .child(label(preview, 13., 400., p.secondary).max_lines(1)),
                )
                .on_secondary_press(move |s: &mut State, point, tx| {
                    row_menu(s, menu_id.clone(), point, tx)
                })
                .on_press(move |s: &mut State| s.open(sid.clone())),
        );
    }
    let step = |back: bool| {
        let step = if back { -1 } else { 1 };
        let enabled = s.nav.surface.target(step).is_some()
            || s.nav
                .dock()
                .filter(|d| d.open)
                .and_then(|d| d.selected())
                .and_then(|t| t.target(step))
                .is_some();
        p.icon_button(
            if back {
                "chevron-left"
            } else {
                "chevron-right"
            },
            if back { "Back" } else { "Forward" },
            move |s| s.history(step),
        )
        .disabled(!enabled)
        .focusable(enabled)
        .opacity(if enabled { 1. } else { 0.4 })
    };
    let top = row()
        .w_full()
        .px(8.)
        .h(40.)
        .center_y()
        .gap(6.)
        .window_drag()
        .child(el().w(64. / s.platform.zoom()))
        .child(p.icon_button("panel-left", "Toggle sidebar", State::toggle_sidebar))
        .child(spacer())
        .child(step(true))
        .child(step(false));
    let mut modes = row().w_full().h(40.).px(8.).gap(10.).center_y().child(mode(
        p,
        "Flow",
        s.editor.is_none() && s.nav.surface.current() != &Surface::Code,
        State::go_flow,
    ));
    modes = modes.child(
        mode(
            p,
            "Code",
            s.editor.is_some() || s.nav.surface.current() == &Surface::Code,
            |s| s.page(Surface::Code),
        )
        .key("mode-code"),
    );
    modes = modes
        .child(spacer())
        .child(
            p.icon_button(
                "search",
                "Search Bots, tasks and people",
                State::toggle_search,
            )
            .key("sidebar-search")
            .landmark_entry()
            .size(36., 36.)
            .radius(18.)
            .fill(p.hover),
        )
        .child(
            p.icon_button("plus", "New chat", State::new_chat)
                .key("new-chat")
                .size(36., 36.)
                .radius(18.)
                .fill(p.hover),
        );
    let mut pane = col()
        .key("sidebar")
        .role("navigation")
        .label(tr("Sidebar"))
        .w(width)
        .h_full()
        .px(8.)
        .child(top)
        .child(modes)
        .child(el().h(10.))
        .child(p.scrollbar(list));
    let mut shortcuts = row().w_full().h(42.).gap(8.).center();
    for (glyph, name, selected, action) in [
        (
            "messages-square",
            "Chats",
            matches!(s.nav.surface.current(), Surface::Chat(_) | Surface::Empty),
            State::go_flow as fn(&mut State),
        ),
        (
            "inbox",
            "Inbox",
            s.nav.surface.current() == &Surface::Inbox,
            State::go_inbox,
        ),
        (
            "columns-3",
            "Board",
            s.nav.surface.current() == &Surface::Board,
            State::go_board,
        ),
        (
            "monitor",
            if s.has_website_requests() {
                "Computer · Website access requested"
            } else {
                "Computer"
            },
            s.nav.surface.current() == &Surface::Computer,
            |s| s.page(Surface::Computer),
        ),
    ] {
        shortcuts = shortcuts.child(
            p.icon_button(glyph, name, action)
                .size(36., 36.)
                .radius(10.)
                .a11y_selected(selected)
                .fill(if glyph == "monitor" && s.has_website_requests() {
                    p.focus.alpha(0.25)
                } else if selected {
                    p.selected
                } else {
                    Color::TRANSPARENT
                }),
        );
    }
    let team = s
        .teams
        .iter()
        .find(|t| t["id"] == s.team)
        .and_then(|t| t["name"].as_str())
        .unwrap_or("Workspace");
    pane = pane.child(shortcuts).child(
        row()
            .w_full()
            .px(8.)
            .h(52.)
            .gap(10.)
            .center_y()
            .child(
                el().key("account-menu")
                    .size(36., 36.)
                    .center()
                    .role("button")
                    .label(tr("Settings"))
                    .focusable(true)
                    .focus_ring(2., 1., p.focus)
                    .radius(18.)
                    .child(design::team_avatar(s, team, 30.))
                    .on_press(|s: &mut State| s.nav.overlay = Overlay::Account),
            )
            .child(
                row()
                    .grow(1.)
                    .min_w(0.)
                    .h(40.)
                    .center_y()
                    .gap(10.)
                    .px(14.)
                    .radius(22.)
                    .fill(p.sheet)
                    .border(1., p.line)
                    .hover_fill(p.hover)
                    .role("button")
                    .focusable(true)
                    .focus_ring(2., 1., p.focus)
                    .label(tr("Marketplace"))
                    .child(label(tr("Marketplace"), 14., 500., p.ink).max_lines(1))
                    .child(spacer())
                    .child(icon("store", 16., p.secondary))
                    .on_press(|s: &mut State| s.page(Surface::Marketplace)),
            ),
    );
    pane
}
