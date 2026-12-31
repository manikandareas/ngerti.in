use super::*;
use crate::{
    desktop_session::DesktopSession,
    gateway,
    log::Log,
    profile::{RuntimePaths, prepare_home},
};
use axum::{
    Router,
    extract::{State, WebSocketUpgrade},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{any, get},
};
use serde_json::json;
use std::sync::{
    Mutex as SyncMutex,
    atomic::{AtomicBool, AtomicUsize, Ordering},
};

#[path = "gateway_scope_tests.rs"]
mod gateway_scope_tests;

#[path = "workspace_login_tests.rs"]
mod workspace_login_tests;

#[derive(Default)]
struct MemoryStore(SyncMutex<Option<String>>);
impl CredentialStore for MemoryStore {
    fn read(&self) -> Result<Option<String>> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn write(&self, value: &str) -> Result<()> {
        *self.0.lock().unwrap() = Some(value.into());
        Ok(())
    }
    fn clear(&self) -> Result<()> {
        self.0.lock().unwrap().take();
        Ok(())
    }
}
struct Server {
    renewals: AtomicUsize,
    logouts: AtomicUsize,
    reject_renewal: AtomicBool,
    view_deletes: AtomicUsize,
    event: tokio::sync::watch::Sender<()>,
    pending: tokio::sync::Notify,
}
async fn endpoint(
    State(state): State<Arc<Server>>,
    request: axum::http::Request<axum::body::Body>,
) -> Response {
    if request.method() == axum::http::Method::DELETE
        && request.uri().path().starts_with("/v1/machine/views/")
    {
        state.view_deletes.fetch_add(1, Ordering::SeqCst);
    }
    match request.uri().path() {
        "/_workspace/auth/email/verify-code" | "/_workspace/auth/mfa/verify" => {
            StatusCode::UNAUTHORIZED.into_response()
        }
        "/_workspace/auth/sessions/current" if request.uri().query() == Some("unavailable=1") => {
            StatusCode::SERVICE_UNAVAILABLE.into_response()
        }
        "/_workspace/auth/accounts/second" => {
            if request.headers().get("cookie").and_then(|value| value.to_str().ok())
                != Some("ngertiin_session=fixture; ngertiin_account_second=second")
            {
                return axum::Json("signInAgain").into_response();
            }
            let mut response = axum::Json("switched").into_response();
            for cookie in [
                "ngertiin_session=second; Path=/_workspace; HttpOnly; SameSite=Strict",
                "ngertiin_account_second=second; Path=/_workspace/auth; HttpOnly; SameSite=Strict",
            ] {
                response.headers_mut().append(
                    axum::http::header::SET_COOKIE,
                    axum::http::HeaderValue::from_static(cookie),
                );
            }
            response
        }
        "/_workspace/auth/me" => match request.headers().get("cookie").and_then(|value| value.to_str().ok()) {
            Some("ngertiin_session=fixture") => axum::Json(json!({"id":"owner"})).into_response(),
            Some("ngertiin_session=second") => axum::Json(json!({"id":"second"})).into_response(),
            _ => StatusCode::UNAUTHORIZED.into_response(),
        },
        "/api/auth/oauth2/token" => {
            if state.reject_renewal.load(Ordering::SeqCst) { return (StatusCode::BAD_REQUEST, axum::Json(json!({"error":"invalid_grant"}))).into_response(); }
            let count = state.renewals.fetch_add(1, Ordering::SeqCst) + 1;
            axum::Json(json!({"access_token":format!("ng_at_fixture_{count}"), "refresh_token":format!("ng_rt_rotated_{count}"), "expires_in":300, "token_type":"Bearer"})).into_response()
        }
        "/v1/auth/logout" => { state.logouts.fetch_add(1, Ordering::SeqCst); axum::Json(json!({"revoked":true})).into_response() },
        "/v1/redirect" => (StatusCode::FOUND, [("location","https://foreign.invalid/credentials")], "blocked").into_response(),
        "/v1/machine/viewer/expired/viewer" => (StatusCode::UNAUTHORIZED, axum::Json(json!({"error":{"code":"UNAUTHORIZED","message":"Viewer expired."}}))).into_response(),
        _ => axum::Json(json!({"native":request.headers().get("authorization").is_some_and(|v| v.as_bytes().starts_with(b"Bearer ng_at_")),
            "cookie":request.headers().contains_key("cookie"), "organization":request.headers().get("x-ngertiin-organization").and_then(|v| v.to_str().ok()),
            "forwarded":request.headers().contains_key("forwarded")})).into_response(),
    }
}
async fn fixture() -> (Arc<Remote>, Arc<Server>, CancellationToken) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let state = Arc::new(Server {
        renewals: AtomicUsize::new(0),
        logouts: AtomicUsize::new(0),
        reject_renewal: AtomicBool::new(false),
        view_deletes: AtomicUsize::new(0),
        event: tokio::sync::watch::channel(()).0,
        pending: tokio::sync::Notify::new(),
    });
    let store = Arc::new(MemoryStore::default());
    store.write("ng_rt_fixture_initial").unwrap();
    let remote = Remote::with_store(
        origin,
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap(),
        store,
    );
    let router = Router::new()
        .route(
            "/_workspace/teams/{team}/agent-changes",
            get(gateway_scope_tests::events),
        )
        .route(
            "/_workspace/agent/conversations/pending",
            get(gateway_scope_tests::pending),
        )
        .route(
            "/_workspace/file-bytes/pending",
            get(gateway_scope_tests::pending),
        )
        .route(
            "/_workspace/streams/teams/{team}/runtime-terminal/task",
            get(echo_workspace_stream),
        )
        .fallback(any(endpoint))
        .with_state(state.clone());
    let stop = CancellationToken::new();
    let stopped = stop.clone();
    tokio::spawn(async move {
        axum::serve(listener, router)
            .with_graceful_shutdown(stopped.cancelled_owned())
            .await
            .unwrap();
    });
    (remote, state, stop)
}

