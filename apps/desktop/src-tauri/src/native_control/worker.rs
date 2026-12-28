//! The worker has no listener, configuration or grant store. It exits after
//! one operation. Its parent owns the authorization, pipes and kill handle.
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::{
    io::{BufRead, Read, Write},
    process::Stdio,
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdout, Command},
};

#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod native;
#[cfg(windows)]
#[path = "windows.rs"]
mod native;

const FLAG: &str = "--ngertiin-native-operation";

#[derive(Deserialize, Serialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub(super) enum Action {
    Inspect { app: String },
    Read { app: String },
    Type { app: String, text: String },
    Click { app: String, button: String },
}
impl Action {
    pub fn app(&self) -> &str {
        match self {
            Self::Inspect { app }
            | Self::Read { app }
            | Self::Type { app, .. }
            | Self::Click { app, .. } => app,
        }
    }
    pub fn validate(&self) -> Result<()> {
        let app = self.app();
        ensure!(
            app.chars()
                .next()
                .is_some_and(|s| s.is_alphanumeric() || s == '_')
                && app.len() <= 300
                && app
                    .chars()
                    .all(|s| s.is_alphanumeric() || " ._+-".contains(s)),
            "Invalid executable name"
        );
        ensure!(
            !app.to_ascii_lowercase().starts_with("ngertiin-desktop"),
            "Cannot control this client"
        );
        match self {
            Self::Type { text, .. } => {
                ensure!(!text.is_empty() && text.chars().count() <= 2048 && !text.contains('\0'))
            }
            Self::Click { button, .. } => ensure!(
                !button.is_empty()
                    && button.chars().count() <= 120
                    && !button.chars().any(char::is_control)
            ),
            _ => (),
        }
        Ok(())
    }
    pub fn purpose(&self, id: bool) -> &'static str {
        match (self, id) {
            (Self::Inspect { .. }, false) => "Inspect visible controls",
            (Self::Inspect { .. }, true) => "Periksa tombol dan kolom yang terlihat",
            (Self::Read { .. }, false) => "Read the focused text field",
            (Self::Read { .. }, true) => "Baca isi kolom aktif",
            (Self::Type { .. }, false) => "Replace the focused text",
            (Self::Type { .. }, true) => "Ganti isi kolom aktif",
            (Self::Click { .. }, false) => "Activate the named button",
            (Self::Click { .. }, true) => "Tekan tombol yang dipilih",
        }
    }
    pub fn details(&self) -> String {
        match self {
            Self::Type { text, .. } => format!("\n{text:?}"),
            Self::Click { button, .. } => format!("\n{button:?}"),
            _ => String::new(),
        }
    }
}

pub(crate) fn requested() -> bool {
    std::env::args_os().nth(1).is_some_and(|a| a == FLAG)
}

pub(super) fn input() -> Result<Vec<u8>> {
    let mut line = Vec::new();
    let n = std::io::stdin()
        .lock()
        .take(32 * 1024)
        .read_until(b'\n', &mut line)?;
    ensure!(n > 1 && line.pop() == Some(b'\n'));
    Ok(line)
}
pub(super) fn report(value: &str) -> Result<()> {
    ensure!(value.len() <= 64 * 1024);
    let mut out = std::io::stdout().lock();
    serde_json::to_writer(&mut out, value)?;
    out.write_all(b"\n")?;
    out.flush()?;
    Ok(())
}
pub(crate) fn run() -> Result<()> {
    native::verify_parent()?;
    let request = input()?;
    if request == b"probe" || request == b"capabilities" {
        let available = Availability {
            native: native::probe().is_ok(),
            screen: request == b"capabilities" && super::screen::probe(),
        };
        return report(&serde_json::to_string(&available)?);
    }
    if request == b"screen" {
        return super::screen::run();
    }
    let action: Action = serde_json::from_slice(&request)?;
    action.validate()?;
    let target = native::Target::select(&action)?;
    report(&target.label)?;
    ensure!(input()? == b"focus");
    let started = Instant::now();
    while !target.active() {
        ensure!(started.elapsed() < Duration::from_secs(15));
        std::thread::sleep(Duration::from_millis(80));
    }
    let selection = target.prepare(&action)?;
    report("ready")?;
    let prepared = Instant::now();
    ensure!(input()? == b"apply" && prepared.elapsed() < Duration::from_secs(5));
    ensure!(target.active());
    report(&target.apply(&action, selection)?)
}

