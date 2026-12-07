use crate::host::{Host, show};
use anyhow::{Result, ensure};
use reqwest::header::HeaderValue;
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::HashSet,
    sync::atomic::{AtomicU8, Ordering},
    time::Duration,
};
use tauri::{
    AppHandle, Manager,
    image::Image,
    menu::{Menu, MenuBuilder, MenuItemBuilder, Submenu, SubmenuBuilder},
    tray::TrayIconBuilder,
};
use tokio::sync::watch;

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Scope {
    pub team_id: String,
    pub cookie: HeaderValue,
}

struct TrayScope(watch::Sender<Option<Scope>>, AtomicU8);

const IDLE: u8 = 0;
const ATTENTION: u8 = 1;
const OFFLINE: u8 = 2;
const WORKING: u8 = 3;
const FRAMES: [&[u8]; 3] = [
    include_bytes!("../../dist/tray-working-0.png"),
    include_bytes!("../../dist/tray-working-1.png"),
    include_bytes!("../../dist/tray-working-2.png"),
];

fn glyph(app: &AppHandle, bytes: &[u8]) {
    if let (Some(tray), Ok(image)) = (app.tray_by_id("workspace"), Image::from_bytes(bytes)) {
        let _ = tray.set_icon_with_as_template(Some(image), true);
    }
}

