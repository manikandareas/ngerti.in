//! Personal displays are Full Local only. Each authenticated viewer gets a
//! single disposable capture process and an independent RFB state machine.
mod driver;
mod encode;
mod rfb;
#[cfg(test)]
pub(super) use driver::test_disposable_screen;
pub(super) use driver::{probe, run};

use super::{ChildChannel, DesktopMode, Guard, consent, cua_guard, receive, send, worker::Worker};
use anyhow::{Result, bail, ensure};
use axum::extract::ws::{CloseFrame, Message, WebSocket};
use base64::{Engine, engine::general_purpose::STANDARD};
use driver::Held;
use serde::{Deserialize, Serialize};
use std::{sync::Arc, time::Duration};
use tauri::AppHandle;
use tokio::time::{Instant, sleep, sleep_until, timeout};
use uuid::Uuid;

pub(super) const MAX_FRAME: usize = 6 * 1024 * 1024;
const CHUNK: usize = 48 * 1024;
const CONTROL_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
struct Size {
    width: u16,
    height: u16,
}
impl Size {
    fn new(width: u16, height: u16) -> Result<Self> {
        ensure!(
            width > 0
                && height > 0
                && width <= 16384
                && height <= 16384
                && u32::from(width) * u32::from(height) <= 40_000_000
        );
        Ok(Self { width, height })
    }
    fn bytes(self) -> usize {
        usize::from(self.width) * usize::from(self.height) * 4
    }
}
#[derive(Clone, Copy, Deserialize, Serialize)]
enum Input {
    Key { key: u32, down: bool },
    Pointer { x: u16, y: u16, mask: u8 },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Open {
    t: String,
    display: u8,
    viewer: String,
    device_id: String,
    team_id: String,
    session_id: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Control {
    t: String,
    owner: String,
    confirm: bool,
}

impl Guard {
    fn display_event(&self, name: &'static str) {
        use tauri::Manager;

        if let Some(host) = self.app.try_state::<crate::host::Host>() {
            host.session.log.event(name, serde_json::json!({}));
        }
    }
    fn reserve(&mut self, open: Open) -> Result<Uuid> {
        let owner = &self.binding.owner;
        ensure!(
            owner.mode == DesktopMode::FullLocalRuntime
                && open.t == "open"
                && open.display == 0
                && open.viewer == owner.session.user_id
                && owner.device().as_ref() == Some(&open.device_id)
                && open.team_id == self.scope.team_id
                && !open.session_id.is_empty()
                && open.session_id.len() <= 256
                && !open.session_id.chars().any(char::is_control)
        );
        let id = Uuid::new_v4();
        {
            let mut leases = self.cua.leases.lock();
            // A controller cannot click another viewer's consent prompt.
            ensure!(
                self.current()
                    && !self.cua.pending()
                    && leases.viewers.len() < 4
                    && leases.human.is_none()
                    && leases.claiming.is_none()
                    && leases.authorizing.is_none()
                    && leases
                        .session
                        .as_ref()
                        .is_none_or(|s| s == &open.session_id)
            );
            leases.session = Some(open.session_id);
            leases.authorizing = Some(id);
            leases.viewers.insert(id);
            self.viewer = Some(id);
            self.cua.set_active(true);
        }
        cua_guard::set_lease(&self.app, true, None, Some("Screen sharing".into()));
        Ok(id)
    }
    fn holds(&self, id: Uuid) -> bool {
        self.cua.leases.lock().human == Some(id) && self.current() && self.cua.shortcut().is_some()
    }
    // Reserve before interrupting a Bot so a later call cannot slip in while
    // the driver's process is terminating. Never grant on a stop request alone.
    async fn claim(&self, id: Uuid) -> bool {
        {
            let mut leases = self.cua.leases.lock();
            if !self.current()
                || self.cua.pending()
                || self.cua.shortcut().is_none()
                || leases.authorizing.is_some()
                || leases.claiming.is_some()
                || leases.human.is_some_and(|v| v != id)
                || !leases.viewers.contains(&id)
            {
                return false;
            }
            leases.claiming = Some(id);
            if let Some((_, stop)) = &leases.bot {
                stop.cancel();
            }
        }
        let end = Instant::now() + Duration::from_millis(1200);
        loop {
            {
                let mut leases = self.cua.leases.lock();
                if !self.current()
                    || self.cua.pending()
                    || self.cua.shortcut().is_none()
                    || Instant::now() >= end
                {
                    leases.claiming = None;
                    return false;
                }
                if leases.bot.is_none() {
                    leases.claiming = None;
                    leases.human = Some(id);
                    return true;
                }
            }
            sleep(Duration::from_millis(8)).await;
        }
    }
}

struct Viewer {
    worker: Worker,
    held: Held,
    authorized: bool,
}

impl Viewer {
    async fn open(&mut self, guard: &Guard) -> Result<(Size, bool)> {
        let label = timeout(
            super::worker::DISCOVERY_TIMEOUT,
            self.worker.exchange(b"screen".to_vec()),
        )
        .await??;
        ensure!(label.len() <= 512 && !label.chars().any(char::is_control));
        let interactive = guard.cua.shortcut().is_some();
        let prompt = match (guard.indonesian(), interactive) {
            (false, true) => {
                "Share this entire display with your signed-in account? Notifications will be visible. The viewer starts read-only and can take control of your keyboard and pointer. Use Stop to end sharing."
            }
            (false, false) => {
                "Allow your signed-in account to see this entire display, including notifications? View only. Use Stop to end sharing."
            }
            (true, true) => {
                "Bagikan seluruh layar ini dengan akunmu? Notifikasi juga terlihat. Penonton hanya bisa melihat pada awalnya, lalu dapat mengambil alih papan ketik dan penunjuk. Tekan Stop untuk mengakhiri."
            }
            (true, false) => {
                "Izinkan akunmu melihat seluruh layar ini beserta notifikasi? Hanya lihat. Tekan Stop untuk mengakhiri."
            }
        };
        ensure!(guard.current());
        guard.display_event("desktop.screen.consent");
        consent(
            &guard.app,
            format!("{prompt}\n\n{label}"),
            guard.indonesian(),
        )
        .await?;
        ensure!(guard.current());
        guard.display_event("desktop.screen.granted");
        let grant = if interactive && guard.cua.shortcut().is_some() {
            "interactive"
        } else {
            "view"
        };
        let response = self.worker.exchange(grant.as_bytes().to_vec()).await?;
        let (size, available): (Size, bool) = serde_json::from_str(&response)?;
        ensure!(size.width > 0 && size.height > 0 && size.width <= 1920 && size.height <= 1200);
        Ok((size, available && interactive))
    }
    async fn reset(&mut self) -> Result<()> {
        ensure!(
            timeout(CONTROL_TIMEOUT, self.worker.exchange(b"reset".to_vec())).await?? == "ready"
        );
        self.held = Held::default();
        Ok(())
    }
    async fn input(&mut self, events: &[Input]) -> Result<()> {
        let next = self.held.prepare(events)?;
        ensure!(
            timeout(
                CONTROL_TIMEOUT,
                self.worker.exchange(serde_json::to_vec(events)?)
            )
            .await??
                == "ready"
        );
        self.held = next;
        Ok(())
    }
    async fn stop(mut self) {
        // Graceful release is bounded even if the compositor stops responding.
        // An independent cleanup path releases uncertain X11/Windows presses.
        let released = self.held.empty()
            || matches!(timeout(Duration::from_millis(45),self.worker.exchange(b"end".to_vec())).await,Ok(Ok(s)) if s=="closed");
        let _ = self.worker.finish().await;
        if !released {
            let held = self.held;
            let _ = tokio::task::spawn_blocking(move || driver::cleanup(held)).await;
        }
    }
}

async fn bytes(ws: &mut WebSocket, data: &[u8]) -> Result<()> {
    for block in data.chunks(CHUNK) {
        timeout(
            CONTROL_TIMEOUT,
            ws.send(Message::Text(STANDARD.encode(block).into())),
        )
        .await??;
    }
    Ok(())
}

pub(crate) async fn serve<F: Future<Output = bool>>(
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
    let mut viewer = None;
    let cancelled = tokio::select! {
        biased;
        _=stop.cancelled()=>true,
        _=channel.cancelled()=>true,
        _=session(&mut guard,&mut ws,&mut viewer,owner_valid)=>false,
    };
    let mut authorized = false;
    if let Some(viewer) = viewer {
        authorized = viewer.authorized;
        viewer.stop().await;
    }
    let code = if cancelled || !guard.current() {
        4499
    } else if !authorized {
        4498
    } else {
        1000
    };
    drop(guard);
    let _ = timeout(
        Duration::from_millis(300),
        ws.send(Message::Close(Some(CloseFrame {
            code,
            reason: "Display closed".into(),
        }))),
    )
    .await;
}

async fn session<F: Future<Output = bool>>(
    guard: &mut Guard,
    ws: &mut WebSocket,
    state: &mut Option<Viewer>,
    owner_valid: impl Fn() -> F,
) -> Result<()> {
    let open: Open = timeout(Duration::from_secs(7), receive(ws)).await??;
    ensure!(owner_valid().await);
    guard.display_event("desktop.screen.request");
    let id = guard.reserve(open)?;
    let viewer = state.insert(Viewer {
        worker: Worker::launch()?,
        held: Held::default(),
        authorized: false,
    });
    let (size, interactive) = tokio::select! {
        biased;
        _=ws.recv()=>bail!("Viewer disconnected"),
        reply=timeout(Duration::from_secs(100),viewer.open(guard))=>reply??,
    };
    ensure!(guard.current() && owner_valid().await);
    guard.cua.leases.lock().authorizing = None;
    viewer.authorized = true;
    guard.display_event("desktop.screen.connected");
    bytes(ws, rfb::VERSION).await?;
    let mut client = rfb::Client::default();
    let mut pending = None;
    let mut presented = false;
    let mut due = Instant::now();
    let mut seen = due;
    let mut last = due;
    let mut check = due;
    loop {
        ensure!(guard.current() && seen.elapsed() < Duration::from_secs(35));
        if check.elapsed() >= Duration::from_secs(15) {
            ensure!(timeout(Duration::from_secs(5), owner_valid()).await? && guard.current());
            check = Instant::now();
        }
        tokio::select! {
            _=sleep_until(due),if pending.is_some()=>{
                let all=pending==Some(true)||!presented||last.elapsed()>=Duration::from_secs(5);
                let requested=Instant::now();
                let frame=timeout(Duration::from_secs(5),viewer.worker.frame(all)).await??;
                ensure!(guard.current());
                if !frame.is_empty(){
                    bytes(ws,&frame).await?;
                    pending=None;
                    presented=true;
                    last=Instant::now();
                }
                let interval=if last.elapsed()>Duration::from_secs(2){250}else{67};
                due=requested+Duration::from_millis(interval);
            }
            event=timeout(Duration::from_secs(25),ws.recv())=>{
                let Some(Ok(Message::Text(payload)))=event? else{break};
                seen=Instant::now();
                if payload.starts_with('{'){
                    let control:Control=serde_json::from_str(payload.as_str())?;
                    ensure!(presented&&control.t=="control"&&control.confirm);
                    let owner=match control.owner.as_str(){
                        "human" if !interactive=>"unsupported",
                        "human"=>{
                            ensure!(timeout(CONTROL_TIMEOUT,owner_valid()).await?&&guard.current());
                            if guard.claim(id).await{
                                viewer.reset().await?;
                                ensure!(guard.holds(id));
                                "human"
                            }else{"busy"}
                        }
                        "agent"=>{
                            if guard.cua.leases.lock().human==Some(id){
                                viewer.reset().await?;
                                guard.cua.leases.lock().human=None;
                            }
                            "agent"
                        }
                        _=>bail!("Invalid input holder")
                    };
                    send(ws,serde_json::json!({"t":"control","owner":owner})).await?;
                }else{
                    let request=client.parse(&STANDARD.decode(payload.as_bytes())?,size,interactive&&guard.holds(id))?;
                    bytes(ws,&request.reply).await?;
                    if let Some(all)=request.refresh{pending=Some(all||pending==Some(true));}
                    if !request.input.is_empty(){
                        ensure!(guard.holds(id));
                        viewer.input(&request.input).await?;
                        due=Instant::now();
                    }
                }
            }
        }
    }
    Ok(())
}
