use crate::{desktop_session::DesktopSession, profile};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(Serialize, Deserialize)]
struct Preference {
    icon: String,
}

static CHANGE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub fn valid(icon: &str) -> bool {
    icon == "A" || matches!(icon.as_bytes(), [b'B'..=b'F', b'1'..=b'3'])
}

pub fn read(home: &Path) -> String {
    profile::private_json::<Preference>(&home.join("app-icon.json"))
        .ok()
        .map(|preference| preference.icon)
        .filter(|icon| valid(icon))
        .unwrap_or_else(|| "A".into())
}

fn icon_path(app: &tauri::AppHandle, session: &DesktopSession, icon: &str) -> Result<PathBuf> {
    anyhow::ensure!(valid(icon), "Unknown application icon.");
    let resource = app.path().resource_dir()?;
    let path = if icon == "A" && cfg!(target_os = "macos") {
        let bundled = resource.join("app.icns");
        if bundled.is_file() {
            bundled
        } else {
            session
                .profile
                .project_root
                .join("apps/desktop/dist/app.icns")
        }
    } else if session.paths.packaged {
        session
            .paths
            .assets
            .join("app-icons")
            .join(format!("{icon}.png"))
    } else {
        session
            .profile
            .project_root
            .join("apps/web/public/app-icons")
            .join(format!("{icon}.png"))
    };
    anyhow::ensure!(path.is_file(), "The application icon is unavailable.");
    Ok(path)
}

#[cfg(target_os = "macos")]
fn apply(_app: &tauri::AppHandle, path: &Path) -> Result<()> {
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSString;

    let main =
        MainThreadMarker::new().context("Application icons must be set on the main thread.")?;
    let name = NSString::from_str(path.to_str().context("Invalid application icon path.")?);
    let image = NSImage::initWithContentsOfFile(NSImage::alloc(), &name)
        .context("The application icon could not be opened.")?;
    let application = NSApplication::sharedApplication(main);
    // A real, loaded NSImage is present. Passing nil is not required.
    unsafe { application.setApplicationIconImage(Some(&*image)) };
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn apply(app: &tauri::AppHandle, path: &Path) -> Result<()> {
    let window = app
        .get_webview_window("main")
        .context("The main window is unavailable.")?;
    window.set_icon(tauri::image::Image::from_path(path)?)?;
    Ok(())
}

pub fn restore(app: &tauri::AppHandle, session: &DesktopSession, home: &Path) -> Result<()> {
    let icon = read(home);
    if icon == "A" {
        return Ok(());
    }
    let result = icon_path(app, session, &icon).and_then(|path| apply(app, &path));
    if result.is_err() {
        let _ = profile::write_private(
            &home.join("app-icon.json"),
            &Preference { icon: "A".into() },
        );
    }
    result
}

pub async fn change(
    app: &tauri::AppHandle,
    session: &DesktopSession,
    home: &Path,
    icon: String,
) -> Result<String> {
    let _guard = CHANGE.lock().await;
    let path = icon_path(app, session, &icon)?;
    let previous = read(home);
    let preference = home.join("app-icon.json");
    profile::write_private(&preference, &Preference { icon: icon.clone() })?;
    let result = async {
        let (send, receive) = tokio::sync::oneshot::channel();
        let handle = app.clone();
        app.run_on_main_thread(move || {
            let _ = send.send(apply(&handle, &path));
        })?;
        receive.await??;
        Ok::<_, anyhow::Error>(())
    }
    .await;
    if let Err(error) = result {
        let _ = profile::write_private(&preference, &Preference { icon: previous });
        return Err(error);
    }
    Ok(icon)
}

#[cfg(test)]
mod tests {
    use super::valid;

    #[test]
    fn only_known_icon_choices_are_available() {
        assert!(valid("A"));
        assert!(valid("B2"));
        assert!(valid("F3"));
        assert!(!valid("A1"));
        assert!(!valid("F4"));
        assert!(!valid(""));
    }
}
