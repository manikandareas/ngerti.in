// The renderer can select a prepared export, never a URL or a local path.
use super::{GatewayState, proxy, workspace_session_cookie};
use crate::tray_menu;
use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode, header},
    response::{IntoResponse, Response},
};
use futures_util::StreamExt;
use serde::Deserialize;
use std::{io::SeekFrom, path::PathBuf, time::Duration};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
use tempfile::{NamedTempFile, TempPath};
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt, BufWriter},
    sync::{Mutex, oneshot},
};

#[cfg(test)]
#[path = "cloud_export_tests.rs"]
mod tests;

const LIMIT: u64 = 100 * 1024 * 1024;
const SAVE_FAILED: StatusCode = StatusCode::INSUFFICIENT_STORAGE;
static PICKER: Mutex<()> = Mutex::const_new(());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Export {
    team_id: String,
    export_id: uuid::Uuid,
}

impl Export {
    fn parse(body: &[u8]) -> Result<Self, StatusCode> {
        let input: Self = serde_json::from_slice(body).map_err(|_| StatusCode::BAD_REQUEST)?;
        if input.team_id.len() != 24 || !input.team_id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(StatusCode::BAD_REQUEST);
        }
        Ok(input)
    }
}

async fn destination(
    app: &tauri::AppHandle,
    indonesian: bool,
) -> Result<Option<PathBuf>, StatusCode> {
    let guard = PICKER.try_lock().map_err(|_| StatusCode::CONFLICT)?;
    let window = app
        .get_webview_window("main")
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    let (send, receive) = oneshot::channel();
    app.dialog()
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
    let Some(picked) = receive.await.map_err(|_| SAVE_FAILED)? else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|_| SAVE_FAILED)?;
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
    {
        return Err(SAVE_FAILED);
    }
    Ok(Some(path))
}

pub(super) async fn handle(
    state: &GatewayState,
    request: Request<Body>,
) -> Result<Response, StatusCode> {
    let cookie = workspace_session_cookie(request.headers()).ok_or(StatusCode::UNAUTHORIZED)?;
    let app = state.app.as_ref().ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    let body = to_bytes(request.into_body(), 512)
        .await
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    let input = Export::parse(&body)?;
    let session = state.workspace_streams.lock().await.clone();
    let mut team = tray_menu::observe_scope(app).ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    if !team
        .borrow()
        .as_ref()
        .is_some_and(|scope| scope.team_id == input.team_id && scope.cookie == cookie)
    {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let download = Request::get(format!(
        "/_workspace/teams/{}/cloud/exports/{}/download",
        input.team_id, input.export_id
    ))
    .header(header::COOKIE, cookie)
    .header("x-ngertiin-client", "workspace")
    .body(Body::empty())
    .map_err(|_| StatusCode::BAD_REQUEST)?;

    // Choosing a destination can outlive a workspace, a login or the export.
    // Start the authenticated GET only after the user confirms the dialog.
    let current_team = team.clone();
    let save = async {
        let indonesian = state
            .cua
            .indonesian
            .load(std::sync::atomic::Ordering::Acquire);
        let Some(path) = destination(app, indonesian).await? else {
            return Ok(StatusCode::NO_CONTENT.into_response());
        };
        let reply = proxy(state, download, &state.session.remote.origin, false).await;
        if reply.status().is_client_error() || reply.status().is_server_error() {
            return Ok(reply);
        }
        let pending = stage(reply, &path, LIMIT).await?;
        let active = session.clone();
        let shutdown = state.shutdown.clone();
        tokio::task::spawn_blocking(move || {
            if active.is_cancelled()
                || shutdown.is_cancelled()
                || current_team.has_changed().unwrap_or(true)
            {
                return Err(StatusCode::UNAUTHORIZED);
            }
            pending.persist(path).map_err(|_| SAVE_FAILED)
        })
        .await
        .map_err(|_| SAVE_FAILED)??;
        Ok(StatusCode::CREATED.into_response())
    };
    tokio::select! {
        biased;
        _ = state.shutdown.cancelled() => Err(StatusCode::SERVICE_UNAVAILABLE),
        _ = session.cancelled() => Err(StatusCode::UNAUTHORIZED),
        _ = team.changed() => Err(StatusCode::UNAUTHORIZED),
        result = tokio::time::timeout(Duration::from_secs(590), save) =>
            result.map_err(|_| StatusCode::GATEWAY_TIMEOUT)?,
    }
}

// Keep the unwritten destination intact on cancellation, expiry or a broken stream.
// TempPath removes the private partial file when the future is dropped.
async fn stage(
    reply: Response,
    path: &std::path::Path,
    limit: u64,
) -> Result<TempPath, StatusCode> {
    let mime = reply
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next());
    if reply.status() != StatusCode::OK || mime != Some("application/zip") {
        return Err(StatusCode::BAD_GATEWAY);
    }
    let length = reply
        .headers()
        .get(header::CONTENT_LENGTH)
        .map(|v| {
            v.to_str()
                .ok()
                .and_then(|n| n.parse::<u64>().ok())
                .ok_or(StatusCode::BAD_GATEWAY)
        })
        .transpose()?;
    if length.is_some_and(|n| n > limit) {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let parent = path.parent().ok_or(SAVE_FAILED)?.to_owned();
    let (file, pending) = tokio::task::spawn_blocking(move || NamedTempFile::new_in(parent))
        .await
        .map_err(|_| SAVE_FAILED)?
        .map_err(|_| SAVE_FAILED)?
        .into_parts();
    #[cfg(windows)]
    crate::windows_files::private(&pending, true).map_err(|_| SAVE_FAILED)?;
    let mut out = BufWriter::new(File::from_std(file));
    let mut total = 0_u64;
    let mut stream = reply.into_body().into_data_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| StatusCode::BAD_GATEWAY)?;
        total += chunk.len() as u64;
        if total > limit {
            return Err(StatusCode::PAYLOAD_TOO_LARGE);
        }
        out.write_all(&chunk).await.map_err(|_| SAVE_FAILED)?;
    }
    if total < 22 || length.is_some_and(|n| n != total) {
        return Err(StatusCode::BAD_GATEWAY);
    }
    out.flush().await.map_err(|_| SAVE_FAILED)?;
    let mut file = out.into_inner();
    // These server-generated ZIPs always have an uncommented end record.
    // A revoked stream may end without an HTTP content length.
    let mut end = [0; 22];
    file.seek(SeekFrom::End(-22))
        .await
        .map_err(|_| SAVE_FAILED)?;
    file.read_exact(&mut end).await.map_err(|_| SAVE_FAILED)?;
    let size = u32::from_le_bytes([end[12], end[13], end[14], end[15]]);
    let offset = u32::from_le_bytes([end[16], end[17], end[18], end[19]]);
    if !end.starts_with(b"PK\x05\x06")
        || !end.ends_with(&[0, 0])
        || u64::from(offset) + u64::from(size) != total - 22
    {
        return Err(StatusCode::BAD_GATEWAY);
    }
    file.sync_all().await.map_err(|_| SAVE_FAILED)?;
    Ok(pending)
}
