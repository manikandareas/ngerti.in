use super::*;
use crate::{
    desktop_session::DesktopSession,
    gateway,
    log::Log,
    profile::{Profile, RuntimePaths, prepare_home},
};
use reqwest::Client;
use std::sync::Arc;
use uuid::Uuid;

#[test]
fn heartbeat_cannot_unlock_a_device() {
    assert!(!Action::Heartbeat.opens_device());
    assert!(Action::Check.opens_device());
    assert!(Action::Save.opens_device());
}

#[test]
fn same_device_requires_opt_in_and_cannot_override_dedicated_mode() {
    let local = approved_url("https://127.0.0.1:9443/login").unwrap();
    let remote = approved_url("https://portal.example/login").unwrap();
    assert_eq!(login_mode(false, true, &remote), None);
    assert_eq!(login_mode(true, true, &remote), Some(LoginMode::Dedicated));
    assert_eq!(login_mode(false, false, &local), None);
    assert_eq!(login_mode(false, true, &local), Some(LoginMode::SameDevice));
    assert_eq!(login_mode(true, true, &local), Some(LoginMode::Dedicated));
    assert_eq!(login_mode(true, false, &local), Some(LoginMode::Dedicated));
}

#[test]
fn metadata_only_bridge() {
    let input = json!({"action":"save","teamId":"a".repeat(24),"userId":"owner",
        "entry":{"loginUrl":"https://site.invalid/login","name":"Portal"}});
    let command: Command = serde_json::from_value(input.clone()).unwrap();
    assert!(usable(&command.entry.unwrap()));
    for key in [
        "username", "password", "otp", "script", "selector", "proof", "cookie",
    ] {
        let mut malicious = input.clone();
        malicious["entry"][key] = json!("forbidden");
        assert!(serde_json::from_value::<Command>(malicious).is_err());
    }
    for action in [
        "read", "reveal", "copy", "fill", "export", "approve", "claim",
    ] {
        let mut malicious = input.clone();
        malicious["action"] = json!(action);
        assert!(serde_json::from_value::<Command>(malicious).is_err());
    }
}

#[test]
fn computer_use_revokes_even_after_the_lease_ends() {
    let control = crate::local_runtime::CuaControl::default();
    let before = control.input_epoch().unwrap();
    control.set_active(true);
    assert_eq!(control.input_epoch(), None);
    control.set_active(false);
    assert_ne!(control.input_epoch(), Some(before));
}

fn endpoints() -> (Url, Url) {
    let api = Url::parse(&std::env::var("NGERTIIN_WEBSITE_PROBE_API").unwrap()).unwrap();
    let site = approved_url(&std::env::var("NGERTIIN_PROTECTED_REPORT_URL").unwrap()).unwrap();
    assert_eq!(site.host_str(), Some("127.0.0.1"));
    assert_eq!(api.host_str(), Some("127.0.0.1"));
    (api, site)
}

async fn mode(api: &Url, name: &str) -> Value {
    let url = api.join(&format!("/probe?mode={name}")).unwrap();
    let response = Client::builder()
        .no_proxy()
        .build()
        .unwrap()
        .get(url)
        .send()
        .await
        .unwrap();
    response.json().await.unwrap()
}

fn login(site: &Url) -> Login {
    Login {
        login_url: site.to_string(),
        username: format!("ngertiin-fixture-user-{}@example.invalid", Uuid::new_v4()),
        password: format!("ngertiin-fixture-password-{}", Uuid::new_v4()),
    }
}

