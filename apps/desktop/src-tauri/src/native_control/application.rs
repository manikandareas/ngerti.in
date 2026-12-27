use super::{
    Guard, consent, receive, send,
    worker::{Action, Worker},
};
use anyhow::{Result, ensure};
use axum::extract::ws::WebSocket;
use serde::Deserialize;
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Scope {
    user_id: String,
    device_id: String,
    team_id: String,
    bot_id: String,
    thread_id: String,
    stream_id: String,
    turn_key: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Call {
    t: String,
    scope: Scope,
    session: String,
    turn: String,
    native: Action,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    t: String,
    id: Uuid,
    accept: bool,
}

async fn approved(ws: &mut WebSocket, kind: &str, id: Uuid) -> Result<()> {
    let answer: Answer = receive(ws).await?;
    ensure!(answer.t == kind && answer.id == id && answer.accept);
    Ok(())
}

pub(super) async fn execute<F: Future<Output = bool>>(
    guard: &mut Guard,
    ws: &mut WebSocket,
    worker: &mut Option<Worker>,
    owner_valid: impl Fn() -> F,
) -> Result<String> {
    let call: Call = tokio::time::timeout(Duration::from_secs(6), receive(ws)).await??;
    let scope = &call.scope;
    let owner = &guard.binding.owner;
    let action = call.native;
    action.validate()?;
    ensure!(
        call.t == "call"
            && call.session == scope.bot_id
            && call.turn == scope.turn_key
            && owner.session.user_id == scope.user_id
            && scope.team_id == guard.scope.team_id
            && owner.device().as_ref() == Some(&scope.device_id)
            && [
                &scope.stream_id,
                &call.session,
                &call.turn,
                &scope.thread_id
            ]
            .iter()
            .all(|v| !v.is_empty() && v.len() <= 256 && !v.chars().any(char::is_control))
    );
    ensure!(guard.current() && guard.cua.shortcut().is_some());
    guard.run = Some(scope.stream_id.clone());
    let id = Uuid::new_v4();
    let app = action.app();
    send(ws,json!({"t":"elicit","id":id,"message":format!("{} · {app}",action.purpose(guard.indonesian())),"meta":{"tool_params":{"app":app}}})).await?;
    approved(ws, "elicit-reply", id).await?;
    ensure!(owner_valid().await);
    guard.bot(&scope.stream_id, app)?;
    let worker = worker.insert(Worker::launch()?);
    let id = guard.indonesian();
    // A disconnected stream cancels the dialog and the worker even when the
    // selected application's accessibility provider is blocked.
    tokio::select! {
        biased;
        _=ws.recv()=>anyhow::bail!("Disconnected"),
        value=async {
            let label=tokio::time::timeout(Duration::from_secs(7),worker.exchange(serde_json::to_vec(&action)?)).await??;
            let prompt=if id{
                "Izinkan Bot untuk satu tindakan? Setelah mengizinkan, aktifkan jendela dan kolom tujuan dalam 15 detik. Jangan pilih kolom rahasia."
            }else{
                "Allow this Bot action once? After allowing, focus this window and the intended field within 15 seconds. Keep private fields closed."
            };
            ensure!(guard.current());
            consent(&guard.app,format!("{prompt}\n\n{} · {app}{}\n\n{label}",action.purpose(id),action.details()),id).await?;
            ensure!(guard.current());
            ensure!(tokio::time::timeout(Duration::from_secs(20),worker.exchange(b"focus".to_vec())).await??=="ready");
            Ok::<(),anyhow::Error>(())
        }=>value?,
    }
    let id = Uuid::new_v4();
    send(ws, json!({"t":"verify","id":id})).await?;
    tokio::time::timeout(Duration::from_secs(4), approved(ws, "verified", id)).await??;
    ensure!(
        owner_valid().await
            && guard.current()
            && guard.cua.shortcut().is_some()
            && guard.binding.owner.device().as_ref() == Some(&scope.device_id)
    );
    tokio::select! {
        biased;
        _=ws.recv()=>anyhow::bail!("Disconnected"),
        result=tokio::time::timeout(Duration::from_secs(4),worker.exchange(b"apply".to_vec()))=>Ok(result??),
    }
}