/// One line for the menu heading and tooltip; attention first because it blocks agents.
fn summary(activity: &Activity) -> String {
    let mut parts = Vec::new();
    if !activity.attention.is_empty() {
        parts.push(format!("{} need you", activity.attention.len()));
    }
    if !activity.working.is_empty() {
        parts.push(format!("{} working", activity.working.len()));
    }
    if !activity.unread.is_empty() {
        parts.push(format!("{} unread", activity.unread.len()));
    }
    if parts.is_empty() {
        "All quiet".into()
    } else {
        parts.join(" · ")
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Runtime {
    state: String,
    phase: Option<String>,
    schema_version: Option<u32>,
}

#[derive(Deserialize)]
struct InputRequest {
    status: String,
    category: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Conversation {
    session_id: String,
    title: String,
    kind: Option<String>,
    parent_session_id: Option<String>,
    active_run: Option<serde_json::Value>,
    runtime_state: Option<Runtime>,
    #[serde(default)]
    input_requests: Vec<InputRequest>,
    bot_onboarding: Option<String>,
    activity_seq: Option<u64>,
    read_seq: Option<u64>,
    #[serde(default)]
    read_only: bool,
    last_active_at: String,
}

#[derive(Clone, PartialEq, Eq)]
struct Entry {
    id: String,
    title: String,
    read_only: bool,
}

#[derive(Clone, Default, PartialEq, Eq)]
struct Activity {
    working: Vec<Entry>,
    attention: Vec<Entry>,
    unread: Vec<Entry>,
}

fn activity(mut rows: Vec<Conversation>) -> Activity {
    rows.sort_by(|a, b| b.last_active_at.cmp(&a.last_active_at));
    let mut result = Activity::default();
    for row in rows {
        let entry = Entry {
            id: row.session_id,
            title: row
                .title
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .chars()
                .take(100)
                .collect(),
            read_only: row.read_only,
        };
        let waiting = row.input_requests.iter().any(|request| {
            request.status == "open"
                && !(matches!(row.bot_onboarding.as_deref(), Some("pending" | "active"))
                    && request.category.as_deref() == Some("preference"))
        });
        let working = row.kind.as_deref() != Some("channel")
            && (row.active_run.is_some()
                || row.runtime_state.as_ref().is_some_and(|state| {
                    (state.state == "active"
                        && state.phase.as_deref() != Some("resume_disconnected"))
                        || (state.schema_version == Some(2)
                            && state.phase.as_deref() == Some("background_tools"))
                }));
        if waiting {
            result.attention.push(entry.clone());
        } else if working {
            result.working.push(entry.clone());
        }
        if row.parent_session_id.is_none()
            && row
                .activity_seq
                .zip(row.read_seq)
                .is_some_and(|(activity, read)| activity > read)
        {
            result.unread.push(entry);
        }
    }
    result
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    conversations: Vec<Conversation>,
    next_cursor: Option<String>,
}

async fn fetch_activity(app: &AppHandle, scope: &Scope) -> Result<Activity> {
    let host = app.state::<Host>();
    let remote = &host.session.remote;
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    // Match the sidebar's owned and shared chat listings, never the whole team.
    for (access, kind) in [
        ("mine", ""),
        ("shared", ""),
        ("mine", "channel"),
        ("shared", "channel"),
    ] {
        let mut cursor = String::new();
        let mut cursors = HashSet::new();
        loop {
            let mut request = remote
                .client
                .get(format!("{}/_workspace/agent/conversations", remote.origin))
                .header(reqwest::header::COOKIE, scope.cookie.clone())
                .header("x-ngertiin-client", "workspace")
                .query(&[
                    ("teamId", scope.team_id.as_str()),
                    ("scope", access),
                    ("archived", "exclude"),
                    ("sort", "activity"),
                    ("limit", "100"),
                ])
                .timeout(Duration::from_secs(8));
            if !kind.is_empty() {
                request = request.query(&[("kind", kind)]);
            }
            if !cursor.is_empty() {
                request = request.query(&[("cursor", cursor.as_str())]);
            }
            let response = request.send().await?.error_for_status()?;
            let page: Page = response.json().await?;
            rows.extend(
                page.conversations
                    .into_iter()
                    .filter(|row| seen.insert(row.session_id.clone())),
            );
            let Some(next) = page.next_cursor else {
                break;
            };
            ensure!(
                cursors.insert(next.clone()),
                "Repeated conversation cursor."
            );
            cursor = next;
        }
    }
    Ok(activity(rows))
}

fn chat_id(scope: &Scope, entry: &Entry) -> String {
    format!(
        "tray-chat:{}",
        json!({
            "teamId": scope.team_id,
            "sessionId": entry.id,
            "readOnly": entry.read_only,
        })
    )
}

fn chat_label(mark: &str, entry: &Entry) -> String {
    let title = if entry.title.is_empty() {
        "Untitled chat"
    } else {
        &entry.title
    };
    format!("{mark}  {title}")
}

fn submenu(
    app: &AppHandle,
    title: String,
    mark: &str,
    entries: &[Entry],
    scope: Option<&Scope>,
) -> Result<Submenu<tauri::Wry>> {
    let mut builder = SubmenuBuilder::new(app, title).enabled(!entries.is_empty());
    if let Some(scope) = scope {
        for entry in entries.iter().take(12) {
            builder = builder.text(chat_id(scope, entry), chat_label(mark, entry));
        }
        if entries.len() > 12 {
            builder = builder.separator().text(
                "show",
                format!("{} more — Open Ngertiin", entries.len() - 12),
            );
        }
    }
    Ok(builder.build()?)
}

fn menu(
    app: &AppHandle,
    status: &str,
    scope: Option<&Scope>,
    activity: Option<&Activity>,
) -> Result<Menu<tauri::Wry>> {
    let connected = scope.is_some();
    let heading = MenuItemBuilder::new(match activity {
        Some(activity) => format!("{status} — {}", summary(activity)),
        None => status.to_string(),
    })
    .enabled(false)
    .build(app)?;
    let quick = MenuItemBuilder::with_id("tray-quick-chat", "Quick Chat…")
        .enabled(connected)
        .build(app)?;
    let settings = MenuItemBuilder::with_id("tray-settings", "Settings…")
        .enabled(connected)
        .build(app)?;
    let diagnostics = SubmenuBuilder::new(app, "Diagnostics")
        .text("reconnect", "Reconnect Workspace")
        .text("logs", "Open Desktop Logs")
        .text("data", "Open Data Folder")
        .build()?;
    let mut builder = MenuBuilder::new(app).item(&heading);
    if let (Some(activity), Some(scope)) = (activity, scope) {
        // Waiting chats sit at the top level: answering them is one click, not two.
        if !activity.attention.is_empty() {
            let label = MenuItemBuilder::new("Waiting for your reply")
                .enabled(false)
                .build(app)?;
            builder = builder.separator().item(&label);
            for entry in activity.attention.iter().take(5) {
                builder = builder.text(chat_id(scope, entry), chat_label("⚠︎", entry));
            }
            if activity.attention.len() > 5 {
                builder = builder.text(
                    "show",
                    format!("{} more — Open Ngertiin", activity.attention.len() - 5),
                );
            }
        }
    }
    builder = builder
        .separator()
        .text("show", "Open Ngertiin")
        .item(&quick)
        .separator();
    if let Some(activity) = activity {
        let working = submenu(
            app,
            format!("Working  ({})", activity.working.len()),
            "◐",
            &activity.working,
            scope,
        )?;
        let unread = submenu(
            app,
            format!("Unread  ({})", activity.unread.len()),
            "●",
            &activity.unread,
            scope,
        )?;
        builder = builder.items(&[&working, &unread]).separator();
    }
    Ok(builder
        .item(&settings)
        .item(&diagnostics)
        .separator()
        .text("quit", "Quit Ngertiin")
        .build()?)
}

fn publish(
    app: &AppHandle,
    scope: Option<Scope>,
    status: &'static str,
    activity: Option<Activity>,
) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let current = handle.state::<TrayScope>();
        if *current.0.borrow() != scope {
            return;
        }
        if let (Some(tray), Ok(menu)) = (
            handle.tray_by_id("workspace"),
            menu(&handle, status, scope.as_ref(), activity.as_ref()),
        ) && tray.set_menu(Some(menu)).is_ok()
        {
            // Surface attention without showing chat content in the menu bar itself.
            let count = activity.as_ref().map_or(0, |state| state.attention.len());
            let _ = tray.set_title(if count > 0 {
                Some(count.to_string())
            } else {
                None
            });
            let _ = tray.set_tooltip(Some(match activity.as_ref() {
                Some(activity) => format!("Ngertiin · {}", summary(activity)),
                None => format!("Ngertiin · {}", status.trim_start_matches("○ ")),
            }));
            let state = match activity.as_ref() {
                None => OFFLINE,
                Some(activity) if !activity.attention.is_empty() => ATTENTION,
                Some(activity) if !activity.working.is_empty() => WORKING,
                Some(_) => IDLE,
            };
            if current.1.swap(state, Ordering::Relaxed) != state {
                glyph(
                    &handle,
                    match state {
                        IDLE => include_bytes!("../../dist/tray.png"),
                        ATTENTION => include_bytes!("../../dist/tray-attention.png"),
                        WORKING => FRAMES[0],
                        _ => include_bytes!("../../dist/tray-offline.png"),
                    },
                );
            }
            handle.state::<Host>().session.log.event(
                "desktop.tray.updated",
                json!({
                    "status": status,
                    "working": activity.as_ref().map(|state| state.working.len()),
                    "attention": activity.as_ref().map(|state| state.attention.len()),
                    "unread": activity.as_ref().map(|state| state.unread.len()),
                }),
            );
        }
    });
}

