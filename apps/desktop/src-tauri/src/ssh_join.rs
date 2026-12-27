use regex::Regex;
use serde::{Deserialize, Serialize};
use std::{
    io,
    process::Stdio,
    sync::{LazyLock, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    process::Command,
};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

const TIMEOUT: Duration = Duration::from_secs(100);
const OUTPUT_LIMIT: u64 = 64 * 1024;

#[derive(Deserialize)]
pub struct Request {
    pub id: Uuid,
    pub host: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinToken {
    pub token: String,
    pub api_url: Option<String>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum JoinResult {
    Joined {
        ok: bool,
        #[serde(rename = "deviceId")]
        device_id: String,
    },
    Failed {
        ok: bool,
        problem: &'static str,
    },
}

impl JoinResult {
    pub fn failed(problem: &'static str) -> Self {
        Self::Failed { ok: false, problem }
    }
}

#[derive(Default)]
pub struct SshJoins(Mutex<Option<(Uuid, CancellationToken)>>);

pub struct ActiveJoin<'a> {
    joins: &'a SshJoins,
    pub cancelled: CancellationToken,
}

impl Drop for ActiveJoin<'_> {
    fn drop(&mut self) {
        *self.joins.0.lock().expect("SSH join state") = None;
    }
}

impl SshJoins {
    pub fn begin(&self, id: Uuid, shutdown: &CancellationToken) -> Option<ActiveJoin<'_>> {
        let mut active = self.0.lock().expect("SSH join state");
        if active.is_some() || shutdown.is_cancelled() {
            return None;
        }
        let cancelled = shutdown.child_token();
        *active = Some((id, cancelled.clone()));
        Some(ActiveJoin {
            joins: self,
            cancelled,
        })
    }

    pub fn cancel(&self, id: Uuid) {
        let active = self.0.lock().expect("SSH join state");
        if let Some((owner, run)) = active.as_ref()
            && *owner == id
        {
            run.cancel();
        }
    }
}

// The host syntax and stdin transport follow electron/main/ssh-join-core.ts.
pub fn ssh_args(target: &str) -> Option<Vec<String>> {
    static TARGET: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^([A-Za-z0-9_][A-Za-z0-9_.@-]*)(?::([0-9]{1,5}))?$").unwrap()
    });
    let target = target.trim();
    if target.len() > 255 {
        return None;
    }
    let matched = TARGET.captures(target)?;
    let mut args: Vec<String> = [
        "-oBatchMode=yes",
        "-oConnectTimeout=15",
        "-oStrictHostKeyChecking=yes",
        "-oForwardAgent=no",
        "-oClearAllForwardings=yes",
        "-oPermitLocalCommand=no",
        "-oControlMaster=no",
        "-oControlPath=none",
    ]
    .into_iter()
    .map(str::to_owned)
    .collect();
    if let Some(port) = matched.get(2) {
        let port = port.as_str().parse::<u16>().ok().filter(|p| *p > 0)?;
        args.extend(["-p".into(), port.to_string()]);
    }
    args.extend(["--".into(), matched[1].to_owned(), "sh -s".into()]);
    Some(args)
}

