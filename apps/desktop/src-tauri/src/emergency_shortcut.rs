//! Native stop signals run outside the renderer and Node runtime. Never synthesize
//! a Wayland binding from the requested accelerator or fall back to XWayland.
use crate::{host::Host, local_runtime::DesktopMode, owner_verification};
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager};
use tokio_util::sync::CancellationToken;

#[cfg(target_os = "linux")]
#[path = "shortcut_linux.rs"]
mod native;
#[cfg(windows)]
#[path = "shortcut_windows.rs"]
mod native;

#[derive(Default)]
struct State {
    binding: Mutex<Option<Binding>>,
}
struct Binding {
    id: uuid::Uuid,
    stop: CancellationToken,
}

pub fn install(app: &tauri::App) {
    app.manage(State::default());
}

pub fn clear(app: &AppHandle) {
    if let Some(state) = app.try_state::<State>()
        && let Some(binding) = state
            .binding
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
    {
        binding.stop.cancel();
    }
    app.state::<Host>().gateway.cua.set_shortcut(None);
}

pub fn mode(app: &AppHandle, mode: DesktopMode) {
    if mode == DesktopMode::ClientOnly {
        clear(app);
    } else {
        start(app, false);
    }
}

struct Listener {
    id: uuid::Uuid,
    app: AppHandle,
    stop: CancellationToken,
    ready: Option<tokio::sync::oneshot::Sender<()>>,
}
impl Listener {
    fn bound(&mut self, label: String) {
        if self.stop.is_cancelled() || label.is_empty() || label.chars().any(char::is_control) {
            return;
        }
        let state = self.app.state::<State>();
        let binding = state.binding.lock().unwrap_or_else(|e| e.into_inner());
        if binding.as_ref().is_some_and(|b| b.id == self.id) {
            self.app
                .state::<Host>()
                .gateway
                .cua
                .set_shortcut(Some(label));
            if let Some(ready) = self.ready.take() {
                let _ = ready.send(());
            }
        }
    }
    fn trigger(&self) {
        if !self.stop.is_cancelled() {
            crate::cua_guard::trigger_panic_stop(&self.app);
        }
    }
}
impl Drop for Listener {
    fn drop(&mut self) {
        let state = self.app.state::<State>();
        let mut binding = state.binding.lock().unwrap_or_else(|e| e.into_inner());
        if binding.as_ref().is_some_and(|b| b.id == self.id) {
            let host = self.app.state::<Host>();
            let was_bound = host.gateway.cua.shortcut().is_some();
            host.gateway.cua.set_shortcut(None);
            drop(binding.take());
            drop(binding);
            if was_bound && crate::cua_guard::is_active(&self.app) {
                self.trigger();
            }
        }
    }
}

fn start(app: &AppHandle, ask: bool) -> Option<tokio::sync::oneshot::Receiver<()>> {
    let state = app.try_state::<State>()?;
    let mut current = state.binding.lock().unwrap_or_else(|e| e.into_inner());
    if current.is_some() {
        return None;
    }
    let id = uuid::Uuid::new_v4();
    let stop = CancellationToken::new();
    let (ready, receipt) = tokio::sync::oneshot::channel();
    *current = Some(Binding {
        id,
        stop: stop.clone(),
    });
    drop(current);
    let listener = Listener {
        id,
        app: app.clone(),
        stop,
        ready: Some(ready),
    };
    native::listen(listener, ask);
    Some(receipt)
}

pub async fn status(app: &AppHandle, ask: bool, session: CancellationToken) -> Response {
    let host = app.state::<Host>();
    if ask {
        let Some(window) = app.get_webview_window("main") else {
            return StatusCode::FORBIDDEN.into_response();
        };
        if host.gateway.cua.pending()
            || crate::cua_guard::is_active(app)
            || !window.is_focused().unwrap_or(false)
            || session.is_cancelled()
            || crate::power::inactive(app)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        if let Some(ready) = start(app, true) {
            tokio::select! {
                done=tokio::time::timeout(Duration::from_secs(90),ready)=>{
                    if done.is_err(){clear(app);}
                }
                _=session.cancelled()=>{clear(app);return StatusCode::UNAUTHORIZED.into_response()}
            }
        }
    }
    let verification = owner_verification::available().await;
    if session.is_cancelled() {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    Json(serde_json::json!({
        "shortcut":host.gateway.cua.shortcut(),
        "session":native::session(),
        "ownerVerification":verification,
    }))
    .into_response()
}
