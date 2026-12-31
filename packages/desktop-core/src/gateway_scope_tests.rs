//! Exercise the production loopback listener and cancellation boundaries.
//! Only native shell callbacks and the upstream test server are substituted.
use super::*;
use crate::{
    host::{DesktopHost, Request, Scope, WindowAction},
    local_runtime::{DesktopMode, LocalRuntime},
    workspace_local_files::FILES_PATH,
};
use futures_util::{StreamExt, future::BoxFuture, stream};
use std::{convert::Infallible, path::PathBuf};
use tokio::{sync::watch, time::timeout};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};

const FIRST: &str = "aaaaaaaaaaaaaaaaaaaaaaaa";
const SECOND: &str = "bbbbbbbbbbbbbbbbbbbbbbbb";
const COOKIE: &str = "ngertiin_session=fixture";
const LIMIT: Duration = Duration::from_secs(2);

pub(super) async fn events(State(server): State<Arc<Server>>) -> Response {
    let body = stream::unfold(
        (server.event.subscribe(), true),
        |(mut receiver, first)| async move {
            if !first {
                receiver.changed().await.ok()?;
            }
            Some((Ok::<_, Infallible>("data: {}\n\n"), (receiver, false)))
        },
    );
    (
        [("content-type", "text/event-stream")],
        axum::body::Body::from_stream(body),
    )
        .into_response()
}

pub(super) async fn pending(State(server): State<Arc<Server>>) -> Response {
    server.pending.notify_one();
    std::future::pending().await
}

pub(super) fn socket_request(gateway: &gateway::Gateway, team: &str) -> axum::http::Request<()> {
    let ws_origin = gateway.origin.replace("http://", "ws://");
    let mut request = format!("{ws_origin}/_workspace/streams/teams/{team}/runtime-terminal/task")
        .into_client_request()
        .unwrap();
    request
        .headers_mut()
        .insert("origin", gateway.origin.parse().unwrap());
    request.headers_mut().insert(
        "cookie",
        "ngertiin_session=fixture; unrelated=private"
            .parse()
            .unwrap(),
    );
    request
        .headers_mut()
        .insert("authorization", "Bearer renderer-value".parse().unwrap());

    request
}

pub(super) async fn socket_closed(
    socket: &mut WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>,
) {
    assert!(matches!(
        timeout(LIMIT, socket.next()).await.unwrap(),
        None | Some(Err(_)) | Some(Ok(Message::Close(_)))
    ));
}

pub(super) async fn open_events(
    gateway: &gateway::Gateway,
    remote: &Remote,
    team: &str,
) -> reqwest::Response {
    let mut response = remote
        .client
        .get(format!(
            "{}/_workspace/teams/{team}/agent-changes",
            gateway.origin
        ))
        .header("cookie", COOKIE)
        .header("x-ngertiin-client", "workspace")
        .header("accept", "text/event-stream")
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    read_event(&mut response).await;
    response
}

async fn read_event(response: &mut reqwest::Response) {
    let mut data = Vec::new();
    while data.len() < b"data: {}\n\n".len() {
        let chunk = timeout(LIMIT, response.chunk())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        data.extend_from_slice(&chunk);
    }
    assert_eq!(data, b"data: {}\n\n");
}

pub(super) async fn next_event(server: &Server, response: &mut reqwest::Response) {
    server.event.send_replace(());
    read_event(response).await;
}

pub(super) async fn events_closed(response: &mut reqwest::Response) {
    assert!(
        timeout(LIMIT, response.chunk())
            .await
            .unwrap()
            .unwrap()
            .is_none()
    );
}

