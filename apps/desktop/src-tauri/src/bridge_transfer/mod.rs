//! Device Bridge file access on Linux and Windows. The tunnel can request a
//! transfer but cannot grant access. A running desktop child is the only client.
mod target;
#[cfg(test)]
mod tests;

use crate::{local_runtime::CuaControl, owner_verification, power, tray_menu};
use anyhow::{Context, Result, ensure};
use axum::{
    Json,
    body::{Body, to_bytes},
    http::{HeaderValue, Method, Request, StatusCode},
    response::{IntoResponse, Response},
};
use futures_util::StreamExt;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Mutex, atomic::Ordering},
    time::{Duration, Instant},
};
use target::{Key, MAX_BYTES, Target};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogResult};
use tokio::{io::AsyncWriteExt, sync::watch};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

const LIFETIME: Duration = Duration::from_secs(90);

type Scope = watch::Receiver<Option<tray_menu::Scope>>;
#[derive(serde::Deserialize, PartialEq, Eq, Copy, Clone)]
enum Operation {
    Upload,
    Save,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    path: String,
    operation: Operation,
    overwrite: bool,
    size: Option<u64>,
}

struct Ticket {
    operation: Operation,
    target: Target,
    size: u64,
    created: Instant,
    epoch: u64,
    scope: Scope,
}
impl Ticket {
    fn current(&self, epoch: Option<u64>) -> bool {
        self.created.elapsed() < LIFETIME
            && Some(self.epoch) == epoch
            && !self.scope.has_changed().unwrap_or(true)
    }
}

#[derive(Default)]
struct Access {
    shared: HashMap<PathBuf, (Key, Scope)>,
    tickets: HashMap<Uuid, Ticket>,
}

impl Access {
    fn prompt(
        &mut self,
        target: &Target,
        operation: Operation,
        downloads: Option<&std::path::Path>,
    ) -> bool {
        if operation == Operation::Save {
            if target.size().is_some() {
                return true;
            }
            if downloads == Some(target.parent.as_path()) {
                return false;
            }
        }
        self.shared
            .retain(|_, (_, scope)| !scope.has_changed().unwrap_or(true));
        !self
            .shared
            .get(&target.parent)
            .is_some_and(|(key, _)| *key == target.key)
    }
    fn issue(&mut self, ticket: Ticket, folder: bool) -> Result<Uuid> {
        self.tickets.retain(|_, t| t.current(Some(ticket.epoch)));
        ensure!(self.tickets.len() < 32, "Too many pending transfers");
        if folder && !(ticket.operation == Operation::Save && ticket.target.size().is_some()) {
            ensure!(self.shared.len() < 128, "Too many shared folders");
            self.shared.insert(
                ticket.target.parent.clone(),
                (ticket.target.key, ticket.scope.clone()),
            );
        }
        let id = Uuid::new_v4();
        self.tickets.insert(id, ticket);
        Ok(id)
    }
}

pub(crate) struct Bridge {
    pub cookie: HeaderValue,
    pub user_id: String,
    stop: CancellationToken,
    active: Mutex<Access>,
    dialog: tokio::sync::Mutex<()>,
}

impl Bridge {
    pub fn new(cookie: HeaderValue, user_id: String, stop: CancellationToken) -> Self {
        Self {
            cookie,
            user_id,
            stop,
            active: Mutex::default(),
            dialog: tokio::sync::Mutex::new(()),
        }
    }

    fn access(&self) -> std::sync::MutexGuard<'_, Access> {
        self.active.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub async fn handle(
        &self,
        app: &AppHandle,
        cua: &CuaControl,
        request: Request<Body>,
    ) -> Response {
        if self.stop.is_cancelled() {
            return StatusCode::FORBIDDEN.into_response();
        }
        let result = tokio::select! {
            biased;
            _=self.stop.cancelled()=>return StatusCode::FORBIDDEN.into_response(),
            result=tokio::time::timeout(Duration::from_secs(180),self.dispatch(app,cua,request))=>result,
        };
        match result {
            Ok(Ok(answer)) => answer,
            _ => StatusCode::FORBIDDEN.into_response(),
        }
    }

    async fn dispatch(
        &self,
        app: &AppHandle,
        cua: &CuaControl,
        request: Request<Body>,
    ) -> Result<Response> {
        let (parts, body) = request.into_parts();
        if parts.method == Method::POST {
            let data = to_bytes(body, 32768).await?;
            let input: Input = serde_json::from_slice(&data)?;
            return self.authorize(app, cua, input).await;
        }
        let id = Uuid::parse_str(
            parts
                .headers
                .get("x-ngertiin-transfer")
                .context("Missing grant")?
                .to_str()?,
        )?;
        let ticket = self.access().tickets.remove(&id).context("Unknown grant")?;
        let live = || !self.stop.is_cancelled() && ticket.current(cua.input_epoch());
        ensure!(live(), "Stale grant");
        match (parts.method, ticket.operation) {
            (Method::GET, Operation::Upload) => {
                let bytes = ticket.target.read()?;
                ensure!(live(), "Stale grant");
                Ok(bytes.into_response())
            }
            (Method::PUT, Operation::Save) => {
                write(&ticket.target, ticket.size, body, live).await?;
                Ok(StatusCode::NO_CONTENT.into_response())
            }
            _ => Ok(StatusCode::METHOD_NOT_ALLOWED.into_response()),
        }
    }

