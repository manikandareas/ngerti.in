//! The desktop runtime can request a single bounded OS operation or relay
//! a viewer. Only the desktop shell can open a consent dialog.
mod application;
pub(crate) mod screen;
#[cfg(windows)]
mod windows_session;
pub mod worker;

use crate::{
    host::{Host, Scope},
    local_runtime::{self, ChildChannel, CuaControl, DesktopMode, Session},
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
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub struct Owner {
    pub session: Session,
    home: PathBuf,
    pub mode: DesktopMode,
    probe: tokio::sync::Mutex<Option<Probe>>,
}

struct Probe {
    team: String,
    device: String,
    stop: CancellationToken,
    at: Instant,
    ready: worker::Availability,
}

impl Probe {
    fn fresh(&self, team: &str, device: &str) -> bool {
        self.team == team
            && self.device == device
            && !self.stop.is_cancelled()
            && self.at.elapsed() < Duration::from_secs(30)
    }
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
    fn scope(&self, app: &Host) -> Option<Scope> {
        app.observe_scope()?
            .borrow()
            .clone()
            .filter(|s| s.cookie == self.session.cookie && !app.inactive())
    }
    async fn availability(&self, app: &Host, cua: &CuaControl) -> Option<worker::Availability> {
        if self.mode == DesktopMode::ClientOnly {
            return None;
        }
        let mut cache = self.probe.lock().await;
        // A lock or a switch away and back can leave the same identifiers
        // visible after the worker returns. Invalidate that entire probe.
        let stop = cua.leases.lock().stop.clone();
        let scope = self.scope(app)?;
        let device = self.device()?;
        if let Some(probe) = cache.as_ref()
            && probe.fresh(&scope.team_id, &device)
        {
            return Some(probe.ready);
        }

        // Only cache a completed probe. On timeout withdraw capabilities and
        // let the next heartbeat retry, even after a previous success.
        *cache = None;
        let ready = worker::available(self.mode == DesktopMode::FullLocalRuntime)
            .await
            .ok()?;
        if self.scope(app)? != scope || self.device()? != device || stop.is_cancelled() {
            return None;
        }
        *cache = Some(Probe {
            team: scope.team_id,
            device,
            stop,
            at: Instant::now(),
            ready,
        });
        Some(ready)
    }
    pub async fn status(&self, app: &Host, cua: &CuaControl) -> serde_json::Value {
        let ready = self.availability(app, cua).await.unwrap_or_default();
        serde_json::json!({"native":ready.native && cua.shortcut().is_some(),"screen":ready.screen})
    }
}

#[test]
fn capability_probe_expires_with_the_team_device_or_input_lease() {
    let leases = Interlock::default();
    let mut probe = Probe {
        team: "first".into(),
        device: "desktop".into(),
        stop: leases.lock().stop.clone(),
        at: Instant::now(),
        ready: worker::Availability::default(),
    };
    assert!(probe.fresh("first", "desktop"));
    assert!(!probe.fresh("second", "desktop"));
    assert!(!probe.fresh("first", "other"));
    leases.cancel();
    assert!(!probe.fresh("first", "desktop"));
    probe.stop = leases.lock().stop.clone();
    assert!(probe.fresh("first", "desktop"));
    probe.at -= Duration::from_secs(30);
    assert!(!probe.fresh("first", "desktop"));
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
    app: Host,
    cua: Arc<CuaControl>,
    binding: Arc<ChildChannel>,
    scope: Scope,
    stop: CancellationToken,
    run: Option<String>,
    viewer: Option<Uuid>,
    holding: bool,
}
impl Guard {
    fn new(app: Host, cua: Arc<CuaControl>, binding: Arc<ChildChannel>) -> Result<Self> {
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
        self.app.set_lease(true, None, Some(label.to_owned()));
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
        self.app.set_lease(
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

pub(crate) async fn serve<F: Future<Output = bool>>(
    app: Host,
    cua: Arc<CuaControl>,
    binding: Arc<ChildChannel>,
    mut ws: WebSocket,
    owner_valid: impl Fn() -> F,
) {
    let Ok(mut guard) = Guard::new(app, cua, binding) else {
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
