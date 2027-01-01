mod app_icon;
mod cua_guard;
#[cfg(not(target_os = "macos"))]
mod emergency_shortcut;
mod host;
#[cfg(target_os = "linux")]
mod linux_microphone;
#[cfg(all(target_os = "linux", test))]
mod linux_portal_test;
#[cfg_attr(not(target_os = "macos"), path = "device_notifications.rs")]
mod notifications;
#[cfg(not(target_os = "macos"))]
mod owner_verification;
mod power;
#[cfg(not(target_os = "macos"))]
mod prompt;
mod shell;
mod tray_menu;

#[cfg(all(test, windows, target_env = "msvc"))]
#[link(name = "ngertiin_test_manifest")]
unsafe extern "C" {}

#[cfg(target_os = "linux")]
use desktop_core::linux_portal;
#[cfg(not(target_os = "macos"))]
use desktop_core::native_control;
#[cfg(windows)]
use desktop_core::windows_files;
use desktop_core::{desktop_session, local_runtime, log, profile, workspace_local_files};
use std::sync::atomic::Ordering;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

fn startup(stage: &'static str) {
    if std::env::var_os("NGERTIIN_DESKTOP_STARTUP_TRACE").as_deref()
        == Some(std::ffi::OsStr::new("1"))
    {
        eprintln!("ngertiin.startup.{stage}");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(not(target_os = "macos"))]
    if native_control::worker::requested() {
        if native_control::worker::run().is_err() {
            std::process::exit(1)
        }
        return;
    }
    run_ui(|_| {});
}

/// Run the native application with a startup observer on the main thread.
pub fn run_ui(ready: impl FnOnce(&tauri::AppHandle) + Send + 'static) {
    startup("main");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            if let Err(error) = host::setup(app) {
                startup("failed");
                let handle = app.handle().clone();
                app.dialog()
                    .message(format!(
                        "{error:#}\n\nYour data and credentials have not been reset."
                    ))
                    .title("Ngertiin could not start")
                    .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                    .show(move |_| handle.exit(1));
            } else {
                ready(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    if !window
                        .state::<host::Host>()
                        .quitting
                        .load(Ordering::Acquire)
                    {
                        api.prevent_close();
                        host::hide(window.app_handle());
                    }
                }
                tauri::WindowEvent::Focused(true) => {
                    if window.is_visible().unwrap_or(false)
                        && !window.is_minimized().unwrap_or(true)
                    {
                        host::visibility(window.app_handle(), true);
                    }
                }
                tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                    host::save_geometry(window);
                }
                tauri::WindowEvent::Destroyed => {
                    host::visibility(window.app_handle(), false);
                }
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("The desktop host could not initialize");
    app.run(|app, event| match event {
        tauri::RunEvent::ExitRequested { api, .. } => {
            if let Some(host) = app.try_state::<host::Host>()
                && !host.finished.load(Ordering::Acquire)
            {
                api.prevent_exit();
                host::quit(app);
            }
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => host::show(app),
        tauri::RunEvent::Exit => power::clear(),
        _ => {}
    });
}
