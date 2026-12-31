use crate::desktop_session::DesktopSession;
use crate::host::{Host, Request as HostRequest, Scope, WindowAction};
use crate::local_runtime::{
    CliConflict, CuaControl, DesktopMode, LocalRuntime, ModePreference, Session as RuntimeSession,
    cli_identity,
};
use crate::local_sessions::{
    LocalSessions, Output as LocalSessionOutput, Query as LocalSessionQuery,
};
use crate::local_setup::LocalSetup;
use crate::personal_credential::{self, PersonalCredentials};
use crate::project_folders::ProjectFolders;
use crate::ssh_join::{self, SshJoins};
use crate::workspace_html::{HtmlFile, HtmlPreviews};
use crate::workspace_local_files::{FILES_PATH, FileRequest, LocalFiles};
use crate::workspace_login;
use anyhow::{Context, Result};
use axum::{
    Router,
    body::{Body, Bytes, to_bytes},
    extract::{
        FromRequestParts, State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    http::{HeaderMap, HeaderValue, Method, Request, StatusCode, header},
    response::{IntoResponse, Response},
};
use futures_util::{SinkExt, StreamExt};
use serde::de::DeserializeOwned;
use serde_json::json;
use std::{
    path::{Component, Path, PathBuf},
    sync::Arc,
};
use tokio::{io::AsyncReadExt, net::TcpListener, sync::Mutex};
use tokio_util::{io::ReaderStream, sync::CancellationToken};

#[path = "cloud_export.rs"]
mod cloud_export;

#[cfg(any(target_os = "macos", test))]
#[path = "website/mod.rs"]
mod website;

pub struct Gateway {
    #[cfg(test)]
    state: Arc<GatewayState>,
    pub origin: String,
    pub workspace_web_base_url: String,
    pub shutdown: CancellationToken,
    pub workspace_server_token: String,
    pub local_sessions_available: bool,
    pub local_runtime: Arc<Mutex<LocalRuntime>>,
    pub cua: Arc<CuaControl>,
    pub downloads: reqwest::Client,
    #[cfg(target_os = "linux")]
    pub download_names: Arc<crate::download_names::DownloadNames>,
    pub local_setup: Arc<Mutex<LocalSetup>>,
    pub local_setup_available: bool,
}

struct GatewayState {
    session: Arc<DesktopSession>,
    profile_home: PathBuf,
    host: String,
    origin: String,
    vite: Option<url::Url>,
    client: reqwest::Client,
    shutdown: CancellationToken,
    app: Option<Host>,
    personal_credentials: PersonalCredentials,
    #[cfg(any(target_os = "macos", test))]
    website_device: website::DeviceCache,
    workspace_server_token: String,
    server_selection: Mutex<()>,
    retired: CancellationToken,
    project_folders: ProjectFolders,
    ssh_joins: SshJoins,
    local_runtime: Arc<Mutex<LocalRuntime>>,
    cua: Arc<CuaControl>,
    transition: Mutex<()>,
    assets: Option<PathBuf>,
    csp: HeaderValue,
    local_setup: Arc<Mutex<LocalSetup>>,
    local_sessions: Option<LocalSessions>,
    workspace: Mutex<WorkspaceScope>,
    workspace_login: Mutex<CancellationToken>,
    workspace_html: Arc<HtmlPreviews>,
    local_files: LocalFiles,
    #[cfg(target_os = "linux")]
    download_names: Arc<crate::download_names::DownloadNames>,
}

struct WorkspaceScope {
    session: WorkspaceSession,
    account: CancellationToken,
    team: CancellationToken,
}

enum WorkspaceSession {
    Unobserved,
    SignedOut,
    Current(HeaderValue),
}

impl WorkspaceScope {
    fn new(server: &CancellationToken, session: WorkspaceSession) -> Self {
        let account = server.child_token();
        let team = account.child_token();
        Self {
            session,
            account,
            team,
        }
    }

    fn check_session(&self, cookie: &HeaderValue) -> Result<(), StatusCode> {
        if self.account.is_cancelled() {
            return Err(StatusCode::CONFLICT);
        }
        match &self.session {
            // A late request from the previous document must never trigger
            // the renderer's 401 handler and sign out the new account.
            WorkspaceSession::Current(current) if current != cookie => Err(StatusCode::CONFLICT),
            WorkspaceSession::SignedOut => Err(StatusCode::UNAUTHORIZED),
            WorkspaceSession::Unobserved | WorkspaceSession::Current(_) => Ok(()),
        }
    }

    fn leave_team(&mut self) {
        self.team.cancel();
        self.team = self.account.child_token();
    }
}

impl GatewayState {
    fn clear_workspace(&self) {
        #[cfg(any(target_os = "macos", test))]
        self.website_device.clear();
        #[cfg(target_os = "linux")]
        self.download_names.clear();
        if let Some(app) = &self.app {
            app.set_scope(None);
            app.clear_notifications();
        }
    }
}

pub async fn start(
    session: Arc<DesktopSession>,
    app: Option<Host>,
    profile_home: &Path,
) -> Result<Gateway> {
    let port = session.profile.ui_port;
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await
        .context("The saved desktop port is occupied. Close the other desktop host before opening this one.")?;
    let host = format!("127.0.0.1:{port}");
    let origin = format!("http://{host}");
    let vite = if session.paths.packaged {
        None
    } else {
        std::env::var("NGERTIIN_DESKTOP_VITE_URL")
            .ok()
            .map(|value| -> Result<url::Url> {
                let value = url::Url::parse(&value)?;
                anyhow::ensure!(
                    value.scheme() == "http"
                        && value.host_str() == Some("127.0.0.1")
                        && value.username().is_empty()
                        && value.password().is_none(),
                    "The Vite endpoint must be local."
                );
                Ok(value)
            })
            .transpose()?
    };
    let workspace_web_base_url = if session.profile.server_origin.starts_with("http://") {
        vite.as_ref().map(|url| url.origin().ascii_serialization())
    } else {
        None
    }
    .unwrap_or_else(|| session.profile.server_origin.clone());
    let shutdown = CancellationToken::new();
    let retired = shutdown.child_token();
    let workspace_server_token = uuid::Uuid::new_v4().to_string();
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(3))
        .build()?;
    let runtime_bundle = app
        .as_ref()
        .and_then(|app| app.resources())
        .map(|resources| crate::child_env::runtime_bundle(&resources));
    let local_sessions = runtime_bundle
        .as_deref()
        .and_then(LocalSessions::from_bundle)
        .or_else(|| {
            if session.paths.packaged {
                None
            } else {
                LocalSessions::from_development(&session.profile.project_root)
            }
        });
    let local_sessions_available = local_sessions.is_some();
    let setup = LocalSetup::new(
        runtime_bundle.as_deref(),
        (!session.paths.packaged).then_some(session.profile.project_root.as_path()),
    );
    let local_setup_available = setup.available();
    let local_setup = Arc::new(Mutex::new(setup));
    let runtime = LocalRuntime::new(runtime_bundle);
    let cua = runtime.cua.clone();
    let local_runtime = Arc::new(Mutex::new(runtime));
    let downloads = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    let assets = tokio::fs::canonicalize(&session.paths.assets).await.ok();
    let storage = if session.paths.packaged || !cfg!(debug_assertions) {
        " https:"
    } else {
        ""
    };
    let csp = format!(
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://logos.composio.dev; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:* http://127.0.0.1:*{storage}; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
    );
    let state = Arc::new(GatewayState {
        assets,
        csp: HeaderValue::from_str(&csp)?,
        transition: Mutex::new(()),
        cua: cua.clone(),
        session,
        profile_home: profile_home.to_path_buf(),
        host,
        origin: origin.clone(),
        vite,
        client,
        shutdown: shutdown.clone(),
        app,
        personal_credentials: PersonalCredentials::default(),
        #[cfg(any(target_os = "macos", test))]
        website_device: website::DeviceCache::default(),
        workspace_server_token: workspace_server_token.clone(),
        server_selection: Mutex::new(()),
        project_folders: ProjectFolders::default(),
        ssh_joins: SshJoins::default(),
        local_runtime: local_runtime.clone(),
        local_setup: local_setup.clone(),
        local_sessions,
        workspace: Mutex::new(WorkspaceScope::new(&retired, WorkspaceSession::Unobserved)),
        retired,
        workspace_login: Mutex::new(CancellationToken::new()),
        workspace_html: Arc::new(HtmlPreviews::default()),
        local_files: LocalFiles::default(),
        #[cfg(target_os = "linux")]
        download_names: Arc::default(),
    });
    let router = Router::new().fallback(handle).with_state(state.clone());
    let cancellation = shutdown.clone();
    tokio::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(cancellation.cancelled_owned())
            .await;
    });
    Ok(Gateway {
        #[cfg(test)]
        state: state.clone(),
        cua,
        downloads,
        #[cfg(target_os = "linux")]
        download_names: state.download_names.clone(),
        origin,
        workspace_web_base_url,
        shutdown,
        workspace_server_token,
        local_sessions_available,
        local_runtime,
        local_setup,
        local_setup_available,
    })
}

