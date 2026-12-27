//! Session previews and the chosen transcript must refer to the same file.
//! The parser only gets bytes from handles opened under the native user home.
use crate::workspace_local_files::{identity, open_beneath};
use anyhow::{Context, Result, ensure};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::Read,
    path::{Path, PathBuf},
    process::Stdio,
    time::{Duration, SystemTime},
};
use tokio::{
    fs::File,
    io::{AsyncRead, AsyncReadExt},
    sync::Mutex,
    time::timeout,
};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

const MAX_RESULT_BYTES: u64 = 8 * 1024 * 1024;
const MAX_LOG_BYTES: u64 = 100 * 1024 * 1024;
const MAX_IMPORT_BYTES: u64 = 64 * 1024 * 1024;
const PREVIEW_BYTES: u64 = 512 * 1024;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum Query {
    List { source: Source },
    Read { source: Source, id: String },
    Attach { source: Source, id: String },
}

pub enum Output {
    Json(Value),
    Log { file: File, bytes: u64 },
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Source {
    ClaudeCode,
    Codex,
}

impl Source {
    fn name(self) -> &'static str {
        match self {
            Self::ClaudeCode => "claude-code",
            Self::Codex => "codex",
        }
    }

    fn relative<'a>(self, home: &Path, path: &'a Path) -> Option<&'a Path> {
        let relative = path.strip_prefix(home).ok()?;
        let roots: &[&str] = match self {
            Self::ClaudeCode => &[".claude/projects"],
            Self::Codex => &[".codex/sessions", ".codex/archived_sessions"],
        };
        (relative.extension()? == "jsonl" && roots.iter().any(|root| relative.starts_with(root)))
            .then_some(relative)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Candidate {
    path: PathBuf,
    mtime_ms: f64,
}

#[derive(Clone, PartialEq, Eq)]
struct Version {
    identity: (u64, u64),
    modified: SystemTime,
    bytes: u64,
}

impl Version {
    fn of(file: &std::fs::File) -> Result<Self> {
        let meta = file.metadata()?;
        ensure!(
            meta.is_file() && meta.len() <= MAX_LOG_BYTES,
            "Select a smaller log."
        );
        Ok(Self {
            identity: identity(file)?,
            modified: meta.modified()?,
            bytes: meta.len(),
        })
    }
}

struct Selection {
    relative: PathBuf,
    source: Source,
    user: String,
    scope: CancellationToken,
    version: Version,
}

impl Selection {
    fn open(&self, home: &Path) -> Result<std::fs::File> {
        let file = open_beneath(home, &self.relative)?;
        ensure!(
            Version::of(&file)? == self.version,
            "Select the changed session again."
        );
        Ok(file)
    }
}

type Selections = HashMap<String, Selection>;

pub struct LocalSessions {
    node: PathBuf,
    script: PathBuf,
    worker: Mutex<Selections>,
}

