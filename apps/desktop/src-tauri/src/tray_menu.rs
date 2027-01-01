use crate::{
    host::{Host, show},
    local_runtime::DesktopMode,
};
use anyhow::{Result, ensure};
use futures_util::StreamExt;
use reqwest::header::HeaderValue;
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::HashSet,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU8, Ordering},
    },
    time::Duration,
};
use tauri::{
    AppHandle, Manager,
    image::Image,
    menu::{Menu, MenuBuilder, MenuItemBuilder, Submenu, SubmenuBuilder},
    tray::TrayIconBuilder,
};
use tokio::sync::{Notify, watch};

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Scope {
    pub team_id: String,
    pub cookie: HeaderValue,
}

struct TrayScope(watch::Sender<Option<Scope>>, AtomicU8);

#[derive(Clone, Default)]
struct TrayDesktopMeta {
    mode: DesktopMode,
    cua_active: bool,
    cua_title: Option<String>,
}

struct TrayMeta(Mutex<TrayDesktopMeta>);

#[derive(Clone)]
struct TraySnapshot {
    scope: Option<Scope>,
    status: &'static str,
    activity: Option<Activity>,
}

impl TraySnapshot {
    fn for_scope(&self, scope: Option<Scope>) -> Self {
        if self.scope == scope {
            return self.clone();
        }
        Self {
            status: if scope.is_some() {
                "Connecting…"
            } else {
                "Open Ngertiin to connect"
            },
            scope,
            activity: None,
        }
    }
}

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

#[derive(Deserialize)]
struct BoardTrayItem {
    board_id: String,
    card_id: String,
    key: String,
    title: String,
    #[allow(dead_code)]
    run_status: String,
    session_id: Option<String>,
}

#[derive(Deserialize, Default)]
struct BoardActivity {
    #[serde(default)]
    attention: Vec<BoardTrayItem>,
    #[serde(default)]
    working: Vec<BoardTrayItem>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum EntryTarget {
    Chat { session_id: String, read_only: bool },
    BoardCard { board_id: String, card_id: String },
}

#[derive(Clone, PartialEq, Eq)]
struct Entry {
    target: EntryTarget,
    title: String,
}

#[derive(Clone, Default, PartialEq, Eq)]
struct Activity {
    working: Vec<Entry>,
    attention: Vec<Entry>,
    unread: Vec<Entry>,
}

fn clean_title(raw: &str) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(100)
        .collect()
}

fn board_entry(item: &BoardTrayItem) -> Entry {
    let label = if item.title.trim().is_empty() {
        item.key.clone()
    } else {
        format!("{} · {}", item.key, item.title)
    };
    Entry {
        target: EntryTarget::BoardCard {
            board_id: item.board_id.clone(),
            card_id: item.card_id.clone(),
        },
        title: clean_title(&label),
    }
}

#[cfg(test)]
fn activity(rows: Vec<Conversation>) -> Activity {
    activity_with_board(rows, BoardActivity::default())
}

