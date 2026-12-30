use crate::{
    log::Log,
    profile::{prepare_home, private_json, write_private},
};
use anyhow::{Context, Result, ensure};
use reqwest::header::HeaderValue;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        Arc,
        atomic::{AtomicU8, AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::AsyncWriteExt,
    process::{Child, Command},
    task::JoinHandle,
};
use tokio_util::sync::CancellationToken;

#[cfg(test)]
mod bridge_probe;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(windows)]
pub(crate) mod windows;

const RESUME_PREFERENCE: &str = "resume-on-open.json";
const MODE_PREFERENCE: &str = "desktop-mode.json";

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DesktopMode {
    #[default]
    ClientOnly,
    DeviceBridge,
    FullLocalRuntime,
}

impl ModePreference {
    fn files_enabled(&self) -> bool {
        self.mode == DesktopMode::DeviceBridge && self.bridge_local_files.unwrap_or(true)
    }
}

impl DesktopMode {
    pub fn host_mode(self) -> Option<&'static str> {
        match self {
            Self::ClientOnly => None,
            Self::DeviceBridge => Some("bridge"),
            Self::FullLocalRuntime => Some("full_runtime"),
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "client_only" => Some(Self::ClientOnly),
            "device_bridge" => Some(Self::DeviceBridge),
            "full_local_runtime" => Some(Self::FullLocalRuntime),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModePreference {
    pub mode: DesktopMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bridge_local_files: Option<bool>,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CliConflict {
    pub detected: bool,
    pub cli_device_id: Option<String>,
    pub cli_running: bool,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Phase {
    Unavailable,
    Stopped,
    Running,
    CliConflict,
    MemoryPressure,
    MemoryMeasurementUnavailable,
    Disconnected,
    Failed,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub phase: Phase,
    pub mode: DesktopMode,
    pub bridge_local_files: bool,
    pub device_id: Option<String>,
    pub cli_conflict: Option<CliConflict>,
    pub cua_lease_active: bool,
    pub stop_shortcut: Option<String>,
    pub stop_pending: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeviceCredential {
    api_url: String,
    user_id: String,
    device_id: String,
    #[serde(rename = "box", default)]
    box_device: Option<bool>,
}

#[derive(Clone)]
pub struct Session {
    pub client: reqwest::Client,
    pub origin: String,
    pub cookie: HeaderValue,
    pub user_id: String,
}

// A freshly random capability per child. The renderer never receives this
// token. Stopping a mode invalidates pending native requests immediately.
pub(crate) struct ChildChannel {
    #[cfg(not(target_os = "macos"))]
    pub owner: crate::native_control::Owner,
    token: uuid::Uuid,
    pub stop: CancellationToken,
    #[cfg(not(target_os = "macos"))]
    pub bridge: Option<crate::bridge_transfer::Bridge>,
}

#[derive(Default)]
pub struct CuaControl {
    child: std::sync::Mutex<Option<Arc<ChildChannel>>>,
    pub indonesian: std::sync::atomic::AtomicBool,
    #[cfg(not(target_os = "macos"))]
    pub leases: crate::native_control::Interlock,
    input_epoch: AtomicU64,
    input_state: AtomicU8,
    shortcut: std::sync::Mutex<Option<String>>,
    // Only held while publishing or signalling the current child, never across await.
    #[cfg(target_os = "macos")]
    target: std::sync::Mutex<Option<(i32, u64)>>,
    #[cfg(not(target_os = "macos"))]
    control: std::sync::Mutex<Option<tokio::sync::mpsc::Sender<()>>>,
}

#[cfg(target_os = "macos")]
fn process_identity(pid: i32) -> Option<u64> {
    let mut info = std::mem::MaybeUninit::<libc::proc_bsdinfo>::uninit();
    let len = size_of::<libc::proc_bsdinfo>() as i32;
    // SAFETY: only read the structure after a full PROC_PIDTBSDINFO response.
    if unsafe {
        libc::proc_pidinfo(
            pid,
            libc::PROC_PIDTBSDINFO,
            0,
            info.as_mut_ptr().cast(),
            len,
        )
    } != len
    {
        return None;
    }
    let info = unsafe { info.assume_init() };
    Some(info.pbi_start_tvsec * 1_000_000 + info.pbi_start_tvusec)
}

const INPUT_IDLE: u8 = 0;
const INPUT_ACTIVE: u8 = 1;
const INPUT_STOPPING: u8 = 2;

impl CuaControl {
    pub(crate) fn channel(&self, token: &HeaderValue) -> Option<Arc<ChildChannel>> {
        let token = uuid::Uuid::parse_str(token.to_str().ok()?).ok()?;
        self.child
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .filter(|bound| bound.token == token && !bound.stop.is_cancelled())
            .cloned()
    }

    #[cfg(not(target_os = "macos"))]
    pub fn invalidate_input(&self) {
        self.leases.cancel();
        self.input_epoch.fetch_add(1, Ordering::AcqRel);
    }

    pub fn shortcut(&self) -> Option<String> {
        self.shortcut.lock().ok()?.clone()
    }
    pub fn set_shortcut(&self, value: Option<String>) {
        *self.shortcut.lock().unwrap_or_else(|e| e.into_inner()) = value;
    }
    fn input_active(&self) -> bool {
        self.input_state.load(Ordering::Acquire) != INPUT_IDLE
    }
    pub fn pending(&self) -> bool {
        self.input_state.load(Ordering::Acquire) == INPUT_STOPPING
    }

    pub fn set_active(&self, active: bool) {
        if active {
            // Another active notification cannot confirm a pending stop.
            self.input_state.fetch_max(INPUT_ACTIVE, Ordering::AcqRel);
            self.input_epoch.fetch_add(1, Ordering::AcqRel);
        } else {
            self.input_state.store(INPUT_IDLE, Ordering::Release);
        }
    }

    // Even a short Computer Use lease invalidates an open native input dialog.
    pub fn input_epoch(&self) -> Option<u64> {
        let epoch = self.input_epoch.load(Ordering::Acquire);
        (!self.input_active()).then_some(epoch)
    }

    #[cfg(target_os = "macos")]
    fn bind(&self, pid: Option<i32>) {
        let mut target = self.target.lock().unwrap_or_else(|e| e.into_inner());
        *target = pid.and_then(|pid| process_identity(pid).map(|start| (pid, start)));
        self.set_active(false);
    }

    pub fn panic_stop(&self) -> bool {
        self.input_epoch.fetch_add(1, Ordering::AcqRel);
        // Do not leave a stale pending flag if completion raced the hotkey.
        let _ = self.input_state.compare_exchange(
            INPUT_ACTIVE,
            INPUT_STOPPING,
            Ordering::AcqRel,
            Ordering::Acquire,
        );
        #[cfg(not(target_os = "macos"))]
        self.leases.cancel();
        self.interrupt()
    }
    #[cfg(not(target_os = "macos"))]
    fn interrupt(&self) -> bool {
        self.control
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .is_some_and(|tx| tx.try_send(()).is_ok())
    }
    #[cfg(target_os = "macos")]
    fn interrupt(&self) -> bool {
        let target = self.target.lock().unwrap_or_else(|e| e.into_inner());
        let Some((pid, start)) = *target else {
            return false;
        };
        pid > 1
            && process_identity(pid) == Some(start)
            && unsafe { libc::kill(pid, libc::SIGUSR1) == 0 }
    }
}

#[derive(PartialEq)]
struct CredentialStamp {
    path: PathBuf,
    modified: std::time::SystemTime,
    len: u64,
    #[cfg(unix)]
    identity: (u64, u64, i64, i64),
}

#[derive(Default)]
struct DeviceCache(Option<(CredentialStamp, String)>);

impl DeviceCache {
    fn get(&mut self, home: &Path, session: &Session) -> Option<String> {
        let path = home.join("device-credential.json");
        let meta = fs::symlink_metadata(&path).ok()?;
        if !meta.is_file() {
            return None;
        }
        let stamp = CredentialStamp {
            path,
            modified: meta.modified().ok()?,
            len: meta.len(),
            #[cfg(unix)]
            identity: {
                use std::os::unix::fs::MetadataExt;
                (meta.dev(), meta.ino(), meta.ctime(), meta.ctime_nsec())
            },
        };
        if let Some((key, id)) = &self.0
            && key == &stamp
        {
            return Some(id.clone());
        }
        let id = device_id(home, session)?;
        self.0 = Some((stamp, id.clone()));
        Some(id)
    }
}

struct Run {
    mode: DesktopMode,
    stop: CancellationToken,
    task: JoinHandle<Phase>,
    finished: CancellationToken,
}

#[derive(Default)]
pub struct LocalRuntime {
    pub bundle: Option<PathBuf>,
    owner: Option<(Session, PathBuf)>,
    run: Option<Run>,
    phase: Option<Phase>,
    preference: ModePreference,
    cli_conflict: Option<CliConflict>,
    pub cua: Arc<CuaControl>,
    pub generation: u64,
    device_cache: DeviceCache,
}

impl LocalRuntime {
    pub fn new(bundle: Option<PathBuf>) -> Self {
        let bundle = bundle.filter(|dir| {
            [
                "host.mjs",
                crate::child_env::NODE,
                crate::child_env::OPENAB,
                "manifest.json",
            ]
            .into_iter()
            .all(|name| dir.join(name).is_file())
        });
        Self {
            bundle,
            ..Self::default()
        }
    }

    fn account_directory(origin: &str, user_id: &str) -> PathBuf {
        let id = Sha256::digest(format!("{origin}\0{user_id}"));
        PathBuf::from("local-runtime").join(format!("{id:x}"))
    }

    fn scoped_home(profile: &Path, session: &Session) -> PathBuf {
        profile.join(Self::account_directory(&session.origin, &session.user_id))
    }

    pub(crate) fn workspace_directory(origin: &str, user_id: &str) -> PathBuf {
        Self::account_directory(origin, user_id)
            .join("users")
            .join(user_id)
            .join("workspace")
    }

    pub fn home(profile: &Path, session: &Session) -> Result<PathBuf> {
        prepare_home(&profile.join("local-runtime"))?;
        let home = Self::scoped_home(profile, session);
        prepare_home(&home)?;
        Ok(home)
    }

    pub fn owns_session(&self, cookie: &HeaderValue) -> bool {
        self.owner
            .as_ref()
            .is_some_and(|(owner, _)| owner.cookie == cookie)
    }

    pub fn needs_restore(&self, cookie: &HeaderValue) -> bool {
        self.bundle.is_some() && self.run.is_none() && !self.owns_session(cookie)
    }

    pub fn restore(&mut self, profile: &Path, session: Session) -> Result<bool> {
        ensure!(self.run.is_none(), "A local runtime is already running.");
        let home = Self::scoped_home(profile, &session);
        match std::fs::symlink_metadata(&home) {
            Ok(_) => {
                Self::home(profile, &session)?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        // Never resume a bridge or enable local files on a provisioned input device.
        // Preserve disk preferences so the owner can return to the regular profile.
        let preference = if private_credential_device() {
            ModePreference::default()
        } else {
            read_mode_preference(&home)
        };
        let resume = match preference.mode {
            DesktopMode::ClientOnly => false,
            DesktopMode::DeviceBridge | DesktopMode::FullLocalRuntime => {
                device_id(&home, &session).is_some()
                    && private_json::<bool>(&home.join(RESUME_PREFERENCE)).unwrap_or(true)
            }
        };
        self.owner = Some((session, home));
        self.preference = preference;
        self.cli_conflict = None;
        self.phase = Some(Phase::Stopped);
        Ok(resume)
    }

    pub fn mode(&self) -> DesktopMode {
        self.preference.mode
    }

    pub fn preference(&self) -> ModePreference {
        self.preference.clone()
    }

    pub fn save_preference(&mut self, home: &Path, pref: ModePreference) -> Result<()> {
        write_private(&home.join(MODE_PREFERENCE), &pref)?;
        if pref.mode == DesktopMode::ClientOnly {
            self.phase = Some(Phase::Stopped);
        }
        self.preference = pref;
        Ok(())
    }

    pub fn set_cli_conflict(&mut self, conflict: Option<CliConflict>) {
        if conflict.as_ref().is_some_and(|c| c.detected) {
            self.phase = Some(Phase::CliConflict);
        }
        self.cli_conflict = conflict;
    }

    pub fn active_mode(&self, cookie: &HeaderValue) -> Option<DesktopMode> {
        self.active(cookie)
            .then(|| self.run.as_ref().map(|run| run.mode))
            .flatten()
    }

    pub fn needs_join(&self, home: &Path, session: &Session, explicit_start: bool) -> Result<bool> {
        let path = home.join("device-credential.json");
        match std::fs::symlink_metadata(&path) {
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(true),
            Err(err) => Err(err.into()),
            Ok(_) => {
                ensure!(
                    device_id(home, session).is_some(),
                    "The saved device credential does not match this account."
                );
                // Only a user-initiated retry of this session may replace a rejected
                // registration. The host rechecks the credential before using the token.
                Ok(explicit_start
                    && self.phase == Some(Phase::Disconnected)
                    && self
                        .owner
                        .as_ref()
                        .is_some_and(|(owner, dir)| owner.cookie == session.cookie && dir == home))
            }
        }
    }

    pub fn active(&self, cookie: &HeaderValue) -> bool {
        self.run
            .as_ref()
            .is_some_and(|run| !run.stop.is_cancelled())
            && self.owns_session(cookie)
    }

    #[cfg(target_os = "macos")]
    pub async fn website_input_isolated(&self) -> bool {
        self.run.is_none()
            && self.preference.mode == DesktopMode::ClientOnly
            && !self.preference.bridge_local_files.unwrap_or(false)
            && !self.cua.input_active()
            && system_output("/bin/ps", &["-axo", "pid=,ppid=,args="])
                .await
                .is_some_and(|list| !website_observer_present(&list))
    }

    pub async fn status(&mut self, cookie: &HeaderValue) -> Status {
        if self.run.as_ref().is_some_and(|run| run.task.is_finished())
            && let Some(run) = self.run.take()
        {
            self.phase = Some(run.task.await.unwrap_or(Phase::Failed));
        }
        let owner = self
            .owner
            .as_ref()
            .filter(|(owner, _)| owner.cookie == cookie);
        let preference = owner.map(|_| self.preference.clone()).unwrap_or_default();
        if self.bundle.is_none() && preference.mode != DesktopMode::ClientOnly {
            return Status {
                phase: Phase::Unavailable,
                mode: preference.mode,
                bridge_local_files: preference.files_enabled(),
                device_id: None,
                cli_conflict: None,
                cua_lease_active: false,
                stop_shortcut: self.cua.shortcut(),
                stop_pending: false,
            };
        }
        Status {
            phase: owner.and(self.phase).unwrap_or(Phase::Stopped),
            mode: preference.mode,
            bridge_local_files: preference.files_enabled(),
            device_id: owner.and_then(|(session, home)| self.device_cache.get(home, session)),
            cli_conflict: owner.and_then(|_| self.cli_conflict.clone()),
            cua_lease_active: owner.is_some() && self.cua.input_active(),
            stop_shortcut: self.cua.shortcut(),
            stop_pending: owner.is_some() && self.cua.pending(),
        }
    }

    // The caller can release the lifecycle lock while the child drains its own sessions.
    pub fn begin_stop(&self) -> Option<CancellationToken> {
        let run = self.run.as_ref()?;
        run.stop.cancel();
        Some(run.finished.clone())
    }

    pub async fn stop(&mut self) {
        if let Some(run) = self.run.take() {
            run.stop.cancel();
            self.phase = Some(run.task.await.unwrap_or(Phase::Failed));
        }
    }

    pub async fn stop_by_request(
        &mut self,
        cookie: &HeaderValue,
        disable_files: bool,
    ) -> Result<()> {
        if !self.owns_session(cookie) {
            return Ok(());
        }
        self.preference.mode = DesktopMode::ClientOnly;
        if disable_files {
            self.preference.bridge_local_files = Some(false);
        }
        self.cli_conflict = None;
        self.stop().await;
        self.phase = Some(Phase::Stopped);
        // A private input device must not overwrite the regular profile.
        if private_credential_device() {
            return Ok(());
        }
        let (_, home) = self.owner.as_ref().context("Missing local runtime owner")?;
        if !home.try_exists()? && !disable_files {
            return Ok(());
        }
        prepare_home(home.parent().context("Missing local runtime directory")?)?;
        prepare_home(home)?;
        if let Err(error) = write_private(&home.join(MODE_PREFERENCE), &self.preference) {
            // Removing the legacy marker alone would allow a stored Full Local
            // preference to resume. Record an explicit opt-out if possible.
            let _ = write_private(&home.join(RESUME_PREFERENCE), &false);
            return Err(error);
        }
        match fs::remove_file(home.join(RESUME_PREFERENCE)) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    pub async fn sign_out(&mut self, cookie: &HeaderValue) {
        if self
            .owner
            .as_ref()
            .is_some_and(|(owner, _)| owner.cookie == cookie)
        {
            self.stop().await;
            self.owner = None;
            self.device_cache = DeviceCache::default();
            self.phase = None;
            self.preference = ModePreference::default();
            self.cli_conflict = None;
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start(
        &mut self,
        session: Session,
        home: PathBuf,
        mode: DesktopMode,
        bridge_local_files: Option<bool>,
        token: Option<String>,
        certificate: Option<&Path>,
        control_url: Option<&str>,
        log: &Log,
    ) -> Result<()> {
        let Some(host_mode) = mode.host_mode() else {
            self.stop().await;
            self.save_preference(
                &home,
                ModePreference {
                    mode: DesktopMode::ClientOnly,
                    bridge_local_files,
                },
            )?;
            self.owner = Some((session, home));
            self.cli_conflict = None;
            self.phase = Some(Phase::Stopped);
            return Ok(());
        };
        ensure!(
            !private_credential_device(),
            "A private credential device must stay in client-only mode."
        );
        ensure!(self.run.is_none(), "A local runtime is already running.");
        let bundle = self
            .bundle
            .clone()
            .context("The local runtime is unavailable.")?;
        self.save_preference(
            &home,
            ModePreference {
                mode,
                bridge_local_files,
            },
        )?;
        self.owner = Some((session.clone(), home.clone()));
        self.cli_conflict = None;
        self.phase = Some(Phase::Failed);
        let Some(memory) = memory().await else {
            log_memory_stop(log, "memory_measurement_unavailable", None, None);
            self.phase = Some(Phase::MemoryMeasurementUnavailable);
            return Ok(());
        };
        if let Some(reason) = memory.stop_reason(0) {
            log_memory_stop(log, reason, Some(&memory), Some(0));
            self.phase = Some(Phase::MemoryPressure);
            return Ok(());
        }
        let mut command = crate::child_env::node(&bundle.join(crate::child_env::NODE))?;
        #[cfg(not(target_os = "macos"))]
        command.env("NGERTIIN_DESKTOP_CONTROL_PIPE", "1");
        #[cfg(unix)]
        command.process_group(0);
        command
            .arg("--max-old-space-size=512")
            .arg(bundle.join("host.mjs"))
            .current_dir(&home)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        command
            .env("NGERTIIN_AGENT_HOME", &home)
            .env("NGERTIIN_LOCAL_RUNTIME_DIR", &bundle)
            .env("NGERTIIN_API_URL", &session.origin)
            .env("NGERTIIN_DESKTOP_RUNTIME", "1")
            .env(
                "NGERTIIN_DESKTOP_MODE",
                match mode {
                    DesktopMode::DeviceBridge => "device_bridge",
                    DesktopMode::FullLocalRuntime => "full_local_runtime",
                    DesktopMode::ClientOnly => "client_only",
                },
            );
        let trace = std::env::var_os("NGERTIIN_DESKTOP_STARTUP_TRACE").as_deref()
            == Some(std::ffi::OsStr::new("1"));
        if trace {
            log.event("desktop.host.start", serde_json::json!({}));
            command
                .env("NGERTIIN_DESKTOP_STARTUP_TRACE", "1")
                .stderr(Stdio::piped());
        }
        let bridge_local_files = self.preference.files_enabled();
        if bridge_local_files {
            command.env("NGERTIIN_BRIDGE_LOCAL_FILES", "1");
        }
        if let Some(path) = certificate {
            command.env("NODE_EXTRA_CA_CERTS", path);
        }
        let control_token = uuid::Uuid::new_v4();
        let mut bootstrap = serde_json::to_vec(&serde_json::json!({
            "userId": session.user_id,
            "joinToken": token,
            "parentPid": std::process::id(),
            "mode": host_mode,
            "bridgeLocalFiles": bridge_local_files,
            "controlUrl": control_url,
            "controlToken": control_token,
        }))?;
        write_private(&home.join(RESUME_PREFERENCE), &true)?;
        let mut child = command.spawn()?;
        let pid = child.id().context("No local runtime process id.")? as i32;
        #[cfg(windows)]
        let job = windows::bind(&child)?;
        if let Some(stderr) = child.stderr.take() {
            let trace_log = log.clone();
            tokio::spawn(async move {
                use tokio::io::AsyncReadExt;
                let mut bytes = Vec::new();
                // Never log child output. Only classify a startup failure for
                // an explicitly requested diagnostic, then drain the pipe.
                let mut limited = stderr.take(128 * 1024);
                let _ = limited.read_to_end(&mut bytes).await;
                if bytes.is_empty() {
                    trace_log.event("desktop.host.no_stderr", serde_json::json!({}));
                }
                let message = String::from_utf8_lossy(&bytes);
                for (key, event) in [
                    ("desktop.stage.entry", "entry"),
                    ("desktop.stage.record", "record"),
                    ("desktop.stage.parent", "parent"),
                    ("desktop.stage.control_closed", "control_closed"),
                    ("desktop.stage.identity", "identity"),
                    ("desktop.stage.joined", "joined"),
                    ("ERR_INVALID_FILE_URL", "url"),
                    ("ENOENT", "path"),
                    ("EACCES", "permissions"),
                    ("EPERM", "access"),
                    ("EBADF", "descriptor"),
                    ("EINVAL", "argument"),
                    ("fetch failed", "network"),
                    ("ERR_", "node"),
                    ("TypeError", "type"),
                    ("SyntaxError", "syntax"),
                    ("MODULE_NOT_FOUND", "module"),
                    ("Cannot find module", "module"),
                    ("bad option", "bad_option"),
                    ("Invalid or unexpected token", "invalid_token"),
                    ("is not a valid Win32", "bad_program"),
                    ("ReferenceError", "reference"),
                    ("certificate", "certificate"),
                    ("join Ngertiin", "join"),
                    ("device credential", "registration"),
                    ("process.stdin", "pipe"),
                ] {
                    if message.contains(key) {
                        trace_log.event(&format!("desktop.host.{event}"), serde_json::json!({}));
                    }
                }
                let _ = tokio::io::copy(&mut limited.into_inner(), &mut tokio::io::sink()).await;
            });
        }
        let mut stdin = child
            .stdin
            .take()
            .context("No local runtime bootstrap pipe.")?;
        bootstrap.push(b'\n');
        if stdin.write_all(&bootstrap).await.is_err() {
            let _ = child.kill().await;
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        drop(stdin);
        #[cfg(not(target_os = "macos"))]
        let control_task = {
            let (tx, mut rx) = tokio::sync::mpsc::channel::<()>(1);
            *self.cua.control.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);
            tokio::spawn(async move {
                while rx.recv().await.is_some() {
                    if stdin.write_all(b"stop-input\n").await.is_err() {
                        break;
                    }
                }
            })
        };
        let stop = CancellationToken::new();
        let cua = self.cua.clone();
        let channel = Arc::new(ChildChannel {
            token: control_token,
            #[cfg(not(target_os = "macos"))]
            owner: crate::native_control::Owner::new(session.clone(), home.clone(), mode),
            stop: stop.clone(),
            #[cfg(not(target_os = "macos"))]
            bridge: bridge_local_files.then(|| {
                crate::bridge_transfer::Bridge::new(
                    session.cookie.clone(),
                    session.user_id.clone(),
                    stop.clone(),
                )
            }),
        });
        *cua.child.lock().unwrap_or_else(|e| e.into_inner()) = Some(channel);
        let stopped = stop.clone().drop_guard();
        #[cfg(target_os = "macos")]
        cua.bind(Some(pid));
        let task = supervise(child, pid, session, stop.clone(), log.clone());
        let finished = CancellationToken::new();
        let done = finished.clone().drop_guard();
        self.run = Some(Run {
            mode,
            finished,
            task: tokio::spawn(async move {
                let _done = done;
                let _stopped = stopped;
                let phase = task.await;
                cua.child.lock().unwrap_or_else(|e| e.into_inner()).take();
                #[cfg(windows)]
                drop(job);
                #[cfg(target_os = "macos")]
                cua.bind(None);
                #[cfg(not(target_os = "macos"))]
                {
                    cua.control.lock().unwrap_or_else(|e| e.into_inner()).take();
                    control_task.abort();
                }
                phase
            }),
            stop,
        });
        self.phase = Some(Phase::Running);
        Ok(())
    }
}

pub fn private_credential_device() -> bool {
    cfg!(all(
        debug_assertions,
        target_os = "macos",
        target_arch = "aarch64"
    )) && std::env::var("NGERTIIN_PRIVATE_CREDENTIAL_DEVICE").as_deref() == Ok("1")
}

pub fn read_mode_preference(home: &Path) -> ModePreference {
    if let Ok(pref) = private_json::<ModePreference>(&home.join(MODE_PREFERENCE)) {
        return pref;
    }
    // Backward compatibility: existing accounts that opted into resuming the local runtime
    // stay on FullLocalRuntime; fresh accounts default to thin ClientOnly mode.
    if private_json::<bool>(&home.join(RESUME_PREFERENCE)).unwrap_or(false) {
        return ModePreference {
            mode: DesktopMode::FullLocalRuntime,
            bridge_local_files: None,
        };
    }
    ModePreference::default()
}

/// A joined CLI receives an opaque server id. An account-based CLI uses its
/// saved installation identity. Never copy a CLI credential to Desktop.
pub(crate) fn cli_identity(session: &Session) -> Option<String> {
    let home = dirs::home_dir();
    [
        std::env::var_os("NGERTIIN_AGENT_HOME").map(PathBuf::from),
        std::env::var_os("NGERTIIN_CLI_HOME").map(PathBuf::from),
        home.as_ref()
            .map(|base| base.join(".local/share/ngertiin/agent")),
        home.as_ref().map(|base| base.join(".ngertiin")),
    ]
    .into_iter()
    .flatten()
    .filter(|path| path.is_absolute())
    .find_map(|dir| cli_identity_in(&dir, session))
}

fn cli_identity_in(dir: &Path, session: &Session) -> Option<String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Identity {
        device_id: String,
    }
    if dir.join("device-credential.json").exists() {
        return device_id(dir, session);
    }
    let id = private_json::<Identity>(&dir.join("device-identity.json"))
        .ok()?
        .device_id;
    valid_device_id(&id).then_some(id)
}

fn valid_device_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
}

// This is an extra refusal on a dedicated, operator-provisioned host.
// A process list alone cannot establish that a shared desktop is trustworthy.
#[cfg(target_os = "macos")]
fn website_observer_present(list: &str) -> bool {
    if list.trim().is_empty() {
        return true;
    }
    list.lines().any(|line| {
        let mut fields = line.split_whitespace();
        if !(0..2).all(|_| {
            fields
                .next()
                .is_some_and(|value| value.parse::<u32>().is_ok())
        }) {
            return true;
        }
        let Some(program) = fields.next() else {
            return true;
        };
        let command = program
            .rsplit('/')
            .next()
            .unwrap_or(program)
            .to_ascii_lowercase();
        let line = line.to_ascii_lowercase();
        matches!(
            command.as_str(),
            "codex" | "claude" | "claude-code" | "opencode" | "pi" | "agent-browser" | "muse"
        ) || [
            "ngertiin agent",
            "cli-host.ts",
            "/local-runtime/",
            "ngertiin_desktop_runtime",
            "/@openai/codex/",
            "/@anthropic-ai/claude-code/",
            "/codex.app/",
            "/claude.app/",
            "/opencode.app/",
            "/t3 code.app/",
            "/agent-browser/",
            "/pi-coding-agent/",
            "/muse code.app/",
            "/cursor.app/",
            "cua-repl",
            "cua_repl",
        ]
        .iter()
        .any(|part| line.contains(part))
    })
}

#[cfg(all(target_os = "macos", test))]
#[test]
fn website_observer_list_is_fail_closed() {
    assert!(!website_observer_present(
        "  1 0 /sbin/launchd\n2 1 /bin/sh"
    ));
    for list in [
        "",
        "unexpected output",
        "121 1 /opt/homebrew/bin/codex",
        "162 1 /Applications/T3 Code.app/Contents/MacOS/T3 Code",
        "162 1 /Applications/Codex.app/Contents/MacOS/Codex",
        "345 1 /opt/bin/bun /a/local-runtime/cli-host.ts",
        "345 1 node /a/node_modules/@anthropic-ai/claude-code/bin.js",
        "345 1 /path/agent-browser run",
        "345 1 /path/ngertiin agent",
    ] {
        assert!(website_observer_present(list));
    }
}

pub(crate) fn device_id(home: &Path, session: &Session) -> Option<String> {
    let saved = private_json::<DeviceCredential>(&home.join("device-credential.json")).ok()?;
    (saved.api_url == session.origin
        && saved.user_id == session.user_id
        && !saved.box_device.unwrap_or(false)
        && valid_device_id(&saved.device_id))
    .then_some(saved.device_id)
}

struct Memory {
    pressure: u8,
    ram_kib: u64,
}

impl Memory {
    #[cfg(not(target_os = "macos"))]
    fn from_available(ram_kib: u64, available: u64, critical: bool) -> Option<Self> {
        if ram_kib == 0 || available > ram_kib {
            return None;
        }
        let pressure = if critical || available < (ram_kib / 20).clamp(256 * 1024, 1024 * 1024) {
            4
        } else if available < ram_kib / 10 {
            2
        } else {
            1
        };
        Some(Self { ram_kib, pressure })
    }

    fn stop_reason(&self, rss_kib: u64) -> Option<&'static str> {
        if rss_kib >= (self.ram_kib / 2).min(10 * 1024 * 1024) {
            Some("owned_resident_limit")
        } else if self.pressure >= 4 {
            Some("critical_host_pressure")
        } else {
            None
        }
    }
}

// At three-second intervals the runtime gets ~6s to recover. The desktop
// samples every five seconds and stays available while the runtime drains.
const RUNTIME_CRITICAL_SAMPLES: u8 = 3;
const DESKTOP_CRITICAL_SAMPLES: u8 = 5;

#[derive(Default)]
struct MemoryGuard {
    critical_samples: u8,
}

impl MemoryGuard {
    fn observe(&mut self, sample: &Memory, rss_kib: u64, limit: u8) -> Option<&'static str> {
        if sample.pressure >= 4 {
            self.critical_samples = self.critical_samples.saturating_add(1);
        } else {
            self.critical_samples = 0;
        }
        match sample.stop_reason(rss_kib) {
            Some("critical_host_pressure") if self.critical_samples < limit => None,
            reason => reason,
        }
    }
}

fn owned_memory(processes: &[Process]) -> Vec<serde_json::Value> {
    let mut rows: Vec<_> = processes.iter().collect();
    rows.sort_unstable_by_key(|row| std::cmp::Reverse(row.rss));
    rows.into_iter()
        .take(8)
        .map(|row| serde_json::json!({"pid": row.pid, "rss_kib": row.rss}))
        .collect()
}

// Only collect short kernel process names on escalation. Never request command
// arguments, paths, environment variables, window titles or document names.
async fn host_memory_snapshot() -> Vec<serde_json::Value> {
    let output = system_output("/bin/ps", &["-axo", "pid=,rss=,ucomm="])
        .await
        .unwrap_or_default();
    let mut rows: Vec<_> = output
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse::<u32>().ok()?;
            let rss = fields.next()?.parse::<u64>().ok()?;
            let name = fields.collect::<Vec<_>>().join(" ");
            Some((rss, pid, name))
        })
        .collect();
    rows.sort_unstable_by_key(|row| std::cmp::Reverse(row.0));
    rows.into_iter()
        .take(8)
        .map(|(rss, pid, name)| serde_json::json!({"pid": pid, "rss_kib": rss, "name": name}))
        .collect()
}

fn log_memory_stop(log: &Log, reason: &str, memory: Option<&Memory>, rss_kib: Option<u64>) {
    log.event(
        "desktop.local_runtime.memory_guard_stopped",
        serde_json::json!({
            "reason": reason,
            "pressure": memory.map(|sample| sample.pressure),
            "physical_ram_mib": memory.map(|sample| sample.ram_kib / 1024),
            "last_owned_rss_mib": rss_kib.map(|rss| rss / 1024),
        }),
    );
}

async fn system_output(path: &str, args: &[&str]) -> Option<String> {
    let mut command = Command::new(path);
    command
        .kill_on_drop(true)
        .env("LC_ALL", "C")
        .env("TZ", "UTC")
        .args(args);
    let output = tokio::time::timeout(Duration::from_millis(1500), command.output())
        .await
        .ok()?
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

#[cfg(target_os = "macos")]
fn native_memory() -> Option<Memory> {
    fn read(name: &std::ffi::CStr, bytes: &mut [u8]) -> Option<()> {
        let mut len = bytes.len();
        // SAFETY: sysctl writes at most len bytes to the supplied output buffer.
        let result = unsafe {
            libc::sysctlbyname(
                name.as_ptr(),
                bytes.as_mut_ptr().cast(),
                &mut len,
                std::ptr::null_mut(),
                0,
            )
        };
        (result == 0 && len == bytes.len()).then_some(())
    }
    static RAM: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
    if RAM.get().is_none() {
        let mut bytes = [0; 8];
        read(c"hw.memsize", &mut bytes)?;
        let _ = RAM.set(u64::from_ne_bytes(bytes) / 1024);
    }
    let mut pressure = [0; 4];
    read(c"kern.memorystatus_vm_pressure_level", &mut pressure)?;
    Some(Memory {
        pressure: u32::from_ne_bytes(pressure).try_into().ok()?,
        ram_kib: *RAM.get()?,
    })
}

#[cfg(target_os = "linux")]
async fn sample_memory() -> Option<Memory> {
    tokio::task::spawn_blocking(linux::memory).await.ok()?
}
#[cfg(windows)]
async fn sample_memory() -> Option<Memory> {
    windows::memory()
}

#[cfg(target_os = "macos")]
async fn sample_memory() -> Option<Memory> {
    #[cfg(target_os = "macos")]
    if let Some(sample) = native_memory() {
        return Some(sample);
    }
    command_memory().await
}

#[cfg(target_os = "macos")]
async fn command_memory() -> Option<Memory> {
    let output = system_output(
        "/usr/sbin/sysctl",
        &["-n", "kern.memorystatus_vm_pressure_level", "hw.memsize"],
    )
    .await?;
    let mut lines = output.lines();
    let pressure = lines.next()?.trim().parse().ok()?;
    let ram_bytes: u64 = lines.next()?.trim().parse().ok()?;
    Some(Memory {
        pressure,
        ram_kib: ram_bytes / 1024,
    })
}

async fn memory() -> Option<Memory> {
    // A single transient command timeout is not a memory pressure reading.
    match sample_memory().await {
        Some(sample) => Some(sample),
        None => sample_memory().await,
    }
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Process {
    pid: i32,
    parent: i32,
    group: i32,
    rss: u64,
    started: u64,
}

fn process_tree(processes: &[Process], root: Option<i32>, known: &[Process]) -> Vec<Process> {
    let prior: HashMap<_, _> = known.iter().map(|p| (p.pid, p.started)).collect();
    let mut owned = HashSet::new();
    let mut pending: Vec<i32> = root.into_iter().collect();
    let mut children: HashMap<i32, Vec<i32>> = HashMap::new();
    for p in processes {
        children.entry(p.parent).or_default().push(p.pid);
        if root == Some(p.group)
            || prior.get(&p.pid).is_some_and(|&start| {
                // ps provides second resolution when the native snapshot was unavailable.
                start == p.started
                    || (cfg!(target_os = "macos")
                        && (start % 1_000_000 == 0 || p.started % 1_000_000 == 0)
                        && start / 1_000_000 == p.started / 1_000_000)
            })
        {
            pending.push(p.pid);
        }
    }
    while let Some(pid) = pending.pop() {
        if owned.insert(pid)
            && let Some(descendants) = children.get(&pid)
        {
            pending.extend(descendants);
        }
    }
    processes
        .iter()
        .filter(|p| owned.contains(&p.pid))
        .cloned()
        .collect()
}

#[cfg(target_os = "macos")]
fn native_tree(root: Option<i32>, known: &[Process]) -> Option<Vec<Process>> {
    unsafe extern "C" {
        fn ngertiin_processes(rows: *mut Process, capacity: usize) -> usize;
    }
    let mut table = Vec::<Process>::with_capacity(1024);
    loop {
        // SAFETY: process_table.c writes at most capacity initialized repr(C) rows.
        let count = unsafe { ngertiin_processes(table.as_mut_ptr(), table.capacity()) };
        if count == 0 {
            return None;
        }
        if count <= table.capacity() {
            unsafe { table.set_len(count) };
            break;
        }
        table.try_reserve(count).ok()?;
    }
    let mut owned = process_tree(&table, root, known);
    for row in &mut owned {
        let mut info = std::mem::MaybeUninit::<libc::proc_taskallinfo>::uninit();
        let len = size_of::<libc::proc_taskallinfo>() as i32;
        // SAFETY: PROC_PIDTASKALLINFO fills this exact SDK type. Reject partial reads.
        if unsafe {
            libc::proc_pidinfo(
                row.pid,
                libc::PROC_PIDTASKALLINFO,
                0,
                info.as_mut_ptr().cast(),
                len,
            )
        } != len
        {
            return None;
        }
        let info = unsafe { info.assume_init() };
        if info.pbsd.pbi_start_tvsec * 1_000_000 + info.pbsd.pbi_start_tvusec != row.started {
            return None;
        }
        row.rss = info.ptinfo.pti_resident_size / 1024;
    }
    Some(owned)
}

#[cfg(not(target_os = "macos"))]
async fn owned_processes(root: Option<i32>, known: &[Process]) -> Option<Vec<Process>> {
    #[cfg(target_os = "linux")]
    use linux::tree;
    #[cfg(windows)]
    use windows::tree;
    let known = known.to_vec();
    tokio::task::spawn_blocking(move || tree(root, &known))
        .await
        .ok()?
}

#[cfg(target_os = "macos")]
async fn owned_processes(root: Option<i32>, known: &[Process]) -> Option<Vec<Process>> {
    #[cfg(target_os = "macos")]
    if let Some(tree) = native_tree(root, known) {
        return Some(tree);
    }
    let table = processes().await;
    (!table.is_empty()).then(|| process_tree(&table, root, known))
}

#[cfg(target_os = "macos")]
async fn processes() -> Vec<Process> {
    let Some(output) = system_output("/bin/ps", &["-axo", "pid=,ppid=,pgid=,rss=,lstart="]).await
    else {
        return vec![];
    };
    output
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let process = Process {
                pid: fields.next()?.parse().ok()?,
                parent: fields.next()?.parse().ok()?,
                group: fields.next()?.parse().ok()?,
                rss: fields.next()?.parse().ok()?,
                started: chrono::NaiveDateTime::parse_from_str(
                    &fields.collect::<Vec<_>>().join(" "),
                    "%a %b %e %T %Y",
                )
                .ok()?
                .and_utc()
                .timestamp_micros()
                .try_into()
                .ok()?,
            };
            (process.pid > 1).then_some(process)
        })
        .collect()
}

/// Covers the installed desktop process and its owned descendants even when
/// the local runtime is disabled. macOS WebKit XPC services are not descendants;
/// sustained system pressure also stops the desktop without guessing XPC ownership.
pub fn supervise_desktop_memory(app: tauri::AppHandle, log: Log) {
    use tauri::Manager;
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(5));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let root = std::process::id() as i32;
        let mut known = Vec::new();
        let mut unavailable = false;
        let mut guard = MemoryGuard::default();
        let mut previous_pressure = 1;
        loop {
            interval.tick().await;
            if app
                .try_state::<crate::host::Host>()
                .is_none_or(|host| host.quitting.load(std::sync::atomic::Ordering::Acquire))
            {
                break;
            }
            let Some(sample) = memory().await else {
                guard = MemoryGuard::default();
                if !unavailable {
                    log.event(
                        "desktop.memory_guard.measurement_unavailable",
                        serde_json::json!({}),
                    );
                }
                unavailable = true;
                continue;
            };
            let tree = owned_processes(Some(root), &known).await;
            let rss = if let Some(tree) = tree.filter(|tree| tree.iter().any(|p| p.pid == root)) {
                known = tree;
                unavailable = false;
                Some(
                    known
                        .iter()
                        .map(|process: &Process| process.rss)
                        .sum::<u64>(),
                )
            } else {
                if !unavailable {
                    log.event(
                        "desktop.memory_guard.measurement_unavailable",
                        serde_json::json!({}),
                    );
                }
                unavailable = true;
                None
            };
            if let Some(reason) = guard.observe(&sample, rss.unwrap_or(0), DESKTOP_CRITICAL_SAMPLES)
            {
                log.event(
                    "desktop.memory_guard.stopped",
                    serde_json::json!({
                        "reason": reason,
                        "pressure": sample.pressure,
                        "physical_ram_mib": sample.ram_kib / 1024,
                        "owned_rss_mib": rss.map(|value| value / 1024),
                        "critical_samples": guard.critical_samples,
                        "owned_processes": rss.map(|_| owned_memory(&known)),
                    }),
                );
                crate::host::quit(&app);
                break;
            }
            if sample.pressure != previous_pressure {
                let rising = sample.pressure > previous_pressure && sample.pressure >= 2;
                previous_pressure = sample.pressure;
                let host = if rising {
                    Some(host_memory_snapshot().await)
                } else {
                    None
                };
                log.event(
                    "desktop.memory_guard.pressure_changed",
                    serde_json::json!({
                        "pressure": sample.pressure,
                        "owned_rss_mib": rss.map(|value| value / 1024),
                        "owned_processes": rss.map(|_| owned_memory(&known)),
                        "host_top_rss": host,
                    }),
                );
            }
        }
    });
}

async fn revoked(session: &Session) -> bool {
    let response = session
        .client
        .get(format!("{}/_workspace/auth/me", session.origin))
        .header(reqwest::header::COOKIE, session.cookie.clone())
        .header("x-ngertiin-client", "workspace")
        .timeout(Duration::from_secs(3))
        .send()
        .await;
    response.is_ok_and(|response| matches!(response.status().as_u16(), 401 | 403))
}

async fn supervise(
    mut child: Child,
    pid: i32,
    session: Session,
    stop: CancellationToken,
    log: Log,
) -> Phase {
    let mut pressure = tokio::time::interval(Duration::from_secs(3));
    pressure.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut identity = tokio::time::interval_at(
        tokio::time::Instant::now() + Duration::from_secs(30),
        Duration::from_secs(30),
    );
    let mut known = Vec::new();
    let mut guard = MemoryGuard::default();
    let outcome = loop {
        tokio::select! {
            biased;
            _ = stop.cancelled() => break Phase::Stopped,
            exited = child.wait() => {
                let code=exited.ok().and_then(|status| status.code());
                log.event("desktop.host.exited",serde_json::json!({"code":code}));
                break if code==Some(78){Phase::Disconnected}else{Phase::Failed};
            },
            _ = pressure.tick() => {
                let last_rss = (!known.is_empty())
                    .then(|| known.iter().map(|process: &Process| process.rss).sum());
                let Some(memory) = memory().await else {
                    log_memory_stop(&log, "memory_measurement_unavailable", None, last_rss);
                    break Phase::MemoryMeasurementUnavailable;
                };
                let mut tree = owned_processes(Some(pid), &known).await;
                if tree.is_none() { tree = owned_processes(Some(pid), &known).await; }
                let Some(tree) = tree else {
                    log_memory_stop(&log, "process_measurement_unavailable", Some(&memory), last_rss);
                    break Phase::MemoryMeasurementUnavailable;
                };
                known = tree;
                let rss_kib = known.iter().map(|process| process.rss).sum();
                if let Some(reason) = guard.observe(&memory, rss_kib, RUNTIME_CRITICAL_SAMPLES) {
                    log_memory_stop(&log, reason, Some(&memory), Some(rss_kib));
                    break Phase::MemoryPressure;
                }
            },
            _ = identity.tick() => {
                if revoked(&session).await { break Phase::Disconnected; }
            }
        }
    };
    #[cfg(unix)]
    let snapshot = if matches!(
        outcome,
        Phase::MemoryPressure | Phase::MemoryMeasurementUnavailable
    ) {
        known
    } else {
        owned_processes(child.id().map(|_| pid), &known)
            .await
            .unwrap_or_default()
    };
    #[cfg(unix)]
    if child.id().is_some() {
        // Give upstream's controller a chance to drain OpenAB and its sessions.
        unsafe {
            libc::kill(pid, libc::SIGTERM);
        }
        let _ = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
    }
    #[cfg(unix)]
    for process in owned_processes(child.id().map(|_| pid), &snapshot)
        .await
        .unwrap_or_default()
    {
        // Entries come from this host group or a verified descendant snapshot.
        #[cfg(target_os = "linux")]
        linux::signal(&process, libc::SIGKILL);
        #[cfg(target_os = "macos")]
        if process_identity(process.pid).is_some_and(|start| {
            start == process.started
                || (process.started % 1_000_000 == 0
                    && start / 1_000_000 == process.started / 1_000_000)
        }) {
            unsafe {
                libc::kill(process.pid, libc::SIGKILL);
            }
        }
    }
    let _ = child.kill().await;
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(account: &str) -> Session {
        Session {
            client: reqwest::Client::new(),
            origin: "https://workspace.test".into(),
            cookie: HeaderValue::from_static("ngertiin_session=fixture"),
            user_id: account.into(),
        }
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn native_monitor_matches_system_tools() {
        let pid = std::process::id() as i32;
        let native = native_tree(Some(pid), &[]).unwrap();
        let fallback = processes().await;
        let a = native.iter().find(|p| p.pid == pid).unwrap();
        let b = fallback.iter().find(|p| p.pid == pid).unwrap();
        assert_eq!(
            (a.parent, a.group, a.started / 1_000_000),
            (b.parent, b.group, b.started / 1_000_000)
        );
        assert!(a.rss > 0 && b.rss > 0);
        let snapshot = host_memory_snapshot().await;
        assert!(!snapshot.is_empty() && snapshot.len() <= 8);
        assert!(
            snapshot
                .windows(2)
                .all(|rows| rows[0]["rss_kib"].as_u64() >= rows[1]["rss_kib"].as_u64())
        );
        assert_eq!(
            native_memory().unwrap().ram_kib,
            command_memory().await.unwrap().ram_kib
        );
    }

    #[test]
    fn stop_request_stays_visible_until_the_lease_is_released() {
        let control = CuaControl::default();
        let epoch = control.input_epoch().unwrap();
        control.set_active(true);
        assert!(!control.panic_stop()); // No signal target to confirm the stop.
        assert!(control.pending() && control.input_active());
        control.set_active(true);
        assert!(control.pending());
        control.set_active(false);
        assert!(!control.pending());
        assert!(control.input_epoch().unwrap() > epoch);
        assert!(!control.panic_stop());
        assert!(!control.pending() && !control.input_active());
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn panic_stop_signals_the_bound_child_while_lifecycle_is_locked() {
        let runtime = tokio::sync::Mutex::new(LocalRuntime::default());
        let control = runtime.lock().await.cua.clone();
        let mut child = Command::new("/bin/sleep")
            .arg("15")
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let pid = child.id().unwrap() as i32;
        let _busy = runtime.lock().await;
        control.bind(Some(pid));
        control.set_active(true);
        let start = std::time::Instant::now();
        assert!(control.panic_stop());
        assert!(control.input_active() && control.pending());
        assert_eq!(control.input_epoch(), None);
        let exit = tokio::time::timeout(Duration::from_secs(1), child.wait())
            .await
            .unwrap()
            .unwrap();
        eprintln!("panic stop with lifecycle lock held: {:?}", start.elapsed());
        use std::os::unix::process::ExitStatusExt;
        assert_eq!(exit.signal(), Some(libc::SIGUSR1));
        // Mirror the supervisor unbinding a confirmed child exit.
        control.bind(None);
        assert!(!control.input_active() && !control.pending());
        assert!(!control.panic_stop());
    }

    #[cfg(not(target_os = "macos"))]
    #[tokio::test]
    async fn native_memory_and_process_identity_are_measurable() {
        let pid = std::process::id() as i32;
        let sample = memory().await.unwrap();
        assert!(sample.ram_kib > 0);
        let owned = owned_processes(Some(pid), &[]).await.unwrap();
        assert!(
            owned
                .iter()
                .any(|p| p.pid == pid && p.rss > 0 && p.started > 0)
        );
        assert!(Memory::from_available(0, 0, false).is_none());
        assert_eq!(
            Memory::from_available(1024 * 1024, 0, false)
                .unwrap()
                .pressure,
            4
        );
    }

    #[test]
    fn memory_guard_catches_critical_pressure_and_owned_resident_memory() {
        let mut memory = Memory {
            pressure: 1,
            ram_kib: 8 * 1024 * 1024,
        };
        assert_eq!(memory.stop_reason(1_000), None);
        assert_eq!(
            memory.stop_reason(4 * 1024 * 1024),
            Some("owned_resident_limit")
        );
        memory.ram_kib = 32 * 1024 * 1024;
        assert_eq!(memory.stop_reason(10 * 1024 * 1024 - 1), None);
        assert_eq!(
            memory.stop_reason(10 * 1024 * 1024),
            Some("owned_resident_limit")
        );
        memory.pressure = 2;
        assert_eq!(memory.stop_reason(0), None);
        memory.pressure = 4;
        assert_eq!(memory.stop_reason(0), Some("critical_host_pressure"));
    }

    #[test]
    fn memory_guard_gives_the_runtime_time_to_drain_before_quitting_chat() {
        let mut desktop = MemoryGuard::default();
        let mut runtime = MemoryGuard::default();
        let mut sample = Memory {
            pressure: 4,
            ram_kib: 8 * 1024 * 1024,
        };
        for pressure in [4, 4, 2, 4, 1] {
            sample.pressure = pressure;
            assert_eq!(
                runtime.observe(&sample, 58 * 1024, RUNTIME_CRITICAL_SAMPLES),
                None
            );
            assert_eq!(
                desktop.observe(&sample, 58 * 1024, DESKTOP_CRITICAL_SAMPLES),
                None
            );
        }
        sample.pressure = 4;
        for tick in 1..=DESKTOP_CRITICAL_SAMPLES {
            if tick <= RUNTIME_CRITICAL_SAMPLES {
                assert_eq!(
                    runtime.observe(&sample, 58 * 1024, RUNTIME_CRITICAL_SAMPLES),
                    (tick == 3).then_some("critical_host_pressure")
                );
            }
            assert_eq!(
                desktop.observe(&sample, 58 * 1024, DESKTOP_CRITICAL_SAMPLES),
                (tick == 5).then_some("critical_host_pressure")
            );
        }
        assert_eq!(
            MemoryGuard::default().observe(&sample, 4 * 1024 * 1024, DESKTOP_CRITICAL_SAMPLES),
            Some("owned_resident_limit")
        );
    }

    #[test]
    fn detached_children_are_kept_but_reused_pids_and_unrelated_processes_are_ignored() {
        let process = |pid, parent, group, started| Process {
            pid,
            parent,
            group,
            rss: 1,
            started,
        };
        let table = [
            process(10, 4, 10, 1_000_001),
            process(11, 10, 10, 2_000_002),
            process(12, 11, 12, 3_000_003),
            process(14, 11, 14, 4_000_004),
            process(20, 1, 20, 5_000_005),
        ];
        let first = process_tree(&table, Some(10), &[]);
        assert_eq!(
            first.iter().map(|process| process.pid).collect::<Vec<_>>(),
            [10, 11, 12, 14]
        );
        let after_parent_exit = [
            process(10, 1, 10, 4_000_099),
            // Only macOS has a second-resolution ps fallback.
            process(
                12,
                1,
                12,
                if cfg!(target_os = "macos") {
                    3_000_000
                } else {
                    3_000_003
                },
            ),
            process(14, 1, 14, 4_000_099),
            process(21, 12, 21, 6_000_006),
        ];
        assert_eq!(
            process_tree(&after_parent_exit, None, &first)
                .iter()
                .map(|process| process.pid)
                .collect::<Vec<_>>(),
            [12, 21]
        );
    }

    #[tokio::test]
    async fn saved_device_identity_survives_restart_and_is_private_to_the_session() {
        let profile =
            std::env::temp_dir().join(format!("ngertiin-runtime-{}", uuid::Uuid::new_v4()));
        prepare_home(&profile).unwrap();
        let owner = session("owner");
        let mut other = session("another-account");
        other.cookie = HeaderValue::from_static("ngertiin_session=another-session");
        let home = LocalRuntime::home(&profile, &owner).unwrap();
        assert_ne!(home, LocalRuntime::home(&profile, &other).unwrap());
        other.user_id = owner.user_id.clone();
        other.origin = "https://another.test".into();
        assert_ne!(home, LocalRuntime::home(&profile, &other).unwrap());
        let mut reopened = LocalRuntime {
            bundle: Some(profile.clone()),
            ..LocalRuntime::default()
        };
        assert!(reopened.needs_join(&home, &owner, true).unwrap());
        crate::profile::write_private(
            &home.join("device-credential.json"),
            &serde_json::json!({
                "apiUrl": owner.origin, "userId": owner.user_id, "deviceId": "device-id",
            }),
        )
        .unwrap();
        assert!(!reopened.needs_join(&home, &owner, true).unwrap());
        assert!(reopened.needs_join(&home, &other, true).is_err());
        assert!(reopened.needs_restore(&owner.cookie));
        assert!(!reopened.restore(&profile, owner.clone()).unwrap());
        assert!(!reopened.needs_restore(&owner.cookie));
        assert_eq!(
            reopened.status(&owner.cookie).await.device_id.as_deref(),
            Some("device-id")
        );
        assert!(reopened.status(&other.cookie).await.device_id.is_none());
        write_private(
            &home.join("device-credential.json"),
            &serde_json::json!({
                "apiUrl": owner.origin, "userId": owner.user_id, "deviceId": "device-02",
            }),
        )
        .unwrap();
        assert_eq!(
            reopened.status(&owner.cookie).await.device_id.as_deref(),
            Some("device-02")
        );
        write_private(&home.join(RESUME_PREFERENCE), &true).unwrap();
        assert!(!reopened.restore(&profile, other.clone()).unwrap());
        assert!(reopened.status(&other.cookie).await.device_id.is_none());
        assert!(reopened.needs_restore(&owner.cookie));
        assert!(reopened.restore(&profile, owner.clone()).unwrap());
        reopened
            .stop_by_request(&other.cookie, false)
            .await
            .unwrap();
        assert!(reopened.restore(&profile, owner.clone()).unwrap());
        reopened
            .stop_by_request(&owner.cookie, false)
            .await
            .unwrap();
        assert!(!reopened.restore(&profile, owner.clone()).unwrap());
        assert!(!reopened.needs_join(&home, &owner, true).unwrap());
        std::fs::remove_dir_all(profile).unwrap();
    }

    #[tokio::test]
    async fn a_bound_opt_out_only_revokes_the_current_owners_grants() {
        let profile = std::env::temp_dir().join(format!("ngertiin-stop-{}", uuid::Uuid::new_v4()));
        prepare_home(&profile).unwrap();
        let owner = session("owner");
        let home = LocalRuntime::home(&profile, &owner).unwrap();
        let mut runtime = LocalRuntime::default();
        runtime.restore(&profile, owner.clone()).unwrap();
        let bridge = ModePreference {
            mode: DesktopMode::DeviceBridge,
            bridge_local_files: Some(true),
        };
        runtime.save_preference(&home, bridge.clone()).unwrap();
        write_private(&home.join(RESUME_PREFERENCE), &true).unwrap();
        let other = HeaderValue::from_static("ngertiin_session=other");
        runtime.stop_by_request(&other, true).await.unwrap();
        assert_eq!(read_mode_preference(&home), bridge);
        assert_eq!(runtime.preference(), bridge);
        runtime.stop_by_request(&owner.cookie, true).await.unwrap();
        let saved = read_mode_preference(&home);
        assert_eq!(saved.mode, DesktopMode::ClientOnly);
        assert_eq!(saved.bridge_local_files, Some(false));
        assert!(!home.join(RESUME_PREFERENCE).exists());
        assert!(!runtime.restore(&profile, owner.clone()).unwrap());

        // Even a failed preference write must stop the running mode, report
        // the failure and leave the independent resume flag disabled.
        runtime.save_preference(&home, bridge).unwrap();
        write_private(&home.join(RESUME_PREFERENCE), &true).unwrap();
        fs::remove_file(home.join(MODE_PREFERENCE)).unwrap();
        fs::create_dir(home.join(MODE_PREFERENCE)).unwrap();
        assert!(runtime.stop_by_request(&owner.cookie, false).await.is_err());
        assert_eq!(runtime.status(&owner.cookie).await.phase, Phase::Stopped);
        assert!(!private_json::<bool>(&home.join(RESUME_PREFERENCE)).unwrap());
        fs::remove_dir_all(profile).unwrap();
    }

    #[tokio::test]
    async fn only_an_explicit_retry_can_rejoin_a_disconnected_desktop() {
        let profile =
            std::env::temp_dir().join(format!("ngertiin-rejoin-{}", uuid::Uuid::new_v4()));
        prepare_home(&profile).unwrap();
        let owner = session("owner");
        let home = LocalRuntime::home(&profile, &owner).unwrap();
        write_private(
            &home.join("device-credential.json"),
            &serde_json::json!({
                "apiUrl": owner.origin, "userId": owner.user_id, "deviceId": "old-mac",
            }),
        )
        .unwrap();
        let mut runtime = LocalRuntime {
            bundle: Some(profile.clone()),
            ..LocalRuntime::default()
        };
        runtime
            .save_preference(
                &home,
                ModePreference {
                    mode: DesktopMode::FullLocalRuntime,
                    bridge_local_files: None,
                },
            )
            .unwrap();
        assert!(runtime.restore(&profile, owner.clone()).unwrap());
        assert!(!runtime.needs_join(&home, &owner, false).unwrap());
        runtime.phase = Some(Phase::Disconnected);
        assert!(!runtime.needs_join(&home, &owner, false).unwrap());
        assert!(runtime.needs_join(&home, &owner, true).unwrap());
        let mut other = owner.clone();
        other.cookie = HeaderValue::from_static("ngertiin_session=other");
        assert!(!runtime.needs_join(&home, &other, true).unwrap());
        other.user_id = "other".into();
        assert!(runtime.needs_join(&home, &other, true).is_err());
        runtime.stop_by_request(&owner.cookie, false).await.unwrap();
        assert_eq!(runtime.status(&owner.cookie).await.phase, Phase::Stopped);
        assert!(!runtime.needs_join(&home, &owner, true).unwrap());
        std::fs::remove_dir_all(profile).unwrap();
    }

    #[tokio::test]
    async fn stopping_the_owned_host_waits_for_the_process_to_exit() {
        #[cfg(windows)]
        let child = Command::new("ping.exe")
            .args(["-n", "60", "127.0.0.1"])
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        #[cfg(windows)]
        let _job = windows::bind(&child).unwrap();
        #[cfg(unix)]
        let child = Command::new("/bin/sleep")
            .arg("60")
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let pid = child.id().unwrap() as i32;
        let stop = CancellationToken::new();
        stop.cancel();
        let home = std::env::temp_dir().join(format!("ngertiin-runtime-{}", uuid::Uuid::new_v4()));
        prepare_home(&home).unwrap();
        let log = Log::new(&home, Vec::new());
        assert!(supervise(child, pid, session("owner"), stop, log).await == Phase::Stopped);
        #[cfg(unix)]
        assert_eq!(unsafe { libc::kill(pid, 0) }, -1);
        #[cfg(windows)]
        assert!(windows::tree(Some(pid), &[]).is_none());
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn desktop_mode_defaults_to_client_only_and_preserves_scoped_cli_identity() {
        let profile = std::env::temp_dir().join(format!("ngertiin-mode-{}", uuid::Uuid::new_v4()));
        prepare_home(&profile).unwrap();
        let owner = session("owner");
        let home = LocalRuntime::home(&profile, &owner).unwrap();
        // Fresh account defaults to ClientOnly and never auto-spawns a local runtime on restore.
        assert_eq!(read_mode_preference(&home).mode, DesktopMode::ClientOnly);
        let mut runtime = LocalRuntime {
            bundle: Some(profile.clone()),
            ..LocalRuntime::default()
        };
        assert!(!runtime.restore(&profile, owner.clone()).unwrap());
        assert_eq!(runtime.mode(), DesktopMode::ClientOnly);
        let mut bridge = ModePreference {
            mode: DesktopMode::DeviceBridge,
            ..runtime.preference()
        };
        assert!(bridge.files_enabled());
        bridge.bridge_local_files = Some(false);
        runtime.save_preference(&home, bridge).unwrap();
        assert!(!read_mode_preference(&home).files_enabled());
        // Switching to DeviceBridge persists across restores with bridge_local_files flag.
        runtime
            .save_preference(
                &home,
                ModePreference {
                    mode: DesktopMode::DeviceBridge,
                    bridge_local_files: Some(true),
                },
            )
            .unwrap();
        let pref = read_mode_preference(&home);
        assert_eq!(pref.mode, DesktopMode::DeviceBridge);
        assert!(pref.files_enabled());
        let cli = profile.join("cli");
        prepare_home(&cli).unwrap();
        write_private(
            &cli.join("device-identity.json"),
            &serde_json::json!({"deviceId":"cli-local"}),
        )
        .unwrap();
        assert_eq!(cli_identity_in(&cli, &owner).as_deref(), Some("cli-local"));
        write_private(
            &cli.join("device-credential.json"),
            &serde_json::json!({
                "apiUrl":owner.origin, "userId":owner.user_id, "deviceId":"cli-joined"
            }),
        )
        .unwrap();
        assert_eq!(cli_identity_in(&cli, &owner).as_deref(), Some("cli-joined"));
        assert_eq!(cli_identity_in(&cli, &session("other")), None);
        assert_eq!(cli_identity_in(&home, &owner), None);
        std::fs::remove_dir_all(profile).unwrap();
    }
}