pub(crate) fn set_scope(app: &AppHandle, scope: Option<Scope>) {
    if let Some(state) = app.try_state::<TrayScope>()
        && state.0.send_if_modified(|current| {
            if *current == scope {
                return false;
            }
            *current = scope.clone();
            true
        })
    {
        publish(
            app,
            scope.clone(),
            if scope.is_some() {
                "Connecting…"
            } else {
                "Open Ngertiin to connect"
            },
            None,
        );
    }
}

pub(crate) fn refresh(app: &AppHandle) {
    if let Some(scope) = app.try_state::<TrayScope>() {
        scope.0.send_modify(|_| {});
    }
}

pub(crate) fn install(app: &tauri::App) -> Result<()> {
    let (scope, mut receiver) = watch::channel(None::<Scope>);
    app.manage(TrayScope(scope, AtomicU8::new(OFFLINE)));
    TrayIconBuilder::with_id("workspace")
        .icon(Image::from_bytes(include_bytes!(
            "../../dist/tray-offline.png"
        ))?)
        .icon_as_template(true)
        .tooltip("Ngertiin · agents can work while the window is closed")
        .menu(&menu(app.handle(), "Open Ngertiin to connect", None, None)?)
        .show_menu_on_left_click(true)
        .build(app)?;
    let handle = app.handle().clone();
    let shutdown = app.state::<Host>().gateway.shutdown.clone();
    // Typing-dots animation while agents work; idle ticks only read an atomic.
    let animator = handle.clone();
    let stop = shutdown.clone();
    tauri::async_runtime::spawn(async move {
        let mut frame = 0;
        loop {
            tokio::select! {
                _ = stop.cancelled() => break,
                _ = tokio::time::sleep(Duration::from_millis(400)) => {},
            }
            if animator.state::<TrayScope>().1.load(Ordering::Relaxed) == WORKING {
                frame = (frame + 1) % FRAMES.len();
                glyph(&animator, FRAMES[frame]);
            }
        }
    });
    tauri::async_runtime::spawn(async move {
        let mut previous = None;
        loop {
            let scope = receiver.borrow_and_update().clone();
            if let Some(scope) = scope {
                let result = tokio::select! {
                    _ = shutdown.cancelled() => break,
                    _ = receiver.changed() => { previous = None; continue; },
                    result = tokio::time::timeout(Duration::from_secs(25), fetch_activity(&handle, &scope)) => result,
                };
                let snapshot = match result {
                    Ok(Ok(activity)) => ("● Connected", Some(activity)),
                    Ok(Err(error))
                        if error
                            .downcast_ref::<reqwest::Error>()
                            .and_then(reqwest::Error::status)
                            == Some(reqwest::StatusCode::UNAUTHORIZED) =>
                    {
                        ("○ Sign in required", None)
                    }
                    _ => ("○ Workspace unavailable", None),
                };
                if previous.as_ref() != Some(&snapshot) {
                    publish(&handle, Some(scope), snapshot.0, snapshot.1.clone());
                    previous = Some(snapshot);
                }
            } else {
                previous = None;
            }
            tokio::select! {
                _ = shutdown.cancelled() => break,
                _ = receiver.changed() => { previous = None; },
                _ = tokio::time::sleep(Duration::from_secs(12)) => {},
            }
        }
    });
    Ok(())
}