pub fn join_script(join: JoinToken, origin: &str) -> Option<String> {
    let token = join.token;
    let secret = token.strip_prefix("nbj_")?;
    if secret.len() != 43
        || !secret
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
    {
        return None;
    }
    let url = url::Url::parse(join.api_url.as_deref().unwrap_or(origin)).ok()?;
    let api = url.as_str().trim_end_matches('/');
    if !(url.scheme() == "https"
        || (url.scheme() == "http" && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
        || !api
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_.:/-".contains(&c))
    {
        return None;
    }
    Some(format!(
        "NGERTIIN_API_URL='{api}'\nNGERTIIN_JOIN_TOKEN='{token}'\n{}",
        include_str!("ssh_join.sh")
    ))
}

async fn output(reader: impl AsyncRead + Unpin) -> io::Result<String> {
    let mut bytes = Vec::new();
    reader
        .take(OUTPUT_LIMIT + 1)
        .read_to_end(&mut bytes)
        .await?;
    if bytes.len() as u64 > OUTPUT_LIMIT {
        return Err(io::Error::other("SSH join output exceeded its limit"));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

pub async fn run(args: Vec<String>, script: String, cancelled: &CancellationToken) -> JoinResult {
    #[cfg(unix)]
    let mut ssh = Command::new("/usr/bin/ssh");
    #[cfg(windows)]
    let mut ssh = {
        let path = std::env::var_os("SystemRoot")
            .map(std::path::PathBuf::from)
            .map(|dir| dir.join("System32/OpenSSH/ssh.exe"));
        let Some(path) = path.filter(|p| p.is_file()) else {
            return JoinResult::failed("no-ssh");
        };
        let mut ssh = Command::new(path);
        ssh.creation_flags(0x08000000);
        ssh
    };
    ssh.args(args);
    let work = tokio::time::timeout(TIMEOUT, execute(ssh, script));
    tokio::select! {
        biased;
        _ = cancelled.cancelled() => JoinResult::failed("failed"),
        result = work => result.unwrap_or_else(|_| JoinResult::failed("unreachable")),
    }
}

async fn execute(mut ssh: Command, script: String) -> JoinResult {
    let mut child = match ssh
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
    {
        Ok(child) => child,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return JoinResult::failed("no-ssh");
        }
        Err(_) => return JoinResult::failed("failed"),
    };
    let mut stdin = child.stdin.take().expect("SSH stdin");
    // A rejected connection can close stdin before reading the script.
    let _ = stdin.write_all(script.as_bytes()).await;
    drop(stdin);
    let stdout = output(child.stdout.take().expect("SSH stdout"));
    let stderr = output(child.stderr.take().expect("SSH stderr"));
    let Ok((status, stdout, stderr)) = tokio::try_join!(child.wait(), stdout, stderr) else {
        return JoinResult::failed("failed");
    };
    if status.success()
        && let Some(device_id) = stdout.lines().find_map(|line| {
            let id = line.strip_prefix("Device: ")?;
            (!id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-')))
            .then(|| id.to_owned())
        })
    {
        return JoinResult::Joined {
            ok: true,
            device_id,
        };
    }
    let stderr = stderr.to_ascii_lowercase();
    JoinResult::failed(match status.code() {
        Some(255)
            if stderr.contains("host key verification failed")
                || stderr.contains("remote host identification has changed") =>
        {
            "host-key"
        }
        Some(255)
            if stderr.contains("permission denied")
                || stderr.contains("too many authentication failures") =>
        {
            "auth"
        }
        Some(255) => "unreachable",
        _ => "failed",
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "Use tests/native/test-ssh.sh or test-ssh-windows.ts with the disposable target."]
    async fn openssh_to_disposable_unix() -> anyhow::Result<()> {
        use std::{env, fs, path::PathBuf};
        let root = PathBuf::from(env::var("NGERTIIN_TEST_SSH")?);
        let port = env::var("NGERTIIN_TEST_SSH_PORT")?.parse::<u16>()?;
        let mut args = ssh_args(&format!("127.0.0.1:{port}")).unwrap();
        args.splice(
            0..0,
            [
                "-F".to_owned(),
                root.join("client_config").to_string_lossy().into_owned(),
            ],
        );
        let signal = CancellationToken::new();
        let result = run(args.clone(), "exit 1\n".into(), &signal).await;
        assert!(matches!(
            result,
            JoinResult::Failed {
                problem: "host-key",
                ..
            }
        ));
        let key = fs::read_to_string(root.join("host.pub"))?;
        fs::write(root.join("known"), format!("[127.0.0.1]:{port} {key}"))?;
        // Exercise the real bootstrap over SSH, including the selected API
        // origin. The installer only writes a disposable test agent.
        let service = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let origin = format!("http://{}", service.local_addr()?);
        let routes = axum::Router::new().route(
            "/cli/install",
            axum::routing::get(|| async {
                r#"set -eu
case "$HOME" in */.ngertiin-ssh-*/remote) ;; *) exit 1;; esac
mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/ngertiin" <<'AGENT'
#!/bin/sh
set -eu
test "$1" = agent
test "${#NGERTIIN_JOIN_TOKEN}" = 47
mkdir -p "$HOME/.local/share/ngertiin/agent"
echo '{"deviceId":"test-remote"}' >"$HOME/.local/share/ngertiin/agent/device-credential.json"
AGENT
chmod 700 "$HOME/.local/bin/ngertiin"
"#
            }),
        );
        let server = tokio::spawn(async move { axum::serve(service, routes).await });
        let script = join_script(token(None), &origin).unwrap();
        let result = run(args.clone(), script, &signal).await;
        server.abort();
        match result {
            JoinResult::Joined { device_id, .. } => assert_eq!(device_id, "test-remote"),
            JoinResult::Failed { problem, .. } => {
                anyhow::bail!("Loopback bootstrap failed: {problem}")
            }
        }
        tokio::join!(
            async {
                tokio::time::sleep(Duration::from_millis(450)).await;
                signal.cancel()
            },
            async {
                let result = run(args, "sleep 2\necho 'Device: too-late'\n".into(), &signal).await;
                assert!(
                    signal.is_cancelled()
                        && matches!(
                            result,
                            JoinResult::Failed {
                                problem: "failed",
                                ..
                            }
                        )
                );
            },
        );
        Ok(())
    }

    fn token(api_url: Option<&str>) -> JoinToken {
        JoinToken {
            token: format!("nbj_{}", "A".repeat(43)),
            api_url: api_url.map(str::to_owned),
        }
    }

    #[test]
    fn validates_ssh_target_and_places_it_after_option_terminator() {
        let args = ssh_args(" me@build.lan:2222 ").unwrap();
        assert_eq!(
            &args[args.len() - 5..],
            ["-p", "2222", "--", "me@build.lan", "sh -s"]
        );
        assert!(args.contains(&"-oStrictHostKeyChecking=yes".to_owned()));
        for target in [
            "-oProxyCommand=x",
            "me@host;ls",
            "host:0",
            "host:65536",
            "a b",
        ] {
            assert!(ssh_args(target).is_none(), "{target}");
        }
    }

    #[test]
    fn uses_selected_server_if_no_public_origin_and_rejects_shell_input() {
        let script = join_script(token(None), "https://self-hosted.example").unwrap();
        assert!(script.starts_with("NGERTIIN_API_URL='https://self-hosted.example'\n"));
        assert!(script.contains("NGERTIIN_JOIN_TOKEN='nbj_"));
        assert!(
            join_script(
                token(Some("https://me:pass@example.test")),
                "https://app.test"
            )
            .is_none()
        );
        assert!(join_script(token(Some("https://app.test/;ls")), "https://app.test").is_none());
        let mut invalid = token(None);
        invalid.token.push('\'');
        assert!(join_script(invalid, "https://app.test").is_none());
    }

    #[test]
    fn cancellation_matches_run_id_and_shutdown() {
        let joins = SshJoins::default();
        let shutdown = CancellationToken::new();
        let id = Uuid::new_v4();
        let active = joins.begin(id, &shutdown).unwrap();
        let other = Uuid::new_v4();
        assert!(joins.begin(other, &shutdown).is_none());
        joins.cancel(other);
        assert!(!active.cancelled.is_cancelled());
        joins.cancel(id);
        assert!(active.cancelled.is_cancelled());
        drop(active);
        let next = joins.begin(other, &shutdown).unwrap();
        shutdown.cancel();
        assert!(next.cancelled.is_cancelled());
    }

    #[tokio::test]
    async fn reads_device_id_from_ssh_stdout_and_caps_output() {
        #[cfg(windows)]
        let mut fixture = Command::new("powershell.exe");
        #[cfg(windows)]
        fixture.args([
            "-NoProfile",
            "-Command",
            "if ([Console]::ReadLine() -eq 'one-time') { 'Device: device-1' }",
        ]);
        #[cfg(unix)]
        let mut fixture = Command::new("/bin/sh");
        #[cfg(unix)]
        fixture.args([
            "-c",
            "read -r input; [ \"$input\" = one-time ] && printf 'Device: device-1\\n'",
        ]);
        let response = serde_json::to_value(execute(fixture, "one-time\n".into()).await).unwrap();
        assert_eq!(
            response,
            serde_json::json!({"ok": true, "deviceId": "device-1"})
        );
        assert!(output(tokio::io::repeat(b'x')).await.is_err());
    }
}
