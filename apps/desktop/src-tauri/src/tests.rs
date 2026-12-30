#[cfg(all(windows, target_env = "msvc"))]
#[link(name = "ngertiin_test_manifest")]
unsafe extern "C" {}

use crate::gateway;
use axum::{body::Body, http::StatusCode};

#[test]
fn packaged_client_preserves_a_v1_profile_before_switching_to_account_sign_in() {
    use crate::profile::{Profile, prepare_home, private_json, write_private};
    use serde_json::{Value, json};

    let home = std::env::temp_dir().join(format!("ngertiin-profile-{}", uuid::Uuid::new_v4()));
    prepare_home(&home).unwrap();
    let old_manager = uuid::Uuid::new_v4().to_string();
    let previous = json!({
        "version": 1,
        "managerId": old_manager,
        "uiPort": 4315,
        "projectRoot": home,
        "stateDirectory": home.join("old-state"),
        "configFile": home.join("old.env"),
        "bunExecutable": "/usr/bin/bun"
    });
    write_private(&home.join("profile.json"), &previous).unwrap();
    assert!(Profile::load(&home).is_err());

    let current = Profile::load_or_create(&home).unwrap();
    assert_eq!(current.version, 2);
    assert!(current.server_origin.is_empty());
    assert_ne!(current.manager_id, old_manager);
    assert_eq!(
        private_json::<Value>(&home.join("profile-v1.json")).unwrap(),
        previous
    );
    assert_eq!(
        Profile::load_or_create(&home).unwrap().manager_id,
        current.manager_id
    );
    std::fs::remove_dir_all(&home).unwrap();
}

#[test]
fn selecting_a_workspace_keeps_each_server_in_a_separate_profile() {
    use crate::profile::{Profile, prepare_home, write_private};

    let home = std::env::temp_dir().join(format!("ngertiin-server-{}", uuid::Uuid::new_v4()));
    prepare_home(&home).unwrap();
    let first = Profile::load_or_create(&home).unwrap();
    assert!(first.server_origin.is_empty());
    assert_eq!(
        Profile::load_or_create(&home).unwrap().manager_id,
        first.manager_id
    );

    for invalid in [
        "https://user:pass@work.example",
        "https://work.example/api",
        "https://work.example?otp=123",
        "http://work.example",
        "file:///tmp/data",
    ] {
        assert!(
            first.with_server(invalid).is_err(),
            "Accepted an invalid origin"
        );
    }
    let connected = first.with_server(" https://WORK.example/ ").unwrap();
    assert_eq!(connected.server_origin, "https://work.example");
    assert_ne!(connected.manager_id, first.manager_id);
    assert_eq!(
        connected
            .with_server("https://work.example")
            .unwrap()
            .manager_id,
        connected.manager_id
    );
    let other = connected.with_server("https://another.example").unwrap();
    assert_ne!(other.manager_id, connected.manager_id);

    write_private(&home.join("profile.json"), &connected).unwrap();
    assert_eq!(
        Profile::load(&home).unwrap().server_origin,
        "https://work.example"
    );
    std::fs::remove_dir_all(&home).unwrap();
}

#[test]
fn workspace_session_cookie_stays_http_only_and_host_scoped_on_loopback() {
    use axum::http::HeaderValue;

    let set = HeaderValue::from_static(
        "ngertiin_session=opaque; Secure; Domain=example.test; Path=/; HttpOnly; SameSite=Lax",
    );
    let cookie = gateway::workspace_loopback_cookie(&set).unwrap();
    assert_eq!(
        cookie,
        "ngertiin_session=opaque; Path=/_workspace; HttpOnly; SameSite=Strict"
    );
    assert!(cookie.is_sensitive());

    let clear = HeaderValue::from_static("ngertiin_session=; Path=/_workspace; Max-Age=0; Secure");
    assert_eq!(
        gateway::workspace_loopback_cookie(&clear).unwrap(),
        "ngertiin_session=; Path=/_workspace; HttpOnly; SameSite=Strict; Max-Age=0"
    );
    assert!(
        gateway::workspace_loopback_cookie(&HeaderValue::from_static("other=opaque")).is_none()
    );
    let parked = HeaderValue::from_static(
        "ngertiin_account_owner=opaque; Secure; Domain=example.test; Path=/; Max-Age=3600",
    );
    assert_eq!(
        gateway::workspace_loopback_cookie(&parked).unwrap(),
        "ngertiin_account_owner=opaque; Path=/_workspace/auth; HttpOnly; SameSite=Strict; Max-Age=3600"
    );
}

#[tokio::test]
async fn browser_handoff_validates_origin_payload_and_reports_os_failure() {
    use axum::http::Request;
    let origin = "http://127.0.0.1:4315";
    for (method, supplied_origin, content_type, body, expected) in [
        (
            "GET",
            origin,
            "application/json",
            r#"{"url":"https://provider.test/approve"}"#,
            StatusCode::METHOD_NOT_ALLOWED,
        ),
        (
            "POST",
            "https://foreign.test",
            "application/json",
            r#"{"url":"https://provider.test/approve"}"#,
            StatusCode::FORBIDDEN,
        ),
        (
            "POST",
            "",
            "application/json",
            r#"{"url":"https://provider.test/approve"}"#,
            StatusCode::FORBIDDEN,
        ),
        (
            "POST",
            origin,
            "text/plain",
            r#"{"url":"https://provider.test/approve"}"#,
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
        ),
        (
            "POST",
            origin,
            "application/json",
            r#"{"url":"file:///private/data"}"#,
            StatusCode::BAD_REQUEST,
        ),
        (
            "POST",
            origin,
            "application/json",
            r#"{"url":"http://provider.test/approve"}"#,
            StatusCode::BAD_REQUEST,
        ),
        (
            "POST",
            origin,
            "application/json",
            r#"{"url":"https://user:pass@provider.test/approve"}"#,
            StatusCode::BAD_REQUEST,
        ),
        (
            "POST",
            origin,
            "application/json",
            r#"{"url":"https://provider.test/approve","command":"no"}"#,
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let request = Request::builder()
            .method(method)
            .header("Origin", supplied_origin)
            .header("Content-Type", content_type)
            .body(Body::from(body))
            .unwrap();
        let response = gateway::open_external(request, origin, |_| {
            panic!("Invalid handoff reached OS opener")
        })
        .await;
        assert_eq!(response.status(), expected);
    }
    let request = || {
        Request::builder()
            .method("POST")
            .header("Origin", origin)
            .header("Content-Type", "application/json")
            .body(Body::from(r#"{"url":"https://provider.test/approve"}"#))
            .unwrap()
    };
    let response = gateway::open_external(request(), origin, |url| {
        assert_eq!(url, "https://provider.test/approve");
        Ok(())
    })
    .await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let response = gateway::open_external(request(), origin, |_| {
        Err(std::io::Error::other("private OS detail"))
    })
    .await;
    assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
    let body = axum::body::to_bytes(response.into_body(), 4096)
        .await
        .unwrap();
    let text = String::from_utf8(body.to_vec()).unwrap();
    assert!(text.contains("BROWSER_UNAVAILABLE"));
    assert!(!text.contains("private OS detail"));
    assert!(!text.contains("provider.test"));
}
