use anyhow::{Context, Result, ensure};
use reqwest::header::HeaderValue;
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
};

struct Worker {
    cookie: HeaderValue,
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

#[derive(Default)]
pub struct LocalSetup {
    entry: Option<(PathBuf, PathBuf)>,
    worker: Option<Worker>,
}

impl LocalSetup {
    pub fn new(bundle: Option<&Path>, development: Option<&Path>) -> Self {
        let entry = bundle
            .map(|path| (path.join("node"), path.join("local-setup-worker.mjs")))
            .filter(|(node, script)| node.is_file() && script.is_file())
            .or_else(|| {
                let root = development?;
                let node = PathBuf::from(std::env::var_os("NGERTIIN_DESKTOP_SESSION_NODE")?);
                let script = root.join("product/apps/desktop/electron/main/local-setup-worker.ts");
                (node.is_file() && script.is_file()).then_some((node, script))
            });
        Self {
            entry,
            worker: None,
        }
    }

    pub fn available(&self) -> bool {
        self.entry.is_some()
    }

    pub async fn stop(&mut self) {
        if let Some(mut worker) = self.worker.take() {
            let _ = worker.child.kill().await;
        }
    }

    pub async fn run(
        &mut self,
        cookie: &HeaderValue,
        user_id: &str,
        origin: &str,
        data_dir: &Path,
        action: Value,
    ) -> Result<Value> {
        let resume = action.get("action").and_then(Value::as_str) == Some("resume");
        if self.worker.as_mut().is_some_and(|worker| {
            worker.cookie != *cookie || !matches!(worker.child.try_wait(), Ok(None))
        }) {
            self.stop().await;
        }
        if resume && self.worker.is_none() && !auto_sync_enabled(data_dir) {
            return Ok(json!({"ok": true, "result": null}));
        }
        if self.worker.is_none() {
            let (node, script) = self.entry.as_ref().context("Local setup unavailable")?;
            let mut command = Command::new(node);
            command.env_clear();
            for key in ["HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TMPDIR"] {
                if let Some(value) = std::env::var_os(key) {
                    command.env(key, value);
                }
            }
            let mut child = command
                .arg("--max-old-space-size=192")
                .arg("--experimental-strip-types")
                .arg(script)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()?;
            let mut stdin = child.stdin.take().context("Setup bootstrap unavailable")?;
            let stdout = BufReader::new(child.stdout.take().context("Setup output unavailable")?);
            let home = dirs::home_dir().context("The user home is unavailable")?;
            let bootstrap = json!({"userId": user_id, "origin": origin, "dataDir": data_dir, "homeDir": home, "sessionCookie": cookie.to_str()?});
            write_line(&mut stdin, &bootstrap).await?;
            self.worker = Some(Worker {
                cookie: cookie.clone(),
                child,
                stdin,
                stdout,
            });
        }
        let result = tokio::time::timeout(Duration::from_secs(600), async {
            let worker = self.worker.as_mut().context("Setup worker missing")?;
            write_line(&mut worker.stdin, &action).await?;
            let mut response = Vec::new();
            const MAX: u64 = 8 * 1024 * 1024;
            (&mut worker.stdout)
                .take(MAX + 1)
                .read_until(b'\n', &mut response)
                .await?;
            ensure!(
                response.len() as u64 <= MAX && response.ends_with(b"\n"),
                "Setup reply unavailable"
            );
            Ok::<Value, anyhow::Error>(serde_json::from_slice(&response)?)
        })
        .await;
        match result {
            Ok(Ok(response)) => {
                if !auto_sync_enabled(data_dir) {
                    self.stop().await;
                }
                Ok(response)
            }
            _ => {
                self.stop().await;
                anyhow::bail!("Local setup worker stopped before answering")
            }
        }
    }
}

async fn write_line(stdin: &mut ChildStdin, value: &Value) -> Result<()> {
    let mut bytes = serde_json::to_vec(value)?;
    bytes.push(b'\n');
    stdin.write_all(&bytes).await?;
    stdin.flush().await?;
    Ok(())
}

fn auto_sync_enabled(data_dir: &Path) -> bool {
    let file = data_dir.join("local-setup-sync.json");
    if std::fs::metadata(&file)
        .map(|info| info.len() > 8 * 1024 * 1024)
        .unwrap_or(true)
    {
        return false;
    }
    std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|state| {
            state.get("teams").and_then(Value::as_object).map(|teams| {
                teams
                    .values()
                    .any(|team| team.get("autoSync").and_then(Value::as_bool) == Some(true))
            })
        })
        .unwrap_or(false)
}
