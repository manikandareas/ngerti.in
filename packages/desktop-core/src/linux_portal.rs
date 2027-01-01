//! The native DEB is a host app. Bind our own desktop ID to the ashpd
//! connection before its first request, including in the separate screen worker.
use tokio::sync::OnceCell;

pub const ID: &str = "in.ngertiin.desktop.tauri";

pub fn wayland() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some()
        || std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland")
}

pub async fn register() {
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