fn preview(home: &Path, source: Source, row: Candidate) -> Option<(Value, Version, PathBuf)> {
    let relative = source.relative(home, &row.path)?;
    let mut file = open_beneath(home, relative).ok()?;
    let version = Version::of(&file).ok()?;
    let mut head = Vec::new();
    Read::by_ref(&mut file)
        .take(PREVIEW_BYTES)
        .read_to_end(&mut head)
        .ok()?;
    if Version::of(&file).ok()? != version {
        return None;
    }
    Some((
        json!({"path":row.path,"mtimeMs":row.mtime_ms,"head":STANDARD.encode(head)}),
        version,
        relative.to_path_buf(),
    ))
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
        Self::new(
            node,
            project.join("apps/web/host/main/local-session-reader.ts"),
        )
    }

    fn new(node: PathBuf, script: PathBuf) -> Option<Self> {
        (node.is_file() && script.is_file()).then(|| Self {
            node,
            script,
            worker: Mutex::new(HashMap::new()),
        })
    }

    async fn parse(
        &self,
        home: &Path,
        source: Source,
        action: &str,
        mut input: impl AsyncRead + Unpin,
    ) -> Result<Value> {
        let mut command = crate::child_env::node(&self.node)?;
        // The parser must enumerate the same native home Rust will verify.
        // A launcher can supply a different shell home on Windows.
        command.env("HOME", home).arg("--max-old-space-size=256");
        #[cfg(windows)]
        command.env("USERPROFILE", home);
        if self
            .script
            .extension()
            .is_some_and(|extension| extension == "ts")
        {
            command.arg("--experimental-strip-types");
        }
        let mut child = command
            .arg(&self.script)
            .args([action, source.name()])
            .stdin(if action == "candidates" {
                Stdio::null()
            } else {
                Stdio::piped()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .context("reader_spawn")?;
        let stdin = child.stdin.take();
        let mut output = Vec::new();
        let mut stdout = child
            .stdout
            .take()
            .context("No session output pipe")?
            .take(MAX_RESULT_BYTES + 1);
        tokio::try_join!(
            async move {
                if let Some(mut stdin) = stdin {
                    tokio::io::copy(&mut input, &mut stdin)
                        .await
                        .context("reader_input")?;
                }
                Ok::<_, anyhow::Error>(())
            },
            async {
                stdout
                    .read_to_end(&mut output)
                    .await
                    .context("reader_output")
            }
        )?;
        ensure!(
            output.len() as u64 <= MAX_RESULT_BYTES,
            "The local session is too large to import."
        );
        if !child.wait().await?.success() {
            anyhow::bail!(match action {
                "candidates" => "reader_candidates",
                "list" => "reader_previews",
                _ => "reader_transcript",
            });
        }
        serde_json::from_slice(&output).context("reader_json")
    }

    async fn list(
        &self,
        source: Source,
        home: PathBuf,
        grants: &mut Selections,
        user: &str,
        scope: &CancellationToken,
    ) -> Result<Output> {
        let paths: Vec<Candidate> = serde_json::from_value(
            self.parse(&home, source, "candidates", tokio::io::empty())
                .await?,
        )?;
        let root = home.clone();
        let (heads, mut versions) = tokio::task::spawn_blocking(move || {
            let mut heads = Vec::new();
            let mut versions = HashMap::new();
            for row in paths.into_iter().take(24) {
                let path = row.path.clone();
                if let Some((value, version, relative)) = preview(&root, source, row) {
                    heads.push(value);
                    versions.insert(path, (version, relative));
                }
            }
            (serde_json::to_vec(&heads), versions)
        })
        .await?;
        let mut sessions = self.parse(&home, source, "list", &heads?[..]).await?;
        let rows = sessions
            .as_array_mut()
            .context("Invalid session previews")?;
        ensure!(
            rows.len() <= 8 && !scope.is_cancelled(),
            "Session list expired."
        );
        let mut next = Selections::new();
        for row in rows {
            let path = Path::new(row["path"].as_str().context("Missing session path")?);
            let (version, relative) = versions.remove(path).context("Unknown session path")?;
            let id = grants
                .iter()
                .find(|(_, g)| {
                    g.source == source
                        && g.relative == relative
                        && g.version == version
                        && g.user == user
                        && !g.scope.is_cancelled()
                })
                .map(|(id, _)| id.clone())
                .unwrap_or_else(|| Uuid::new_v4().to_string());
            row["id"] = json!(id);
            next.insert(
                id,
                Selection {
                    relative,
                    source,
                    user: user.into(),
                    scope: scope.clone(),
                    version,
                },
            );
        }
        grants.retain(|_, g| g.source != source && !g.scope.is_cancelled() && g.user == user);
        grants.extend(next);
        Ok(Output::Json(sessions))
    }

    pub async fn run(&self, query: Query, user: &str, scope: &CancellationToken) -> Result<Output> {
        timeout(Duration::from_secs(15), async {
            let home = dirs::home_dir().context("The user home is unavailable")?;
            let mut grants = self.worker.lock().await;
            let (source, id, attach) = match query {
                Query::List { source } => {
                    return self.list(source, home, &mut grants, user, scope).await;
                }
                Query::Read { source, id } => (source, id, false),
                Query::Attach { source, id } => (source, id, true),
            };
            let selected = grants
                .get(&id)
                .filter(|g| g.source == source && g.user == user && !g.scope.is_cancelled())
                .context("Select this session again.")?;
            let file = File::from_std(selected.open(&home)?);
            let bytes = selected.version.bytes;
            if attach {
                return Ok(Output::Log { file, bytes });
            }
            ensure!(
                bytes <= MAX_IMPORT_BYTES,
                "The session log is too large to import."
            );
            let result = self.parse(&home, source, "read", file.take(bytes)).await?;
            selected.open(&home)?;
            Ok(Output::Json(result))
        })
        .await
        .context("The local session reader timed out.")?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn candidate(path: &Path) -> Candidate {
        Candidate {
            path: path.to_owned(),
            mtime_ms: 1.,
        }
    }

    #[tokio::test]
    #[ignore = "requires the staged session reader and the bundled Node executable"]
    async fn staged_session_reader_uses_verified_home_and_native_pipes() -> Result<()> {
        let resources = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../.dev/tauri-stage")
            .canonicalize()?;
        let bundle = crate::child_env::runtime_bundle(&resources);
        #[cfg(windows)]
        assert!(
            matches!(bundle.components().next(), Some(std::path::Component::Prefix(prefix)) if matches!(prefix.kind(), std::path::Prefix::Disk(_)))
        );
        let reader = LocalSessions::from_bundle(&bundle).context("Missing reader")?;
        let dir = tempfile::Builder::new()
            .prefix("Desktop reader 日本 ")
            .tempdir()?;
        let home = dir.path().to_path_buf();
        let project = home.join(".claude/projects/Installed account 日");
        fs::create_dir_all(&project)?;
        let sample =
            br#"{"type":"user","message":{"role":"user","content":"Selected local test"}}"#;
        let path = project.join("session.jsonl");
        fs::write(&path, sample)?;
        let mut grants = Selections::new();
        let scope = CancellationToken::new();
        let Output::Json(items) = reader
            .list(
                Source::ClaudeCode,
                home.clone(),
                &mut grants,
                "user",
                &scope,
            )
            .await?
        else {
            unreachable!()
        };
        assert_eq!(items[0]["title"], "Selected local test");
        let grant = grants.get(items[0]["id"].as_str().unwrap()).unwrap();
        let selected = File::from_std(grant.open(&home)?);
        let transcript = reader
            .parse(&home, Source::ClaudeCode, "read", selected)
            .await?;
        assert_eq!(transcript["messages"].as_array().unwrap().len(), 1);
        Ok(())
    }

    #[test]
    fn only_preview_single_link_logs_for_the_selected_source() {
        let home = tempfile::tempdir().unwrap();
        let home = home.path();
        let folder = home.join(".codex/archived_sessions");
        fs::create_dir_all(&folder).unwrap();
        let log = folder.join("session.jsonl");
        fs::write(&log, "{}").unwrap();
        assert!(preview(home, Source::ClaudeCode, candidate(&log)).is_none());
        assert!(preview(home, Source::Codex, candidate(&log)).is_some());
        fs::hard_link(&log, home.join("linked.jsonl")).unwrap();
        assert!(preview(home, Source::Codex, candidate(&log)).is_none());
        let outside = home.join("sample.jsonl");
        fs::write(&outside, "{}").unwrap();
        assert!(
            preview(
                home,
                Source::Codex,
                candidate(&folder.join("../../sample.jsonl"))
            )
            .is_none()
        );
        #[cfg(unix)]
        {
            let alias = folder.join("symlink.jsonl");
            std::os::unix::fs::symlink(outside, &alias).unwrap();
            assert!(preview(home, Source::Codex, candidate(&alias)).is_none());
        }
    }

    #[test]
    fn require_a_new_selection_after_equal_length_replacement() {
        let home = tempfile::tempdir().unwrap();
        let home = home.path();
        let root = home.join(".claude/projects/folder 雪");
        fs::create_dir_all(&root).unwrap();
        let log = root.join("session.jsonl");
        fs::write(&log, "original").unwrap();
        let (_, version, relative) = preview(home, Source::ClaudeCode, candidate(&log)).unwrap();
        let selected = Selection {
            relative,
            version,
            user: "owner".into(),
            scope: CancellationToken::new(),
            source: Source::ClaudeCode,
        };
        selected.open(home).unwrap();
        fs::rename(&log, root.join("previous")).unwrap();
        fs::write(&log, "new data").unwrap();
        std::fs::File::options()
            .write(true)
            .open(log)
            .unwrap()
            .set_modified(selected.version.modified)
            .unwrap();
        assert!(selected.open(home).is_err());
    }
}