    async fn authorize(&self, app: &AppHandle, cua: &CuaControl, input: Input) -> Result<Response> {
        let scope = tray_menu::observe_scope(app).context("No workspace")?;
        ensure!(
            scope
                .borrow()
                .as_ref()
                .is_some_and(|s| s.cookie == self.cookie),
            "Wrong account"
        );
        let epoch = cua.input_epoch().context("Computer Use is active")?;
        let downloads = (input.operation == Operation::Save)
            .then(|| dirs::home_dir().map(|p| p.join("Downloads").join("Ngertiin")))
            .flatten();
        let target = Target::inspect(std::path::Path::new(&input.path), downloads.as_deref())?;
        let size = match input.operation {
            Operation::Upload => target.size().context("Missing upload")?,
            Operation::Save => {
                if target.size().is_some() && !input.overwrite {
                    return Ok(StatusCode::CONFLICT.into_response());
                }
                input.size.context("Missing download size")?
            }
        };
        ensure!((1..=MAX_BYTES).contains(&size), "Invalid transfer size");
        let replace = input.operation == Operation::Save && target.size().is_some();
        let prompt = self
            .access()
            .prompt(&target, input.operation, downloads.as_deref());
        let folder = if prompt {
            let _guard = self.dialog.try_lock()?;
            let current = || {
                !self.stop.is_cancelled()
                    && !scope.has_changed().unwrap_or(true)
                    && cua.input_epoch() == Some(epoch)
                    && !power::inactive(app)
            };
            ensure!(
                owner_verification::available().await && current(),
                "Owner verification unavailable"
            );
            let id = cua.indonesian.load(Ordering::Acquire);
            let (folder, message) = tokio::time::timeout(
                LIFETIME,
                confirm(app, &target, input.operation, replace, id),
            )
            .await??;
            ensure!(current(), "Desktop changed");
            target.validate()?;
            ensure!(
                owner_verification::verify(app, &message).await && current(),
                "Verification cancelled"
            );
            folder
        } else {
            false
        };
        target.validate()?;
        let ticket = Ticket {
            operation: input.operation,
            target,
            size,
            created: Instant::now(),
            epoch,
            scope,
        };
        ensure!(
            ticket.current(cua.input_epoch()) && !self.stop.is_cancelled(),
            "Transfer cancelled"
        );
        let id = self.access().issue(ticket, folder)?;
        Ok(Json(serde_json::json!({"id":id,"size":size,"replace":replace})).into_response())
    }
}

async fn write(target: &Target, size: u64, body: Body, live: impl Fn() -> bool) -> Result<()> {
    ensure!(
        (1..=MAX_BYTES).contains(&size) && live(),
        "Invalid download"
    );
    let stage = target.stage()?;
    let mut output = tokio::fs::File::from_std(stage.writer()?);
    let mut bytes = body.into_data_stream();
    let mut left = size;
    while let Some(chunk) = bytes.next().await {
        let chunk = chunk?;
        left = left
            .checked_sub(chunk.len() as u64)
            .context("Download too long")?;
        ensure!(live(), "Download cancelled");
        output.write_all(&chunk).await?;
    }
    ensure!(left == 0, "Incomplete download");
    output.flush().await?;
    output.sync_all().await?;
    drop(output);
    stage.publish(target, size, live)
}

async fn confirm(
    app: &AppHandle,
    target: &Target,
    operation: Operation,
    replace: bool,
    id: bool,
) -> Result<(bool, String)> {
    use MessageDialogResult as Choice;
    let action = match (operation, replace, id) {
        (Operation::Upload, _, true) => "Unggah berkas ini ke ruang kerja?",
        (Operation::Upload, _, false) => "Upload this file to the workspace?",
        (_, true, true) => "Ganti berkas ini? Isi lama akan hilang.",
        (_, true, false) => "Replace this file? Its current contents will be lost.",
        (_, false, true) => "Simpan berkas ini dari ruang kerja?",
        (_, false, false) => "Save this file from the workspace?",
    };
    let (once, folder, deny, description) = if id {
        (
            "Izinkan sekali",
            "Bagikan folder",
            "Tolak",
            "Berbagi folder mengizinkan unggahan dan penyimpanan berkas baru di folder ini sampai Bridge berhenti. Mengganti berkas selalu perlu izin.",
        )
    } else {
        (
            "Allow once",
            "Share folder",
            "Deny",
            "Sharing the folder permits uploads and new saves in this folder until Bridge stops. Replacements always require approval.",
        )
    };
    let mut message = format!("{action}\n\n{}", target.path.display());
    let buttons = if replace {
        MessageDialogButtons::OkCancelCustom(once.into(), deny.into())
    } else {
        message.push_str(&format!("\n\n{description}"));
        MessageDialogButtons::YesNoCancelCustom(once.into(), folder.into(), deny.into())
    };
    let window = app
        .get_webview_window("main")
        .context("No workspace window")?;
    crate::host::show(app);
    let (send, receive) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(message)
        .title("Ngertiin · Device Bridge")
        .parent(&window)
        .buttons(buttons)
        .show_with_result(move |choice| {
            let _ = send.send(choice);
        });
    let shared = match receive.await? {
        Choice::Ok | Choice::Yes => false,
        Choice::Custom(value) if value == once => false,
        Choice::Custom(value) if !replace && value == folder => true,
        Choice::No if !replace => true,
        _ => anyhow::bail!("Transfer denied"),
    };
    let detail = if shared {
        format!("{folder} · {}", target.parent.display())
    } else {
        format!("{action} {}", target.path.display())
    };
    Ok((shared, detail))
}