#[tokio::test]
#[ignore = "Requires a disposable TLS fixture and an unlocked native test store."]
async fn adapter_cases() {
    let _cleanup = store::probe::Cleanup;
    let (api, site) = endpoints();
    let profile = Uuid::new_v4().to_string();
    let scope = store::digest(format!("fixture\0owner\0team\0{profile}"));
    let vault = Vault::open("fixture", "owner", "team", &profile).unwrap();
    let item = Item {
        id: profile.clone(),
        version: 1,
        slot: Uuid::new_v4().to_string(),
    };
    vault.stage(&item, &login(&site)).unwrap();
    let before = mode(&api, "ok").await;
    for name in ["ambiguous", "redirect", "frame", "port", "script"] {
        mode(&api, name).await;
        assert!(Portal::inspect(site.clone()).await.is_none());
    }
    let after = mode(&api, "ok").await;
    assert_eq!(before["submissions"], after["submissions"]);
    for (name, status, count) in [
        ("wrong", "failed", 1),
        ("lost", "unknown", 1),
        ("post-redirect", "unknown", 1),
        ("otp", "completed", 1),
        ("captcha", "verification_required", 1),
        ("split", "completed", 2),
        ("echo", "unknown", 1),
        ("refused", "failed", 0),
    ] {
        let operation = Uuid::new_v4().to_string();
        let first = mode(&api, name).await;
        let submit = || async {
            Portal::inspect(site.clone())
                .await
                .unwrap()
                .submit(
                    &vault,
                    &item,
                    &operation,
                    || async { name != "refused" },
                    || async {
                        Some(zeroize::Zeroizing::new(format!(
                            "ngertiin-fixture-code-{}",
                            Uuid::new_v4()
                        )))
                    },
                )
                .await
                .unwrap()
        };
        let result = json!(submit().await);
        assert_eq!(result["status"], status, "{name}");
        assert_eq!(json!(submit().await), result);
        let last = mode(&api, name).await;
        assert_eq!(
            last["submissions"].as_u64().unwrap() - first["submissions"].as_u64().unwrap(),
            count
        );
        assert_eq!(last["leaks"], 0);
        vault.forget_receipt(&operation).unwrap();
    }
    // Revoking the grant while the Keychain read runs sends nothing. Revoking
    // after a username step never sends the password, and cannot replay either step.
    for (name, allowed_checks, expected_posts) in [("ok", 1, 0), ("split", 2, 1), ("otp", 2, 1)] {
        let before = mode(&api, name).await;
        let checks = std::sync::atomic::AtomicUsize::new(0);
        let operation = Uuid::new_v4().to_string();
        for _ in 0..2 {
            let outcome = Portal::inspect(site.clone())
                .await
                .unwrap()
                .submit(
                    &vault,
                    &item,
                    &operation,
                    || async {
                        checks.fetch_add(1, std::sync::atomic::Ordering::SeqCst) < allowed_checks
                    },
                    || async { panic!("verification must not open after revocation") },
                )
                .await
                .unwrap();
            assert!(matches!(outcome, Outcome::Failed | Outcome::Unknown));
        }
        let after = mode(&api, name).await;
        assert_eq!(
            after["submissions"].as_u64().unwrap() - before["submissions"].as_u64().unwrap(),
            expected_posts
        );
        assert_eq!(after["codeChecks"], before["codeChecks"]);
        assert_eq!(after["reports"], before["reports"]);
    }
    let before = mode(&api, "ok").await;
    let operation = Uuid::new_v4().to_string();
    let go = || async {
        Portal::inspect(site.clone())
            .await
            .unwrap()
            .submit(
                &vault,
                &item,
                &operation,
                || async { true },
                || async { None },
            )
            .await
            .unwrap()
    };
    let _ = tokio::join!(go(), go());
    let after = mode(&api, "ok").await;
    assert_eq!(
        after["submissions"].as_u64().unwrap() - before["submissions"].as_u64().unwrap(),
        1
    );
    assert_eq!(after["codeChecks"], 1);
    vault.forget_receipt(&operation).unwrap();
    store::remove(&vault.key(&item)).unwrap();
    store::remove(&format!("device-{scope}")).unwrap();
}

