//! A notification handle is scoped to the current signed-in workspace. Only
//! the live document knows which conversation that random handle represents.
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::Manager;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[cfg(target_os = "linux")]
#[path = "linux_notifications.rs"]
mod native;
#[cfg(windows)]
#[path = "windows_notifications.rs"]
mod native;

#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Status,
    Request,
    Show {
        id: Uuid,
        title: String,
        body: String,
    },
    Close {
        id: Uuid,
    },
}

struct Pending {
    generation: Uuid,
    cancel: CancellationToken,
}
#[derive(Default)]
struct Live(Mutex<HashMap<Uuid, Pending>>);

impl Live {
    fn reserve(
        &self,
        id: Uuid,
        session: &CancellationToken,
    ) -> Result<(Uuid, CancellationToken), StatusCode> {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if session.is_cancelled() {
            return Err(StatusCode::UNAUTHORIZED);
        }
        if current.contains_key(&id) {
            return Err(StatusCode::CONFLICT);
        }
        if current.len() >= 50 {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let generation = Uuid::new_v4();
        let cancel = session.child_token();
        current.insert(
            id,
            Pending {
                generation,
                cancel: cancel.clone(),
            },
        );
        Ok((generation, cancel))
    }
    fn remove(&self, id: Uuid, generation: Option<Uuid>) -> bool {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if generation
            .is_some_and(|generation| current.get(&id).is_none_or(|p| p.generation != generation))
        {
            return false;
        }
        let Some(pending) = current.remove(&id) else {
            return false;
        };
        let live = !pending.cancel.is_cancelled();
        pending.cancel.cancel();
        live
    }
    fn clear(&self) {
        for (_, pending) in self.0.lock().unwrap_or_else(|e| e.into_inner()).drain() {
            pending.cancel.cancel();
        }
    }
}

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

pub async fn handle(app: &tauri::AppHandle, bytes: &[u8], session: CancellationToken) -> Response {
    let Some(live) = app.try_state::<Live>() else {
        return Json("unsupported").into_response();
    };
    let Ok(action) = serde_json::from_slice::<Action>(bytes) else {
        return StatusCode::BAD_REQUEST.into_response();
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
            live.remove(id, None);
            Json("closed").into_response()
        }
        Action::Show { id, title, body } => {
            if title.chars().count() > 160 || body.chars().count() > 500 {
                return StatusCode::BAD_REQUEST.into_response();
            }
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
                    if !app.state::<Live>().remove(id, Some(generation)) {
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
                live.remove(id, Some(generation));
                return Json("unavailable").into_response();
            }
            Json("accepted").into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stale_events_cannot_open_the_next_account_or_reused_handle() {
        let live = Live::default();
        let session = CancellationToken::new();
        let id = Uuid::new_v4();
        let (generation, token) = live.reserve(id, &session).unwrap();
        assert!(live.reserve(id, &session).is_err());
        live.clear();
        assert!(token.is_cancelled());
        let (next, _) = live.reserve(id, &session).unwrap();
        assert!(!live.remove(id, Some(generation)));
        assert!(live.remove(id, Some(next)));
        assert!(!live.remove(id, Some(next)));
        let (next, _) = live.reserve(id, &session).unwrap();
        session.cancel();
        assert!(!live.remove(id, Some(next)));
        assert!(live.reserve(id, &session).is_err());
        assert_eq!(
            escape("<b>one & two</b>\0"),
            "&lt;b&gt;one &amp; two&lt;/b&gt;"
        );
    }
}