#[tokio::test]
async fn team_and_server_changes_retire_streams_and_local_file_grants() {
    let (remote, server, stop) = fixture().await;
    let root = tempfile::tempdir().unwrap();
    let home = root.path().join("profile");
    prepare_home(&home).unwrap();
    let dir = home.join(LocalRuntime::workspace_directory(&remote.origin, "owner"));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("sample.mp4"), "sample").unwrap();

    let host = Arc::new(TestHost(watch::channel(None).0));
    let gateway = workspace_gateway_with_host(&home, &remote, Some(host.clone())).await;
    let post = |path: &str| {
        remote
            .client
            .post(format!("{}{path}", gateway.origin))
            .header("origin", &gateway.origin)
            .header("cookie", COOKIE)
            .header("x-ngertiin-desktop", &gateway.workspace_server_token)
    };
    let select = |team: &str| post("/_workspace/desktop-tray-scope").json(&json!({"teamId":team}));
    let issue = || async {
        let response: serde_json::Value = post("/_workspace/desktop-linked-file")
            .json(&json!({"path":"/workspace/sample.mp4","action":"prepare"}))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json()
            .await
            .unwrap();
        format!(
            "{}{FILES_PATH}{}",
            gateway.origin,
            response["fileId"].as_str().unwrap()
        )
    };
    let fetch = |url: &str| remote.client.get(url).header("cookie", COOKIE).send();

    // An initial binding or a repeated tray update preserves live resources.
    let mut events = open_events(&gateway, &remote, FIRST).await;
    let (mut socket, _) = connect_async(socket_request(&gateway, FIRST))
        .await
        .unwrap();
    let first = issue().await;
    for _ in 0..2 {
        assert_eq!(
            select(FIRST).send().await.unwrap().status(),
            StatusCode::NO_CONTENT
        );
        next_event(&server, &mut events).await;
        assert_eq!(fetch(&first).await.unwrap().status(), StatusCode::OK);
    }

    // Expect/continue acknowledges that the gateway is waiting for this old
    // team's payload. Switching teams must preempt it before issuing a grant.
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let host_port = gateway.origin.strip_prefix("http://").unwrap();
    let mut upload = tokio::net::TcpStream::connect(host_port).await.unwrap();
    let payload = br#"{"path":"/workspace/sample.mp4","action":"prepare"}"#;
    let headers = format!(
        "POST /_workspace/desktop-linked-file HTTP/1.1\r\nHost: {host_port}\r\nOrigin: {}\r\nCookie: {COOKIE}\r\nx-ngertiin-desktop: {}\r\nExpect: 100-continue\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        gateway.origin,
        gateway.workspace_server_token,
        payload.len()
    );
    upload.write_all(headers.as_bytes()).await.unwrap();
    let mut ready = [0u8; b"HTTP/1.1 100 Continue\r\n\r\n".len()];
    timeout(LIMIT, upload.read_exact(&mut ready))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(&ready, b"HTTP/1.1 100 Continue\r\n\r\n");

    // Both reads reached the upstream but neither received headers.
    let mut pending = Vec::new();
    for path in [
        "file-bytes/pending".to_owned(),
        format!("agent/conversations/pending?teamId={FIRST}"),
    ] {
        let request = remote
            .client
            .get(format!("{}/_workspace/{path}", gateway.origin))
            .header("cookie", COOKIE)
            .header("x-ngertiin-client", "workspace");
        pending.push(tokio::spawn(request.send()));
        timeout(LIMIT, server.pending.notified()).await.unwrap();
    }
    assert_eq!(
        select(SECOND).send().await.unwrap().status(),
        StatusCode::NO_CONTENT
    );
    events_closed(&mut events).await;
    socket_closed(&mut socket).await;
    let _ = upload.write_all(payload).await;
    let mut status = [0u8; b"HTTP/1.1 409".len()];
    timeout(LIMIT, upload.read_exact(&mut status))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(&status, b"HTTP/1.1 409");
    for request in pending {
        let response = timeout(LIMIT, request).await.unwrap().unwrap().unwrap();
        assert_eq!(response.status(), StatusCode::CONFLICT);
    }
    assert_eq!(fetch(&first).await.unwrap().status(), StatusCode::NOT_FOUND);

    let second = issue().await;
    let mut events = open_events(&gateway, &remote, SECOND).await;
    #[cfg(debug_assertions)]
    let (mut socket, _) = connect_async(socket_request(&gateway, SECOND))
        .await
        .unwrap();
    let server_select =
        |origin: &str| post("/_desktop/workspace-server").json(&json!({"origin":origin}));
    assert_eq!(
        server_select("invalid").send().await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
    next_event(&server, &mut events).await;
    assert_eq!(fetch(&second).await.unwrap().status(), StatusCode::OK);

    // Explicit loopback HTTP is available only in debug builds. The new
    // server must be ready and must see an anonymous account probe.
    #[cfg(debug_assertions)]
    {
        let (other, _, stop_other) = fixture().await;
        let changed = server_select(&other.origin).send().await.unwrap();
        assert_eq!(changed.status(), StatusCode::OK);
        assert_eq!(Profile::load(&home).unwrap().server_origin, other.origin);
        events_closed(&mut events).await;
        socket_closed(&mut socket).await;
        assert!(host.0.borrow().is_none());
        assert_eq!(fetch(&second).await.unwrap().status(), StatusCode::CONFLICT);
        assert_eq!(
            select(FIRST).send().await.unwrap().status(),
            StatusCode::CONFLICT
        );
        stop_other.cancel();
    }
    gateway.shutdown.cancel();
    stop.cancel();
}

