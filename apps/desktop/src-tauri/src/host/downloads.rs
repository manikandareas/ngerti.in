use super::Host;
use anyhow::{Context, Result};
use futures_util::StreamExt;
use serde_json::json;
use std::path::{Path, PathBuf};
use tauri::Manager;

pub(super) fn download_directory() -> Option<PathBuf> {
    let configured = dirs::download_dir();
    #[cfg(target_os = "linux")]
    {
        // Minimal profiles may lack an XDG user-dirs file. WebKit otherwise
        // cancels the download after the workspace has handed it off.
        let directory =
            configured.or_else(|| dirs::home_dir().map(|home| home.join("Downloads")))?;
        ensure_download_directory(&directory)?;
        Some(directory)
    }
    #[cfg(not(target_os = "linux"))]
    configured
}

#[cfg(target_os = "linux")]
fn ensure_download_directory(directory: &Path) -> Option<()> {
    use std::os::unix::fs::DirBuilderExt;
    if !directory.is_absolute() {
        return None;
    }
    if !directory.is_dir() {
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(directory)
            .ok()?;
    }
    Some(())
}

pub(super) fn unique_destination(directory: &Path, suggested: &str) -> PathBuf {
    let name = Path::new(suggested)
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty() && *s != "." && *s != "..")
        .unwrap_or("download");
    let name: String = name
        .chars()
        .filter(|c| !c.is_control() && !['/', '\\', ':'].contains(c))
        .collect();
    let name = name.trim_end_matches(['.', ' ']);
    let name = if name.is_empty() { "download" } else { name };
    #[cfg(windows)]
    let name = if crate::windows_files::component(name) {
        name
    } else {
        "download"
    };
    let file = Path::new(name);
    let stem = file
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("download");
    let extension = file
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| format!(".{s}"))
        .unwrap_or_default();
    // Leave room for a collision suffix on file systems with a 255-byte
    // component limit, without splitting a UTF-8 sequence or losing .txt.
    let (stem, extension) = if extension.len() <= 40 {
        (stem, extension.as_str())
    } else {
        (name, "")
    };
    let mut end = stem.len().min(200 - extension.len());
    while !stem.is_char_boundary(end) {
        end -= 1;
    }
    let stem = &stem[..end];
    for index in 0..1000 {
        let path = directory.join(if index == 0 {
            format!("{stem}{extension}")
        } else {
            format!("{stem} ({index}){extension}")
        });
        if path
            .symlink_metadata()
            .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
        {
            return path;
        }
    }
    directory.join(format!("{stem}-{}{extension}", uuid::Uuid::new_v4()))
}

pub(super) async fn download(app: &tauri::AppHandle, url: &url::Url) -> Result<()> {
    use tokio::io::AsyncWriteExt;
    let host = app.state::<Host>();
    let response = host
        .gateway
        .downloads
        .get(url.clone())
        .send()
        .await?
        .error_for_status()?;
    let disposition = response
        .headers()
        .get("content-disposition")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let name = disposition
        .split(';')
        .find_map(|part| part.trim().strip_prefix("filename="))
        .map(|s| s.trim_matches('"'))
        .unwrap_or("download");
    let directory = download_directory().context("The Downloads folder is unavailable.")?;
    let path = unique_destination(&directory, name);
    let mut file = tokio::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&path)
        .await?;
    let mut stream = response.bytes_stream();
    let result = async {
        while let Some(bytes) = stream.next().await {
            file.write_all(&bytes?).await?;
        }
        file.flush().await?;
        Ok::<_, anyhow::Error>(())
    }
    .await;
    if result.is_err() {
        drop(file);
        let _ = tokio::fs::remove_file(&path).await;
    }
    result?;
    host.session
        .log
        .event("desktop.download.finished", json!({"success": true}));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_stay_in_downloads_and_collisions_keep_the_previous_file() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let original = unique_destination(dir, "../Read me 雪.txt");
        assert_eq!(original, dir.join("Read me 雪.txt"));
        std::fs::write(&original, b"keep").unwrap();
        assert_eq!(
            unique_destination(dir, "Read me 雪.txt"),
            dir.join("Read me 雪 (1).txt")
        );
        assert_eq!(std::fs::read(original).unwrap(), b"keep");
        assert_eq!(unique_destination(dir, "... "), dir.join("download"));
        let long = unique_destination(dir, &format!("{}.txt", "界".repeat(120)));
        assert_eq!(long.extension().unwrap(), "txt");
        assert!(long.file_name().unwrap().to_str().unwrap().len() <= 200);
        #[cfg(windows)]
        assert_eq!(unique_destination(dir, "NUL.txt"), dir.join("download"));
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn new_download_directory_is_private_and_existing_paths_are_preserved() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("Downloads");
        ensure_download_directory(&path).unwrap();
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o700);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o750)).unwrap();
        ensure_download_directory(&path).unwrap();
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o750);
        let collision = path.join("missing.txt");
        symlink(path.join("nonexistent"), &collision).unwrap();
        assert_eq!(
            unique_destination(&path, "missing.txt"),
            path.join("missing (1).txt")
        );
        assert!(ensure_download_directory(&collision).is_none());
    }
}
