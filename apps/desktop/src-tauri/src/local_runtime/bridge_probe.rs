//! Probe the staged host separately from the UI. The loopback API serves only
//! disposable data and the probe never prints tokens or application output.
use super::*;
use axum::{
    Json, Router,
    extract::ws::{Message, WebSocketUpgrade},
    routing::{get, post},
};
use serde_json::{Value, json};
use tokio::{net::TcpListener, sync::mpsc, time::timeout};

#[tokio::test]
#[ignore = "uses the native host prepared for this build"]
async fn staged_bridge_observes_stop_and_parent_exit() -> Result<()> {
    let dir = tempfile::Builder::new().prefix("Bridge 測試 ").tempdir()?;
    let resources = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../.dev/tauri-stage")
        .canonicalize()?;
    let bundle = crate::child_env::runtime_bundle(&resources);
    #[cfg(windows)]
    assert!(
        matches!(bundle.components().next(), Some(std::path::Component::Prefix(prefix)) if matches!(prefix.kind(), std::path::Prefix::Disk(_)))
    );
    let service = TcpListener::bind("127.0.0.1:0").await?;
    let origin = format!("http://{}", service.local_addr()?);
    let (tx, mut rx) = mpsc::channel(8);
    let joined = tx.clone();
    let routes = Router::new()
        .route(
            "/auth/devices/join",
            post(move |Json(req): Json<Value>| async move {
                assert_eq!(req["mode"], "bridge");
                let _ = joined.send("join").await;
                Json(json!({"userId":"fixture","deviceId":"desktop-one","credential":"fixture"}))
            }),
        )
        .route(
            "/agent/devices/desktop-one/runtime-tunnel",
            get(move |ws: WebSocketUpgrade| async move {
                ws.on_upgrade(move |mut stream| async move {
                    while let Some(Ok(Message::Text(body))) = stream.recv().await {
                        let frame: Value = serde_json::from_str(&body).unwrap();
                        let event = match frame["t"].as_str() {
                            Some("status")
                                if frame["status"]["mode"] == "bridge"
                                    && frame["status"]["localExec"] == false =>
                            {
                                "status"
                            }
                            Some("user_local_stop") => "stop",
                            _ => continue,
                        };
                        if tx.send(event).await.is_err() {
                            break;
                        }
                    }
                })
            }),
        );
    let server = tokio::spawn(async move { axum::serve(service, routes).await });
    let mut child = crate::child_env::node(&bundle.join(crate::child_env::NODE))?
        .arg(bundle.join("host.mjs"))
        .current_dir(dir.path())
        .env("NGERTIIN_AGENT_HOME", dir.path())
        .env("NGERTIIN_DESKTOP_STARTUP_TRACE", "1")
        .env("NGERTIIN_LOCAL_RUNTIME_DIR", &bundle)
        .env("NGERTIIN_API_URL", origin)
        .env("NGERTIIN_DESKTOP_RUNTIME", "1")
        .env("NGERTIIN_DESKTOP_CONTROL_PIPE", "1")
        .env("NGERTIIN_DESKTOP_MODE", "device_bridge")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;
    #[cfg(windows)]
    let _job = windows::bind(&child)?;
    let mut input = child.stdin.take().unwrap();
    let bootstrap = json!({"userId":"fixture","joinToken":"fixture","parentPid":std::process::id(),"mode":"bridge"});
    input.write_all(format!("{bootstrap}\n").as_bytes()).await?;
    let result:Result<()>=async {
        for expected in ["join","status","stop"] {
            loop {
                let event = tokio::select! {
                    exit=child.wait()=>anyhow::bail!("Host exited before {expected} ({:?})",exit?.code()),
                    item=timeout(Duration::from_secs(10),rx.recv())=>item.with_context(||format!("Missing {expected}"))?.context("Mock tunnel closed")?,
                };
                if event=="status" && expected=="stop"{continue;}
                ensure!(event==expected);
                break;
            }
            if expected=="status" {input.write_all(b"stop-input\n").await?;}
        }
        drop(input);
        ensure!(timeout(Duration::from_secs(8),child.wait()).await??.success());
        Ok(())
    }.await;
    server.abort();
    if result.is_err() {
        use tokio::io::AsyncReadExt;
        let _ = child.kill().await;
        let mut bytes = Vec::new();
        let _ = child
            .stderr
            .take()
            .unwrap()
            .take(96 * 1024)
            .read_to_end(&mut bytes)
            .await;
        let error = String::from_utf8_lossy(&bytes);
        for class in [
            "desktop.stage.entry",
            "desktop.stage.record",
            "desktop.stage.parent",
            "desktop.stage.control_closed",
            "desktop.stage.identity",
            "desktop.stage.joined",
            "EACCES",
            "EPERM",
            "ENOENT",
            "EINVAL",
            "EBADF",
            "ENOSYS",
            "ERR_INVALID_ARG_TYPE",
            "ERR_MODULE_NOT_FOUND",
            "ERR_UNSUPPORTED_ESM_URL_SCHEME",
            "SyntaxError",
            "ReferenceError",
            "TypeError",
            "fetch failed",
            "process.stdin",
            "node:internal/bootstrap",
            "device credential",
            "join Ngertiin",
        ] {
            if error.contains(class) {
                eprintln!("Staged host diagnostic: {class}");
            }
        }
    }
    result
}
