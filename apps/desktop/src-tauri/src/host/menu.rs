#[cfg(not(target_os = "macos"))]
use super::hide;
use super::{Host, quit, show};
#[cfg(not(target_os = "macos"))]
use anyhow::Context;
use anyhow::Result;
use tauri::{
    Manager,
    menu::{AboutMetadata, MenuBuilder, MenuItemBuilder, SubmenuBuilder},
};

pub(super) fn install(app: &tauri::App) -> Result<()> {
    let show_item = MenuItemBuilder::with_id("show", "Show Workspace").build(app)?;
    let panic_stop_item = MenuItemBuilder::with_id("cua-panic-stop", "Stop Remote Control")
        .accelerator("CmdOrCtrl+Shift+.")
        .build(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", "Quit Ngertiin")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;
    let application = SubmenuBuilder::new(app, "Ngertiin")
        .about(Some(AboutMetadata {
            name: Some("Ngertiin".into()),
            version: Some(env!("CARGO_PKG_VERSION").into()),
            ..Default::default()
        }))
        .separator()
        .item(&show_item)
        .item(&panic_stop_item);
    #[cfg(target_os = "macos")]
    let application = application.hide().hide_others().show_all();
    #[cfg(not(target_os = "macos"))]
    let application = application.text("hide", "Hide Ngertiin");
    let application = application.separator().item(&quit_item).build()?;
    #[cfg(target_os = "linux")]
    let edit = linux_edit_menu(app)?;
    #[cfg(not(target_os = "linux"))]
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(
            &MenuItemBuilder::with_id("devtools", "Toggle Developer Tools")
                .accelerator("CmdOrCtrl+Alt+I")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("reload", "Reload")
                .accelerator("CmdOrCtrl+R")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("zoom-reset", "Actual Size")
                .accelerator("CmdOrCtrl+0")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("zoom-in", "Zoom In")
                .accelerator("CmdOrCtrl+=")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("zoom-out", "Zoom Out")
                .accelerator("CmdOrCtrl+-")
                .build(app)?,
        );
    #[cfg(target_os = "macos")]
    let view = view.fullscreen().build()?;
    #[cfg(not(target_os = "macos"))]
    let view = view
        .item(
            &MenuItemBuilder::with_id("fullscreen", "Toggle Full Screen")
                .accelerator("F11")
                .build(app)?,
        )
        .build()?;
    let development = SubmenuBuilder::new(app, "Development")
        .text("reconnect", "Reconnect Workspace")
        .text("logs", "Open Desktop Logs")
        .text("data", "Open Data Folder")
        .build()?;
    let menu = MenuBuilder::new(app)
        .items(&[&application, &edit, &view, &development])
        .build()?;
    #[cfg(target_os = "macos")]
    app.set_menu(menu)?;
    // The workspace owns the desktop menus. A separate stop indicator must
    // remain a single visible row even while the workspace is in the tray.
    #[cfg(not(target_os = "macos"))]
    app.get_webview_window("main")
        .context("No workspace window")?
        .set_menu(menu)?;
    app.on_menu_event(|app, event| match event.id().as_ref() {
        "show" => show(app),
        #[cfg(not(target_os = "macos"))]
        "hide" => hide(app),
        #[cfg(not(target_os = "macos"))]
        "fullscreen" => {
            if let Some(window) = app.get_webview_window("main")
                && let Ok(fullscreen) = window.is_fullscreen()
            {
                let _ = window.set_fullscreen(!fullscreen);
            }
        }
        #[cfg(target_os = "linux")]
        id if id.starts_with("edit-") => linux_edit(app, id),
        "cua-panic-stop" => crate::cua_guard::trigger_panic_stop(app),
        "quit" => quit(app),
        "reload" => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.reload();
            }
        }
        "devtools" => {
            if let Some(window) = app.get_webview_window("main") {
                if window.is_devtools_open() {
                    window.close_devtools();
                } else {
                    window.open_devtools();
                }
            }
        }
        id @ ("zoom-reset" | "zoom-in" | "zoom-out") => change_zoom(app, id),
        "reconnect" => {
            crate::tray_menu::refresh(app);
            let session = app.state::<Host>().session.clone();
            tauri::async_runtime::spawn(async move {
                let _ = session.remote.metadata().await;
            });
        }
        "logs" => {
            let _ = open::that_detached(app.state::<Host>().home.join("tauri.log"));
        }
        "data" => {
            let _ = open::that_detached(&app.state::<Host>().home);
        }
        _ => crate::tray_menu::action(app, event.id().as_ref()),
    });
    Ok(())
}

pub(crate) fn change_zoom(app: &tauri::AppHandle, action: &str) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let host = app.state::<Host>();
    let mut zoom = host.zoom.lock().unwrap_or_else(|e| e.into_inner());
    let next = match action {
        "zoom-reset" => 1.,
        "zoom-in" => (*zoom + 0.1).min(2.),
        "zoom-out" => (*zoom - 0.1).max(0.5),
        _ => return,
    };
    if window.set_zoom(next).is_ok() {
        *zoom = next;
        drop(zoom);
        let _ = window.eval(format!("window.__ngertiinDesktopZoom?.({next})"));
    }
}

// GTK's predefined edit items cannot undo or redo. The other items use
// X11 key injection, which also misses the focused editor on Wayland.
// WebKit acts on its own current selection and retains native shortcuts.
#[cfg(target_os = "linux")]
const EDIT_COMMANDS: [(&str, &str, &str); 6] = [
    ("edit-undo", "Undo", "Undo"),
    ("edit-redo", "Redo", "Redo"),
    ("edit-cut", "Cut", "Cut"),
    ("edit-copy", "Copy", "Copy"),
    ("edit-paste", "Paste", "Paste"),
    ("edit-select-all", "Select All", "SelectAll"),
];

#[cfg(target_os = "linux")]
fn linux_edit_menu(app: &tauri::App) -> Result<tauri::menu::Submenu<tauri::Wry>> {
    let mut builder = SubmenuBuilder::new(app, "Edit");
    for (id, name, _) in EDIT_COMMANDS {
        if id == "edit-cut" {
            builder = builder.separator();
        }
        builder = builder.text(id, name);
    }
    Ok(builder.build()?)
}

#[cfg(target_os = "linux")]
fn linux_edit(app: &tauri::AppHandle, id: &str) {
    use webkit2gtk::WebViewExt;
    if let Some((_, _, command)) = EDIT_COMMANDS.into_iter().find(|(key, _, _)| *key == id)
        && let Some(window) = app.get_webview_window("main")
    {
        let _ = window.with_webview(move |webview| {
            webview.inner().execute_editing_command(command);
        });
    }
}