async fn echo_workspace_stream(
    headers: axum::http::HeaderMap,
    upgrade: WebSocketUpgrade,
) -> Response {
    if headers.get("cookie").and_then(|v| v.to_str().ok()) != Some("ngertiin_session=fixture")
        || headers.contains_key("authorization")
        || !headers
            .get("origin")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("http://127.0.0.1:"))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    upgrade
        .on_upgrade(|mut socket| async move {
            while let Some(Ok(message)) = socket.recv().await {
                if socket.send(message).await.is_err() {
                    break;
                }
            }
        })
        .into_response()
}

async fn workspace_gateway(home: &std::path::Path, remote: &Arc<Remote>) -> gateway::Gateway {
    workspace_gateway_with_host(home, remote, None).await
}

async fn workspace_gateway_with_host(
    home: &std::path::Path,
    remote: &Arc<Remote>,
    host: Option<crate::host::Host>,
) -> gateway::Gateway {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let profile: Profile = serde_json::from_value(json!({"version":2,"managerId":uuid::Uuid::new_v4(), "serverOrigin":"https://remote.fixture.invalid", "projectRoot":home, "uiPort":port})).unwrap();
    let paths = RuntimePaths {
        assets: home.join("web"),
        packaged: host.is_some(),
    };
    let mut session = DesktopSession::new(profile, paths, Log::new(home, vec![])).unwrap();
    Arc::get_mut(&mut session).unwrap().remote = remote.clone();
    gateway::start(session, host, home).await.unwrap()
}

