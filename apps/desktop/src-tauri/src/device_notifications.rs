//! A notification handle is scoped to the current signed-in workspace. Only
//! the live document knows which conversation that random handle represents.
use axum::{
    Json,
    response::{IntoResponse, Response},
};
#[cfg(target_os = "linux")]
use std::collections::HashMap;
use std::time::Duration;
use tauri::Manager;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

#[cfg(target_os = "linux")]
#[path = "linux_notifications.rs"]
mod native;
#[cfg(windows)]
#[path = "windows_notifications.rs"]
mod native;

use desktop_core::notifications::{Action, Live};

pub fn install(app: &tauri::AppHandle) {
    app.manage(Live::default());
}
pub fn clear(app: &tauri::AppHandle) {
    if let Some(live) = app.try_state::<Live>() {
        live.clear();
    }
}

fn escape(text: &str) -> String {
    text.chars()
        .filter(|ch| !ch.is_control() || *ch == '\n' || *ch == '\t')
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

pub async fn handle(
    app: &tauri::AppHandle,
    action: Action,
    session: CancellationToken,
) -> Response {
    let Some(live) = app.try_state::<Live>() else {
        return Json("unsupported").into_response();
    };
    match action {
        Action::Status | Action::Request => {
            let permission = tokio::time::timeout(
                Duration::from_secs(5),
                native::permission(matches!(action, Action::Request)),
            )
            .await
            .unwrap_or("unsupported");
            Json(permission).into_response()
        }
        Action::Close { id } => {
            live.close(id, &session);
            Json("closed").into_response()
        }
        Action::Show { id, title, body } => {
            let (generation, cancel) = match live.reserve(id, &session) {
                Ok(x) => x,
                Err(status) => return status.into_response(),
            };
            let handle = app.clone();
            let (sent, receipt) = oneshot::channel();
            let stop = cancel.clone();
            tauri::async_runtime::spawn(async move {
                let open = native::deliver(title, body, sent, stop)
                    .await
                    .unwrap_or(false);
                let app = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    if !app.state::<Live>().remove(id, generation) {
                        return;
                    }
                    if let Some(window) = app.get_webview_window("main") {
                        if open {
                            crate::host::show(&app);
                        }
                        let _ = window.eval(format!("window.__ngertiinNotice?.('{id}', {open})"));
                    }
                });
            });
            let accepted = matches!(
                tokio::time::timeout(Duration::from_secs(6), receipt).await,
                Ok(Ok(()))
            );
            if !accepted || cancel.is_cancelled() {
                live.remove(id, generation);
                return Json("unavailable").into_response();
            }
            Json("accepted").into_response()
        }
    }
}

#[test]
fn escapes_notification_markup() {
    assert_eq!(
        escape("<b>one & two</b>\0"),
        "&lt;b&gt;one &amp; two&lt;/b&gt;"
    );
}
