// This gateway has no action that returns input, a session, a Keychain reference,
// browser state, a page, or a credential-bearing request to the WebView.
mod prompt;
mod report;
mod store;
#[cfg(test)]
mod tests;

use super::{
    GatewayState, TraySession, workspace_account_id, workspace_json, workspace_session_cookie,
};
use crate::{local_runtime::LocalRuntime, tray_menu};
use axum::{
    Json,
    body::{Body, to_bytes},
    http::{HeaderValue, Method, Request, StatusCode},
    response::{IntoResponse, Response},
};
use report::{Outcome, Portal, approved_url};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::time::Duration;
use store::{Item, Login, Vault};
use tokio::sync::Mutex;
use url::Url;

static INPUT: Mutex<()> = Mutex::const_new(());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Command {
    action: Action,
    team_id: String,
    user_id: String,
    #[serde(default)]
    indonesian: bool,
    entry: Option<Entry>,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Action {
    Sync,
    Save,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Entry {
    id: Option<String>,
    revision: Option<u32>,
    login_url: String,
    name: String,
}

fn usable(entry: &Entry) -> bool {
    let Ok(url) = Url::parse(&entry.login_url) else {
        return false;
    };
    url.scheme() == "https"
        && url.host_str().is_some_and(|s| !s.ends_with('.'))
        && entry.login_url == format!("{}{}", url.origin().ascii_serialization(), url.path())
        && entry.login_url.len() <= 2048
        && entry.login_url.is_ascii()
        && !entry.name.trim().is_empty()
        && entry.name.chars().count() <= 80
        && !entry.name.chars().any(char::is_control)
        && entry.id.is_some() == entry.revision.is_some()
        && entry
            .id
            .as_ref()
            .is_none_or(|id| uuid::Uuid::parse_str(id).is_ok())
}

fn reply(state: &str) -> Response {
    Json(json!({"state":state})).into_response()
}

pub(super) async fn handle(state: &GatewayState, request: Request<Body>) -> Response {
    if !cfg!(target_arch = "aarch64") {
        return reply("unsupported");
    }
    let Some(app) = &state.app else {
        return reply("unavailable");
    };
    let Some(cookie) = workspace_session_cookie(request.headers()) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let Ok(body) = to_bytes(request.into_body(), 4096).await else {
        return StatusCode::PAYLOAD_TOO_LARGE.into_response();
    };
    let Ok(input) = serde_json::from_slice::<Command>(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if input.team_id.len() != 24
        || !input.team_id.bytes().all(|b| b.is_ascii_hexdigit())
        || (input.action == Action::Save) != input.entry.is_some()
        || input.entry.as_ref().is_some_and(|entry| !usable(entry))
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let session = {
        let streams = state.workspace_streams.lock().await;
        match &*state.tray_session.lock().await {
            TraySession::Unobserved => {}
            TraySession::Current(active) if active == cookie => {}
            _ => return StatusCode::UNAUTHORIZED.into_response(),
        }
        streams.clone()
    };
    let Some(mut team) = tray_menu::observe_scope(app) else {
        return reply("unavailable");
    };
    if !team
        .borrow()
        .as_ref()
        .is_some_and(|scope| scope.cookie == cookie && scope.team_id == input.team_id)
    {
        return reply("unavailable");
    }
    let Ok(_lease) = INPUT.try_lock() else {
        return reply("busy");
    };
    // Hold the lifecycle lock from the capability check until the isolated session is dropped.
    let Ok(runtime) = state.local_runtime.try_lock() else {
        return reply("busy");
    };
    let Some(input_epoch) = state.cua.input_epoch() else {
        return reply("computer_use");
    };
    if crate::cua_guard::is_active(app) {
        return reply("computer_use");
    }
    let Ok(user) = workspace_account_id(state, cookie.clone()).await else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    if user != input.user_id {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    if state.shutdown.is_cancelled() || session.is_cancelled() || team.has_changed().unwrap_or(true)
    {
        return reply("unavailable");
    }
    let Some(profile) = state.profile_home.to_str() else {
        return reply("unavailable");
    };
    let Ok(vault) = Vault::open(&state.session.remote.origin, &user, &input.team_id, profile)
    else {
        return reply("locked");
    };
    let desk = Desk {
        input_epoch,
        state,
        cookie,
        runtime: &runtime,
        vault,
        team_id: input.team_id,
        indonesian: input.indonesian,
    };
    tokio::select! {
        biased;
        _ = state.shutdown.cancelled() => reply("unavailable"),
        _ = session.cancelled() => reply("unavailable"),
        _ = team.changed() => reply("unavailable"),
        result = desk.run(input.entry) => result.unwrap_or_else(|_| reply("unavailable")),
    }
}

struct Desk<'a> {
    input_epoch: u64,
    state: &'a GatewayState,
    runtime: &'a LocalRuntime,
    cookie: HeaderValue,
    vault: Vault,
    team_id: String,
    indonesian: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Batch {
    device_id: String,
    protected: bool,
    inspect: Vec<Item>,
    cleanup: Vec<Item>,
    outstanding: Vec<Outstanding>,
    grant: Option<Grant>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Outstanding {
    id: String,
    operation_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Grant {
    id: String,
    context_id: String,
    document: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Claim {
    operation_id: String,
    item: Item,
    expires_at: String,
}

fn access_path(id: &str, action: &str) -> Result<String, ()> {
    uuid::Uuid::parse_str(id.strip_prefix("website-").ok_or(())?).map_err(|_| ())?;
    Ok(format!("credential-access/{id}/{action}"))
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum LoginMode {
    Dedicated,
    SameDevice,
}

fn login_mode(dedicated: bool, same_device: bool, url: &Url) -> Option<LoginMode> {
    if dedicated {
        Some(LoginMode::Dedicated)
    } else if same_device && url.host_str() == Some("127.0.0.1") {
        // A shared OS account is not an isolation boundary. Only disposable
        // loopback portals qualify for the development mode.
        Some(LoginMode::SameDevice)
    } else {
        None
    }
}

impl Desk<'_> {
    async fn post<T: DeserializeOwned>(&self, path: &str, mut body: Value) -> Result<T, ()> {
        body["proof"] = json!(self.vault.proof.as_str());
        workspace_json(
            self.state,
            Method::POST,
            &format!("/teams/{}/{path}", self.team_id),
            StatusCode::OK,
            self.cookie.clone(),
            Some(body),
        )
        .await
        .ok_or(())
    }

    async fn ack(&self, path: &str, body: Value) -> Result<(), ()> {
        #[derive(Deserialize)]
        struct Ack {
            ok: bool,
        }
        self.post::<Ack>(path, body)
            .await?
            .ok
            .then_some(())
            .ok_or(())
    }

    async fn run(&self, entry: Option<Entry>) -> Result<Response, ()> {
        let configured = std::env::var("NGERTIIN_PROTECTED_REPORT_URL")
            .ok()
            .as_deref()
            .and_then(approved_url);
        let mode = configured.as_ref().and_then(|url| {
            login_mode(
                crate::local_runtime::private_credential_device(),
                cfg!(all(debug_assertions, target_arch = "aarch64"))
                    && std::env::var("NGERTIIN_SAME_DEVICE_CREDENTIALS").as_deref() == Ok("1"),
                url,
            )
        });
        let portal = if let (Some(mode), Some(url)) = (mode, configured)
            && self.allowed(mode).await
        {
            Portal::inspect(url).await
        } else {
            None
        };
        let mut hello = json!({"state":"ready"});
        if let Some(site) = &portal {
            hello["portal"] = json!({"loginUrl":site.url.as_str(), "document":site.document});
        }
        let path = "website-credentials/sync";
        let batch: Batch = self.post(path, hello.clone()).await?;
        if batch.device_id != store::digest(self.vault.proof.as_bytes()) {
            return Err(());
        }
        let mut removed = Vec::new();
        let mut inspected = Vec::new();
        for key in &batch.cleanup {
            if store::remove(&self.vault.key(key)).is_ok() {
                removed.push(key);
            }
        }
        for key in &batch.inspect {
            let Ok(present) = self.vault.present(key) else {
                self.post::<Batch>(path, json!({"state":"locked"})).await?;
                return Ok(reply("locked"));
            };
            let mut item = json!(key);
            item["present"] = json!(present);
            inspected.push(item);
        }
        if !removed.is_empty() || !inspected.is_empty() {
            hello["removed"] = json!(removed);
            hello["inspected"] = json!(inspected);
            self.post::<Batch>(path, hello.clone()).await?;
        }
        for pending in &batch.outstanding {
            let outcome = self
                .vault
                .receipt(&pending.operation_id)?
                .unwrap_or(Outcome::Unknown);
            self.finish(&pending.id, &pending.operation_id, &outcome)
                .await?;
        }
        let saved = if let Some(entry) = entry {
            let Some(login) = self.collect(&entry).await? else {
                return Ok(reply("cancelled"));
            };
            // Long user input may outlast a heartbeat or the original account session.
            self.post::<Batch>(path, hello).await?;
            if !self.entry_allowed() {
                return Ok(reply("computer_use"));
            }
            self.save(entry, login).await?;
            true
        } else {
            if let (Some(grant), Some(site), Some(mode)) = (batch.grant, portal.as_ref(), mode) {
                self.execute(grant, site, mode, || self.allowed(mode))
                    .await?;
            }
            false
        };
        Ok(Json(
            json!({"state":"ready","deviceId":batch.device_id,"saved":saved,
            "protectedUrl":portal.filter(|_|batch.protected).map(|site| site.url.to_string())}),
        )
        .into_response())
    }

    async fn allowed(&self, mode: LoginMode) -> bool {
        self.entry_allowed()
            && match mode {
                LoginMode::Dedicated => self.runtime.website_input_isolated().await,
                LoginMode::SameDevice => true,
            }
    }

    fn entry_allowed(&self) -> bool {
        self.state.cua.input_epoch() == Some(self.input_epoch)
            && self
                .state
                .app
                .as_ref()
                .is_some_and(|app| !crate::cua_guard::is_active(app))
    }

    async fn collect(&self, entry: &Entry) -> Result<Option<Login>, ()> {
        if !self.entry_allowed() {
            return Err(());
        }
        let prompt = prompt::ask(&entry.login_url, false, self.indonesian);
        tokio::pin!(prompt);
        let result = loop {
            tokio::select! {
                result = &mut prompt => break result?,
                _ = tokio::time::sleep(Duration::from_millis(100)) => {
                    // Dropping the native prompt cancels its modal and clears the input buffers.
                    if !self.entry_allowed() { return Err(()); }
                }
            }
        };
        let Some((mut username, mut password)) = result else {
            return Ok(None);
        };
        if username.trim().is_empty()
            || password.is_empty()
            || entry.name.contains(username.as_str())
            || entry.name.contains(password.as_str())
            || !self.entry_allowed()
        {
            return Err(());
        }
        Ok(Some(Login {
            login_url: entry.login_url.clone(),
            username: std::mem::take(&mut *username),
            password: std::mem::take(&mut *password),
        }))
    }

    async fn save(&self, entry: Entry, login: Login) -> Result<(), ()> {
        let mut metadata =
            json!({"name":entry.name,"loginUrl":entry.login_url,"maskedUsername":login.masked()?});
        if let Some(id) = entry.id {
            metadata["id"] = json!(id);
            metadata["revision"] = json!(entry.revision);
        }
        let slot: Item = self.post("website-credentials/stage", metadata).await?;
        if self.state.cua.input_epoch() != Some(self.input_epoch) {
            return Err(());
        }
        self.vault.stage(&slot, &login)?;
        drop(login);
        // On a lost response the server either activated this slot or will schedule
        // its removal after the staging timeout. Never delete an acknowledged slot here.
        self.ack("website-credentials/commit", json!({"item":slot}))
            .await
    }

    async fn finish(&self, id: &str, operation: &str, result: &Outcome) -> Result<(), ()> {
        self.ack(
            &access_path(id, "receipt")?,
            json!({"operationId":operation,"result":result}),
        )
        .await?;
        // Retain a spent marker, without retaining report data on the device.
        self.vault.record(operation, &Outcome::Unknown)
    }

    async fn execute<F: Future<Output = bool> + Send>(
        &self,
        grant: Grant,
        site: &Portal,
        mode: LoginMode,
        allowed: impl Fn() -> F + Copy + Send + Sync,
    ) -> Result<(), ()> {
        if grant.document != site.document {
            return Err(());
        }
        let claim: Claim = self
            .post(
                &access_path(&grant.id, "claim")?,
                json!({"contextId":grant.context_id,"document":site.document}),
            )
            .await?;
        let operation = &claim.operation_id;
        let check_path = access_path(&grant.id, "check")?;
        let deadline = chrono::DateTime::parse_from_rfc3339(&claim.expires_at).map_err(|_| ())?;
        let valid = || async {
            if chrono::Utc::now() >= deadline || !allowed().await {
                return false;
            }
            let result = self
                .post::<Value>(&check_path, json!({"operationId":operation}))
                .await;
            result.is_ok_and(|v| v["valid"] == true)
                && chrono::Utc::now() < deadline
                && allowed().await
        };
        let Some(fresh) = Portal::inspect(site.url.clone())
            .await
            .filter(|p| p.document == grant.document)
        else {
            return self.finish(&grant.id, operation, &Outcome::Failed).await;
        };
        let verify = || async {
            // The local demo does not support secondary secrets.
            if mode == LoginMode::SameDevice {
                return None;
            }
            let (_, code) = prompt::ask(site.url.as_str(), true, self.indonesian)
                .await
                .ok()??;
            (!code.is_empty() && code.len() <= 128).then_some(code)
        };
        let run = async {
            // The workspace decision alone is insufficient on a Mac running an agent.
            // submit rechecks the live grant and input epoch before reading Keychain.
            if mode == LoginMode::SameDevice
                && (!valid().await || !prompt::confirm(site.url.as_str(), self.indonesian).await)
            {
                return Ok(Outcome::Failed);
            }
            fresh
                .submit(&self.vault, &claim.item, operation, valid, verify)
                .await
        };
        tokio::pin!(run);
        let result = loop {
            tokio::select! {
                outcome = &mut run => break outcome?,
                _ = tokio::time::sleep(Duration::from_secs(1)) => {
                    if !valid().await { break Outcome::Unknown; }
                }
            }
        };
        self.finish(&grant.id, operation, &result).await
    }
}
