use axum::{
    body::Body,
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use futures_util::StreamExt;
use std::{sync::Arc, time::Duration};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

const PREVIEW_TTL: Duration = Duration::from_secs(30);
const HTML_POLICY: &str = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HtmlFile {
    team_id: String,
    group_id: String,
    file_id: String,
}

impl HtmlFile {
    pub(crate) fn path(&self) -> Option<String> {
        if [&self.team_id, &self.group_id, &self.file_id]
            .iter()
            .any(|id| {
                id.len() != 24
                    || !id
                        .bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            })
        {
            return None;
        }
        Some(format!(
            "/_workspace/file-bytes/teams/{}/file-transfers/{}/download?fileId={}&mode=html",
            self.team_id, self.group_id, self.file_id,
        ))
    }
}

struct Preview {
    id: Uuid,
    expires_at: tokio::time::Instant,
    file: reqwest::Response,
    session: CancellationToken,
}

#[derive(Default)]
pub(crate) struct HtmlPreviews(Mutex<Option<Preview>>);

impl HtmlPreviews {
    pub(crate) async fn issue(
        self: &Arc<Self>,
        file: reqwest::Response,
        session: CancellationToken,
    ) -> Uuid {
        let id = Uuid::new_v4();
        let expires_at = tokio::time::Instant::now() + PREVIEW_TTL;
        *self.0.lock().await = Some(Preview {
            id,
            expires_at,
            file,
            session: session.clone(),
        });
        let previews = self.clone();
        tokio::spawn(async move {
            tokio::select! {
                _ = session.cancelled() => {},
                _ = tokio::time::sleep_until(expires_at) => {},
            }
            previews.discard(id).await;
        });
        id
    }

    pub(crate) async fn discard(&self, id: Uuid) {
        let mut preview = self.0.lock().await;
        if preview.as_ref().is_some_and(|pending| pending.id == id) {
            preview.take();
        }
    }

    pub(crate) async fn redeem(&self, id: Uuid, shutdown: CancellationToken) -> Response {
        let pending = {
            let mut preview = self.0.lock().await;
            if !preview.as_ref().is_some_and(|pending| pending.id == id) {
                return StatusCode::NOT_FOUND.into_response();
            }
            preview.take().expect("The matching preview is present")
        };
        if pending.session.is_cancelled() || tokio::time::Instant::now() >= pending.expires_at {
            return StatusCode::NOT_FOUND.into_response();
        }
        let length = pending.file.content_length();
        let body = pending.file.bytes_stream().take_until(async move {
            tokio::select! {
                _ = shutdown.cancelled() => {},
                _ = pending.session.cancelled() => {},
            }
        });
        let mut response = Response::new(Body::from_stream(body));
        let headers = response.headers_mut();
        for (name, value) in [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (header::CONTENT_SECURITY_POLICY, HTML_POLICY),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CACHE_CONTROL, "no-store"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (
                header::HeaderName::from_static("cross-origin-opener-policy"),
                "same-origin",
            ),
        ] {
            headers.insert(name, HeaderValue::from_static(value));
        }
        if let Some(length) = length {
            headers.insert(header::CONTENT_LENGTH, HeaderValue::from(length));
        }
        response
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, body::to_bytes, routing::get};
    use serde_json::json;

    #[test]
    fn selection_builds_only_the_scoped_file_route() {
        let mut selection =
            json!({"teamId": "a".repeat(24), "groupId": "b".repeat(24), "fileId": "c".repeat(24)});
        assert!(
            serde_json::from_value::<HtmlFile>(selection.clone())
                .unwrap()
                .path()
                .unwrap()
                .ends_with(&format!("download?fileId={}&mode=html", "c".repeat(24)))
        );
        selection["fileId"] = json!("../auth/me");
        assert!(
            serde_json::from_value::<HtmlFile>(selection)
                .unwrap()
                .path()
                .is_none()
        );
    }

    #[tokio::test]
    async fn browser_handoff_streams_once_and_rejects_a_ended_session() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            axum::serve(
                listener,
                Router::new().route("/", get(|| async { "<h1>Result</h1>" })),
            )
            .await
            .unwrap();
        });
        let previews = Arc::new(HtmlPreviews::default());
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let current = CancellationToken::new();
        let ticket = previews
            .issue(client.get(&origin).send().await.unwrap(), current.clone())
            .await;
        let response = previews.redeem(ticket, CancellationToken::new()).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert!(
            response.headers()[header::CONTENT_SECURITY_POLICY]
                .to_str()
                .unwrap()
                .starts_with("sandbox allow-scripts")
        );
        assert_eq!(
            to_bytes(response.into_body(), 1024).await.unwrap(),
            "<h1>Result</h1>"
        );
        assert_eq!(
            previews
                .redeem(ticket, CancellationToken::new())
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
        let ticket = previews
            .issue(client.get(&origin).send().await.unwrap(), current.clone())
            .await;
        current.cancel();
        assert_eq!(
            previews
                .redeem(ticket, CancellationToken::new())
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
        server.abort();
    }
}