pub(crate) fn action(app: &AppHandle, id: &str) {
    let action = match id {
        "tray-quick-chat" => json!({"action": "new-chat"}),
        "tray-settings" => json!({"action": "settings"}),
        id if id.starts_with("tray-chat:") => {
            let Ok(mut value) =
                serde_json::from_str::<serde_json::Value>(&id["tray-chat:".len()..])
            else {
                return;
            };
            value["action"] = json!("open-chat");
            value
        }
        _ => return,
    };
    show(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval(format!(
            "window.dispatchEvent(new CustomEvent('ngertiin:tray-action', {{detail: {action}}}))"
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summarises_attention_first_and_quiet_when_empty() {
        let entry = Entry {
            id: "a".into(),
            title: String::new(),
            read_only: false,
        };
        assert_eq!(summary(&Activity::default()), "All quiet");
        let busy = Activity {
            working: vec![entry.clone(), entry.clone()],
            attention: vec![entry.clone()],
            unread: vec![],
        };
        assert_eq!(summary(&busy), "1 need you · 2 working");
        assert_eq!(chat_label("◐", &entry), "◐  Untitled chat");
    }

    #[test]
    fn classifies_workspace_rows_without_counting_channels_as_agents_or_thread_replies_as_unread() {
        let rows = serde_json::from_value(json!([
            {"sessionId":"working","title":"Working","lastActiveAt":"3","activeRun":{"streamId":"run"}},
            {"sessionId":"waiting","title":"Waiting","lastActiveAt":"2","activeRun":{"streamId":"run"},"inputRequests":[{"status":"open"}]},
            {"sessionId":"background","title":"Background","lastActiveAt":"1","runtimeState":{"state":"idle","schemaVersion":2,"phase":"background_tools"}},
            {"sessionId":"channel","title":"Group","lastActiveAt":"4","kind":"channel","activitySeq":2,"readSeq":1,"activeRun":{"streamId":"run"}},
            {"sessionId":"thread","title":"Thread","lastActiveAt":"5","parentSessionId":"working","activitySeq":2,"readSeq":1},
            {"sessionId":"onboarding","title":"Onboarding","lastActiveAt":"6","botOnboarding":"active","inputRequests":[{"status":"open","category":"preference"}]}
        ])).unwrap();
        let result = activity(rows);
        assert_eq!(
            result
                .working
                .iter()
                .map(|e| e.id.as_str())
                .collect::<Vec<_>>(),
            ["working", "background"]
        );
        assert_eq!(
            result
                .attention
                .iter()
                .map(|e| e.id.as_str())
                .collect::<Vec<_>>(),
            ["waiting"]
        );
        assert_eq!(
            result
                .unread
                .iter()
                .map(|e| e.id.as_str())
                .collect::<Vec<_>>(),
            ["channel"]
        );
    }
}