#[tokio::test]
#[ignore = "Requires the local API, disposable database and TLS fixture."]
async fn desktop_to_application() {
    let _cleanup = store::probe::Cleanup;
    let (api, site) = endpoints();
    let initial = mode(&api, "ok").await;
    let team = initial["teamId"].as_str().unwrap();
    let owner = initial["userId"].as_str().unwrap();
    let resumed = std::env::var("NGERTIIN_PROBE_REOPEN").ok();
    let profile_id = resumed
        .as_ref()
        .map_or_else(Uuid::new_v4, |value| Uuid::parse_str(value).unwrap());
    let home = std::env::temp_dir().join(format!("ngertiin-keychain-probe-{profile_id}"));
    prepare_home(&home).unwrap();
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let origin = api.origin().ascii_serialization();
    let profile: Profile = serde_json::from_value(json!({"version":2,"managerId":Uuid::new_v4(),
        "serverOrigin":origin,"projectRoot":home,"uiPort":port}))
    .unwrap();
    let paths = RuntimePaths {
        assets: home.join("web"),
        packaged: false,
    };
    let app = DesktopSession::new(profile, paths, Log::new(&home, vec![])).unwrap();
    let gateway = gateway::start(Arc::clone(&app), None, &home).await.unwrap();
    let cookie = HeaderValue::from_static("ngertiin_session=disposable");
    let state = &gateway.state;
    assert_eq!(
        workspace_account_id(state, cookie.clone()).await.unwrap(),
        owner
    );
    let reopen = || Desk {
        input_epoch: state.cua.input_epoch().unwrap(),
        state,
        cookie: cookie.clone(),
        team_id: team.to_owned(),
        indonesian: false,
        vault: Vault::open(&origin, owner, team, home.to_str().unwrap()).unwrap(),
    };
    let desk = reopen();
    let get = |path: &str| {
        let path = format!("/teams/{team}/{path}");
        let c = cookie.clone();
        async move {
            workspace_json::<Value>(state, Method::GET, &path, StatusCode::OK, c, None)
                .await
                .unwrap()
        }
    };
    let answer = |path: String, body: Value| {
        let c = cookie.clone();
        async move {
            workspace_json::<Value>(
                state,
                Method::POST,
                &format!("/teams/{team}/{path}"),
                StatusCode::OK,
                c,
                Some(body),
            )
            .await
            .unwrap()
        }
    };
    let ask = || async {
        let data: Value = app
            .remote
            .client
            .post(api.join("/ask").unwrap())
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        data["id"].as_str().unwrap().to_string()
    };
    let inspected = Portal::inspect(site.clone()).await.unwrap();
    let batch = || async {
        desk.post::<Batch>("website-credentials/sync",
            json!({"state":"ready","portal":{"loginUrl":site.as_str(),"document":inspected.document}})).await.unwrap()
    };
    let initial_batch = batch().await;
    if resumed.is_some() {
        // A fresh process recovers only the profile ID and the fixture endpoints.
        // The device proof, login and pending grant must come from storage.
        let grant = initial_batch.grant.unwrap();
        assert_eq!(desk.vault.present(&initial_batch.inspect[0]), Ok(true));
        desk.execute(grant, &inspected, LoginMode::Dedicated, || async { true })
            .await
            .unwrap();
        assert!(batch().await.grant.is_none());
        gateway.shutdown.cancel();
        return;
    }
    let key = DeviceCache::key(&cookie, owner, team);
    *state.website_device.0.lock().unwrap() = Some((key.clone(), desk.vault.clone()));
    let cached = state.website_device.get(&key).unwrap();
    assert!(Arc::ptr_eq(&cached.proof, &desk.vault.proof));
    for other in [
        DeviceCache::key(&cookie, "other", team),
        DeviceCache::key(&cookie, owner, "other"),
        DeviceCache::key(&HeaderValue::from_static("other"), owner, team),
    ] {
        assert!(state.website_device.get(&other).is_none());
    }
    state.website_device.clear();
    assert!(state.website_device.get(&key).is_none());
    let plain = desk.run(None, Action::Check).await.unwrap();
    let status: Value =
        serde_json::from_slice(&to_bytes(plain.into_body(), 4096).await.unwrap()).unwrap();
    assert_eq!(status["state"], "ready");
    assert!(status["protectedUrl"].is_null());
    desk.save(
        Entry {
            id: None,
            revision: None,
            login_url: site.to_string(),
            name: "Portal".to_owned(),
        },
        login(&site),
    )
    .await
    .unwrap();
    let current = batch().await;
    let item = &current.inspect[0];
    assert_eq!(reopen().vault.present(item), Ok(true));
    let id = ask().await;
    answer(access_path(&id, "deny").unwrap(), json!({"revision":1})).await;
    assert!(batch().await.grant.is_none());
    assert_eq!(
        mode(&api, "ok").await["submissions"],
        initial["submissions"]
    );
    let next = ask().await;
    let review = get("credential-access").await;
    assert_eq!(review["requests"][0]["id"], next);
    let selection =
        json!({"revision":1,"credentialId":item.id,"version":item.version,"credentialRevision":1});
    answer(access_path(&next, "approve").unwrap(), selection).await;
    assert!(batch().await.grant.is_some());
    // Use the same signed test executable, but a new process and in-memory client.
    // Never pass a device proof, website secret, grant, or session to the child.
    let name = std::thread::current().name().unwrap().to_owned();
    let child = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", &name, "--ignored", "--test-threads=1"])
        .env("NGERTIIN_PROBE_REOPEN", profile_id.to_string())
        .status()
        .unwrap();
    assert!(child.success());
    let after = mode(&api, "ok").await;
    assert_eq!(
        after["submissions"].as_u64().unwrap() - initial["submissions"].as_u64().unwrap(),
        1
    );
    assert_eq!(
        after["reports"].as_u64().unwrap() - initial["reports"].as_u64().unwrap(),
        1
    );
    assert!(batch().await.grant.is_none());
    // A successful login, even in the same conversation, grants nothing
    // to a later operation. Deny the fresh request after the process restart.
    let later = ask().await;
    assert_ne!(next, later);
    assert!(batch().await.grant.is_none());
    answer(access_path(&later, "deny").unwrap(), json!({"revision":1})).await;
    assert!(batch().await.grant.is_none());
    let denied = mode(&api, "ok").await;
    assert_eq!(denied["submissions"], after["submissions"]);
    assert_eq!(denied["reports"], after["reports"]);
    let events = get("website-credentials/activity/export").await;
    let completed = events["events"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["action"] == "completed")
        .unwrap();
    let operation = completed["operationId"].as_str().unwrap();
    workspace_json::<Value>(
        state,
        Method::DELETE,
        &format!("/teams/{team}/website-credentials/{}", item.id),
        StatusCode::OK,
        cookie.clone(),
        Some(json!({"revision":1})),
    )
    .await
    .unwrap();
    assert_eq!(batch().await.cleanup.len(), 1);
    reopen().run(None, Action::Check).await.unwrap();
    assert_eq!(desk.vault.present(item), Ok(false));
    assert_eq!(get("website-credentials").await["credentials"], json!([]));
    desk.vault.forget_receipt(operation).unwrap();
    let scope = store::digest(format!("{origin}\0{owner}\0{team}\0{}", home.display()));
    store::remove(&format!("device-{scope}")).unwrap();
    gateway.shutdown.cancel();
    std::fs::remove_dir_all(home).unwrap();
}
