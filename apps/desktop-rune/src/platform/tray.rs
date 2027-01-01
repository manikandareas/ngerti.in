use super::*;
use rune::{TrayEvent, TrayIcon, TrayItem, TraySpec};

// The same 36 px monochrome templates produced by apps/desktop/scripts/generate-icons.ts.
const ICONS: [&[u8]; 6] = [
    include_bytes!("tray-offline.png"),
    include_bytes!("tray.png"),
    include_bytes!("tray-attention.png"),
    include_bytes!("tray-working-0.png"),
    include_bytes!("tray-working-1.png"),
    include_bytes!("tray-working-2.png"),
];
fn glyph(index: usize) -> TrayIcon {
    static GLYPHS: LazyLock<[TrayIcon; 6]> = LazyLock::new(|| {
        ICONS.map(|png| {
            TrayIcon::from_png(png)
                .expect("Invalid tray artwork")
                .point_size(18., 18.)
                .template(true)
        })
    });
    GLYPHS[index].clone()
}

#[derive(PartialEq, Eq, Clone, Copy)]
pub(super) struct Status {
    generation: u64,
    loading: bool,
    viewing: bool,
    icon: usize,
}

fn activity(s: &State, now: f64, tx: &mut Tx) -> usize {
    if s.user.is_empty() || s.platform.suspended() {
        0
    } else if s.approval.is_some() {
        2
    } else if s.pending.is_some() || !s.stream.is_empty() {
        tx.wake_after(Duration::from_millis(400));
        3 + ((now / 0.4) as usize % 3)
    } else {
        1
    }
}

pub(super) fn sync(s: &mut State, now: f64, tx: &mut Tx) {
    let Some(tray) = &s.platform.tray else { return };
    let icon = activity(s, now, tx);
    let next = Status {
        generation: s.generation,
        loading: s.busy,
        viewing: s.viewing_display(),
        icon,
    };
    let previous = s.platform.tray_state.replace(next);
    if previous == Some(next) {
        return;
    }
    if previous.is_none_or(|p| p.icon != icon) {
        let _ = tray.set_icon(glyph(icon));
    }
    if previous.is_some_and(|p| {
        p.icon >= 3
            && icon >= 3
            && p.generation == next.generation
            && p.loading == next.loading
            && p.viewing == next.viewing
    }) {
        return;
    }
    let connected = icon != 0;
    let summary = match icon {
        0 if s.platform.suspended() => tr("Workspace locked"),
        0 => tr("Sign in"),
        1 => tr("All quiet"),
        2 => tr("Waiting for your reply"),
        _ => tr("Working"),
    };
    let mut menu = vec![
        TrayItem::action("status", summary).enabled(false),
        TrayItem::Separator,
        TrayItem::action("show", tr("Open Ngertiin")),
        TrayItem::action("bot", tr("Message a Bot…")).enabled(connected),
        TrayItem::action("board", tr("Open Board")).enabled(connected && !s.team.is_empty()),
    ];
    if next.viewing {
        menu.push(TrayItem::action("display-stop", tr("Disconnect display")));
    }
    if connected {
        let unread: Vec<_> = s
            .rows
            .iter()
            .filter(|r| {
                r["activitySeq"]
                    .as_u64()
                    .zip(r["readSeq"].as_u64())
                    .is_some_and(|(a, b)| a > b)
            })
            .take(10)
            .filter_map(|r| {
                let key = r["sessionId"].as_str()?;
                let title = r["title"]
                    .as_str()
                    .unwrap_or("Chat")
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ");
                Some(TrayItem::action(
                    format!("unread:{}:{}:{key}", s.user, s.team),
                    title.chars().take(100).collect::<String>(),
                ))
            })
            .collect();
        if !unread.is_empty() {
            menu.push(TrayItem::submenu(tr("Unread"), unread));
        }
    }
    menu.extend([
        TrayItem::Separator,
        TrayItem::action("settings", tr("Settings…")).enabled(connected),
        TrayItem::action("reconnect", tr("Reconnect Workspace")).enabled(connected),
        TrayItem::Separator,
        TrayItem::action("quit", tr("Quit Ngertiin")),
    ]);
    let tip = format!("Ngertiin · {summary}");
    tray.set_tooltip(&tip);
    tray.set_accessibility_label(tip);
    tray.set_menu(menu);
}

pub(super) fn install(handle: AppHandle<State>) -> Option<Tray> {
    let spec = TraySpec::new(APP_ID, "Ngertiin", glyph(0))
        .tooltip("Ngertiin")
        .menu_on_primary_click(true);
    let result = Tray::new(spec, move |event| {
        let token = match event {
            TrayEvent::Activate { token } => token,
            TrayEvent::Menu(id) if id == "quit" => return handle.quit(),
            TrayEvent::Menu(id) => {
                handle.update(move |s, _| {
                    if s.user.is_empty() || s.platform.suspended() {
                        return;
                    }
                    match id.as_str() {
                        "display-stop" => s.disconnect_display(),
                        "settings" => s.open_settings(),
                        "bot" => {
                            if s.nav.settings {
                                s.close_settings()
                            }
                            s.toggle_search();
                        }
                        "board" => s.go_board(),
                        "reconnect" => s.refresh(),
                        _ => {
                            let prefix = format!("unread:{}:{}:", s.user, s.team);
                            if let Some(sid) = id.strip_prefix(&prefix)
                                && s.rows.iter().any(|r| r["sessionId"] == sid)
                                && !s.busy
                                && !s.queue_busy
                            {
                                if s.nav.settings {
                                    s.close_settings()
                                }
                                s.open(sid.into())
                            }
                        }
                    }
                });
                Tray::take_activation_token()
            }
            TrayEvent::HostChanged(false) if !handle.is_visible() => return handle.show(),
            _ => return,
        };
        if let Some(token) = token {
            handle.activate(token)
        } else {
            handle.open()
        }
    });
    result
        .inspect_err(|e| eprintln!("Tray unavailable: {e}"))
        .ok()
}
