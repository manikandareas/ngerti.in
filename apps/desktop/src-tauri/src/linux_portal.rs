//! The native DEB is a host app. Bind our own desktop ID to the ashpd
//! connection before its first request, including in the separate screen worker.
use tokio::sync::OnceCell;

const ID: &str = "in.ngertiin.desktop.tauri";

pub(crate) fn wayland() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some()
        || std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland")
}

pub(crate) async fn register() {
    static REGISTERED: OnceCell<()> = OnceCell::const_new();
    REGISTERED
        .get_or_init(|| async {
            // Registry is optional on older desktops. Those portals still
            // perform their own authorization for each operation.
            if let Ok(app) = ashpd::AppID::try_from(ID) {
                let _ = ashpd::register_host_app(app).await;
            }
        })
        .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portal_id_describes_the_installed_app() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], ID);
        assert!(ashpd::AppID::try_from(ID).is_ok());
        let entry = format!("{ID}.desktop");
        let path = format!("/usr/share/applications/{entry}");
        assert_eq!(
            config["bundle"]["linux"]["deb"]["files"][path],
            format!("assets/{entry}")
        );
        let metadata = include_str!("../assets/in.ngertiin.desktop.tauri.desktop");
        assert!(metadata.lines().any(|s| s == "Exec=ngertiin-desktop"));
        assert!(metadata.lines().any(|s| s == "NoDisplay=true"));
    }
}