struct TestHost(watch::Sender<Option<Scope>>);

impl DesktopHost for TestHost {
    fn resources(&self) -> Option<PathBuf> {
        None
    }
    fn observe_scope(&self) -> Option<watch::Receiver<Option<Scope>>> {
        Some(self.0.subscribe())
    }
    fn set_scope(&self, scope: Option<Scope>) {
        self.0.send_replace(scope);
    }
    fn clear_notifications(&self) {}
    fn show(&self) {
        unreachable!()
    }
    fn restart(&self) {
        unreachable!()
    }
    fn window(&self, _: WindowAction) -> StatusCode {
        unreachable!()
    }
    fn request(&self, _: Request) -> BoxFuture<'_, Response> {
        unreachable!()
    }
    fn folders(&self, _: Option<PathBuf>) -> BoxFuture<'_, Result<Vec<PathBuf>, StatusCode>> {
        unreachable!()
    }
    fn export(&self, _: bool) -> BoxFuture<'_, Result<Option<PathBuf>, StatusCode>> {
        unreachable!()
    }
    fn refresh(&self) {
        unreachable!()
    }
    fn set_mode(&self, _: DesktopMode) {
        unreachable!()
    }
    fn hud_html(&self) -> &'static str {
        unreachable!()
    }
    fn set_lease(&self, _: bool, _: Option<String>, _: Option<String>) {
        unreachable!()
    }
    fn panic_stop(&self) {
        unreachable!()
    }
    fn control_active(&self) -> bool {
        unreachable!()
    }
    #[cfg(not(target_os = "macos"))]
    fn inactive(&self) -> bool {
        unreachable!()
    }
    #[cfg(not(target_os = "macos"))]
    fn display_event(&self, _: &'static str) {
        unreachable!()
    }
    #[cfg(not(target_os = "macos"))]
    fn consent(&self, _: String, _: bool) -> BoxFuture<'_, Result<()>> {
        unreachable!()
    }
    #[cfg(not(target_os = "macos"))]
    fn can_verify_owner(&self) -> BoxFuture<'_, bool> {
        unreachable!()
    }
    #[cfg(not(target_os = "macos"))]
    fn verify_owner(&self, _: String) -> BoxFuture<'_, bool> {
        unreachable!()
    }
    #[cfg(not(target_os = "macos"))]
    fn confirm_transfer(
        &self,
        _: crate::host::TransferPrompt,
    ) -> BoxFuture<'_, Result<crate::host::TransferChoice>> {
        unreachable!()
    }
}
