use super::*;

fn answer(prompt: &str) -> Result<String> {
    println!("{prompt}");
    let mut line = String::new();
    std::io::stdin().read_line(&mut line)?;
    ensure!(!line.trim().is_empty(), "Fixture did not answer");
    Ok(line.trim().into())
}

#[test]
#[ignore = "Run with scripts/account.ts and its disposable API"]
fn account_flow() -> Result<()> {
    let root = std::env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing fixture")?;
    let api = Workspace::open(Path::new(&root))?;
    ensure!(api.same_profile(Path::new(&root))?);
    let browser = std::env::var_os("NGERTIIN_TEST_PASSKEY_BROWSER").is_some();
    if !browser {
        ensure!(api.providers()?.is_empty());
    }
    ensure!(session_expired(&api.security_status().unwrap_err()));
    let verify = |email: &str| -> Result<Login> {
        api.post("/auth/email/request-code", json!({"email":email}))?;
        let code = answer(&format!("inbox {email}"))?;
        api.authenticate(
            "/auth/email/verify-code",
            json!({"email":email,"code":code}),
        )
    };
    let Login::SignedIn(owner) = verify("owner@example.test")? else {
        anyhow::bail!("Unexpected challenge")
    };
    let owner_id = id(&owner["id"])?;
    ensure!(api.get("/teams/discoverable")?["teams"].is_array());
    let profile = api.change(
        Method::PATCH,
        "/auth/me",
        Some(json!({"name":"Tester","username":"tester","avatarURL":""})),
    )?;
    ensure!(profile["id"] == owner_id && profile["name"] == "Tester");
    let created = api.post("/teams", json!({"name":"Private lab"}))?;
    let team = id(&created["team"]["id"])?;
    crate::account::verify_sections(&api, team)?;
    let setup_path = format!("/agent/proactive?teamId={team}&locale=en");
    let setup = api.get(&setup_path)?;
    ensure!(setup["status"] == "setup" && setup["setupRuntimeId"].is_null());
    let channel = id(&setup["dmChannelId"])?;
    let reply = api.post(
        &format!("/agent/proactive/introduction?teamId={team}"),
        json!({
            "expectedChiefRevision":setup["chiefRevision"],
            "firstBot":{"name":"Mochi", "avatar":"pixel-v1:mochi:cat:peach:dot:idle:none:1:1"}
        }),
    )?;
    ensure!(reply["started"] == false);
    let saved = api.get(&setup_path)?;
    ensure!(saved["chiefName"] == "Mochi" && saved["dmChannelId"] == channel);
    let mut live = api.clone();
    live.select_scope(owner_id, team);
    ensure!(live.get("/teams/discoverable")?["teams"].is_array());
    ensure!(
        live.cached_chats(team)?
            .iter()
            .any(|v| v["sessionId"] == channel)
    );
    ensure!(live.cached_thread(team, channel)?["sessionId"] == channel);
    ensure!(live.visible_reads_fresh(Some(channel), None));
    let path = format!("/teams/{team}/invitations");
    let invitation = live.post(
        &path,
        json!({"inviteeEmail":"guest@example.test","role":"VIEWER"}),
    )?;
    ensure!(!live.visible_reads_fresh(Some(channel), None));
    let retired = live.clone();
    live.clear_scope();
    ensure!(retired.cached_chats(team).is_err());
    let invite = id(&invitation["invitation"]["id"])?;
    let Login::SignedIn(guest) = verify("guest@example.test")? else {
        anyhow::bail!("Unexpected challenge")
    };
    let guest_id = id(&guest["id"])?;
    ensure!(api.get("/invitations")?["invitations"][0]["id"] == invite);
    api.post(&format!("/invitations/{invite}/accept"), json!({}))?;
    ensure!(api.get("/teams")?["teams"][0]["role"] == "VIEWER");
    ensure!(
        api.post(&path, json!({"inviteeEmail":"peer@example.test"}))
            .is_err()
    );
    ensure!(
        api.get("/auth/accounts")?
            .as_array()
            .is_some_and(|accounts| accounts.len() == 2)
    );
    ensure!(api.post(&format!("/auth/accounts/{owner_id}"), json!({}))? == "switched");
    ensure!(api.get("/auth/me")?["id"] == owner_id);
    let members = format!("/teams/{team}/members");
    api.change(
        Method::PATCH,
        &format!("{members}/{guest_id}"),
        Some(json!({"role":"EDITOR"})),
    )?;
    ensure!(
        api.get(&members)?["members"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| m["id"] == guest_id && m["role"] == "EDITOR")
    );
    factor_management(&api, browser)?;
    api.sign_out()?;
    ensure!(api.get("/auth/accounts")?[0]["userInfo"]["id"] == guest_id);
    ensure!(api.post(&format!("/auth/accounts/{guest_id}"), json!({}))? == "switched");
    ensure!(api.get("/auth/sessions")?["sessions"][0]["current"] == true);
    api.post(&format!("/teams/{team}/leave"), json!({}))?;
    ensure!(
        api.get("/teams")?["teams"]
            .as_array()
            .is_some_and(Vec::is_empty)
    );
    ensure!(answer(&format!("near-expiry {guest_id}"))? == "done");
    ensure!(api.get("/auth/me")?["id"] == guest_id);
    let deadline = std::time::Instant::now() + Duration::from_secs(3);
    loop {
        let sessions = api.get("/auth/sessions")?;
        let current = &sessions["sessions"][0];
        ensure!(current["current"] == true);
        let time = |key: &str| -> Result<time::OffsetDateTime> {
            Ok(time::OffsetDateTime::parse(
                current[key].as_str().context("Missing session date")?,
                &time::format_description::well_known::Rfc3339,
            )?)
        };
        if time("expiresAt")? - time("createdAt")? == time::Duration::days(30) {
            break;
        }
        ensure!(
            std::time::Instant::now() < deadline,
            "Session was not renewed to its cap"
        );
        std::thread::sleep(Duration::from_millis(100));
    }
    std::thread::sleep(Duration::from_secs(6));
    ensure!(session_expired(&api.get("/auth/me").unwrap_err()));
    api.forget_expired()?;
    ensure!(api.workspace_cookies()?.is_empty());
    ensure!(matches!(verify("guest@example.test")?, Login::SignedIn(_)));
    api.change(Method::DELETE, "/auth/accounts", None)?;
    ensure!(session_expired(&api.get("/auth/me").unwrap_err()));
    let Login::Challenge(token) = verify("mfa@example.test")? else {
        anyhow::bail!("Expected challenge")
    };
    ensure!(session_expired(&api.get("/auth/me").unwrap_err()));
    let totp = json!({"mfaToken":token, "code":answer("totp")?});
    ensure!(matches!(
        api.authenticate("/auth/mfa/verify", totp)?,
        Login::SignedIn(_)
    ));
    api.sign_out()?;
    let Login::Challenge(token) = verify("mfa@example.test")? else {
        anyhow::bail!("Expected recovery challenge")
    };
    let body = json!({"mfaToken":token,"code":answer("recovery")?});
    ensure!(matches!(
        api.authenticate("/auth/mfa/verify", body.clone())?,
        Login::SignedIn(_)
    ));
    ensure!(api.authenticate("/auth/mfa/verify", body).is_err());
    ensure!(api.get("/auth/me")?["email"] == "mfa@example.test");
    ensure!(answer("revoke")? == "done");
    ensure!(session_expired(&api.get("/auth/me").unwrap_err()));
    api.forget_expired()?;
    ensure!(api.workspace_cookies()?.is_empty());
    println!("verified");
    Ok(())
}

