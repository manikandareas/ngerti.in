use std::{collections::HashMap, sync::Mutex, time::Duration};

use axum::{
    Json,
    body::{Body, to_bytes},
    extract::Query,
    http::{Method, Request, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;
use url::Url;

pub const AUTHORIZE: &str = "/_desktop/personal-credential/authorize";
pub const CALLBACK: &str = "/_desktop/personal-credential/callback";

#[derive(Default)]
pub struct PersonalCredentials(Mutex<HashMap<String, Pending>>);

struct Pending {
    attempt_id: uuid::Uuid,
    provider: String,
    sender: oneshot::Sender<Callback>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Authorization {
    provider: String,
    state: String,
    authorize_url: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Callback {
    provider: String,
    state: String,
    code: Option<String>,
    error: Option<String>,
}

fn state_token(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn oauth_state(value: &str) -> bool {
    state_token(value) || (value.len() == 48 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

fn browser_return(status: StatusCode, message: &'static str) -> Response {
    (
        status,
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        message,
    )
        .into_response()
}

impl PersonalCredentials {
    pub async fn authorize(&self, request: Request<Body>, origin: &str) -> Response {
        if request.method() != Method::POST {
            return StatusCode::METHOD_NOT_ALLOWED.into_response();
        }
        let headers = request.headers();
        if headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) != Some(origin) {
            return StatusCode::FORBIDDEN.into_response();
        }
        if headers
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            != Some("application/json")
        {
            return StatusCode::UNSUPPORTED_MEDIA_TYPE.into_response();
        }
        let Ok(bytes) = to_bytes(request.into_body(), 16384).await else {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        };
        let Ok(body) = serde_json::from_slice::<Authorization>(&bytes) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let Ok(url) = Url::parse(&body.authorize_url) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let development =
            cfg!(debug_assertions) && url.scheme() == "http" && url.host_str() == Some("127.0.0.1");
        if !oauth_state(&body.state)
            || !matches!(
                body.provider.as_str(),
                "github"
                    | "linear"
                    | "gmail"
                    | "google-drive"
                    | "google-calendar"
                    | "asana"
                    | "jira"
                    | "sentry"
                    | "gitlab"
                    | "plaud"
                    | "trello"
                    | "slack"
                    | "discord"
                    | "posthog"
            )
            || body.authorize_url.len() > 8192
            || body.authorize_url.chars().any(char::is_control)
            || (url.scheme() != "https" && !development)
            || url.host_str().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return StatusCode::BAD_REQUEST.into_response();
        }
        let (sender, receiver) = oneshot::channel();
        let attempt_id = uuid::Uuid::new_v4();
        {
            let mut pending = self.0.lock().unwrap();
            pending.retain(|_, request| !request.sender.is_closed());
            if pending.contains_key(&body.state) {
                return StatusCode::CONFLICT.into_response();
            }
            pending.insert(
                body.state.clone(),
                Pending {
                    attempt_id,
                    provider: body.provider,
                    sender,
                },
            );
        }

        let opened = tokio::task::spawn_blocking(move || {
            let result = open::that(url.as_str());
            #[cfg(target_os = "macos")]
            let result = result.or_else(|_| open::with(url.as_str(), "Safari"));
            result
        })
        .await;
        let result = if matches!(opened, Ok(Ok(()))) {
            match tokio::time::timeout(Duration::from_secs(600), receiver).await {
                Ok(Ok(payload)) => {
                    ([(header::CACHE_CONTROL, "no-store")], Json(payload)).into_response()
                }
                _ => StatusCode::REQUEST_TIMEOUT.into_response(),
            }
        } else {
            StatusCode::BAD_GATEWAY.into_response()
        };
        let mut pending = self.0.lock().unwrap();
        if pending
            .get(&body.state)
            .is_some_and(|flow| flow.attempt_id == attempt_id)
        {
            pending.remove(&body.state);
        }
        result
    }

    pub fn callback(&self, request: Request<Body>) -> Response {
        if request.method() != Method::GET {
            return StatusCode::METHOD_NOT_ALLOWED.into_response();
        }
        let Ok(Query(payload)) = Query::<Callback>::try_from_uri(request.uri()) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let valid_result = match (&payload.code, &payload.error) {
            (Some(code), None) => state_token(code),
            (None, Some(error)) => !error.is_empty() && error.len() <= 128,
            _ => false,
        };
        if !oauth_state(&payload.state) || !valid_result {
            return StatusCode::BAD_REQUEST.into_response();
        }

        let mut pending = self.0.lock().unwrap();
        let matching = pending
            .get(&payload.state)
            .is_some_and(|flow| flow.provider == payload.provider && !flow.sender.is_closed());
        if matching
            && pending
                .remove(&payload.state)
                .is_some_and(|flow| flow.sender.send(payload).is_ok())
        {
            browser_return(
                StatusCode::OK,
                "Return to Ngertiin to finish connecting your account.",
            )
        } else {
            browser_return(
                StatusCode::GONE,
                "This connection request expired. Start again from Ngertiin.",
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn personal_credential_callback_matches_provider_and_delivers_once() {
        let flows = PersonalCredentials::default();
        let state = "s".repeat(32);
        let code = "c".repeat(32);
        let (sender, mut receiver) = oneshot::channel();
        flows.0.lock().unwrap().insert(
            state.clone(),
            Pending {
                attempt_id: uuid::Uuid::new_v4(),
                provider: "github".into(),
                sender,
            },
        );
        let callback = |provider| {
            flows.callback(
                Request::builder()
                    .uri(format!(
                        "{CALLBACK}?provider={provider}&state={state}&code={code}"
                    ))
                    .body(Body::empty())
                    .unwrap(),
            )
        };

        assert_eq!(callback("linear").status(), StatusCode::GONE);
        let accepted = callback("github");
        assert_eq!(accepted.status(), StatusCode::OK);
        assert_eq!(accepted.headers()[header::CACHE_CONTROL], "no-store");
        assert_eq!(
            receiver.try_recv().unwrap().code.as_deref(),
            Some(code.as_str())
        );
        assert_eq!(callback("github").status(), StatusCode::GONE);
    }
}
