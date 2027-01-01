//! Match the Tauri SSH join contract. Only the selected, already trusted host
//! receives the short-lived enrollment over stdin. Never render process output.
use super::*;
use std::{
    io::{Read, Write},
    process::{Command, Stdio},
    sync::Weak,
    time::Instant,
};

pub(super) struct Join(Arc<()>);

fn args(input: &str) -> Result<Vec<String>> {
    let input = input.trim();
    let (host, port) = input
        .split_once(':')
        .map_or((input, None), |(h, p)| (h, Some(p)));
    ensure!(
        input.len() <= 255
            && host
                .as_bytes()
                .first()
                .is_some_and(|b| b.is_ascii_alphanumeric() || *b == b'_')
            && host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_.@-".contains(&b)),
        "Invalid SSH host"
    );
    let mut args = [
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
    .map(String::from)
    .collect::<Vec<_>>();
    if let Some(port) = port {
        ensure!(
            port.len() <= 5
                && port.bytes().all(|b| b.is_ascii_digit())
                && port.parse::<u16>().is_ok_and(|p| p != 0),
            "Invalid SSH port"
        );
        args.extend(["-p".into(), port.into()]);
    }
    args.extend(["--".into(), host.into(), "sh -s".into()]);
    Ok(args)
}

fn join(api: &Workspace, target: &str, active: &Weak<()>) -> Result<()> {
    let options = args(target)?;
    ensure!(
        !api.fixture && active.strong_count() > 0,
        "SSH join unavailable"
    );
    enroll(api, options, active).map(|_| ())
}

fn enroll(api: &Workspace, options: Vec<String>, active: &Weak<()>) -> Result<String> {
    let response = api.post("/agent/devices/join-tokens", json!({"expiresInSec":300}))?;
    let token = string(&response["token"]);
    let secret = token.strip_prefix("nbj_").context("Invalid join token")?;
    ensure!(
        secret.len() == 43
            && secret
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b)),
        "Invalid join token"
    );
    let url = reqwest::Url::parse(
        response["apiUrl"]
            .as_str()
            .unwrap_or(api.conversation_origin()),
    )?;
    let origin = url.origin().ascii_serialization();
    ensure!(
        url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none()
            && origin
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_.:/-".contains(&b)),
        "Invalid join origin"
    );
    let script = format!(
        "NGERTIIN_API_URL='{origin}'\nNGERTIIN_JOIN_TOKEN='{token}'\n{}",
        include_str!("../../../../packages/desktop-core/src/ssh_join.sh")
    );
    let text = exchange(options, &script, active)?;
    text.lines()
        .filter_map(|line| line.strip_prefix("Device: "))
        .find(|key| id(&json!(key)).is_ok())
        .map(str::to_owned)
        .context("Join unconfirmed. Check Computers before retrying.")
}

