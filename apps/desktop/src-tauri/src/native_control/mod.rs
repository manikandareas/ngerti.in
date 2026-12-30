//! The desktop runtime can request a single bounded OS operation or relay
//! a viewer. Only Tauri can open a consent dialog or grant physical input.
mod application;
pub(crate) mod prompt;
use prompt::consent;
pub(crate) mod screen;
#[cfg(windows)]
mod windows_session;
pub(crate) mod worker;

use crate::{
    cua_guard,
    host::Host,
    local_runtime::{self, ChildChannel, CuaControl, DesktopMode, Session},
    power, tray_menu,
};
use anyhow::{Context, Result, ensure};
use axum::extract::ws::{Message, WebSocket};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    path::PathBuf,
    sync::{Arc, Mutex, atomic::Ordering},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub struct Owner {
    pub session: Session,
    home: PathBuf,
    pub mode: DesktopMode,
    probe: tokio::sync::Mutex<Option<(Instant, worker::Availability)>>,
}

impl Owner {
    pub fn new(session: Session, home: PathBuf, mode: DesktopMode) -> Self {
        Self {
            session,
            home,
            mode,
            probe: Default::default(),
        }
    }
    fn device(&self) -> Option<String> {
        local_runtime::device_id(&self.home, &self.session)
    }
    fn scope(&self, app: &AppHandle) -> Option<tray_menu::Scope> {
        tray_menu::observe_scope(app)?
            .borrow()
            .clone()
            .filter(|s| s.cookie == self.session.cookie && !power::inactive(app))
    }
    async fn availability(&self, app: &AppHandle) -> Option<worker::Availability> {
        if self.mode == DesktopMode::ClientOnly {
            return None;
        }
        let mut cache = self.probe.lock().await;
        let scope = self.scope(app)?;
        let device = self.device()?;
        if let Some((at, ready)) = *cache
            && at.elapsed() < Duration::from_secs(30)
        {
            return Some(ready);
        }

        // Only cache a completed probe. On timeout withdraw capabilities and
        // let the next heartbeat retry, even after a previous success.
        *cache = None;
        let ready = worker::available(self.mode == DesktopMode::FullLocalRuntime)
            .await
            .ok()?;
        if self.scope(app)? != scope || self.device()? != device {
            return None;
        }
        *cache = Some((Instant::now(), ready));
        Some(ready)
    }
    pub async fn status(&self, app: &AppHandle, cua: &CuaControl) -> serde_json::Value {
        let ready = self.availability(app).await.unwrap_or_default();
        serde_json::json!({"native":ready.native && cua.shortcut().is_some(),"screen":ready.screen})
    }
}

#[derive(Default)]
pub struct Interlock(Mutex<Holders>);
#[derive(Default)]
struct Holders {
    viewers: HashSet<Uuid>,
    session: Option<String>,
    authorizing: Option<Uuid>,
    claiming: Option<Uuid>,
    bot: Option<(String, CancellationToken)>,
    human: Option<Uuid>,
    stopped: HashSet<String>,
    stop: CancellationToken,
}
impl Holders {
    fn active(&self) -> bool {
        self.bot.is_some() || !self.viewers.is_empty()
    }
    fn cancel(&mut self) {
        if let Some((run, _)) = &self.bot {
            self.stopped.insert(run.clone());
        }
        self.stop.cancel();
        self.stop = CancellationToken::new();
    }
}
impl Interlock {
    fn lock(&self) -> std::sync::MutexGuard<'_, Holders> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn cancel(&self) {
        self.lock().cancel();
    }
}

