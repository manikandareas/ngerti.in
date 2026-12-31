//! Translate trusted desktop-service callbacks into Tauri window operations.
use crate::{app_icon, cua_guard, host, notifications, tray_menu};
#[cfg(not(target_os = "macos"))]
use anyhow::Context;
use anyhow::Result;
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
#[cfg(not(target_os = "macos"))]
use desktop_core::host::{TransferChoice, TransferPrompt};
use desktop_core::{
    host::{DesktopHost, Request, Scope, WindowAction},
    local_runtime::DesktopMode,
};
use futures_util::future::BoxFuture;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::{Mutex, oneshot, watch};

pub struct Shell(pub AppHandle);

impl DesktopHost for Shell {
    fn resources(&self) -> Option<PathBuf> {
        self.0.path().resource_dir().ok()
    }

    fn show(&self) {
        host::show(&self.0);
    }

    fn restart(&self) {
        host::restart(&self.0);
    }

    fn window(&self, action: WindowAction) -> StatusCode {
        let Some(window) = self.0.get_webview_window("main") else {
            return StatusCode::SERVICE_UNAVAILABLE;
        };
        let result = match action {
            WindowAction::ZoomIn => {
                let handle = self.0.clone();
                return match self
                    .0
                    .run_on_main_thread(move || host::change_zoom(&handle, "zoom-in"))
                {
                    Ok(()) => StatusCode::ACCEPTED,
                    Err(_) => StatusCode::INTERNAL_SERVER_ERROR,
                };
            }
            WindowAction::Drag => window.start_dragging(),
            WindowAction::ToggleMaximize => window.is_maximized().and_then(|maximized| {
                if maximized {
                    window.unmaximize()
                } else {
                    window.maximize()
                }
            }),
        };
        match result {
            Ok(()) => StatusCode::NO_CONTENT,
            Err(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    fn request(&self, request: Request) -> BoxFuture<'_, Response> {
        Box::pin(async move {
            match request {
                Request::Icon(input) => {
                    let host = self.0.state::<host::Host>();
                    let Some(icon) = input else {
                        return Json(app_icon::read(&host.home)).into_response();
                    };
                    if !app_icon::valid(&icon) {
                        return StatusCode::BAD_REQUEST.into_response();
                    }
                    match app_icon::change(&self.0, &host.session, &host.home, icon).await {
                        Ok(icon) => Json(icon).into_response(),
                        Err(_) => StatusCode::UNPROCESSABLE_ENTITY.into_response(),
                    }
                }
                Request::Notification(action, session) => {
                    notifications::handle(&self.0, action, session).await
                }
                #[cfg(target_os = "linux")]
                Request::Microphone(language, session) => {
                    crate::linux_microphone::request(&self.0, language, session).await
                }
                #[cfg(not(target_os = "macos"))]
                Request::EmergencyShortcut(ask, session) => {
                    crate::emergency_shortcut::status(&self.0, ask, session).await
                }
            }
        })
    }

    fn folders(&self, start: Option<PathBuf>) -> BoxFuture<'_, Result<Vec<PathBuf>, StatusCode>> {
        Box::pin(async move {
            let window = self
                .0
                .get_webview_window("main")
                .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
            let mut picker = self.0.dialog().file().set_parent(&window);
            if let Some(path) = start {
                picker = picker.set_directory(path);
            }
            let (send, receive) = oneshot::channel();
            picker.pick_folders(move |folders| {
                let _ = send.send(folders);
            });
            Ok(receive
                .await
                .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
                .unwrap_or_default()
                .into_iter()
                .filter_map(|folder| folder.into_path().ok())
                .collect())
        })
    }

    fn export(&self, indonesian: bool) -> BoxFuture<'_, Result<Option<PathBuf>, StatusCode>> {
        // The native sheet can outlive the cancelled request.
        static PICKER: Mutex<()> = Mutex::const_new(());
        Box::pin(async move {
            let guard = PICKER.try_lock().map_err(|_| StatusCode::CONFLICT)?;
            let window = self
                .0
                .get_webview_window("main")
                .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
            let (send, receive) = oneshot::channel();
            self.0
                .dialog()
                .file()
                .set_parent(&window)
                .set_title(if indonesian {
                    "Simpan ekspor pribadi"
                } else {
                    "Save private export"
                })
                .add_filter("ZIP", &["zip"])
                .set_file_name("ngertiin-private-export.zip")
                .save_file(move |picked| {
                    drop(guard);
                    let _ = send.send(picked);
                });
            receive
                .await
                .map_err(|_| StatusCode::INSUFFICIENT_STORAGE)?
                .map(|file| {
                    file.into_path()
                        .map_err(|_| StatusCode::INSUFFICIENT_STORAGE)
                })
                .transpose()
        })
    }

