//! WebKitGTK doesn't provide a desktop prompt for getUserMedia. Ask for one
//! take from the signed-in gateway before allowing an audio-only request.
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tokio_util::sync::CancellationToken;

#[derive(Default)]
pub(crate) struct Microphone {
    pending: tokio::sync::Mutex<()>,
    generation: AtomicU64,
    grant: Mutex<Option<(Instant, u64, CancellationToken)>>,
}

pub(crate) fn clear(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<Microphone>() {
        state.generation.fetch_add(1, Ordering::AcqRel);
        state.grant.lock().unwrap_or_else(|e| e.into_inner()).take();
    }
}

pub(crate) fn consume(app: &tauri::AppHandle) -> bool {
    let Some(state) = app.try_state::<Microphone>() else {
        return false;
    };
    let grant = state.grant.lock().unwrap_or_else(|e| e.into_inner()).take();
    grant.is_some_and(|(time, generation, session)| {
        !session.is_cancelled()
            && time.elapsed() < Duration::from_secs(10)
            && state.generation.load(Ordering::Acquire) == generation
            && !crate::power::inactive(app)
            && app
                .state::<crate::host::Host>()
                .session
                .visible
                .load(Ordering::Acquire)
    })
}

pub(crate) async fn request(
    app: &tauri::AppHandle,
    body: &[u8],
    session: CancellationToken,
) -> Response {
    let Ok(language) = serde_json::from_slice::<bool>(body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Some(window) = app.get_webview_window("main") else {
        return Json(false).into_response();
    };
    let state = app.state::<Microphone>();
    let Ok(_one) = state.pending.try_lock() else {
        return Json(false).into_response();
    };
    if session.is_cancelled()
        || crate::power::inactive(app)
        || !window.is_focused().unwrap_or(false)
    {
        return Json(false).into_response();
    }
    clear(app);
    let generation = state.generation.load(Ordering::Acquire);
    let (body, allow, deny) = if language {
        (
            "Izinkan mikrofon untuk satu rekaman? Ngertiin mengirim rekaman ke server ruang kerja untuk ditranskripsi setelah Anda selesai.",
            "Izinkan sekali",
            "Tolak",
        )
    } else {
        (
            "Allow the microphone for this recording? When you finish, Ngertiin sends the recording to your workspace server for transcription.",
            "Allow once",
            "Deny",
        )
    };
    let (send, done) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(body)
        .title("Ngertiin")
        .parent(&window)
        .buttons(MessageDialogButtons::OkCancelCustom(
            allow.into(),
            deny.into(),
        ))
        .show(move |accepted| {
            let _ = send.send(accepted);
        });
    if matches!(
        tokio::time::timeout(Duration::from_secs(90), done).await,
        Ok(Ok(true))
    ) && generation == state.generation.load(Ordering::Acquire)
        && !session.is_cancelled()
        && !crate::power::inactive(app)
    {
        *state.grant.lock().unwrap_or_else(|e| e.into_inner()) =
            Some((Instant::now(), generation, session));
        return Json(true).into_response();
    }
    Json(false).into_response()
}
