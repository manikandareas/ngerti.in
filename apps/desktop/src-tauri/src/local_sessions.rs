use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{fs::File, io::AsyncReadExt, sync::Mutex, time::timeout};

const MAX_RESULT_BYTES: u64 = 8 * 1024 * 1024;
// Matches the per-file limit in the workspace transfer store.
const MAX_LOG_BYTES: u64 = 100 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum Query {
    List { source: Source },
    Read { source: Source, id: String },
    Attach { source: Source, id: String },
}

pub enum Output {
    Json(serde_json::Value),
    Log { file: File, bytes: u64 },
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Source {
    ClaudeCode,
    Codex,
}

pub struct LocalSessions {
    node: PathBuf,
    script: PathBuf,
    worker: Mutex<()>,
}

impl LocalSessions {
    pub fn from_bundle(bundle: &Path) -> Option<Self> {
        Self::new(
            bundle.join(crate::child_env::NODE),
            bundle.join("local-session-reader.mjs"),
        )
    }

    pub fn from_development(project: &Path) -> Option<Self> {
        let node = PathBuf::from(std::env::var_os("NGERTIIN_DESKTOP_SESSION_NODE")?);
        let script = project.join("apps/web/host/main/local-session-reader.ts");
        Self::new(node, script)
    }

    fn new(node: PathBuf, script: PathBuf) -> Option<Self> {
        if !node.is_file() || !script.is_file() {
            return None;
        }
        Some(Self {
            node,
            script,
            worker: Mutex::new(()),
        })
    }

    pub async fn run(&self, query: Query) -> Result<Output> {
        let (action, source, id) = match query {
            Query::List { source } => ("list", source, None),
            Query::Read { source, id } => ("read", source, Some(id)),
            Query::Attach { source, id } => ("attach", source, Some(id)),
        };
        let source = match source {
            Source::ClaudeCode => "claude-code",
            Source::Codex => "codex",
        };
        timeout(Duration::from_secs(15), async {
            let _worker = self.worker.lock().await;
            let mut child = crate::child_env::node(&self.node)?
                .arg("--max-old-space-size=256")
                .arg("--experimental-strip-types")
                .arg(&self.script)
                .args([action, source])
                .args(id)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()?;
            let mut output = Vec::new();
            child
                .stdout
                .take()
                .context("Local session reader did not open an output pipe.")?
                .take(MAX_RESULT_BYTES + 1)
                .read_to_end(&mut output)
                .await?;
            ensure!(
                output.len() as u64 <= MAX_RESULT_BYTES,
                "The local session is too large to import."
            );
            ensure!(
                child.wait().await?.success(),
                "The local session could not be opened."
            );
            if action == "attach" {
                let path: PathBuf = serde_json::from_slice(&output)?;
                let file = File::open(path).await?;
                let metadata = file.metadata().await?;
                ensure!(
                    metadata.is_file() && metadata.len() <= MAX_LOG_BYTES,
                    "The local session log could not be attached."
                );
                return Ok(Output::Log {
                    file,
                    bytes: metadata.len(),
                });
            }
            Ok(Output::Json(serde_json::from_slice(&output)?))
        })
        .await
        .context("The local session reader timed out.")?
    }
}