fn helper(mode: &str, input: &[u8]) -> Result<std::process::Child> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let mut child = Command::new(std::env::var_os("NGERTIIN_TEST_BUN").context("Missing Bun")?)
        .args(["--no-env-file", "scripts/account.ts", mode])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    child
        .stdin
        .take()
        .context("Missing test pipe")?
        .write_all(input)?;
    Ok(child)
}

fn passkey_management(api: &Workspace, codes: &Value) -> Result<()> {
    use std::sync::atomic::{AtomicBool, Ordering};
    for cancel in [true, false] {
        let abort = Arc::new(AtomicBool::new(false));
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        let result = api.register_passkey(&abort, |href| {
            let mut child = helper(
                "--register",
                &serde_json::to_vec(&json!({"href":href,"cancel":cancel}))?,
            )?;
            let stop = abort.clone();
            std::thread::spawn(move || {
                let ok = child.wait().is_ok_and(|s| s.success());
                if !ok {
                    stop.store(true, Ordering::Relaxed);
                }
                let _ = tx.send(ok);
            });
            Ok(())
        });
        if cancel && result.is_err() && rx.recv_timeout(Duration::from_secs(20)).unwrap_or(false) {
            ensure!(
                api.security_status()?["passkeys"]
                    .as_array()
                    .is_some_and(Vec::is_empty)
            );
            continue;
        }
        result?;
        ensure!(
            !cancel && rx.recv_timeout(Duration::from_secs(20)).unwrap_or(false),
            "Registration failed"
        );
    }
    let listed = api.security_status()?;
    let key = listed["passkeys"][0]["id"]
        .as_str()
        .context("Passkey was not stored")?;
    let path = format!("/auth/mfa/passkeys/{key}");
    let denial = api
        .change(Method::DELETE, &path, Some(json!({"code":"invalid"})))
        .unwrap_err();
    ensure!(!session_expired(&denial));
    ensure!(api.security_status()?["passkeys"][0]["id"] == key);
    api.change(Method::DELETE, &path, Some(json!({"code":codes[1]})))?;
    ensure!(
        api.security_status()?["passkeys"]
            .as_array()
            .is_some_and(Vec::is_empty)
    );
    Ok(())
}

fn factor_management(api: &Workspace, browser: bool) -> Result<()> {
    ensure!(api.security_status()?["enabled"] == false);
    let setup = api.post("/auth/mfa/totp/setup", json!({}))?;
    let denied = api
        .post("/auth/mfa/totp/confirm", json!({"code":"invalid"}))
        .unwrap_err();
    ensure!(!session_expired(&denied) && api.security_status()?["enabled"] == false);
    let output = helper(
        "--confirm",
        setup["secret"]
            .as_str()
            .context("Missing setup key")?
            .as_bytes(),
    )?
    .wait_with_output()?;
    ensure!(output.status.success(), "Authenticator failed");
    let code = String::from_utf8(output.stdout)?;
    let enabled = api.post("/auth/mfa/totp/confirm", json!({"code":code}))?;
    let old = &enabled["recoveryCodes"];
    ensure!(api.security_status()?["recoveryCodesRemaining"] == 10);
    let replaced = api.post("/auth/mfa/recovery-codes", json!({"code":old[0]}))?;
    let codes = &replaced["recoveryCodes"];
    ensure!(codes.as_array().is_some_and(|items| items.len() == 10) && codes != old);
    let denied = api
        .post("/auth/mfa/disable", json!({"code":old[2]}))
        .unwrap_err();
    ensure!(!session_expired(&denied) && api.security_status()?["enabled"] == true);
    api.post("/auth/mfa/reauth", json!({"code":codes[0]}))?;
    if browser {
        passkey_management(api, codes)?;
    }
    api.post("/auth/mfa/disable", json!({"code":codes[2]}))?;
    ensure!(api.security_status()?["enabled"] == false);
    Ok(())
}