#[tokio::test]
async fn an_unavailable_account_can_only_turn_off_its_own_local_runtime() {
    use crate::local_runtime::{DesktopMode, LocalRuntime, ModePreference, Session};

    let (remote, _, stop) = fixture().await;
    let home = std::env::temp_dir().join(format!("ngertiin-offline-{}", uuid::Uuid::new_v4()));
    prepare_home(&home).unwrap();
    let gateway = workspace_gateway(&home, &remote).await;
    // This session was bound before the remote stopped accepting its cookie.
    let bound = "ngertiin_session=expired";
    let owner = Session {
        client: remote.client.clone(),
        origin: remote.origin.clone(),
        cookie: bound.parse().unwrap(),
        user_id: "owner".into(),
    };
    let dir = LocalRuntime::home(&home, &owner).unwrap();
    let bridge = ModePreference {
        mode: DesktopMode::DeviceBridge,
        bridge_local_files: Some(false),
    };
    {
        let mut runtime = gateway.local_runtime.lock().await;
        runtime.restore(&home, owner).unwrap();
        runtime.save_preference(&dir, bridge.clone()).unwrap();
    }
    let browser = reqwest::Client::builder().no_proxy().build().unwrap();
    let switch = |cookie: &str, mode: &str, files: Option<bool>| {
        browser
            .post(format!(
                "{}/_workspace/desktop-local-runtime",
                gateway.origin
            ))
            .header("origin", &gateway.origin)
            .header("x-ngertiin-desktop", &gateway.workspace_server_token)
            .header("cookie", cookie)
            .json(&json!({"action":"set_mode","mode":mode,"bridgeLocalFiles":files}))
    };
    for request in [
        switch("ngertiin_session=unbound", "client_only", None),
        switch(bound, "client_only", Some(true)),
        switch(bound, "full_local_runtime", None),
    ] {
        assert_eq!(
            request.send().await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(crate::local_runtime::read_mode_preference(&dir), bridge);
    }
    let result = switch(bound, "client_only", None).send().await.unwrap();
    assert_eq!(result.status(), StatusCode::OK);
    let saved = crate::local_runtime::read_mode_preference(&dir);
    assert_eq!(saved.mode, DesktopMode::ClientOnly);
    assert_eq!(saved.bridge_local_files, Some(false));
    gateway.shutdown.cancel();
    stop.cancel();
    std::fs::remove_dir_all(home).unwrap();
}

#[tokio::test]
async fn workspace_linked_files_match_the_authenticated_profile_and_revoke_on_logout() {
    use crate::{local_runtime::LocalRuntime, workspace_local_files::FILES_PATH};

    let (remote, _, stop) = fixture().await;
    let home =
        std::env::temp_dir().join(format!("ngertiin-workspace-files-{}", uuid::Uuid::new_v4()));
    prepare_home(&home).unwrap();
    for (account, bytes) in [("owner", "owner-data"), ("second", "second-data")] {
        let workspace = home.join(LocalRuntime::workspace_directory(&remote.origin, account));
        std::fs::create_dir_all(&workspace).unwrap();
        std::fs::write(workspace.join("sample.mp4"), bytes).unwrap();
    }
    let gateway = workspace_gateway(&home, &remote).await;
    let browser = reqwest::Client::builder().no_proxy().build().unwrap();
    let prepare = |cookie: &str| {
        browser
            .post(format!("{}/_workspace/desktop-linked-file", gateway.origin))
            .header("origin", &gateway.origin)
            .header("cookie", cookie)
            .json(&json!({"path":"/workspace/sample.mp4", "action":"prepare"}))
    };
    let issue = |cookie: &str| {
        prepare(cookie).header("x-ngertiin-desktop", &gateway.workspace_server_token)
    };
    let owner_cookie = "ngertiin_session=fixture";
    let other_cookie = "ngertiin_session=second";
    assert_eq!(
        prepare(owner_cookie).send().await.unwrap().status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        issue("ngertiin_session=expired")
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::UNAUTHORIZED
    );
    let first: serde_json::Value = issue(owner_cookie)
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json()
        .await
        .unwrap();
    let second: serde_json::Value = issue(other_cookie)
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json()
        .await
        .unwrap();
    let first = format!(
        "{}{FILES_PATH}{}",
        gateway.origin,
        first["fileId"].as_str().unwrap()
    );
    let second = format!(
        "{}{FILES_PATH}{}",
        gateway.origin,
        second["fileId"].as_str().unwrap()
    );
    assert_eq!(
        browser
            .get(&first)
            .header("cookie", other_cookie)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );
    let part = browser
        .get(&first)
        .header("cookie", owner_cookie)
        .header("range", "bytes=0-4")
        .header("sec-fetch-site", "same-origin")
        .send()
        .await
        .unwrap();
    assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(part.headers()["content-range"], "bytes 0-4/10");
    assert_eq!(part.text().await.unwrap(), "owner");
    let saved = browser
        .get(format!("{second}?download=1"))
        .header("cookie", other_cookie)
        .send()
        .await
        .unwrap();
    assert!(
        saved.headers()["content-disposition"]
            .to_str()
            .unwrap()
            .starts_with("attachment;")
    );
    assert_eq!(saved.text().await.unwrap(), "second-data");
    assert_eq!(
        browser
            .get(&first)
            .header("cookie", owner_cookie)
            .header("sec-fetch-site", "same-site")
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    let mut events = gateway_scope_tests::open_events(&gateway, &remote, "fixture").await;
    let signed_out = browser
        .delete(format!(
            "{}/_workspace/auth/sessions/current",
            gateway.origin
        ))
        .header("x-ngertiin-client", "workspace")
        .header("cookie", owner_cookie)
        .send()
        .await
        .unwrap();
    assert!(signed_out.status().is_success());
    gateway_scope_tests::events_closed(&mut events).await;
    assert_eq!(
        browser
            .get(&first)
            .header("cookie", owner_cookie)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );
    gateway.shutdown.cancel();
    stop.cancel();
    std::fs::remove_dir_all(home).unwrap();
}

#[tokio::test]
async fn workspace_runtime_socket_stays_open_until_the_session_changes() {
    use futures_util::{SinkExt, StreamExt};
    use tokio_tungstenite::{connect_async, tungstenite::Message};

    let (remote, server, stop) = fixture().await;
    let home = std::env::temp_dir().join(format!(
        "ngertiin-workspace-stream-{}",
        uuid::Uuid::new_v4()
    ));
    prepare_home(&home).unwrap();
    let gateway = workspace_gateway(&home, &remote).await;
    let mut events = gateway_scope_tests::open_events(&gateway, &remote, "fixture").await;
    let request = gateway_scope_tests::socket_request(&gateway, "fixture");
    let (mut socket, _) = connect_async(request.clone()).await.unwrap();
    let output = Message::Text("fixture terminal frame".into());
    socket.send(output.clone()).await.unwrap();
    assert_eq!(socket.next().await.unwrap().unwrap(), output);

    for (method, path, expected) in [
        (
            reqwest::Method::POST,
            "/_workspace/auth/email/verify-code",
            StatusCode::UNAUTHORIZED,
        ),
        (
            reqwest::Method::POST,
            "/_workspace/auth/mfa/verify",
            StatusCode::UNAUTHORIZED,
        ),
        (
            reqwest::Method::DELETE,
            "/_workspace/auth/sessions/current?unavailable=1",
            StatusCode::SERVICE_UNAVAILABLE,
        ),
        (
            reqwest::Method::POST,
            "/_workspace/auth/accounts/second",
            StatusCode::OK,
        ),
    ] {
        let failed = remote
            .client
            .request(method, format!("{}{path}", gateway.origin))
            .header("origin", &gateway.origin)
            .header("x-ngertiin-client", "workspace")
            .header("cookie", "ngertiin_session=fixture")
            .send()
            .await
            .unwrap();
        assert_eq!(failed.status(), expected);
        socket.send(output.clone()).await.unwrap();
        let echoed = tokio::time::timeout(Duration::from_secs(2), socket.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        assert_eq!(echoed, output);
        gateway_scope_tests::next_event(&server, &mut events).await;
    }

    let switched = remote
        .client
        .post(format!(
            "{}/_workspace/auth/accounts/second",
            gateway.origin
        ))
        .header("origin", &gateway.origin)
        .header("x-ngertiin-client", "workspace")
        .header(
            "cookie",
            "ngertiin_session=fixture; unrelated=private; ngertiin_account_second=second",
        )
        .send()
        .await
        .unwrap();
    assert_eq!(
        switched
            .headers()
            .get_all(axum::http::header::SET_COOKIE)
            .iter()
            .count(),
        2
    );
    assert_eq!(switched.json::<String>().await.unwrap(), "switched");
    gateway_scope_tests::events_closed(&mut events).await;
    gateway_scope_tests::socket_closed(&mut socket).await;

    // The old cookie still works at the remote fixture. Conflict prevents
    // a stale reader from provoking the renderer's session rejection handler.
    assert!(matches!(connect_async(request).await,
        Err(tokio_tungstenite::tungstenite::Error::Http(reply)) if reply.status() == StatusCode::CONFLICT));
    let current = "ngertiin_session=second";
    let previous = "ngertiin_session=fixture";
    for (method, path, cookie, expected) in [
        (reqwest::Method::GET, "me", previous, StatusCode::CONFLICT),
        (
            reqwest::Method::DELETE,
            "sessions/current",
            previous,
            StatusCode::CONFLICT,
        ),
        (reqwest::Method::GET, "me", current, StatusCode::OK),
        (
            reqwest::Method::DELETE,
            "sessions/current",
            current,
            StatusCode::OK,
        ),
        (
            reqwest::Method::GET,
            "me",
            current,
            StatusCode::UNAUTHORIZED,
        ),
    ] {
        let response = remote
            .client
            .request(method, format!("{}/_workspace/auth/{path}", gateway.origin))
            .header("origin", &gateway.origin)
            .header("x-ngertiin-client", "workspace")
            .header("cookie", cookie)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), expected);
    }
    gateway.shutdown.cancel();
    stop.cancel();
    std::fs::remove_dir_all(home).unwrap();
}
#[tokio::test]
async fn concurrent_native_renewal_rotates_once_and_restart_uses_the_saved_credential() {
    let (remote, state, stop) = fixture().await;
    let results = futures_util::future::join_all((0..20).map(|_| remote.authorization())).await;
    assert!(
        results
            .iter()
            .all(|r| r.as_ref().unwrap() == "ng_at_fixture_1")
    );
    assert_eq!(state.renewals.load(Ordering::SeqCst), 1);
    remote.close().await;
    let resumed = Remote::with_store(
        remote.origin.clone(),
        remote.client.clone(),
        remote.store.clone(),
    );
    assert_eq!(resumed.authorization().await.unwrap(), "ng_at_fixture_2");
    assert_eq!(state.renewals.load(Ordering::SeqCst), 2);
    let guard = resumed.stream_guard().await;
    resumed.logout().await.unwrap();
    assert!(guard.is_cancelled());
    assert!(resumed.store.read().unwrap().is_none());
    assert!(
        resumed
            .authorization()
            .await
            .unwrap_err()
            .is::<SignInRequired>()
    );
    assert_eq!(state.logouts.load(Ordering::SeqCst), 1);
    assert!(
        remote
            .client
            .get(format!("{}/health/live", remote.origin))
            .send()
            .await
            .unwrap()
            .status()
            .is_success()
    );
    stop.cancel();
}
#[tokio::test]
async fn late_unauthorized_response_cannot_clear_a_newer_access_token() {
    let (remote, state, stop) = fixture().await;
    let first = remote.authorization().await.unwrap();
    remote.state.lock().await.tokens.as_mut().unwrap().expires = Instant::now();
    let second = remote.authorization().await.unwrap();
    remote.invalidate(&first).await;
    assert_eq!(remote.authorization().await.unwrap(), second);
    let guard = remote.stream_guard().await;
    remote.invalidate(&second).await;
    assert!(guard.is_cancelled());
    assert!(remote.store.read().unwrap().is_some());
    assert!(remote.authorization().await.is_ok());
    state.reject_renewal.store(true, Ordering::SeqCst);
    remote.state.lock().await.tokens.as_mut().unwrap().expires = Instant::now();
    assert!(remote.authorization().await.is_err());
    assert!(remote.store.read().unwrap().is_none());
    stop.cancel();
}
#[tokio::test]
async fn exit_is_bounded_when_credential_access_is_waiting_for_the_os() {
    let (remote, _, stop) = fixture().await;
    let value = json!({"viewer_id":"a".repeat(64),"interactive":false,"control_revision":0});
    remote
        .register_view(&value, "org", remote.presentation(), true)
        .await;
    let _waiting_for_os = remote.state.lock().await;
    tokio::time::timeout(Duration::from_secs(6), remote.close())
        .await
        .expect("Native exit must not wait indefinitely for credential access.");
    stop.cancel();
}
#[tokio::test]
async fn late_or_hidden_view_responses_are_revoked_without_retaining_the_ticket() {
    let (remote, server, stop) = fixture().await;
    let old = remote.presentation();
    remote.release_views().await;
    let value = json!({"viewer_id":"a".repeat(64),"interactive":false,"control_revision":0});
    remote.register_view(&value, "org", old, true).await;
    assert!(remote.views.lock().await.is_empty());
    assert_eq!(server.view_deletes.load(Ordering::SeqCst), 1);
    remote
        .register_view(&value, "org", remote.presentation(), false)
        .await;
    assert!(remote.views.lock().await.is_empty());
    assert_eq!(server.view_deletes.load(Ordering::SeqCst), 2);
    remote
        .register_view(&value, "org", remote.presentation(), true)
        .await;
    assert_eq!(remote.views.lock().await.len(), 1);
    remote.release_views().await;
    assert!(remote.views.lock().await.is_empty());
    assert_eq!(server.view_deletes.load(Ordering::SeqCst), 3);
    stop.cancel();
}
#[tokio::test]
async fn remote_gateway_never_loads_local_runtime_or_renderer_credentials_and_blocks_redirects() {
    let (remote, _, stop) = fixture().await;
    let home =
        std::env::temp_dir().join(format!("ngertiin-remote-gateway-{}", uuid::Uuid::new_v4()));
    prepare_home(&home).unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let profile: Profile = serde_json::from_value(json!({"version":2,"managerId":uuid::Uuid::new_v4(), "serverOrigin":"https://remote.fixture.invalid", "projectRoot":home, "uiPort":port})).unwrap();
    let paths = RuntimePaths {
        assets: home.join("web"),
        packaged: false,
    };
    let mut session = DesktopSession::new(profile, paths, Log::new(&home, vec![])).unwrap();
    Arc::get_mut(&mut session).unwrap().remote = remote.clone();
    let gateway = gateway::start(session.clone(), None, &home).await.unwrap();
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap();
    let reply = client
        .get(format!("{}/v1/private", gateway.origin))
        .header("Authorization", "Bearer renderer-leak")
        .header("Cookie", "private=renderer-leak")
        .header("Forwarded", "host=foreign")
        .header("X-Ngertiin-Organization", "intended-org")
        .send()
        .await
        .unwrap();
    let value: Value = reply.json().await.unwrap();
    assert_eq!(
        value,
        json!({"native":true,"cookie":false,"organization":"intended-org","forwarded":false})
    );
    #[cfg(target_os = "macos")]
    {
        // Native actions stay inside the desktop host, even without a live app handle.
        for action in ["notifications", "cloud-export"] {
            let endpoint = format!("{}/_workspace/desktop-{action}", gateway.origin);
            let post = || client.post(&endpoint).header("Origin", &gateway.origin);
            let signed = || post().header("x-ngertiin-desktop", &gateway.workspace_server_token);
            let cookie = "ngertiin_session=fixture";
            for (request, expected) in [
                (post().header("Cookie", cookie), 403),
                (signed(), 401),
                (signed().header("Cookie", cookie), 503),
            ] {
                let result = request
                    .json(&json!({"action":"status"}))
                    .send()
                    .await
                    .unwrap();
                assert_eq!(result.status(), expected);
            }
        }
    }
    let access = remote.authorization().await.unwrap();
    let expired = client
        .get(format!(
            "{}/v1/machine/viewer/expired/viewer",
            gateway.origin
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(expired.status(), 401);
    assert!(expired.json::<Value>().await.unwrap()["error"].is_object());
    assert_eq!(remote.authorization().await.unwrap(), access);
    assert_eq!(
        client
            .get(format!("{}/v1/private", gateway.origin))
            .header("Origin", "https://foreign.invalid")
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        client
            .get(format!("{}/v1/redirect", gateway.origin))
            .send()
            .await
            .unwrap()
            .status(),
        502
    );
    assert_eq!(
        client
            .post(format!("{}/api/auth/oauth2/token", gateway.origin))
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        client
            .post(format!("{}/_desktop/login", gateway.origin))
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let response = client
        .post(format!("{}/v1/auth/logout", gateway.origin))
        .header("Origin", &gateway.origin)
        .send()
        .await
        .unwrap();
    assert!(response.status().is_success());
    session.stop().await;
    assert!(
        remote
            .client
            .get(format!("{}/health/live", remote.origin))
            .send()
            .await
            .unwrap()
            .status()
            .is_success()
    );
    gateway.shutdown.cancel();
    stop.cancel();
    let _ = std::fs::remove_dir_all(home);
}
#[test]
fn api_paths_cannot_escape_the_selected_server() {
    for path in [
        "//foreign/path",
        "/v1/%2f%2fforeign",
        "/v1/%2e%2e/api/auth",
        "/v1/%252e%252e",
        "/v1/\\foreign",
        "/v1/%00",
    ] {
        assert!(!gateway::valid_path(path), "{path}");
    }
    assert!(gateway::valid_path("/v1/threads/123/messages"));
}

#[tokio::test]
#[ignore = "Requires the explicitly launched disposable NMA-081 HTTPS fixture and its public CA."]
async fn native_https_requires_trusted_tls_and_the_selected_issuer() {
    let certificate =
        std::env::var_os("NGERTIIN_NMA081_CA").expect("Select the fixture public CA.");
    let mut profile: Profile = serde_json::from_value(json!({"version":2,"managerId":uuid::Uuid::new_v4(),  "serverOrigin":"https://127.0.0.1:44431", "projectRoot":"/unused","uiPort":4312})).unwrap();
    let port = std::env::var("NGERTIIN_NMA081_PORT")
        .unwrap_or_else(|_| "44431".to_string())
        .parse::<u16>()
        .unwrap();
    profile.server_origin = format!("https://127.0.0.1:{port}");
    assert!(Remote::new(&profile).unwrap().metadata().await.is_err());
    profile.server_certificate = Some(certificate.into());
    assert!(Remote::new(&profile).unwrap().metadata().await.is_ok());
    profile.server_origin = format!("https://localhost:{port}");
    assert!(Remote::new(&profile).unwrap().metadata().await.is_err());
}

#[tokio::test]
#[ignore = "uses a private OS credential entry and the disposable native login service"]
async fn native_https_gateway_sign_in_and_renewal() -> Result<()> {
    let folder = tempfile::tempdir()?;
    let home = folder.path().join("Private test");
    prepare_home(&home)?;
    let port = std::env::var("NGERTIIN_NMA081_PORT")?.parse::<u16>()?;
    let origin = format!("https://127.0.0.1:{port}");
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(25))
        .build()?;
    let profile = Profile {
        version: 2,
        manager_id: uuid::Uuid::new_v4().to_string(),
        server_origin: origin.clone(),
        server_certificate: Some(std::env::var("NGERTIIN_NMA081_CA")?.into()),
        initial_path: None,
        project_root: home.clone(),
        ui_port: std::net::TcpListener::bind("127.0.0.1:0")?
            .local_addr()?
            .port(),
    };
    let (open, mut browser) = tokio::sync::mpsc::unbounded_channel();
    let mut session = DesktopSession::new(
        profile.clone(),
        RuntimePaths {
            assets: home.join("web"),
            packaged: false,
        },
        Log::new(&home, vec![]),
    )?;
    Arc::get_mut(&mut Arc::get_mut(&mut session).unwrap().remote)
        .unwrap()
        .test_browser = Some(open);
    let remote = session.remote.clone();
    let gateway = gateway::start(session.clone(), None, &home).await?;
    let post = |path: &str| {
        client
            .post(format!("{}{path}", gateway.origin))
            .header("Origin", &gateway.origin)
    };
    let run = async {
        ensure!(remote.store_read().await?.is_none());
        for cancel in [true, false] {
            let call = tokio::spawn(post("/_desktop/login").send());
            let href = tokio::time::timeout(Duration::from_secs(12), browser.recv())
                .await?
                .ok_or_else(|| anyhow::anyhow!("No browser request"))?;
            if cancel {
                ensure!(
                    post("/_desktop/cancel-login")
                        .send()
                        .await?
                        .status()
                        .is_success()
                );
                ensure!(call.await??.status() == StatusCode::BAD_GATEWAY);
                ensure!(remote.store_read().await?.is_none());
                continue;
            }
            let response = remote
                .client
                .get(href)
                .send()
                .await
                .map_err(|_| anyhow::anyhow!("The test issuer did not reply."))?;
            ensure!(response.status().is_redirection());
            let redirect = response.headers().get("location").unwrap().to_str()?;
            ensure!(redirect.starts_with("http://127.0.0.1:"));
            ensure!(
                client
                    .get(redirect)
                    .send()
                    .await
                    .map_err(|_| anyhow::anyhow!("Native callback unavailable."))?
                    .status()
                    .is_success()
            );
            ensure!(call.await??.status().is_success());
        }
        let reply = client
            .get(format!("{}/v1/private", gateway.origin))
            .send()
            .await?;
        ensure!(
            reply.status().is_success() && reply.json::<Value>().await? == json!({"native":true})
        );
        let initial = remote.store_read().await?;
        ensure!(initial.is_some());
        let mut independent = profile.clone();
        independent.manager_id = uuid::Uuid::new_v4().to_string();
        ensure!(Remote::new(&independent)?.store_read().await?.is_none());
        let renewed = Remote::new(&profile)?;
        let (first, second) = tokio::join!(renewed.authorization(), renewed.authorization());
        ensure!(first? == second?);
        let rotated = renewed.store_read().await?;
        ensure!(rotated.is_some() && rotated != initial);
        let revoked = Remote::new(&profile)?;
        let stream = revoked.stream_guard().await;
        ensure!(revoked.authorization().await.is_err() && stream.is_cancelled());
        ensure!(revoked.store_read().await?.is_none());
        ensure!(post("/v1/auth/logout").send().await?.status().is_success());
        ensure!(remote.authorization().await.is_err());
        Ok(())
    }
    .await;
    gateway.shutdown.cancel();
    session.stop().await;
    remote.store_clear().await?;
    run
}