fn activity_with_board(mut rows: Vec<Conversation>, board: BoardActivity) -> Activity {
    rows.sort_by(|a, b| b.last_active_at.cmp(&a.last_active_at));
    let mut result = Activity::default();
    let mut board_sessions = HashSet::new();
    for item in &board.attention {
        if let Some(session_id) = &item.session_id {
            board_sessions.insert(session_id.clone());
        }
        result.attention.push(board_entry(item));
    }
    for item in &board.working {
        if let Some(session_id) = &item.session_id {
            board_sessions.insert(session_id.clone());
        }
        result.working.push(board_entry(item));
    }
    for row in rows {
        let session_id = row.session_id.clone();
        let entry = Entry {
            target: EntryTarget::Chat {
                session_id: row.session_id,
                read_only: row.read_only,
            },
            title: clean_title(&row.title),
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
        } else if working && !board_sessions.contains(&session_id) {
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

async fn fetch_conversations(app: &AppHandle, scope: &Scope) -> Result<Vec<Conversation>> {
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
    Ok(rows)
}

async fn fetch_board_activity(app: &AppHandle, scope: &Scope) -> Result<BoardActivity> {
    let host = app.state::<Host>();
    let remote = &host.session.remote;
    let response = remote
        .client
        .get(format!(
            "{}/_workspace/agent/boards/activity",
            remote.origin
        ))
        .header(reqwest::header::COOKIE, scope.cookie.clone())
        .header("x-ngertiin-client", "workspace")
        .query(&[("teamId", scope.team_id.as_str())])
        .timeout(Duration::from_secs(6))
        .send()
        .await?
        .error_for_status()?;
    Ok(response.json().await?)
}

async fn fetch_activity(app: &AppHandle, scope: &Scope) -> Result<Activity> {
    let (conversations, board) = tokio::join!(
        fetch_conversations(app, scope),
        fetch_board_activity(app, scope),
    );
    let rows = conversations?;
    // Fail-soft on older backends that do not expose /agent/boards/activity yet.
    let board = board.unwrap_or_default();
    Ok(activity_with_board(rows, board))
}

fn entry_id(scope: &Scope, entry: &Entry) -> String {
    match &entry.target {
        EntryTarget::Chat {
            session_id,
            read_only,
        } => format!(
            "tray-chat:{}",
            json!({
                "teamId": scope.team_id,
                "sessionId": session_id,
                "readOnly": read_only,
            })
        ),
        EntryTarget::BoardCard { board_id, card_id } => format!(
            "tray-board:{}",
            json!({
                "teamId": scope.team_id,
                "boardId": board_id,
                "cardId": card_id,
            })
        ),
    }
}

fn board_home_id(scope: &Scope) -> String {
    format!("tray-board:{}", json!({ "teamId": scope.team_id }))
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
            builder = builder.text(entry_id(scope, entry), chat_label(mark, entry));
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

fn mode_submenu(
    app: &AppHandle,
    mode: DesktopMode,
    connected: bool,
) -> Result<Submenu<tauri::Wry>> {
    let mark = |target: DesktopMode, label: &str| {
        if mode == target {
            format!("✓  {label}")
        } else {
            format!("    {label}")
        }
    };
    let title = match mode {
        DesktopMode::ClientOnly => "This computer: Thin Client",
        DesktopMode::DeviceBridge => "This computer: Device Bridge",
        DesktopMode::FullLocalRuntime => "This computer: Full Local Runtime",
    };
    let client_only = MenuItemBuilder::with_id(
        "tray-mode:client_only",
        mark(DesktopMode::ClientOnly, "Thin Client (Default)"),
    )
    .enabled(connected)
    .build(app)?;
    let device_bridge = MenuItemBuilder::with_id(
        "tray-mode:device_bridge",
        mark(DesktopMode::DeviceBridge, "Device Bridge (CUA & Browser)"),
    )
    .enabled(connected)
    .build(app)?;
    let full_local = MenuItemBuilder::with_id(
        "tray-mode:full_local_runtime",
        mark(DesktopMode::FullLocalRuntime, "Full Local Runtime"),
    )
    .enabled(connected)
    .build(app)?;
    Ok(SubmenuBuilder::new(app, title)
        .items(&[&client_only, &device_bridge, &full_local])
        .build()?)
}

fn menu(
    app: &AppHandle,
    status: &str,
    scope: Option<&Scope>,
    activity: Option<&Activity>,
) -> Result<Menu<tauri::Wry>> {
    let connected = scope.is_some();
    let meta = app
        .try_state::<TrayMeta>()
        .and_then(|state| state.0.lock().ok().map(|guard| guard.clone()))
        .unwrap_or_default();
    let heading = MenuItemBuilder::new(match activity {
        Some(activity) => format!("{status} — {}", summary(activity)),
        None => status.to_string(),
    })
    .enabled(false)
    .build(app)?;
    let quick = MenuItemBuilder::with_id("tray-quick-chat", "Message a Bot…")
        .enabled(connected)
        .build(app)?;
    let board_item = MenuItemBuilder::with_id(
        scope.map_or_else(|| "tray-board-disabled".into(), board_home_id),
        "Open Board",
    )
    .enabled(connected)
    .build(app)?;
    let mode_menu = mode_submenu(app, meta.mode, connected)?;
    let settings = MenuItemBuilder::with_id("tray-settings", "Settings…")
        .enabled(connected)
        .build(app)?;
    let diagnostics = SubmenuBuilder::new(app, "Diagnostics")
        .text("reconnect", "Reconnect Workspace")
        .text("logs", "Open Desktop Logs")
        .text("data", "Open Data Folder")
        .build()?;
    let mut builder = MenuBuilder::new(app).item(&heading);
    if meta.cua_active {
        let host = app.state::<crate::host::Host>();
        let indonesian = host
            .gateway
            .cua
            .indonesian
            .load(std::sync::atomic::Ordering::Acquire);
        let detail = crate::cua_guard::label(
            meta.cua_title.as_deref(),
            host.gateway.cua.shortcut().as_deref(),
            host.gateway.cua.pending(),
            indonesian,
        );
        let stop_label = if indonesian {
            format!("Hentikan · {detail}")
        } else {
            format!("Stop now · {detail}")
        };
        let stop_item = MenuItemBuilder::with_id("tray-cua-panic-stop", stop_label).build(app)?;
        builder = builder.separator().item(&stop_item);
    }
    if let (Some(activity), Some(scope)) = (activity, scope) {
        // Waiting chats & blocked Board tickets sit at the top level: one click opens them.
        if !activity.attention.is_empty() {
            let label = MenuItemBuilder::new("Waiting for your reply")
                .enabled(false)
                .build(app)?;
            builder = builder.separator().item(&label);
            for entry in activity.attention.iter().take(5) {
                builder = builder.text(entry_id(scope, entry), chat_label("⚠︎", entry));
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
        .item(&board_item)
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
        .item(&mode_menu)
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
            let meta = handle
                .try_state::<TrayMeta>()
                .and_then(|state| state.0.lock().ok().map(|guard| guard.clone()))
                .unwrap_or_default();
            // Surface remote CUA control or attention without showing chat content in the menu bar.
            let count = activity.as_ref().map_or(0, |state| state.attention.len());
            let _ = tray.set_title(if meta.cua_active {
                Some("CUA".into())
            } else if count > 0 {
                Some(count.to_string())
            } else {
                None
            });
            let _ = tray.set_tooltip(Some(if meta.cua_active {
                "Remote control · Stop from the Ngertiin menu".into()
            } else {
                match activity.as_ref() {
                    Some(activity) => format!("Ngertiin · {}", summary(activity)),
                    None => format!("Ngertiin · {}", status.trim_start_matches("○ ")),
                }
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
            if let Ok(mut last) = handle.state::<Mutex<TraySnapshot>>().lock() {
                *last = TraySnapshot {
                    scope,
                    status,
                    activity,
                };
            }
        }
    });
}

pub(crate) fn observe_scope(app: &AppHandle) -> Option<watch::Receiver<Option<Scope>>> {
    app.try_state::<TrayScope>()
        .map(|value| value.0.subscribe())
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
        #[cfg(not(target_os = "macos"))]
        if let Some(host) = app.try_state::<Host>() {
            host.gateway.cua.invalidate_input();
        }
        #[cfg(not(target_os = "macos"))]
        if scope.is_none() {
            set_mode(app, DesktopMode::ClientOnly);
            crate::emergency_shortcut::clear(app);
        }
        crate::notifications::clear(app);
        #[cfg(target_os = "linux")]
        crate::linux_microphone::clear(app);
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

// A local stop must stay reachable even while fetch_activity is waiting for the server.
pub(crate) fn refresh_control(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let scope = handle.state::<TrayScope>().0.borrow().clone();
        let cache = handle.state::<Mutex<TraySnapshot>>();
        let snapshot = cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .for_scope(scope);
        publish(&handle, snapshot.scope, snapshot.status, snapshot.activity);
    });
}

pub(crate) fn set_mode(app: &AppHandle, mode: DesktopMode) {
    if let Some(meta) = app.try_state::<TrayMeta>()
        && let Ok(mut guard) = meta.0.lock()
        && guard.mode != mode
    {
        guard.mode = mode;
        drop(guard);
        #[cfg(not(target_os = "macos"))]
        crate::emergency_shortcut::mode(app, mode);
        refresh(app);
    }
}

pub(crate) fn set_cua_active(app: &AppHandle, active: bool, title: Option<String>) {
    if let Some(meta) = app.try_state::<TrayMeta>()
        && let Ok(mut guard) = meta.0.lock()
    {
        guard.cua_active = active;
        guard.cua_title = if active { title } else { None };
        drop(guard);
        refresh_control(app);
    }
}

pub(crate) fn install(app: &tauri::App) -> Result<()> {
    let (scope, mut receiver) = watch::channel(None::<Scope>);
    app.manage(TrayScope(scope, AtomicU8::new(OFFLINE)));
    app.manage(TrayMeta(Mutex::new(TrayDesktopMeta::default())));
    app.manage(Mutex::new(TraySnapshot {
        scope: None,
        status: "Open Ngertiin to connect",
        activity: None,
    }));
    let tray = TrayIconBuilder::with_id("workspace")
        .icon(Image::from_bytes(include_bytes!(
            "../../dist/tray-offline.png"
        ))?)
        .icon_as_template(true)
        .tooltip("Ngertiin · agents can work while the window is closed")
        .menu(&menu(app.handle(), "Open Ngertiin to connect", None, None)?)
        .show_menu_on_left_click(true)
        .build(app);
    #[cfg(target_os = "macos")]
    tray?;
    #[cfg(not(target_os = "macos"))]
    {
        let available = tray.is_ok();
        app.manage(TrayAvailable(AtomicBool::new(available && cfg!(windows))));
        if !available {
            app.state::<Host>()
                .session
                .log
                .event("desktop.tray.unavailable", json!({}));
        }
        #[cfg(target_os = "linux")]
        if available {
            watch_tray_host(app.handle().clone())
        }
    }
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
    let sse_connected = Arc::new(AtomicBool::new(false));
    let sse_wake = Arc::new(Notify::new());
    // Follow /_workspace/teams/:teamId/agent-changes over SSE so board & chat transitions
    // wake the tray immediately (even with the window closed) instead of polling every 12s.
    {
        let mut sse_scope_rx = receiver.clone();
        let sse_handle = handle.clone();
        let sse_stop = shutdown.clone();
        let sse_flag = sse_connected.clone();
        let sse_notify = sse_wake.clone();
        tauri::async_runtime::spawn(async move {
            let mut retry_ms = 1_000u64;
            loop {
                let current_scope = sse_scope_rx.borrow_and_update().clone();
                let Some(active) = current_scope else {
                    sse_flag.store(false, Ordering::Relaxed);
                    tokio::select! {
                        _ = sse_stop.cancelled() => break,
                        changed = sse_scope_rx.changed() => {
                            if changed.is_err() { break; }
                        }
                    }
                    continue;
                };
                let url = format!(
                    "{}/_workspace/teams/{}/agent-changes",
                    sse_handle.state::<Host>().session.remote.origin,
                    active.team_id
                );
                let client = sse_handle.state::<Host>().session.remote.client.clone();
                let response = tokio::select! {
                    _ = sse_stop.cancelled() => break,
                    _ = sse_scope_rx.changed() => {
                        sse_flag.store(false, Ordering::Relaxed);
                        continue;
                    }
                    res = client
                        .get(&url)
                        .header(reqwest::header::COOKIE, active.cookie.clone())
                        .header(reqwest::header::ACCEPT, "text/event-stream")
                        .header("x-ngertiin-client", "workspace")
                        .send() => res,
                };
                match response {
                    Ok(resp) if resp.status().is_success() => {
                        sse_flag.store(true, Ordering::Relaxed);
                        retry_ms = 1_000;
                        let mut stream = resp.bytes_stream();
                        let mut buf = String::new();
                        loop {
                            let next_chunk = tokio::select! {
                                _ = sse_stop.cancelled() => break,
                                _ = sse_scope_rx.changed() => break,
                                chunk = tokio::time::timeout(Duration::from_secs(45), stream.next()) => chunk,
                            };
                            let Ok(Some(Ok(bytes))) = next_chunk else {
                                break;
                            };
                            buf.push_str(&String::from_utf8_lossy(&bytes));
                            let mut saw_data = false;
                            while let Some(pos) = buf.find('\n') {
                                let line = buf[..pos].trim_end_matches('\r');
                                if line.starts_with("data:") {
                                    saw_data = true;
                                }
                                buf.drain(..=pos);
                            }
                            if buf.len() > 64 * 1024 {
                                buf.clear();
                            }
                            if saw_data {
                                sse_notify.notify_one();
                            }
                        }
                        sse_flag.store(false, Ordering::Relaxed);
                    }
                    _ => {
                        sse_flag.store(false, Ordering::Relaxed);
                    }
                }
                tokio::select! {
                    _ = sse_stop.cancelled() => break,
                    _ = sse_scope_rx.changed() => { retry_ms = 1_000; }
                    _ = tokio::time::sleep(Duration::from_millis(retry_ms)) => {
                        retry_ms = (retry_ms * 2).min(30_000);
                    }
                }
            }
        });
    }
    let poll_sse = sse_connected.clone();
    let poll_wake = sse_wake.clone();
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
            let wait_secs = if poll_sse.load(Ordering::Relaxed) {
                60
            } else {
                12
            };
            tokio::select! {
                _ = shutdown.cancelled() => break,
                _ = receiver.changed() => { previous = None; },
                _ = poll_wake.notified() => {
                    // Coalesce burst SSE events (e.g., card claim + activity log) into one fetch.
                    tokio::select! {
                        _ = shutdown.cancelled() => break,
                        _ = tokio::time::sleep(Duration::from_millis(350)) => {}
                    }
                }
                _ = tokio::time::sleep(Duration::from_secs(wait_secs)) => {},
            }
        }
    });
    Ok(())
}

pub(crate) fn action(app: &AppHandle, id: &str) {
    if id == "tray-cua-panic-stop" {
        crate::cua_guard::trigger_panic_stop(app);
        return;
    }
    if let Some(mode_name) = id.strip_prefix("tray-mode:")
        && DesktopMode::parse(mode_name).is_some()
    {
        if let Some(window) = app.get_webview_window("main") {
            let detail = json!({"action": "set-desktop-mode", "mode": mode_name});
            let _ = window.eval(format!(
                "window.dispatchEvent(new CustomEvent('ngertiin:tray-action', {{detail: {detail}}}))"
            ));
        }
        return;
    }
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
        id if id.starts_with("tray-board:") => {
            let Ok(mut value) =
                serde_json::from_str::<serde_json::Value>(&id["tray-board:".len()..])
            else {
                return;
            };
            let has_card = value.get("cardId").and_then(|v| v.as_str()).is_some();
            value["action"] = json!(if has_card {
                "open-board-card"
            } else {
                "open-board"
            });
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

#[cfg(not(target_os = "macos"))]
struct TrayAvailable(AtomicBool);

#[cfg(not(target_os = "macos"))]
pub(crate) fn can_reopen(app: &AppHandle) -> bool {
    app.try_state::<TrayAvailable>()
        .is_some_and(|status| status.0.load(Ordering::Acquire))
}

#[cfg(target_os = "linux")]
fn watch_tray_host(app: AppHandle) {
    async fn registered() -> zbus::Result<bool> {
        let connection = zbus::Connection::session().await?;
        let watcher = zbus::Proxy::new(
            &connection,
            "org.kde.StatusNotifierWatcher",
            "/StatusNotifierWatcher",
            "org.kde.StatusNotifierWatcher",
        )
        .await?;
        watcher.get_property("IsStatusNotifierHostRegistered").await
    }
    let shutdown = app.state::<Host>().gateway.shutdown.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let active = matches!(
                tokio::time::timeout(Duration::from_secs(2), registered()).await,
                Ok(Ok(true))
            );
            let previous = app
                .state::<TrayAvailable>()
                .0
                .swap(active, Ordering::AcqRel);
            if previous
                && !active
                && let Some(window) = app.get_webview_window("main")
                && window.is_visible().ok() == Some(false)
            {
                let _ = window.show();
                let _ = window.minimize();
            }
            tokio::select! {
                _=shutdown.cancelled()=>break,
                _=tokio::time::sleep(Duration::from_secs(15))=>{}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_control_refresh_never_reuses_another_team_or_sessions_activity() {
        let scope = Scope {
            team_id: "a".into(),
            cookie: HeaderValue::from_static("first"),
        };
        let current = TraySnapshot {
            scope: Some(scope.clone()),
            status: "Connected",
            activity: Some(Activity::default()),
        };
        assert!(current.for_scope(Some(scope.clone())).activity.is_some());
        for other in [
            Some(Scope {
                team_id: "b".into(),
                ..scope.clone()
            }),
            Some(Scope {
                cookie: HeaderValue::from_static("next"),
                ..scope
            }),
            None,
        ] {
            let snapshot = current.for_scope(other.clone());
            assert!(snapshot.scope == other);
            assert!(snapshot.activity.is_none());
            assert_ne!(snapshot.status, current.status);
        }
    }

    #[test]
    fn summarises_attention_first_and_quiet_when_empty() {
        let entry = Entry {
            target: EntryTarget::Chat {
                session_id: "a".into(),
                read_only: false,
            },
            title: String::new(),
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
        fn id_of(e: &Entry) -> &str {
            match &e.target {
                EntryTarget::Chat { session_id, .. } => session_id.as_str(),
                EntryTarget::BoardCard { card_id, .. } => card_id.as_str(),
            }
        }
        assert_eq!(
            result.working.iter().map(id_of).collect::<Vec<_>>(),
            ["working", "background"]
        );
        assert_eq!(
            result.attention.iter().map(id_of).collect::<Vec<_>>(),
            ["waiting"]
        );
        assert_eq!(
            result.unread.iter().map(id_of).collect::<Vec<_>>(),
            ["channel"]
        );
    }

    #[test]
    fn merges_board_attention_and_working_while_deduplicating_running_board_sessions() {
        let rows: Vec<Conversation> = serde_json::from_value(json!([
            {"sessionId":"board-run-sess","title":"ENG-2: Running ticket","lastActiveAt":"5","parentSessionId":"bot-1","activeRun":{"streamId":"r1"}},
            {"sessionId":"chat-run-sess","title":"Regular chat","lastActiveAt":"4","activeRun":{"streamId":"r2"}}
        ])).unwrap();
        let board: BoardActivity = serde_json::from_value(json!({
            "attention": [
                {"board_id":"b1","card_id":"c1","key":"ENG-1","title":"Need API key","run_status":"blocked","session_id":null}
            ],
            "working": [
                {"board_id":"b1","card_id":"c2","key":"ENG-2","title":"Running ticket","run_status":"running","session_id":"board-run-sess"}
            ]
        })).unwrap();
        let result = activity_with_board(rows, board);
        assert_eq!(result.attention.len(), 1);
        assert_eq!(result.attention[0].title, "ENG-1 · Need API key");
        assert_eq!(
            result.attention[0].target,
            EntryTarget::BoardCard {
                board_id: "b1".into(),
                card_id: "c1".into()
            }
        );
        // board-run-sess is deduplicated so only the BoardCard entry + Regular chat remain.
        assert_eq!(result.working.len(), 2);
        assert_eq!(result.working[0].title, "ENG-2 · Running ticket");
        assert_eq!(result.working[1].title, "Regular chat");

        let scope = Scope {
            team_id: "team-1".into(),
            cookie: HeaderValue::from_static("ngertiin_session=test"),
        };
        let encoded = entry_id(&scope, &result.attention[0]);
        assert!(encoded.starts_with("tray-board:"));
        let payload: serde_json::Value =
            serde_json::from_str(&encoded["tray-board:".len()..]).unwrap();
        assert_eq!(payload["teamId"], "team-1");
        assert_eq!(payload["boardId"], "b1");
        assert_eq!(payload["cardId"], "c1");
    }
}