    fn observe_scope(&self) -> Option<watch::Receiver<Option<Scope>>> {
        tray_menu::observe_scope(&self.0)
    }
    fn set_scope(&self, scope: Option<Scope>) {
        tray_menu::set_scope(&self.0, scope);
    }
    fn clear_notifications(&self) {
        notifications::clear(&self.0);
    }
    fn refresh(&self) {
        tray_menu::refresh(&self.0);
    }
    fn set_mode(&self, mode: DesktopMode) {
        tray_menu::set_mode(&self.0, mode);
    }
    fn hud_html(&self) -> &'static str {
        cua_guard::hud_html()
    }
    fn set_lease(&self, active: bool, session_id: Option<String>, title: Option<String>) {
        cua_guard::set_lease(&self.0, active, session_id, title);
    }
    fn panic_stop(&self) {
        cua_guard::trigger_panic_stop(&self.0);
    }
    fn control_active(&self) -> bool {
        cua_guard::is_active(&self.0)
    }

    #[cfg(not(target_os = "macos"))]
    fn inactive(&self) -> bool {
        crate::power::inactive(&self.0)
    }
    #[cfg(not(target_os = "macos"))]
    fn display_event(&self, name: &'static str) {
        if let Some(host) = self.0.try_state::<host::Host>() {
            host.session.log.event(name, serde_json::json!({}));
        }
    }
    #[cfg(not(target_os = "macos"))]
    fn consent(&self, message: String, indonesian: bool) -> BoxFuture<'_, Result<()>> {
        Box::pin(crate::prompt::consent(&self.0, message, indonesian))
    }
    #[cfg(not(target_os = "macos"))]
    fn can_verify_owner(&self) -> BoxFuture<'_, bool> {
        Box::pin(crate::owner_verification::available())
    }
    #[cfg(not(target_os = "macos"))]
    fn verify_owner(&self, message: String) -> BoxFuture<'_, bool> {
        Box::pin(async move { crate::owner_verification::verify(&self.0, &message).await })
    }
    #[cfg(not(target_os = "macos"))]
    fn confirm_transfer(&self, prompt: TransferPrompt) -> BoxFuture<'_, Result<TransferChoice>> {
        use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogResult as Choice};
        Box::pin(async move {
            let TransferPrompt {
                message,
                once,
                folder,
                deny,
            } = prompt;
            let buttons = match folder {
                None => MessageDialogButtons::OkCancelCustom(once.into(), deny.into()),
                Some(folder) => {
                    MessageDialogButtons::YesNoCancelCustom(once.into(), folder.into(), deny.into())
                }
            };
            let window = self
                .0
                .get_webview_window("main")
                .context("No workspace window")?;
            self.show();
            let (send, receive) = oneshot::channel();
            self.0
                .dialog()
                .message(message)
                .title("Ngertiin · Device Bridge")
                .parent(&window)
                .buttons(buttons)
                .show_with_result(move |choice| {
                    let _ = send.send(choice);
                });
            match receive.await? {
                Choice::Ok | Choice::Yes => Ok(TransferChoice::Once),
                Choice::Custom(value) if value == once => Ok(TransferChoice::Once),
                Choice::Custom(value) if folder == Some(value.as_str()) => {
                    Ok(TransferChoice::ShareFolder)
                }
                Choice::No if folder.is_some() => Ok(TransferChoice::ShareFolder),
                _ => anyhow::bail!("Transfer denied"),
            }
        })
    }
}
