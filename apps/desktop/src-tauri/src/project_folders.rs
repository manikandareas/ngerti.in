use axum::http::StatusCode;
use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
use tokio::sync::{Mutex, OnceCell, oneshot};

#[derive(Default)]
pub(crate) struct ProjectFolders {
    last_directory: Mutex<Option<PathBuf>>,
    cli_device_id: OnceCell<Option<String>>,
}

impl ProjectFolders {
    pub(crate) async fn pick(&self, app: &tauri::AppHandle) -> Result<Vec<String>, StatusCode> {
        let mut last_directory = self
            .last_directory
            .try_lock()
            .map_err(|_| StatusCode::CONFLICT)?;
        let window = app
            .get_webview_window("main")
            .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
        let mut picker = app.dialog().file().set_parent(&window);
        if let Some(path) = last_directory.as_ref() {
            picker = picker.set_directory(path);
        }
        let (send, receive) = oneshot::channel();
        picker.pick_folders(move |folders| {
            let _ = send.send(folders);
        });
        let paths: Vec<PathBuf> = receive
            .await
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
            .unwrap_or_default()
            .into_iter()
            .filter_map(|folder| folder.into_path().ok())
            .filter(|path| path.is_absolute())
            .collect();
        if let Some(first) = paths.first() {
            *last_directory = Some(first.clone());
        }
        paths.into_iter().map(project_path).collect()
    }

    pub(crate) async fn cli_device_id(&self) -> Option<&str> {
        self.cli_device_id
            .get_or_init(read_cli_device_id)
            .await
            .as_deref()
    }
}

fn project_path(path: PathBuf) -> Result<String, StatusCode> {
    #[cfg(windows)]
    if !crate::windows_files::local_path(&path) {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let path = path
        .into_os_string()
        .into_string()
        .map_err(|_| StatusCode::UNPROCESSABLE_ENTITY)?;
    #[cfg(windows)]
    let path = path
        .strip_prefix(r"\\?\")
        .unwrap_or(&path)
        .replace('\\', "/");
    Ok(path)
}

#[cfg(target_os = "macos")]
async fn read_cli_device_id() -> Option<String> {
    use std::time::Duration;
    let mut command = tokio::process::Command::new("/usr/sbin/ioreg");
    command
        .args(["-rd1", "-c", "IOPlatformExpertDevice"])
        .kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(3), command.output())
        .await
        .ok()?
        .ok()?;
    output.status.success().then_some(())?;
    parse_cli_device_id(std::str::from_utf8(&output.stdout).ok()?)
}

#[cfg(target_os = "linux")]
async fn read_cli_device_id() -> Option<String> {
    for path in ["/etc/machine-id", "/var/lib/dbus/machine-id"] {
        if let Ok(key) = tokio::fs::read_to_string(path).await
            && !key.trim().is_empty()
        {
            return device_hash(key.trim());
        }
    }
    None
}

#[cfg(windows)]
async fn read_cli_device_id() -> Option<String> {
    let reg = PathBuf::from(std::env::var_os("SystemRoot")?).join("System32/reg.exe");
    let result = tokio::time::timeout(
        std::time::Duration::from_secs(3),
        tokio::process::Command::new(reg)
            .args([
                "query",
                r"HKLM\SOFTWARE\Microsoft\Cryptography",
                "/v",
                "MachineGuid",
                "/reg:64",
            ])
            .creation_flags(0x08000000)
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    result.status.success().then_some(())?;
    let output = String::from_utf8_lossy(&result.stdout);
    device_hash(output.split_once("REG_SZ")?.1.split_whitespace().next()?)
}

#[cfg(any(target_os = "macos", test))]
fn parse_cli_device_id(ioreg: &str) -> Option<String> {
    let (_, tail) = ioreg.split_once("\"IOPlatformUUID\" = \"")?;
    let (key, _) = tail.split_once('"')?;
    device_hash(key)
}

fn device_hash(key: &str) -> Option<String> {
    use sha2::{Digest, Sha256};
    if key.is_empty() {
        return None;
    }
    // Match the copied CLI host's stableDeviceId without returning the hardware UUID.
    let digest = format!(
        "{:x}",
        Sha256::digest(format!("ngertiin-device-v1\0cli\0{key}"))
    );
    Some(format!(
        "{}-{}-{}-{}-{}",
        &digest[..8],
        &digest[8..12],
        &digest[12..16],
        &digest[16..20],
        &digest[20..32]
    ))
}

#[cfg(test)]
mod tests {
    use super::parse_cli_device_id;

    #[test]
    fn matches_upstream_cli_device_identity() {
        assert_eq!(
            parse_cli_device_id(
                r#"  |   "IOPlatformUUID" = "7A745410-83D3-4B45-AD7F-0EC6D80DAD2B""#
            )
            .as_deref(),
            Some("e9cd9af2-5941-4dd2-56d8-fc56373cd66a"),
        );
        assert!(parse_cli_device_id("identifier unavailable").is_none());
    }
}