fn exchange(options: Vec<String>, script: &str, active: &Weak<()>) -> Result<String> {
    ensure!(active.strong_count() > 0, "Join cancelled");
    #[cfg(not(windows))]
    let ssh = std::path::PathBuf::from("/usr/bin/ssh");
    #[cfg(windows)]
    let ssh =
        std::path::PathBuf::from(std::env::var_os("SystemRoot").context("OpenSSH unavailable")?)
            .join("System32/OpenSSH/ssh.exe");
    let mut child = Command::new(ssh)
        .args(options)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    // Drain stdout while OpenSSH runs. A verbose installer can otherwise fill
    // the OS pipe and stall before it sends the final confirmation.
    let stdout = child.stdout.take().context("SSH unavailable")?;
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        stdout.take(65537).read_to_string(&mut text)?;
        ensure!(text.len() <= 65536, "SSH response too large");
        Ok(text)
    });
    let entered = child
        .stdin
        .take()
        .context("SSH unavailable")?
        .write_all(script.as_bytes());
    let start = Instant::now();
    loop {
        if entered.is_err()
            || active.strong_count() == 0
            || start.elapsed() >= Duration::from_secs(100)
        {
            let _ = child.kill();
            let _ = child.wait();
            anyhow::bail!("SSH disconnected. Check the computer before retrying.")
        }
        if let Some(status) = child.try_wait()? {
            ensure!(
                status.success(),
                "Could not join. Verify the known host, key and network."
            );
            return reader
                .join()
                .map_err(|_| anyhow::anyhow!("SSH read failed"))?;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

pub(super) fn tools(s: &State, p: &Palette) -> El {
    let c = &s.code_workspace;
    let mut root=col().w_full().gap(4.).child(label(tr("Add a computer over SSH"),14.,600.,p.ink))
        .child(label(tr("Installs the Ngertiin CLI and starts the agent on a trusted host using your SSH key."),12.,400.,p.muted).wrap());
    if c.join.is_some() {
        return root.child(p.button("Cancel SSH join", |s| {
            s.code_workspace.join = None;
            s.notice = "Join stopped locally. Check the remote host before retrying.".into();
        }));
    }
    root = root.child(
        controls()
            .child(field(
                s,
                p,
                "ssh-host",
                "user@host:port",
                |c| &c.host,
                |c| &mut c.host,
            ))
            .child(p.primary(
                "Install and join",
                args(&c.host.text).is_ok() && s.api.as_ref().is_some_and(|a| !a.fixture),
                |s| {
                    let (Some(api), Some(handle)) = (s.api.clone(), s.handle.clone()) else {
                        return;
                    };
                    let target = s.code_workspace.host.text.clone();
                    let guard = Arc::new(());
                    let scope = Arc::downgrade(&guard);
                    s.code_workspace.join = Some(Join(guard));
                    std::thread::spawn(move || {
                        let result = join(&api, &target, &scope);
                        handle.update(move |s, _| {
                            if !s
                                .code_workspace
                                .join
                                .as_ref()
                                .is_some_and(|j| scope.ptr_eq(&Arc::downgrade(&j.0)))
                            {
                                return;
                            }
                            s.code_workspace.join = None;
                            match result {
                                Ok(()) => {
                                    s.notice =
                                        "Computer joined. Refresh to see available runtimes.".into()
                                }
                                Err(e) if client::session_expired(&e) => s.expire_session(),
                                Err(e) => s.notice = e.to_string(),
                            }
                        })
                    });
                },
            )),
    );
    root
}

#[test]
fn ssh_hosts_never_become_options_or_commands() {
    let args_ok = args("vito@build:2222").unwrap();
    assert_eq!(
        &args_ok[args_ok.len() - 5..],
        ["-p", "2222", "--", "vito@build", "sh -s"]
    );
    for host in [
        "-V",
        "x -A",
        "host:0",
        "foo:70000",
        "a;touch b",
        "",
        "user@box:1:22",
    ] {
        assert!(args(host).is_err())
    }
}

#[test]
#[ignore = "Requires NGERTIIN_TEST_SSH_HOST set to a trusted Linux host"]
fn linux_ssh_transport() -> Result<()> {
    let host = std::env::var("NGERTIIN_TEST_SSH_HOST")?;
    let active = Arc::new(());
    let session = Arc::downgrade(&active);
    let output = exchange(
        args(&host)?,
        r#"set -eu
test "$(uname -s)" = Linux
umask 077
scratch=$(mktemp -d)
trap 'rm -f "$scratch/check"; rmdir "$scratch"' EXIT
printf 'Rune · 雪' > "$scratch/check"
test "$(cat "$scratch/check")" = 'Rune · 雪'
printf 'ready\n'
"#,
        &session,
    )?;
    ensure!(output.trim() == "ready");
    drop(active);
    assert!(exchange(args(&host)?, "exit 0", &session).is_err());
    Ok(())
}

#[test]
#[ignore = "Requires a disposable HTTPS workspace, Linux release and private remote test directory"]
fn linux_ssh_enrollment() -> Result<()> {
    use std::{env, path::Path};
    let mut api = Workspace::open(Path::new(&env::var("NGERTIIN_RUNE_FIXTURE")?))?;
    let root = env::var("NGERTIIN_TEST_SSH_HOME")?;
    let suffix = root
        .strip_prefix("/tmp/ngertiin-rune67.")
        .context("Expected a private Linux test directory")?;
    ensure!(suffix.len() == 8 && suffix.bytes().all(|b| b.is_ascii_alphanumeric()));
    let mut options = args(&env::var("NGERTIIN_TEST_SSH_HOST")?)?;
    // The installer and agent share only a fresh home and the test API's public CA.
    *options.last_mut().unwrap() = format!(
        "set -eu; umask 077; cd {root}; mkdir home; cd home; exec env -i HOME={root}/home PATH={root}/bin:/usr/bin:/bin NODE_EXTRA_CA_CERTS={root}/ca.pem CURL_CA_BUNDLE={root}/ca.pem NGERTIIN_LOCAL_RUNTIME_DIR={root}/runtime sh -s"
    );
    let email = "ssh@example.test";
    api.post("/auth/email/request-code", json!({"email":email}))?;
    let mut code = String::new();
    std::io::stdin().read_line(&mut code)?;
    let owner = api.login(email, code.trim())?;
    let created = api.post("/teams", json!({"name":"SSH lab"}))?;
    let team = id(&created["team"]["id"])?;
    api.select_scope(id(&owner["id"])?, team);
    let path = format!("/agent/devices?teamId={team}");
    let before = api.get(&path)?;
    ensure!(
        before["devices"].as_array().is_some_and(Vec::is_empty),
        "Expected a fresh account"
    );
    let guard = Arc::new(());
    let device = enroll(&api, options, &Arc::downgrade(&guard))?;
    let status = || -> Result<Option<bool>> {
        let data = api.get(&path)?;
        Ok(data["devices"]
            .as_array()
            .context("Missing devices")?
            .iter()
            .find(|d| d["deviceId"] == device)
            .map(|d| d["online"] == true))
    };
    let start = Instant::now();
    while status()? != Some(true) {
        ensure!(
            start.elapsed() < Duration::from_secs(40),
            "Enrolled device did not connect"
        );
        std::thread::sleep(Duration::from_millis(500));
    }
    println!("Verified Linux CLI installation, enrollment and online device identity");
    let removed = api.change(
        reqwest::Method::DELETE,
        &format!("/agent/devices/{device}"),
        None,
    )?;
    ensure!(removed["ok"] == true && status()?.is_none());
    std::thread::sleep(Duration::from_secs(2));
    ensure!(status()?.is_none(), "The forgotten device reappeared");
    println!("Verified owner removal and no automatic re-enrollment");
    Ok(())
}