pub(super) struct Worker {
    child: Child,
    out: BufReader<ChildStdout>,
    #[cfg(windows)]
    _job: std::os::windows::io::OwnedHandle,
}
impl Worker {
    pub fn launch() -> Result<Self> {
        let mut command = Command::new(std::env::current_exe()?);
        command
            .arg(FLAG)
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        command.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
        let mut child = command.spawn()?;
        #[cfg(windows)]
        let job = crate::local_runtime::windows::bind(&child)?;
        let out = BufReader::new(child.stdout.take().context("Missing response pipe")?);
        Ok(Self {
            child,
            out,
            #[cfg(windows)]
            _job: job,
        })
    }
    pub async fn exchange(&mut self, mut message: Vec<u8>) -> Result<String> {
        message.push(b'\n');
        self.child
            .stdin
            .as_mut()
            .context("Missing control pipe")?
            .write_all(&message)
            .await?;
        let mut response = String::new();
        self.out.read_line(&mut response).await?;
        ensure!(response.len() < 256 * 1024 && response.ends_with('\n'));
        Ok(serde_json::from_str(&response)?)
    }
    pub async fn frame(&mut self, full: bool) -> Result<Vec<u8>> {
        let pipe = self.child.stdin.as_mut().context("No control pipe")?;
        pipe.write_all(if full { b"full\n" } else { b"frame\n" })
            .await?;
        let length = self.out.read_u32().await? as usize;
        ensure!(length <= super::screen::MAX_FRAME);
        let mut data = vec![0; length];
        self.out.read_exact(&mut data).await?;
        Ok(data)
    }
    pub async fn finish(mut self) -> Result<()> {
        if self.child.try_wait()?.is_none() {
            let _ = self.child.start_kill();
        }
        self.child.wait().await?;
        Ok(())
    }
}

#[derive(Default, Clone, Copy, Deserialize, Serialize)]
pub(super) struct Availability {
    pub native: bool,
    pub screen: bool,
}

// Cold AT-SPI and GStreamer discovery can require several seconds on a
// busy host. This bound is only for startup, never for input or local stop.
pub(super) const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(8);

pub(super) async fn available(screen: bool) -> Result<Availability> {
    let mut worker = Worker::launch()?;
    let command = if screen { "capabilities" } else { "probe" };
    let response = tokio::time::timeout(
        DISCOVERY_TIMEOUT,
        worker.exchange(command.as_bytes().to_vec()),
    )
    .await;
    worker.finish().await?;
    Ok(serde_json::from_str(&response??)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn actions_reject_ambiguous_fields_and_paths() {
        for raw in [
            r#"{"action":"type","app":"edit","text":"x","code":"run"}"#,
            r#"{"action":"click","app":"edit","text":"x"}"#,
            r#"{"action":"read","app":"../editor"}"#,
            r#"{"action":"read","app":"ngertiin-desktop.exe"}"#,
        ] {
            assert!(!serde_json::from_str::<Action>(raw).is_ok_and(|a| a.validate().is_ok()));
        }
    }
}

#[cfg(test)]
mod live {
    use super::*;
    #[test]
    #[ignore = "run in a disposable desktop session with the fixture editor"]
    fn native_editor_input_and_scope() -> Result<()> {
        ensure!(std::env::var("NGERTIIN_TEST_SESSION").as_deref() == Ok("1"));
        let app = if cfg!(windows) {
            "ngertiin-test-editor.exe"
        } else {
            "ngertiin-test-editor"
        }
        .to_string();
        let text = "Terima kasih · 雪".to_string();
        let write = Action::Type {
            app: app.clone(),
            text: text.clone(),
        };
        let target = native::Target::select(&write)?;
        ensure!(target.label.ends_with("Disposable editor"));
        let inspect = Action::Inspect { app: app.clone() };
        let controls = target.apply(&inspect, target.prepare(&inspect)?)?;
        ensure!(controls.contains("Focused text field") && controls.contains("Button: Apply"));
        let read = Action::Read { app: app.clone() };
        ensure!(target.apply(&read, target.prepare(&read)?)? == "Initial");
        target.apply(&write, target.prepare(&write)?)?;
        ensure!(target.apply(&read, target.prepare(&read)?)? == text);
        let button = Action::Click {
            app: app.clone(),
            button: "Apply".into(),
        };
        target.apply(&button, target.prepare(&button)?)?;
        std::thread::sleep(Duration::from_millis(150));
        ensure!(target.apply(&read, target.prepare(&read)?)? == "Clicked");
        if std::env::var("NGERTIIN_TEST_DISPLAY").as_deref() == Ok("1") {
            crate::native_control::screen::test_disposable_screen(|| target.active())?;
            std::thread::sleep(Duration::from_millis(150));
            let actual = target.apply(&read, target.prepare(&read)?)?;
            ensure!(actual.replace("Clicked", "") == "x");
        }
        #[cfg(target_os = "linux")]
        {
            let prior = target.prepare(&write)?;
            ensure!(
                std::process::Command::new("xdotool")
                    .args(["key", "Tab"])
                    .status()?
                    .success()
            );
            std::thread::sleep(Duration::from_millis(175));
            ensure!(target.apply(&write, prior).is_err());
            ensure!(target.prepare(&read).is_err());
        }
        Ok(())
    }
}