async fn handle(State(state): State<Arc<GatewayState>>, request: Request<Body>) -> Response {
    let headers = request.headers();
    let path = request.uri().path();
    let origin = headers.get(header::ORIGIN).and_then(|s| s.to_str().ok());
    let personal_callback = path == personal_credential::CALLBACK
        && request.method() == Method::GET
        && origin.is_none()
        && headers
            .get("sec-fetch-mode")
            .is_none_or(|value| value == "navigate");
    if headers.get(header::HOST).and_then(|s| s.to_str().ok()) != Some(&state.host)
        || origin.is_some_and(|origin| origin != state.origin)
        || (!personal_callback
            && headers
                .get("sec-fetch-site")
                .is_some_and(|v| v == "cross-site"))
        || request.uri().scheme().is_some()
        || !path.starts_with('/')
        || !valid_path(path)
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    if (path.starts_with("/_workspace/") || is_api(path) || path == "/_desktop/login")
        && state.retired.is_cancelled()
    {
        return StatusCode::CONFLICT.into_response();
    }
    if path == "/_desktop/cua-hud" {
        if request.method() != Method::GET || origin.is_some() {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(app) = &state.app else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let html = app.hud_html();
        let mut response = Response::new(Body::from(html));
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/html; charset=utf-8"),
        );
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return response;
    }
    #[cfg(not(target_os = "macos"))]
    if matches!(
        path,
        "/_desktop/native-status" | "/_desktop/native-control" | "/_desktop/native-screen"
    ) {
        if origin.is_some() || request.method() != Method::GET {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(app) = state.app.clone() else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        if path == "/_desktop/native-status" {
            let Some(binding) = headers
                .get("x-ngertiin-child")
                .and_then(|key| state.cua.channel(key))
            else {
                return StatusCode::FORBIDDEN.into_response();
            };
            return axum::Json(binding.owner.status(&app, &state.cua).await).into_response();
        }
        // The packaged Node WebSocket accepts subprotocols, but cannot set a
        // custom header. Never echo the per-child proof or put it in a URL.
        let Some(binding) = headers
            .get(header::SEC_WEBSOCKET_PROTOCOL)
            .and_then(|h| h.to_str().ok())
            .and_then(|s| {
                s.split(',')
                    .find_map(|item| item.trim().strip_prefix("ngertiin.child."))
            })
            .and_then(|s| HeaderValue::from_str(s).ok())
            .and_then(|key| state.cua.channel(&key))
        else {
            return StatusCode::FORBIDDEN.into_response();
        };
        let screen = path == "/_desktop/native-screen";
        let Ok(upgrade) =
            WebSocketUpgrade::from_request_parts(&mut request.into_parts().0, &()).await
        else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let cookie = binding.owner.session.cookie.clone();
        let id = binding.owner.session.user_id.clone();
        let limit = if screen { 65536 } else { 32768 };
        return upgrade.max_message_size(limit).max_frame_size(limit).protocols(["ngertiin.control.v1"])
            .on_upgrade(move|socket|async move{
                let owner_valid=|| async {
                    matches!(workspace_account_id(&state,cookie.clone()).await,Ok(current) if current==id)
                };
                if screen{
                    crate::native_control::screen::serve(app,state.cua.clone(),binding,socket,owner_valid).await;
                }else{
                    crate::native_control::serve(app,state.cua.clone(),binding,socket,owner_valid).await;
                }
            });
    }
    #[cfg(not(target_os = "macos"))]
    if path == "/_desktop/bridge-files" {
        if origin.is_some() {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(binding) = headers
            .get("x-ngertiin-child")
            .and_then(|key| state.cua.channel(key))
        else {
            return StatusCode::FORBIDDEN.into_response();
        };
        let Some(bridge) = &binding.bridge else {
            return StatusCode::FORBIDDEN.into_response();
        };
        let Some(app) = &state.app else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        if !matches!(workspace_account_id(&state,bridge.cookie.clone()).await,Ok(id) if id==bridge.user_id)
        {
            return StatusCode::UNAUTHORIZED.into_response();
        }
        return bridge.handle(app, &state.cua, request).await;
    }
    #[cfg(target_os = "macos")]
    if path == "/_desktop/cua-lease" {
        let Some(key) = headers.get("x-ngertiin-desktop") else {
            return StatusCode::FORBIDDEN.into_response();
        };
        if request.method() != Method::POST || origin.is_some() || state.cua.channel(key).is_none()
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct LeasePayload {
            active: bool,
            session_id: Option<String>,
            title: Option<String>,
        }
        let key = key.clone();
        let Ok(body) = to_bytes(request.into_body(), 2048).await else {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        };
        let Ok(payload) = serde_json::from_slice::<LeasePayload>(&body) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        if state.cua.channel(&key).is_none() {
            return StatusCode::FORBIDDEN.into_response();
        }
        state.cua.set_active(payload.active);
        if let Some(app) = &state.app {
            app.set_lease(payload.active, payload.session_id, payload.title);
        }
        return StatusCode::NO_CONTENT.into_response();
    }
    if path == "/_desktop/cua-panic-stop" {
        if request.method() != Method::POST || !has_desktop_token(&state, headers) {
            return StatusCode::FORBIDDEN.into_response();
        }
        if let Some(app) = &state.app {
            app.panic_stop();
        } else {
            state.cua.panic_stop();
        }
        return StatusCode::NO_CONTENT.into_response();
    }
    if path == "/_workspace/desktop-local-setup" {
        if origin != Some(&state.origin) || !has_desktop_token(&state, headers) {
            return StatusCode::FORBIDDEN.into_response();
        }
        return desktop_local_setup(&state, request).await;
    }
    if matches!(
        path,
        "/_desktop/workspace-server" | "/_desktop/workspace-server/restart"
    ) {
        return workspace_server(&state, request).await;
    }
    if matches!(
        path,
        "/_desktop/project-folders" | "/_desktop/project-device"
    ) {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(app) = &state.app else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        if path == "/_desktop/project-device" {
            return axum::Json(state.project_folders.cli_device_id().await).into_response();
        }
        return match state.project_folders.pick(app).await {
            Ok(paths) => axum::Json(paths).into_response(),
            Err(status) => status.into_response(),
        };
    }
    if path == "/_desktop/app-icon" {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(app) = &state.app else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        #[derive(serde::Deserialize)]
        struct IconRequest {
            icon: Option<String>,
        }
        let Ok(body) = to_bytes(request.into_body(), 256).await else {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        };
        let Ok(input) = serde_json::from_slice::<IconRequest>(&body) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        return app.request(HostRequest::Icon(input.icon)).await;
    }
    if path == "/_workspace/desktop-cloud-export" {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        return cloud_export::handle(&state, request).await.into_response();
    }
    #[cfg(not(target_os = "macos"))]
    if matches!(
        path,
        "/_workspace/desktop-website-credentials" | "/_workspace/desktop-mac-permissions"
    ) {
        return StatusCode::NOT_IMPLEMENTED.into_response();
    }
    #[cfg(any(target_os = "macos", test))]
    if path == "/_workspace/desktop-website-credentials" {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        return website::handle(&state, request).await;
    }
    if matches!(
        path,
        "/_workspace/desktop-notifications"
            | "/_workspace/desktop-microphone"
            | "/_workspace/desktop-control"
    ) {
        let microphone = path.ends_with("-microphone");
        let control = path.ends_with("-control");
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(app) = &state.app else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let (cookie, session, body) = match team_request(&state, request, 4096).await {
            Ok(value) => value,
            Err(status) => return status.into_response(),
        };
        #[cfg(target_os = "macos")]
        let _ = cookie;
        if control {
            #[cfg(not(target_os = "macos"))]
            {
                let Ok(ask) = serde_json::from_slice::<bool>(&body) else {
                    return StatusCode::BAD_REQUEST.into_response();
                };
                if !state.local_runtime.lock().await.active(&cookie)
                    || !app.observe_scope().is_some_and(|scope| {
                        scope
                            .borrow()
                            .as_ref()
                            .is_some_and(|active| active.cookie == cookie)
                    })
                {
                    return StatusCode::FORBIDDEN.into_response();
                }
                return app
                    .request(HostRequest::EmergencyShortcut(ask, session))
                    .await;
            }
            #[cfg(target_os = "macos")]
            return StatusCode::NOT_IMPLEMENTED.into_response();
        }
        if microphone {
            #[cfg(target_os = "linux")]
            {
                let Ok(language) = serde_json::from_slice::<bool>(&body) else {
                    return StatusCode::BAD_REQUEST.into_response();
                };
                return app
                    .request(HostRequest::Microphone(language, session))
                    .await;
            }
            #[cfg(not(target_os = "linux"))]
            return StatusCode::NOT_IMPLEMENTED.into_response();
        }
        let Ok(action) = crate::notifications::Action::parse(&body) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        return app
            .request(HostRequest::Notification(action, session))
            .await;
    }
    if path == "/_workspace/desktop-tray-scope" {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(app) = &state.app else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let cookie = workspace_session_cookie(headers);
        let Ok(body) = to_bytes(request.into_body(), 512).await else {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        };
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct TrayScopeRequest {
            team_id: Option<String>,
            #[serde(default)]
            indonesian: bool,
        }
        let Ok(input) = serde_json::from_slice::<TrayScopeRequest>(&body) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let mut workspace = state.workspace.lock().await;
        if let Some(cookie) = &cookie
            && let Err(status) = workspace.check_session(cookie)
        {
            return status.into_response();
        }
        let scope = match input.team_id {
            Some(team_id)
                if team_id.len() == 24 && team_id.bytes().all(|b| b.is_ascii_hexdigit()) =>
            {
                let Some(cookie) = cookie else {
                    workspace.leave_team();
                    state.clear_workspace();
                    return StatusCode::UNAUTHORIZED.into_response();
                };
                Some(Scope { team_id, cookie })
            }
            Some(_) => return StatusCode::BAD_REQUEST.into_response(),
            None => None,
        };
        // The first binding can arrive after the initial conversations have
        // opened. Retire existing readers only when leaving a bound team.
        let leaving = app.observe_scope().is_some_and(|active| {
            let previous = active.borrow();
            previous.is_some() && *previous != scope
        });
        if leaving {
            workspace.leave_team();
            #[cfg(any(target_os = "macos", test))]
            state.website_device.clear();
            #[cfg(target_os = "linux")]
            state.download_names.clear();
        }
        state
            .cua
            .indonesian
            .store(input.indonesian, std::sync::atomic::Ordering::Release);
        app.set_scope(scope);
        return StatusCode::NO_CONTENT.into_response();
    }
    if path == "/_workspace/desktop-ssh-join" {
        if origin != Some(&state.origin) || !has_desktop_token(&state, headers) {
            return StatusCode::FORBIDDEN.into_response();
        }
        return desktop_ssh_join(&state, request).await;
    }
    if path == "/_workspace/desktop-local-runtime" {
        if origin != Some(&state.origin) || !has_desktop_token(&state, headers) {
            return StatusCode::FORBIDDEN.into_response();
        }
        return desktop_local_runtime(&state, request).await;
    }
    if path == "/_workspace/desktop-mac-permissions" {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let (_, scope, body) = match team_request(&state, request, 128).await {
            Ok(value) => value,
            Err(status) => return status.into_response(),
        };
        let Some(bundle) = state.local_runtime.lock().await.bundle.clone() else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        return tokio::select! {
            biased;
            _ = scope.cancelled() => StatusCode::CONFLICT.into_response(),
            response = mac_permissions(&bundle, &body) => response,
        };
    }
    if path == "/_workspace/desktop-local-sessions" {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(reader) = &state.local_sessions else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let (cookie, scope, body) = match team_request(&state, request, 16_384).await {
            Ok(value) => value,
            Err(status) => return status.into_response(),
        };
        let Ok(query) = serde_json::from_slice::<LocalSessionQuery>(&body) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let user = match workspace_account_id(&state, cookie).await {
            Ok(id) => id,
            Err(status) => return status.into_response(),
        };
        let result = tokio::select! {
            biased;
            _ = state.shutdown.cancelled() => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
            _ = scope.cancelled() => return StatusCode::CONFLICT.into_response(),
            value = reader.run(query,&user,&scope) => value,
        };
        let mut response = match result {
            Ok(LocalSessionOutput::Json(value)) => axum::Json(value).into_response(),
            Ok(LocalSessionOutput::Log { file, bytes }) => {
                let shutdown = state.shutdown.clone();
                let stream = ReaderStream::with_capacity(file.take(bytes), 64 * 1024).take_until(
                    async move {
                        tokio::select! {
                            _ = scope.cancelled() => {},
                            _ = shutdown.cancelled() => {},
                        }
                    },
                );
                let mut response = Response::new(Body::from_stream(stream));
                response
                    .headers_mut()
                    .insert(header::CONTENT_LENGTH, HeaderValue::from(bytes));
                response.headers_mut().insert(
                    header::CONTENT_TYPE,
                    HeaderValue::from_static("application/x-ndjson"),
                );
                response
            }
            Err(error) => {
                // Do not record paths, command output or transcript bytes.
                if std::env::var_os("NGERTIIN_DESKTOP_STARTUP_TRACE").as_deref()
                    == Some(std::ffi::OsStr::new("1"))
                {
                    let event = error
                        .downcast_ref::<&str>()
                        .copied()
                        .filter(|tag| {
                            matches!(
                                *tag,
                                "reader_spawn"
                                    | "reader_input"
                                    | "reader_output"
                                    | "reader_candidates"
                                    | "reader_previews"
                                    | "reader_transcript"
                                    | "reader_json"
                            )
                        })
                        .unwrap_or("reader_selection");
                    state
                        .session
                        .log
                        .event(&format!("desktop.{event}"), json!({}));
                }
                return StatusCode::UNPROCESSABLE_ENTITY.into_response();
            }
        };
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return response;
    }
    if path == "/_workspace/desktop-open-html" {
        if origin != Some(&state.origin) || !has_desktop_token(&state, headers) {
            return StatusCode::FORBIDDEN.into_response();
        }
        return open_workspace_html(&state, request).await;
    }
    if path == "/_workspace/desktop-linked-file" {
        if request.method() != Method::POST
            || origin != Some(&state.origin)
            || !has_desktop_token(&state, headers)
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        return match prepare_workspace_local_file(&state, request).await {
            Ok(mut response) => {
                response
                    .headers_mut()
                    .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
                response
            }
            Err(status) => status.into_response(),
        };
    }
    if let Some(file_id) = path.strip_prefix(FILES_PATH) {
        if !matches!(*request.method(), Method::GET | Method::HEAD)
            || headers
                .get("sec-fetch-site")
                .is_some_and(|site| site != "same-origin")
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(cookie) = workspace_session_cookie(headers) else {
            return StatusCode::UNAUTHORIZED.into_response();
        };
        let Ok(id) = uuid::Uuid::parse_str(file_id) else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Ok(scope) = current_team_scope(&state, &cookie).await else {
            return StatusCode::NOT_FOUND.into_response();
        };
        return match state
            .local_files
            .serve(
                id,
                &cookie,
                request.method(),
                headers,
                request.uri().query() == Some("download=1"),
                state.shutdown.clone(),
            )
            .await
        {
            Ok(_) if scope.is_cancelled() => StatusCode::NOT_FOUND.into_response(),
            Ok(response) => {
                #[cfg(target_os = "linux")]
                if response.status().is_success() {
                    state
                        .download_names
                        .remember(request.uri(), response.headers(), &scope);
                }
                response
            }
            Err(status) => status.into_response(),
        };
    }
    if let Some(ticket) = path.strip_prefix("/_desktop/html/") {
        if request.method() != Method::GET
            || origin.is_some()
            || headers
                .get("sec-fetch-dest")
                .is_some_and(|value| value != "document")
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Ok(id) = uuid::Uuid::parse_str(ticket) else {
            return StatusCode::NOT_FOUND.into_response();
        };
        return state
            .workspace_html
            .redeem(id, state.shutdown.clone())
            .await;
    }
    if state.session.profile.server_origin.is_empty()
        && (path.starts_with("/_workspace/") || is_api(path) || path == "/_desktop/login")
    {
        return (
            StatusCode::UNAUTHORIZED,
            axum::Json(json!({"error": {
                "code": "unauthorized", "message": "Choose a server to continue."
            }})),
        )
            .into_response();
    }
    if path == personal_credential::CALLBACK && personal_callback {
        return state.personal_credentials.callback(request);
    }
    if path == personal_credential::AUTHORIZE {
        return state
            .personal_credentials
            .authorize(request, &state.origin)
            .await;
    }
    {
        let remote = &state.session.remote;
        if path == "/_desktop/login"
            || path == "/_desktop/cancel-login"
            || path == "/v1/auth/logout"
        {
            if request.method() != Method::POST || origin != Some(&state.origin) {
                return StatusCode::FORBIDDEN.into_response();
            }
            let result = match path {
                "/_desktop/login" => remote.sign_in().await,
                "/_desktop/cancel-login" => {
                    remote.cancel_login();
                    Ok(())
                }
                _ => remote.logout().await,
            };
            return match result {
                Ok(()) => axum::Json(json!({"ok": true})).into_response(),
                Err(error) => (StatusCode::BAD_GATEWAY, axum::Json(json!({"error":{"code":"NATIVE_AUTH_UNAVAILABLE", "message":error.to_string()}}))).into_response(),
            };
        }
        if path == "/v1/auth/native" && request.method() == Method::GET {
            return match remote.metadata().await {
                Ok(metadata) => axum::Json(metadata).into_response(),
                Err(_) => unavailable(StatusCode::BAD_GATEWAY),
            };
        }
        if path.starts_with("/api/")
            || path.starts_with("/_desktop/")
                && !matches!(
                    path,
                    "/_desktop/status"
                        | "/_desktop/open-external"
                        | "/_desktop/retry"
                        | "/_desktop/focus"
                        | "/_desktop/window/drag"
                        | "/_desktop/window/toggle-maximize"
                        | "/_desktop/window/zoom-in"
                )
        {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    if path == "/_desktop/status" {
        return axum::Json(state.session.status().await).into_response();
    }
    if path == "/_desktop/open-external" {
        return open_external(request, &state.origin, |url| open::that(url)).await;
    }
    if path == "/_desktop/retry" {
        if request.method() != Method::POST {
            return StatusCode::METHOD_NOT_ALLOWED.into_response();
        }
        let session = state.session.clone();
        tokio::spawn(async move {
            let _ = session.remote.metadata().await;
        });
        return StatusCode::ACCEPTED.into_response();
    }
    if path == "/_desktop/focus" {
        if request.method() != Method::POST {
            return StatusCode::METHOD_NOT_ALLOWED.into_response();
        }
        if let Some(app) = &state.app {
            app.show();
        }
        return StatusCode::NO_CONTENT.into_response();
    }
    if matches!(
        path,
        "/_desktop/window/drag" | "/_desktop/window/toggle-maximize" | "/_desktop/window/zoom-in"
    ) {
        if request.method() != Method::POST || origin != Some(&state.origin) {
            return StatusCode::FORBIDDEN.into_response();
        }
        let Some(app) = &state.app else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let action = match path {
            "/_desktop/window/zoom-in" => WindowAction::ZoomIn,
            "/_desktop/window/drag" => WindowAction::Drag,
            _ => WindowAction::ToggleMaximize,
        };
        return app.window(action).into_response();
    }
    if is_api(path) {
        let backend = state.session.remote.origin.clone();
        if request
            .headers()
            .get(header::UPGRADE)
            .is_some_and(|value| value.as_bytes().eq_ignore_ascii_case(b"websocket"))
        {
            return upgrade_media(state, request).await;
        }
        return proxy(&state, request, &backend, None).await;
    }
    if path.starts_with("/_workspace/") {
        if path.starts_with("/_workspace/streams/") {
            if origin != Some(&state.origin) || request.method() != Method::GET {
                return StatusCode::FORBIDDEN.into_response();
            }
            return upgrade_workspace_stream(state, request).await;
        }
        let file_bytes =
            path.starts_with("/_workspace/file-bytes/") && request.method() == Method::GET;
        if !file_bytes
            && headers
                .get("x-ngertiin-client")
                .and_then(|value| value.to_str().ok())
                != Some("workspace")
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let backend = state.session.remote.origin.clone();
        let browser_login = path == workspace_login::PATH;
        if path == workspace_login::REDEEM || path.starts_with("/_workspace/desktop-passkey") {
            // Only the native loopback flow may send this request.
            return StatusCode::FORBIDDEN.into_response();
        }
        if browser_login {
            if !has_desktop_token(&state, headers)
                || (request.method() != Method::GET && origin != Some(&state.origin))
            {
                return StatusCode::FORBIDDEN.into_response();
            }
            match *request.method() {
                Method::GET => {
                    return match workspace_login::providers(&state.session.remote).await {
                        Ok(options) => ([(header::CACHE_CONTROL, "no-store")], axum::Json(options))
                            .into_response(),
                        Err(_) => unavailable(StatusCode::BAD_GATEWAY),
                    };
                }
                Method::DELETE => {
                    state.workspace_login.lock().await.cancel();
                    return StatusCode::NO_CONTENT.into_response();
                }
                Method::POST
                    if headers
                        .get(header::CONTENT_TYPE)
                        .is_some_and(|v| v == "application/json") => {}
                _ => return StatusCode::BAD_REQUEST.into_response(),
            }
        }
        let account_change = workspace_account_path(path)
            && matches!(*request.method(), Method::POST | Method::DELETE);
        if request.method() == Method::POST && path == "/_workspace/auth/email/request-code" {
            state.workspace_login.lock().await.cancel();
        }
        if browser_login
            || matches!(
                (request.method(), path),
                (&Method::DELETE, "/_workspace/auth/sessions/current")
                    | (
                        &Method::POST,
                        "/_workspace/auth/email/verify-code" | "/_workspace/auth/mfa/verify"
                    )
            )
            || account_change
        {
            let previous_cookie = workspace_session_cookie(headers);
            let attempt = state.retired.child_token();
            {
                let mut pending = state.workspace_login.lock().await;
                pending.cancel();
                if browser_login {
                    *pending = attempt.clone();
                }
            }
            let request = if browser_login {
                let (mut parts, body) = request.into_parts();
                let Ok(bytes) = to_bytes(body, 256).await else {
                    return StatusCode::PAYLOAD_TOO_LARGE.into_response();
                };
                let Ok(selection) = serde_json::from_slice::<workspace_login::Selection>(&bytes)
                else {
                    return StatusCode::BAD_REQUEST.into_response();
                };
                let passkey = matches!(selection, workspace_login::Selection::Passkey { .. });
                let (destination, body) = tokio::select! {
                    biased;
                    _ = attempt.cancelled() => return StatusCode::CONFLICT.into_response(),
                    result = workspace_login::authorize(&state.session.remote, selection, attempt.clone()) => match result {
                        Ok(body) => body,
                        Err(_) if passkey => return (StatusCode::BAD_GATEWAY, axum::Json(json!({"error":{
                            "code":"passkey_unavailable","message":"Passkey sign-in could not finish. Use your authenticator or a recovery code."
                        }}))).into_response(),
                        Err(_) => return (StatusCode::BAD_GATEWAY, axum::Json(json!({"error": {
                            "code":"sign_in_failed", "message":"Sign-in could not finish. Return to Ngertiin and try again."
                        }}))).into_response(),
                    }
                };
                parts.uri = axum::http::Uri::from_static(destination);
                parts.headers.remove(header::CONTENT_LENGTH);
                if destination == workspace_login::REDEEM {
                    parts.headers.clear();
                    parts.headers.insert(
                        header::CONTENT_TYPE,
                        HeaderValue::from_static("application/json"),
                    );
                    parts.headers.insert(
                        "x-ngertiin-client",
                        HeaderValue::from_static("desktop-login"),
                    );
                    if let Some(cookie) = previous_cookie.clone() {
                        parts.headers.insert(header::COOKIE, cookie);
                    }
                }
                Request::from_parts(parts, body)
            } else {
                request
            };
            let mut workspace = state.workspace.lock().await;
            if workspace.account.is_cancelled() {
                return StatusCode::CONFLICT.into_response();
            }
            if let Some(cookie) = &previous_cookie
                && let Err(status) = workspace.check_session(cookie)
            {
                return status.into_response();
            }
            let response = tokio::select! {
                biased;
                _ = attempt.cancelled() => StatusCode::CONFLICT.into_response(),
                result = tokio::time::timeout(std::time::Duration::from_secs(10), proxy(&state, request, &backend, None)) =>
                    result.unwrap_or_else(|_| unavailable(StatusCode::GATEWAY_TIMEOUT)),
            };
            // A rejected code or failed sign-out leaves the current session active.
            let changed = !account_change
                || response
                    .headers()
                    .get_all(header::SET_COOKIE)
                    .iter()
                    .any(|value| value.as_bytes().starts_with(b"ngertiin_session="));
            if response.status().is_success() && changed {
                // A request from the old document may be queued behind this account switch.
                let cookie = response
                    .headers()
                    .get_all(header::SET_COOKIE)
                    .iter()
                    .filter_map(|value| value.to_str().ok())
                    .filter_map(|value| value.split(';').next())
                    .find(|pair| {
                        pair.strip_prefix("ngertiin_session=")
                            .is_some_and(|value| !value.is_empty())
                    })
                    .and_then(|pair| HeaderValue::from_str(pair).ok())
                    .map(|mut cookie| {
                        cookie.set_sensitive(true);
                        cookie
                    });
                let session = cookie.map_or(WorkspaceSession::SignedOut, WorkspaceSession::Current);
                workspace.account.cancel();
                *workspace = WorkspaceScope::new(&state.retired, session);
                state.clear_workspace();
                if let Some(cookie) = previous_cookie {
                    let mut runtime = state.local_runtime.lock().await;
                    runtime.generation = runtime.generation.wrapping_add(1);
                    if runtime.active(&cookie)
                        && let Some(done) = runtime.begin_stop()
                    {
                        drop(runtime);
                        done.cancelled().await;
                        runtime = state.local_runtime.lock().await;
                    }
                    runtime.sign_out(&cookie).await;
                }
                state.local_setup.lock().await.stop().await;
            }
            return response;
        }
        let scope = if let Some(cookie) = workspace_session_cookie(request.headers()) {
            let workspace = state.workspace.lock().await;
            if let Err(status) = workspace.check_session(&cookie) {
                return status.into_response();
            }
            // Team navigation can overlap account operations. Retire reads
            // and event streams without losing ordinary mutation responses.
            let team_read = matches!(*request.method(), Method::GET | Method::HEAD)
                && (path.starts_with("/_workspace/teams/")
                    || request.uri().query().is_some_and(|query| {
                        query.split('&').any(|item| item.starts_with("teamId="))
                    }));
            let events = headers
                .get(header::ACCEPT)
                .is_some_and(|h| h == "text/event-stream");
            if file_bytes || team_read || events {
                Some(workspace.team.clone())
            } else {
                Some(workspace.account.clone())
            }
        } else {
            None
        };
        return proxy(&state, request, &backend, scope).await;
    }
    if let Some(vite) = &state.vite {
        if request
            .headers()
            .get(header::UPGRADE)
            .is_some_and(|value| value.as_bytes().eq_ignore_ascii_case(b"websocket"))
        {
            return upgrade_vite(state.clone(), request, vite.clone()).await;
        }
        return proxy(&state, request, vite.as_str().trim_end_matches('/'), None).await;
    }
    static_asset(&state, request).await
}

// Serialize with account changes. A request queued by the old document must
// not inherit the next account's cancellation token.
async fn current_team_scope(
    state: &GatewayState,
    cookie: &HeaderValue,
) -> Result<CancellationToken, StatusCode> {
    let workspace = state.workspace.lock().await;
    workspace.check_session(cookie)?;
    Ok(workspace.team.clone())
}

// Bind before reading the payload. A slow upload from a previous team must
// not acquire the new team's file grants or native prompts.
async fn team_request(
    state: &GatewayState,
    request: Request<Body>,
    limit: usize,
) -> Result<(HeaderValue, CancellationToken, Bytes), StatusCode> {
    let cookie = workspace_session_cookie(request.headers()).ok_or(StatusCode::UNAUTHORIZED)?;
    let scope = current_team_scope(state, &cookie).await?;
    let body = tokio::select! {
        biased;
        _ = scope.cancelled() => return Err(StatusCode::CONFLICT),
        result = to_bytes(request.into_body(), limit) => result.map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?,
    };
    Ok((cookie, scope.child_token(), body))
}

async fn desktop_local_setup(state: &GatewayState, request: Request<Body>) -> Response {
    if request.method() != Method::POST {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let (cookie, scope, body) = match team_request(state, request, 65_536).await {
        Ok(value) => value,
        Err(status) => return status.into_response(),
    };
    let Ok(action) = serde_json::from_slice::<serde_json::Value>(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let user_id = match workspace_account_id(state, cookie.clone()).await {
        Ok(id) => id,
        Err(status) => return status.into_response(),
    };
    let remote = &state.session.remote;
    let session = RuntimeSession {
        user_id: user_id.clone(),
        cookie: cookie.clone(),
        origin: remote.origin.clone(),
        client: remote.client.clone(),
    };
    let Ok(directory) =
        LocalRuntime::home(&state.profile_home, &session).map(|path| path.join("setup"))
    else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    if crate::profile::prepare_home(&directory).is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let mut setup = state.local_setup.lock().await;
    if !setup.available() || scope.is_cancelled() || state.shutdown.is_cancelled() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    let result = tokio::select! {
        _ = scope.cancelled() => None,
        _ = state.shutdown.cancelled() => None,
        value = setup.run(&cookie, &user_id, &state.origin, &directory, action) => Some(value),
    };
    match result {
        Some(Ok(value)) => axum::Json(value).into_response(),
        _ => {
            setup.stop().await;
            StatusCode::SERVICE_UNAVAILABLE.into_response()
        }
    }
}

async fn mac_permissions(bundle: &Path, body: &[u8]) -> Response {
    let action = match body {
        b"status" => "--status",
        b"screen" => "--screen",
        b"accessibility" => "--accessibility",
        b"settings-screen" | b"settings-accessibility" => {
            let pane = if body == b"settings-screen" {
                "Privacy_ScreenCapture"
            } else {
                "Privacy_Accessibility"
            };
            let url = format!("x-apple.systempreferences:com.apple.preference.security?{pane}");
            if open::that_detached(url).is_err() {
                return StatusCode::INTERNAL_SERVER_ERROR.into_response();
            }
            "--status"
        }
        _ => return StatusCode::BAD_REQUEST.into_response(),
    };
    let mut command = tokio::process::Command::new(bundle.join("mac-screen-host"));
    command
        .args([action, "--own-permissions"])
        .kill_on_drop(true);
    let Ok(Ok(output)) =
        tokio::time::timeout(std::time::Duration::from_secs(90), command.output()).await
    else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    #[derive(serde::Deserialize, serde::Serialize)]
    struct Grants {
        screen: bool,
        accessibility: bool,
    }
    match serde_json::from_slice::<Grants>(&output.stdout) {
        Ok(grants) if output.status.success() => axum::Json(grants).into_response(),
        _ => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

// Look up the effective CLI device on this account. The CLI replaces its
// launcher with Node, so neither an executable name nor a process list can
// identify its tunnel. An existing shared id always requires an explicit choice.
async fn cli_conflict(
    state: &GatewayState,
    home: &Path,
    owner: &RuntimeSession,
) -> Option<CliConflict> {
    #[derive(serde::Deserialize)]
    struct Devices {
        devices: Vec<Computer>,
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Computer {
        device_id: String,
        online: bool,
    }
    let id = match cli_identity(owner) {
        Some(id) => id,
        None => state.project_folders.cli_device_id().await?.to_owned(),
    };
    let same = crate::local_runtime::device_id(home, owner).as_ref() == Some(&id);
    let online = workspace_json::<Devices>(
        state,
        Method::GET,
        "/agent/devices",
        StatusCode::OK,
        owner.cookie.clone(),
        None,
    )
    .await
    .is_some_and(|list| list.devices.iter().any(|d| d.device_id == id && d.online));
    (same || online).then_some(CliConflict {
        detected: true,
        cli_device_id: Some(id),
        cli_running: online,
    })
}

async fn desktop_local_runtime(state: &GatewayState, request: Request<Body>) -> Response {
    if request.method() != Method::POST {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let Some(cookie) = workspace_session_cookie(request.headers()) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let Ok(body) = to_bytes(request.into_body(), 1024).await else {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    };
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct RuntimeCommand {
        action: String,
        mode: Option<DesktopMode>,
        bridge_local_files: Option<bool>,
        #[serde(default)]
        force_takeover: bool,
    }
    let command = if let Ok(action) = serde_json::from_slice::<String>(&body) {
        RuntimeCommand {
            action,
            mode: None,
            bridge_local_files: None,
            force_takeover: false,
        }
    } else if let Ok(parsed) = serde_json::from_slice::<RuntimeCommand>(&body) {
        parsed
    } else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if command.action == "panic_stop" {
        if let Some(app) = &state.app {
            app.panic_stop();
        } else {
            state.cua.panic_stop();
        }
    }
    // Runtime ownership follows the account, not the foreground team.
    let account = {
        let workspace = state.workspace.lock().await;
        if let Err(status) = workspace.check_session(&cookie) {
            return status.into_response();
        }
        workspace.account.clone()
    };
    let mut runtime = state.local_runtime.lock().await;
    if account.is_cancelled() {
        return StatusCode::CONFLICT.into_response();
    }
    let status = runtime.status(&cookie).await;
    // Switching an already bound session back to Thin Client may only
    // withdraw capabilities. Do not depend on another /auth/me round trip
    // to stop this computer when the account service is unreachable.
    let local_opt_out = command.action == "set_mode"
        && command.mode == Some(DesktopMode::ClientOnly)
        && command.bridge_local_files != Some(true)
        && runtime.owns_session(&cookie);
    // Invalidate an in-flight start even if this stop still needs to restore the owner.
    if command.action == "stop" || local_opt_out {
        runtime.generation = runtime.generation.wrapping_add(1);
    }
    match command.action.as_str() {
        "panic_stop" => return axum::Json(status).into_response(),
        "status" if !runtime.needs_restore(&cookie) => {
            if let Some(app) = &state.app {
                app.set_mode(status.mode);
            }
            return axum::Json(status).into_response();
        }
        "stop" | "set_mode"
            if local_opt_out || (command.action == "stop" && !runtime.needs_restore(&cookie)) =>
        {
            let generation = runtime.generation;
            if runtime.active(&cookie)
                && let Some(done) = runtime.begin_stop()
            {
                drop(runtime);
                done.cancelled().await;
                runtime = state.local_runtime.lock().await;
                if runtime.generation != generation {
                    return StatusCode::CONFLICT.into_response();
                }
            }
            if runtime
                .stop_by_request(
                    &cookie,
                    local_opt_out && command.bridge_local_files == Some(false),
                )
                .await
                .is_err()
            {
                return unavailable(StatusCode::INTERNAL_SERVER_ERROR);
            }
            let updated = runtime.status(&cookie).await;
            if let Some(app) = &state.app {
                app.set_mode(updated.mode);
            }
            return axum::Json(updated).into_response();
        }
        "status" | "stop" => {}
        "start" => {
            let target_mode = command.mode.unwrap_or_else(|| match runtime.mode() {
                DesktopMode::ClientOnly => DesktopMode::FullLocalRuntime,
                other => other,
            });
            if runtime.bundle.is_none()
                || (runtime.active_mode(&cookie) == Some(target_mode)
                    && command.bridge_local_files.is_none())
            {
                return axum::Json(status).into_response();
            }
        }
        "set_mode" => {
            if command.mode.is_none() {
                return StatusCode::BAD_REQUEST.into_response();
            }
        }
        _ => return StatusCode::BAD_REQUEST.into_response(),
    }
    let generation = runtime.generation;
    drop(runtime);
    // Only startup/restore operations queue here. Status, sign-out and stop can proceed.
    let _transition = state.transition.lock().await;
    let current = || async {
        let runtime = state.local_runtime.lock().await;
        if runtime.generation != generation || account.is_cancelled() {
            Err(StatusCode::CONFLICT.into_response())
        } else {
            Ok(runtime)
        }
    };
    {
        let mut runtime = match current().await {
            Ok(runtime) => runtime,
            Err(response) => return response,
        };
        if command.action == "status" && !runtime.needs_restore(&cookie) {
            return axum::Json(runtime.status(&cookie).await).into_response();
        }
        if command.action == "start"
            && command.bridge_local_files.is_none()
            && runtime
                .active_mode(&cookie)
                .is_some_and(|mode| command.mode.is_none_or(|target| target == mode))
        {
            return axum::Json(runtime.status(&cookie).await).into_response();
        }
    }
    let user_id = match workspace_account_id(state, cookie.clone()).await {
        Ok(user_id) => user_id,
        Err(StatusCode::BAD_GATEWAY) => return unavailable(StatusCode::BAD_GATEWAY),
        Err(status) => return status.into_response(),
    };
    let remote = &state.session.remote;
    let session = RuntimeSession {
        user_id,
        client: remote.client.clone(),
        origin: remote.origin.clone(),
        cookie: cookie.clone(),
    };
    let mut runtime = match current().await {
        Ok(runtime) => runtime,
        Err(response) => return response,
    };
    if command.action == "status" || command.action == "stop" {
        let Ok(resume) = runtime.restore(&state.profile_home, session.clone()) else {
            return unavailable(StatusCode::INTERNAL_SERVER_ERROR);
        };
        if command.action == "stop" {
            if runtime.stop_by_request(&cookie, false).await.is_err() {
                return unavailable(StatusCode::INTERNAL_SERVER_ERROR);
            }
            let updated = runtime.status(&cookie).await;
            if let Some(app) = &state.app {
                app.set_mode(updated.mode);
            }
            return axum::Json(updated).into_response();
        }
        if !resume {
            let updated = runtime.status(&cookie).await;
            if let Some(app) = &state.app {
                app.set_mode(updated.mode);
            }
            return axum::Json(updated).into_response();
        }
    }
    let Ok(home) = LocalRuntime::home(&state.profile_home, &session) else {
        return unavailable(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let current_pref = runtime.preference();
    let target_mode = match command.action.as_str() {
        "set_mode" => command.mode.unwrap_or(DesktopMode::ClientOnly),
        "start" => command.mode.unwrap_or(match current_pref.mode {
            DesktopMode::ClientOnly => DesktopMode::FullLocalRuntime,
            other => other,
        }),
        _ => current_pref.mode,
    };
    let bridge_local_files = command
        .bridge_local_files
        .or(current_pref.bridge_local_files);
    // Refuse before issuing a join token or changing saved preferences.
    if crate::local_runtime::private_credential_device()
        && (target_mode != DesktopMode::ClientOnly || bridge_local_files.unwrap_or(false))
    {
        return unavailable(StatusCode::FORBIDDEN);
    }
    // Check for an active standalone CLI agent/tunnel collision before spawning unless the user
    // explicitly chose to take over.
    let conflict = if target_mode != DesktopMode::ClientOnly && !command.force_takeover {
        drop(runtime);
        let conflict = cli_conflict(state, &home, &session).await;
        runtime = match current().await {
            Ok(runtime) => runtime,
            Err(response) => return response,
        };
        conflict
    } else {
        None
    };
    if let Some(done) = runtime.begin_stop() {
        drop(runtime);
        done.cancelled().await;
        runtime = match current().await {
            Ok(runtime) => runtime,
            Err(response) => return response,
        };
    }
    runtime.stop().await;
    if target_mode == DesktopMode::ClientOnly {
        if runtime
            .save_preference(
                &home,
                ModePreference {
                    mode: DesktopMode::ClientOnly,
                    bridge_local_files,
                },
            )
            .is_err()
        {
            return unavailable(StatusCode::INTERNAL_SERVER_ERROR);
        }
        let _ = std::fs::remove_file(home.join("resume-on-open.json"));
        runtime.set_cli_conflict(None);
        let updated = runtime.status(&cookie).await;
        if let Some(app) = &state.app {
            app.set_mode(updated.mode);
        }
        return axum::Json(updated).into_response();
    }
    if let Some(conflict) = conflict {
        let _ = runtime.save_preference(
            &home,
            ModePreference {
                mode: target_mode,
                bridge_local_files,
            },
        );
        runtime.set_cli_conflict(Some(conflict));
        let updated = runtime.status(&cookie).await;
        if let Some(app) = &state.app {
            app.set_mode(updated.mode);
        }
        return axum::Json(updated).into_response();
    }
    let token = match runtime.needs_join(&home, &session, command.action == "start") {
        Ok(true) => {
            drop(runtime);
            let Some(join) = issue_device_join_token(state, cookie.clone()).await else {
                return unavailable(StatusCode::BAD_GATEWAY);
            };
            runtime = match current().await {
                Ok(runtime) => runtime,
                Err(response) => return response,
            };
            Some(join.token)
        }
        Ok(false) => None,
        Err(_) => return unavailable(StatusCode::CONFLICT),
    };
    if account.is_cancelled() {
        return unavailable(StatusCode::SERVICE_UNAVAILABLE);
    }
    let control_url = format!("{}/_desktop/cua-lease", state.origin);
    let result = runtime
        .start(
            session,
            home,
            target_mode,
            bridge_local_files,
            token,
            state.session.profile.server_certificate.as_deref(),
            Some(&control_url),
            &state.session.log,
        )
        .await;
    if result.is_err() {
        return unavailable(StatusCode::INTERNAL_SERVER_ERROR);
    }
    let updated = runtime.status(&cookie).await;
    if let Some(app) = &state.app {
        app.set_mode(updated.mode);
    }
    axum::Json(updated).into_response()
}

async fn prepare_workspace_local_file(
    state: &GatewayState,
    request: Request<Body>,
) -> Result<Response, StatusCode> {
    let (cookie, scope, body) = team_request(state, request, 25_000).await?;
    let selection =
        serde_json::from_slice::<FileRequest>(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
    let user_id = workspace_account_id(state, cookie.clone()).await?;
    let workspace = LocalRuntime::workspace_directory(&state.session.remote.origin, &user_id);
    state
        .local_files
        .prepare(
            state.profile_home.clone(),
            workspace,
            selection,
            cookie,
            scope,
        )
        .await
}

async fn workspace_account_id(
    state: &GatewayState,
    cookie: HeaderValue,
) -> Result<String, StatusCode> {
    #[derive(serde::Deserialize)]
    struct Owner {
        id: String,
    }
    let owner =
        workspace_json::<Owner>(state, Method::GET, "/auth/me", StatusCode::OK, cookie, None)
            .await
            .ok_or(StatusCode::UNAUTHORIZED)?;
    if owner.id.is_empty()
        || owner.id.len() > 128
        || !owner
            .id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
    {
        return Err(StatusCode::BAD_GATEWAY);
    }
    Ok(owner.id)
}

async fn open_workspace_html(state: &GatewayState, request: Request<Body>) -> Response {
    if request.method() != Method::POST {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let (cookie, scope, body) = match team_request(state, request, 512).await {
        Ok(value) => value,
        Err(status) => return status.into_response(),
    };
    let Some(path) = serde_json::from_slice::<HtmlFile>(&body)
        .ok()
        .and_then(|file| file.path())
    else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let remote = &state.session.remote;
    let request = remote
        .client
        .get(format!("{}{path}", remote.origin))
        .header(header::COOKIE, cookie)
        .timeout(std::time::Duration::from_secs(150));
    let file = tokio::select! {
        _ = state.shutdown.cancelled() => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
        _ = scope.cancelled() => return StatusCode::CONFLICT.into_response(),
        result = tokio::time::timeout(std::time::Duration::from_secs(10), request.send()) => match result {
            Ok(Ok(file)) => file,
            _ => return unavailable(StatusCode::BAD_GATEWAY),
        },
    };
    if file.status() != StatusCode::OK {
        return if file.status().is_client_error() {
            file.status()
        } else {
            StatusCode::BAD_GATEWAY
        }
        .into_response();
    }
    if file
        .headers()
        .get(header::CONTENT_TYPE)
        .is_none_or(|value| value != "text/html; charset=utf-8")
    {
        return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response();
    }
    let ticket = state.workspace_html.issue(file, scope).await;
    let url = format!("{}/_desktop/html/{ticket}", state.origin);
    match tokio::task::spawn_blocking(move || open::that(url)).await {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        _ => {
            state.workspace_html.discard(ticket).await;
            StatusCode::BAD_GATEWAY.into_response()
        }
    }
}

async fn workspace_json<T: DeserializeOwned>(
    state: &GatewayState,
    method: Method,
    path: &str,
    status: StatusCode,
    cookie: HeaderValue,
    body: Option<serde_json::Value>,
) -> Option<T> {
    let remote = &state.session.remote;
    let request = remote
        .client
        .request(method, format!("{}/_workspace{path}", remote.origin))
        .header(header::COOKIE, cookie)
        .header("x-ngertiin-client", "workspace")
        .timeout(std::time::Duration::from_secs(7));
    let request = match body {
        Some(body) => request.json(&body),
        None => request,
    };
    tokio::select! {
        _ = state.shutdown.cancelled() => None,
        result = async {
            let mut reply = request.send().await.ok()?;
            if reply.status() != status { return None; }
            let limit = if path == "/agent/devices" { 1024 * 1024 } else { 8192 };
            let mut bytes = Vec::new();
            while let Some(chunk) = reply.chunk().await.ok()? {
                if bytes.len() + chunk.len() > limit { return None; }
                bytes.extend_from_slice(&chunk);
            }
            serde_json::from_slice(&bytes).ok()
        } => result,
    }
}

async fn issue_device_join_token(
    state: &GatewayState,
    cookie: HeaderValue,
) -> Option<ssh_join::JoinToken> {
    workspace_json(
        state,
        Method::POST,
        "/agent/devices/join-tokens",
        StatusCode::CREATED,
        cookie,
        Some(json!({"expiresInSec": 300})),
    )
    .await
}

async fn desktop_ssh_join(state: &GatewayState, request: Request<Body>) -> Response {
    if state.app.is_none() || state.session.profile.server_origin.is_empty() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    if request.method() == Method::DELETE {
        let Ok(bytes) = to_bytes(request.into_body(), 2048).await else {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        };
        let Ok(join) = serde_json::from_slice::<ssh_join::Request>(&bytes) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        state.ssh_joins.cancel(join.id);
        return StatusCode::NO_CONTENT.into_response();
    }
    if request.method() != Method::POST {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let (cookie, scope, body) = match team_request(state, request, 2048).await {
        Ok(value) => value,
        Err(status) => return status.into_response(),
    };
    let Ok(join) = serde_json::from_slice::<ssh_join::Request>(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Some(args) = join.host.as_deref().and_then(ssh_join::ssh_args) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Some(active) = state.ssh_joins.begin(join.id, &scope) else {
        return StatusCode::CONFLICT.into_response();
    };
    let remote = &state.session.remote;
    let result = tokio::select! {
        _ = active.cancelled.cancelled() => return StatusCode::NO_CONTENT.into_response(),
        result = issue_device_join_token(state, cookie) => result,
    };
    let Some(token) = result else {
        return unavailable(StatusCode::BAD_GATEWAY);
    };
    let Some(script) = ssh_join::join_script(token, &remote.origin) else {
        return unavailable(StatusCode::BAD_GATEWAY);
    };
    axum::Json(ssh_join::run(args, script, &active.cancelled).await).into_response()
}

async fn workspace_server(state: &GatewayState, request: Request<Body>) -> Response {
    if !state.session.paths.packaged {
        return StatusCode::NOT_FOUND.into_response();
    }
    let Some(app) = &state.app else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    if !has_desktop_token(state, request.headers()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let profile = &state.session.profile;
    let restart = request.uri().path().ends_with("/restart");
    if !restart && request.method() == Method::GET {
        return axum::Json(json!({"origin": profile.server_origin})).into_response();
    }
    if request.method() != Method::POST
        || request
            .headers()
            .get(header::ORIGIN)
            .and_then(|v| v.to_str().ok())
            != Some(&state.origin)
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let _selection = state.server_selection.lock().await;
    if restart {
        if !state.retired.is_cancelled() {
            return StatusCode::CONFLICT.into_response();
        }
        app.restart();
        return StatusCode::NO_CONTENT.into_response();
    }
    if state.retired.is_cancelled() {
        return StatusCode::CONFLICT.into_response();
    }
    if request
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        != Some("application/json")
    {
        return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response();
    }
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Selection {
        origin: String,
    }
    let Ok(body) = to_bytes(request.into_body(), 8192).await else {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    };
    let selected = serde_json::from_slice::<Selection>(&body)
        .ok()
        .and_then(|input| profile.with_server(&input.origin).ok());
    let Some(selected) = selected else {
        return (
            StatusCode::BAD_REQUEST,
            axum::Json(json!({"error": {
                "message": "Enter an HTTPS origin such as https://workspace.example.com."
            }})),
        )
            .into_response();
    };
    if selected.server_origin == profile.server_origin {
        return axum::Json(json!({"origin": profile.server_origin, "changed": false}))
            .into_response();
    }
    let reachable = async {
        let remote = crate::remote::Remote::new(&selected).ok()?;
        let ready = remote
            .client
            .get(format!("{}/health/ready", remote.origin))
            .timeout(std::time::Duration::from_secs(5))
            .send()
            .await
            .ok()?;
        if ready.status() != StatusCode::OK {
            return None;
        }
        let check = remote
            .client
            .get(format!("{}/_workspace/auth/me", remote.origin))
            .header("x-ngertiin-client", "workspace")
            .timeout(std::time::Duration::from_secs(5))
            .send()
            .await
            .ok()?;
        (check.status() == StatusCode::UNAUTHORIZED).then_some(())
    }
    .await;
    if reachable.is_none() {
        return (StatusCode::BAD_GATEWAY, axum::Json(json!({"error": {
            "message": "This server did not respond as a ready Ngertiin workspace. Check the address and try again."
        }}))).into_response();
    }
    let home = state.profile_home.clone();
    let selected_origin = selected.server_origin.clone();
    if !tokio::task::spawn_blocking(move || {
        crate::profile::write_private(&home.join("profile.json"), &selected)
    })
    .await
    .is_ok_and(|result| result.is_ok())
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    // Closing the parent also interrupts unauthenticated login, pending
    // headers and native streams, independently of the restart callback.
    state.retired.cancel();
    state.workspace_login.lock().await.cancel();
    {
        let mut workspace = state.workspace.lock().await;
        workspace.session = WorkspaceSession::SignedOut;
        state.clear_workspace();
    }
    // Retire the old device even if the shell's subsequent restart fails.
    let mut runtime = state.local_runtime.lock().await;
    runtime.generation = runtime.generation.wrapping_add(1);
    runtime.begin_stop();
    drop(runtime);
    state.session.remote.cancel_login();
    axum::Json(json!({"origin": selected_origin, "changed": true})).into_response()
}

fn has_desktop_token(state: &GatewayState, headers: &HeaderMap) -> bool {
    headers
        .get("x-ngertiin-desktop")
        .and_then(|value| value.to_str().ok())
        == Some(state.workspace_server_token.as_str())
}

/// A bounded browser handoff for the main-frame bridge, without shell or file access.
pub(crate) async fn open_external(
    request: Request<Body>,
    origin: &str,
    opener: impl FnOnce(&str) -> std::io::Result<()> + Send + 'static,
) -> Response {
    if request.method() != Method::POST {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    if request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        != Some(origin)
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    if request
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        != Some("application/json")
    {
        return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response();
    }
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Handoff {
        url: String,
    }
    let Ok(body) = to_bytes(request.into_body(), 16384).await else {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    };
    let Ok(value) = serde_json::from_slice::<Handoff>(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Ok(url) = url::Url::parse(&value.url) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if value.url.len() > 8192
        || value.url.chars().any(char::is_control)
        || url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    match tokio::task::spawn_blocking(move || opener(url.as_str())).await {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        _ => (StatusCode::BAD_GATEWAY, axum::Json(json!({
            "error": { "code": "BROWSER_UNAVAILABLE", "message": "The browser could not be opened." }
        }))).into_response(),
    }
}

fn is_api(path: &str) -> bool {
    matches!(path, "/v1" | "/health") || path.starts_with("/v1/") || path.starts_with("/health/")
}

pub(crate) use crate::transport::valid_path;

fn clean_headers(headers: &mut HeaderMap) {
    if let Some(connection) = headers
        .get(header::CONNECTION)
        .and_then(|h| h.to_str().ok())
        .map(str::to_owned)
    {
        for name in connection.split(',').map(str::trim) {
            headers.remove(name);
        }
    }
    for name in [
        "host",
        "connection",
        "proxy-authorization",
        "proxy-authenticate",
        "keep-alive",
        "te",
        "trailer",
        "transfer-encoding",
        "upgrade",
        "x-forwarded-host",
        "x-ngertiin-desktop",
        "x-forwarded-for",
        "authorization",
    ] {
        headers.remove(name);
    }
}

async fn proxy(
    state: &GatewayState,
    request: Request<Body>,
    target: &str,
    mut session_guard: Option<CancellationToken>,
) -> Response {
    let path = request.uri().path().to_string();
    let api = is_api(&path) && target == state.session.remote.origin;
    let workspace = path.starts_with("/_workspace/") && target == state.session.remote.origin;
    let track_view = api && path == "/v1/machine/view" && request.method() == Method::POST;
    let presentation = state.session.remote.presentation();
    let forget_view =
        api && request.method() == Method::DELETE && path.starts_with("/v1/machine/views/");
    let board_mutation = workspace
        && path.starts_with("/_workspace/agent/boards")
        && !matches!(request.method(), &Method::GET | &Method::HEAD);
    let (parts, body) = request.into_parts();
    let mut headers = parts.headers;
    let organization = if track_view {
        headers
            .get("x-ngertiin-organization")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned()
    } else {
        String::new()
    };
    clean_headers(&mut headers);
    if workspace {
        let account_cookies =
            workspace_account_path(&path) || path == "/_workspace/auth/sessions/current";
        let cookie = if account_cookies {
            workspace_account_cookies(&headers)
        } else {
            workspace_session_cookie(&headers)
        };
        headers.remove(header::COOKIE);
        if let Some(cookie) = cookie {
            headers.insert(header::COOKIE, cookie);
        }
    }
    let mut used_access = None;
    if api {
        let token = {
            let remote = &state.session.remote;
            headers.insert(
                header::ORIGIN,
                HeaderValue::from_str(&remote.origin).expect("Validated server origin"),
            );
            headers.remove(header::COOKIE);
            headers.remove(header::REFERER);
            for name in [
                "forwarded",
                "x-forwarded-proto",
                "x-real-ip",
                "x-cua-env-authorization",
                "proxy-connection",
            ] {
                headers.remove(name);
            }
            let token = match remote.authorization().await {
                Ok(token) => token,
                Err(error) if error.is::<crate::remote::SignInRequired>() => return (
                    StatusCode::UNAUTHORIZED,
                    axum::Json(
                        json!({"error":{"code":"UNAUTHORIZED", "message":"Sign in to continue."}}),
                    ),
                )
                    .into_response(),
                Err(_) => return unavailable(StatusCode::SERVICE_UNAVAILABLE),
            };
            session_guard = Some(remote.stream_guard().await);
            used_access = Some(token.clone());
            token
        };
        let Ok(value) = HeaderValue::from_str(&format!("Bearer {token}")) else {
            return unavailable(StatusCode::SERVICE_UNAVAILABLE);
        };
        headers.insert(header::AUTHORIZATION, value);
    }
    let target = format!(
        "{target}{}",
        parts
            .uri
            .path_and_query()
            .map(|v| v.as_str())
            .unwrap_or("/")
    );
    let client = if api || workspace {
        &state.session.remote.client
    } else {
        &state.client
    };
    let send = client
        .request(parts.method, target)
        .headers(headers)
        .body(reqwest::Body::wrap_stream(body.into_data_stream()))
        .send();
    let guard = session_guard.unwrap_or_else(|| state.retired.clone());
    let result = tokio::select! {
        biased;
        _ = state.retired.cancelled() => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
        _ = guard.cancelled() => return StatusCode::CONFLICT.into_response(),
        reply = send => reply,
    };
    let Ok(reply) = result else {
        return unavailable(StatusCode::BAD_GATEWAY);
    };
    let status = reply.status();
    if (api || workspace) && status.is_redirection() {
        return unavailable(StatusCode::BAD_GATEWAY);
    }
    if status == StatusCode::UNAUTHORIZED
        && !path.starts_with("/v1/machine/viewer/")
        && !path.starts_with("/v1/machine/views/")
        && let Some(access) = &used_access
    {
        state.session.remote.invalidate(access).await;
    }
    let mut headers = reply.headers().clone();
    #[cfg(target_os = "linux")]
    if workspace && path.starts_with("/_workspace/file-bytes/") && status.is_success() {
        state.download_names.remember(&parts.uri, &headers, &guard);
    }
    clean_headers(&mut headers);
    headers.remove(header::ACCESS_CONTROL_ALLOW_ORIGIN);
    let workspace_cookies: Vec<_> = if workspace {
        headers
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(workspace_loopback_cookie)
            .collect()
    } else {
        Vec::new()
    };
    headers.remove(header::SET_COOKIE);
    for cookie in workspace_cookies {
        headers.append(header::SET_COOKIE, cookie);
    }
    if workspace {
        headers.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("default-src 'none'; sandbox"),
        );
    }
    headers.remove(header::WWW_AUTHENTICATE);
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if forget_view && status.is_success() {
        state
            .session
            .remote
            .forget_view(path.trim_start_matches("/v1/machine/views/"))
            .await;
    }
    if board_mutation
        && status.is_success()
        && let Some(app) = &state.app
    {
        app.refresh();
    }
    let body = if track_view && status.is_success() {
        // Only this bounded control response is decoded; files and event streams stay streaming.
        let body = Body::from_stream(reply.bytes_stream());
        let Ok(bytes) = to_bytes(body, 65536).await else {
            return unavailable(StatusCode::BAD_GATEWAY);
        };
        if let Ok(value) = serde_json::from_slice(&bytes) {
            state
                .session
                .remote
                .register_view(
                    &value,
                    &organization,
                    presentation,
                    !state.retired.is_cancelled()
                        && !guard.is_cancelled()
                        && state
                            .session
                            .visible
                            .load(std::sync::atomic::Ordering::Acquire),
                )
                .await;
        }
        Body::from(bytes)
    } else {
        let shutdown = state.retired.clone();
        // Keep the backend's native rejection body when invalidation cancelled
        // that access token. Workspace streams always follow their own scope.
        let guard = if api && !status.is_success() {
            CancellationToken::new()
        } else {
            guard
        };
        Body::from_stream(reply.bytes_stream().take_until(async move {
            tokio::select! { _ = shutdown.cancelled() => {}, _ = guard.cancelled() => {} }
        }))
    };
    (status, headers, body).into_response()
}

fn workspace_session_cookie(headers: &HeaderMap) -> Option<HeaderValue> {
    let mut cookie = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .map(str::trim)
        .find(|pair| pair.starts_with("ngertiin_session="))
        .and_then(|pair| HeaderValue::from_str(pair).ok())?;
    cookie.set_sensitive(true);
    Some(cookie)
}

pub(crate) fn workspace_loopback_cookie(value: &HeaderValue) -> Option<HeaderValue> {
    let mut parts = value.to_str().ok()?.split(';').map(str::trim);
    let pair = parts.next()?;
    let (name, _) = pair.split_once('=')?;
    let path = if name == "ngertiin_session" {
        "/_workspace"
    } else if workspace_account_cookie_name(name) {
        "/_workspace/auth"
    } else {
        return None;
    };
    // The upstream connection stays HTTPS. WebKit's isolated data store joins the HTTP gateway on loopback.
    let mut cookie = format!("{pair}; Path={path}; HttpOnly; SameSite=Strict");
    for attribute in parts {
        let Some((name, _)) = attribute.split_once('=') else {
            continue;
        };
        if name.eq_ignore_ascii_case("max-age") || name.eq_ignore_ascii_case("expires") {
            cookie.push_str("; ");
            cookie.push_str(attribute);
        }
    }
    let mut cookie = HeaderValue::from_str(&cookie).ok()?;
    cookie.set_sensitive(true);
    Some(cookie)
}

fn workspace_account_path(path: &str) -> bool {
    path == "/_workspace/auth/accounts" || path.starts_with("/_workspace/auth/accounts/")
}

fn workspace_account_cookie_name(name: &str) -> bool {
    name.strip_prefix("ngertiin_account_").is_some_and(|id| {
        !id.is_empty()
            && id.len() <= 128
            && id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"_-".contains(&byte))
    })
}

fn workspace_account_cookies(headers: &HeaderMap) -> Option<HeaderValue> {
    let pairs = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .map(str::trim)
        .filter(|pair| {
            pair.split_once('=').is_some_and(|(name, _)| {
                name == "ngertiin_session" || workspace_account_cookie_name(name)
            })
        })
        .collect::<Vec<_>>();
    if pairs.is_empty() {
        return None;
    }
    let mut cookie = HeaderValue::from_str(&pairs.join("; ")).ok()?;
    cookie.set_sensitive(true);
    Some(cookie)
}

async fn static_asset(state: &GatewayState, request: Request<Body>) -> Response {
    if request.method() != Method::GET && request.method() != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let Ok(decoded) = percent_encoding::percent_decode_str(request.uri().path()).decode_utf8()
    else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if decoded.contains(['\\', '\0']) || decoded.split('/').any(|part| part == "..") {
        return StatusCode::FORBIDDEN.into_response();
    }
    let relative = PathBuf::from(decoded.trim_start_matches('/'));
    if relative
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(root) = &state.assets else {
        return unavailable(StatusCode::SERVICE_UNAVAILABLE);
    };
    let mut file = root.join(&relative);
    if !tokio::fs::metadata(&file).await.is_ok_and(|m| m.is_file()) {
        if relative.extension().is_some() {
            return StatusCode::NOT_FOUND.into_response();
        }
        file = root.join("index.html");
    }
    let Ok(canonical) = tokio::fs::canonicalize(&file).await else {
        return unavailable(StatusCode::SERVICE_UNAVAILABLE);
    };
    if !canonical.starts_with(root) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(stream) = tokio::fs::File::open(&canonical).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(metadata) = stream.metadata().await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(
            mime_guess::from_path(&file)
                .first_or_octet_stream()
                .essence_str(),
        )
        .unwrap(),
    );
    headers.insert(header::CONTENT_LENGTH, HeaderValue::from(metadata.len()));
    let cache_control = if relative.starts_with("assets") && canonical != root.join("index.html") {
        // Vite content-hashed assets are safe to cache immutably across desktop reloads.
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(cache_control),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(header::CONTENT_SECURITY_POLICY, state.csp.clone());
    let body = if request.method() == Method::HEAD {
        Body::empty()
    } else {
        Body::from_stream(ReaderStream::new(stream))
    };
    (headers, body).into_response()
}

async fn upgrade_vite(
    state: Arc<GatewayState>,
    request: Request<Body>,
    mut target: url::Url,
) -> Response {
    let (mut parts, _) = request.into_parts();
    let Ok(upgrade) = WebSocketUpgrade::from_request_parts(&mut parts, &()).await else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    target.set_scheme("ws").ok();
    target.set_path(parts.uri.path());
    target.set_query(parts.uri.query());
    upgrade
        .protocols(["vite-hmr"])
        .max_message_size(4 * 1024 * 1024)
        .on_upgrade(move |socket| bridge_vite(state, socket, target))
        .into_response()
}

async fn upgrade_media(state: Arc<GatewayState>, request: Request<Body>) -> Response {
    let remote = &state.session.remote;
    let path = request.uri().path();
    let segments: Vec<_> = path.split('/').collect();
    if segments.len() != 6
        || segments[..4] != ["", "v1", "machine", "viewer"]
        || segments[5] != "media"
        || segments[4].len() != 64
        || !segments[4].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(access) = remote.authorization().await else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let guard = remote.stream_guard().await;
    let target = format!(
        "{}{}",
        remote.origin,
        request.uri().path_and_query().unwrap()
    );
    let upstream = remote.client.get(target).bearer_auth(access);
    upgrade_upstream(state, request, upstream, guard, false).await
}

async fn upgrade_workspace_stream(state: Arc<GatewayState>, request: Request<Body>) -> Response {
    let Some(cookie) = workspace_session_cookie(request.headers()) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let guard = match current_team_scope(&state, &cookie).await {
        Ok(guard) => guard,
        Err(status) => return status.into_response(),
    };
    let remote = &state.session.remote;
    let target = format!(
        "{}{}",
        remote.origin,
        request.uri().path_and_query().unwrap()
    );
    let upstream = remote.client.get(target).header(header::COOKIE, cookie);
    upgrade_upstream(state, request, upstream, guard, true).await
}

async fn upgrade_upstream(
    state: Arc<GatewayState>,
    request: Request<Body>,
    upstream: reqwest::RequestBuilder,
    guard: CancellationToken,
    workspace: bool,
) -> Response {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use tokio_tungstenite::tungstenite::protocol::{Role, WebSocketConfig};
    let (mut parts, _) = request.into_parts();
    let Ok(upgrade) = WebSocketUpgrade::from_request_parts(&mut parts, &()).await else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let key = STANDARD.encode(uuid::Uuid::new_v4().as_bytes());
    let expected = tokio_tungstenite::tungstenite::handshake::derive_accept_key(key.as_bytes());
    let handshake = upstream
        .header(header::ORIGIN, &state.session.remote.origin)
        .header(header::CONNECTION, "Upgrade")
        .header(header::UPGRADE, "websocket")
        .header("Sec-WebSocket-Version", "13")
        .header("Sec-WebSocket-Key", key)
        .timeout(std::time::Duration::from_secs(10))
        .send();
    let reply = tokio::select! {
        biased;
        _ = state.retired.cancelled() => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
        _ = guard.cancelled() => return StatusCode::CONFLICT.into_response(),
        result = handshake => result,
    };
    let Ok(reply) = reply else {
        return unavailable(StatusCode::BAD_GATEWAY);
    };
    if reply.status() != StatusCode::SWITCHING_PROTOCOLS
        || reply
            .headers()
            .get("sec-websocket-accept")
            .and_then(|v| v.to_str().ok())
            != Some(&expected)
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Ok(peer) = reply.upgrade().await else {
        return unavailable(StatusCode::BAD_GATEWAY);
    };
    let upgrade = if workspace {
        upgrade
            .max_frame_size(128 * 1024)
            .max_message_size(128 * 1024)
    } else {
        upgrade.max_message_size(65536)
    };
    upgrade
        .on_upgrade(move |socket| async move {
            let config = workspace.then(|| {
                WebSocketConfig::default()
                    .max_message_size(Some(256 * 1024))
                    .max_frame_size(Some(256 * 1024))
            });
            let peer =
                tokio_tungstenite::WebSocketStream::from_raw_socket(peer, Role::Client, config)
                    .await;
            bridge_socket(state, socket, peer, guard).await;
        })
        .into_response()
}

async fn bridge_vite(state: Arc<GatewayState>, socket: WebSocket, target: url::Url) {
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    let Ok(mut request) = target.as_str().into_client_request() else {
        return;
    };
    request.headers_mut().insert(
        "sec-websocket-protocol",
        HeaderValue::from_static("vite-hmr"),
    );
    let Ok((peer, _)) = tokio_tungstenite::connect_async(request).await else {
        return;
    };
    bridge_socket(state, socket, peer, CancellationToken::new()).await;
}

async fn bridge_socket<S>(
    state: Arc<GatewayState>,
    socket: WebSocket,
    peer: tokio_tungstenite::WebSocketStream<S>,
    guard: CancellationToken,
) where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    use tokio_tungstenite::tungstenite::Message as PeerMessage;
    let (mut send, mut receive) = socket.split();
    let (mut upstream, mut downstream) = peer.split();
    tokio::select! {
        biased;
        _ = state.retired.cancelled() => {},
        _ = guard.cancelled() => {},
        _ = async {
            while let Some(Ok(message)) = receive.next().await {
                let message = match message {
                    Message::Text(text) => PeerMessage::Text(text.to_string().into()),
                    Message::Binary(bytes) => PeerMessage::Binary(bytes),
                    Message::Ping(bytes) => PeerMessage::Ping(bytes),
                    Message::Pong(bytes) => PeerMessage::Pong(bytes),
                    Message::Close(_) => break,
                };
                if upstream.send(message).await.is_err() { break; }
            }
        } => {},
        _ = async {
            while let Some(Ok(message)) = downstream.next().await {
                let message = match message {
                    PeerMessage::Text(text) => Message::Text(text.to_string().into()),
                    PeerMessage::Binary(bytes) => Message::Binary(bytes),
                    PeerMessage::Ping(bytes) => Message::Ping(bytes),
                    PeerMessage::Pong(bytes) => Message::Pong(bytes),
                    PeerMessage::Close(_) => break,
                    PeerMessage::Frame(_) => continue,
                };
                if send.send(message).await.is_err() { break; }
            }
        } => {},
    }
}

fn unavailable(status: StatusCode) -> Response {
    (status, axum::Json(json!({"error":{"code":"API_UNAVAILABLE", "message":"Reconnecting to your workspace…"}}))).into_response()
}