struct Guard {
    app: AppHandle,
    cua: Arc<CuaControl>,
    binding: Arc<ChildChannel>,
    scope: tray_menu::Scope,
    stop: CancellationToken,
    run: Option<String>,
    viewer: Option<Uuid>,
    holding: bool,
}
impl Guard {
    fn new(app: AppHandle, binding: Arc<ChildChannel>) -> Result<Self> {
        let cua = app.state::<Host>().gateway.cua.clone();
        let stop = cua.leases.lock().stop.child_token();
        let scope = binding.owner.scope(&app).context("Inactive desktop")?;
        Ok(Self {
            app,
            cua,
            binding,
            scope,
            stop,
            run: None,
            viewer: None,
            holding: false,
        })
    }
    fn current(&self) -> bool {
        !self.stop.is_cancelled()
            && !self.binding.stop.is_cancelled()
            && self.binding.owner.scope(&self.app).as_ref() == Some(&self.scope)
    }
    fn indonesian(&self) -> bool {
        self.cua.indonesian.load(Ordering::Acquire)
    }
    fn bot(&mut self, run: &str, label: &str) -> Result<()> {
        {
            let mut locks = self.cua.leases.lock();
            ensure!(self.current() && self.cua.shortcut().is_some() && !self.cua.pending());
            ensure!(
                locks.bot.is_none()
                    && locks.human.is_none()
                    && locks.claiming.is_none()
                    && locks.authorizing.is_none()
                    && !locks.stopped.contains(run)
            );
            locks.bot = Some((run.to_owned(), self.stop.clone()));
            self.holding = true;
            self.cua.set_active(true);
        }
        cua_guard::set_lease(&self.app, true, None, Some(label.to_owned()));
        Ok(())
    }
}
impl Drop for Guard {
    fn drop(&mut self) {
        let mut locks = self.cua.leases.lock();
        if let Some(id) = self.viewer {
            locks.viewers.remove(&id);
            if locks.authorizing == Some(id) {
                locks.authorizing = None;
            }
            if locks.claiming == Some(id) {
                locks.claiming = None;
            }
            if locks.human == Some(id) {
                locks.human = None;
            }
            if locks.viewers.is_empty() {
                locks.session = None;
            }
        } else if let Some(run) = self.run.take() {
            if self.stop.is_cancelled() {
                locks.stopped.insert(run);
            }
            if !self.holding {
                return;
            }
            locks.bot = None;
        } else {
            return;
        }
        let active = locks.active();
        let sharing_only = active && locks.bot.is_none();
        if !active {
            self.cua.set_active(false);
        }
        drop(locks);
        cua_guard::set_lease(
            &self.app,
            active,
            None,
            sharing_only.then(|| "Screen sharing".to_owned()),
        );
    }
}

async fn receive<T: for<'a> Deserialize<'a>>(ws: &mut WebSocket) -> Result<T> {
    let Some(Ok(Message::Text(body))) = ws.recv().await else {
        anyhow::bail!("Disconnected")
    };
    ensure!(body.len() <= 32 * 1024);
    Ok(serde_json::from_str(body.as_str())?)
}
async fn send(ws: &mut WebSocket, body: impl Serialize) -> Result<()> {
    ws.send(Message::Text(serde_json::to_string(&body)?.into()))
        .await?;
    Ok(())
}

pub async fn serve<F: Future<Output = bool>>(
    app: AppHandle,
    binding: Arc<ChildChannel>,
    mut ws: WebSocket,
    owner_valid: impl Fn() -> F,
) {
    let Ok(mut guard) = Guard::new(app, binding) else {
        return;
    };
    let stop = guard.stop.clone();
    let channel = guard.binding.stop.clone();
    let mut driver = None;
    let completed = tokio::select! {
        biased;
        _=stop.cancelled()=>None,
        _=channel.cancelled()=>None,
        reply=tokio::time::timeout(Duration::from_secs(220),application::execute(&mut guard,&mut ws,&mut driver,owner_valid))=>reply.ok(),
    };
    // Keep the HUD and input reservation until wait confirms native exit.
    if let Some(driver) = driver
        && driver.finish().await.is_err()
    {
        return;
    }
    if !guard.current() {
        let _ = ws
            .send(Message::Close(Some(axum::extract::ws::CloseFrame {
                code: 4499,
                reason: "user_local_stop".into(),
            })))
            .await;
        return;
    }
    let result = match completed {
        Some(Ok(value)) => serde_json::json!({"content":[{"type":"text","text":value}]}),
        _ => {
            serde_json::json!({"isError":true,"content":[{"type":"text","text":"The operation was declined or the approved control was unavailable. Check the result with the owner before any further action."}]})
        }
    };
    let _ = send(&mut ws, serde_json::json!({"t":"result","result":result})).await;
}
