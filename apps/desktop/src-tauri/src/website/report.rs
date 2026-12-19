// V1 supports one explicitly configured report portal. No page script, WebView,
// browser profile, debugging transport, redirect, HAR, clipboard or shared cookie jar.
use super::store::{Item, Vault, digest};
use reqwest::{Client, Response, StatusCode, header};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use url::Url;
use zeroize::Zeroizing;

// An intentionally closed form grammar. Sites with other forms use manual sign-in.
const FORM: &str = r#"<form method="post" action="/login"><input name="username"><input name="password" type="password"><button>Sign in</button></form>"#;
const USER: &str =
    r#"<form method="post" action="/login"><input name="username"><button>Next</button></form>"#;
const PASSWORD: &str = r#"<form method="post" action="/login"><input name="password" type="password"><button>Sign in</button></form>"#;
const CODE: &str = r#"<form method="post" action="/verify"><input name="code" type="password"><button>Verify</button></form>"#;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Report {
    year: u16,
    month: u8,
    present_days: u8,
    absent_days: u8,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(super) enum Outcome {
    Completed { report: Report },
    Failed,
    VerificationRequired,
    Unknown,
}

pub(super) struct Portal {
    client: Client,
    pub url: Url,
    pub document: String,
    split: bool,
}

async fn bounded(mut response: Response, mime: &str) -> Option<Zeroizing<Vec<u8>>> {
    if response
        .headers()
        .get(header::CONTENT_TYPE)?
        .to_str()
        .ok()?
        .split(';')
        .next()?
        != mime
    {
        return None;
    }
    let mut body = Zeroizing::new(Vec::new());
    while let Some(chunk) = response.chunk().await.ok()? {
        if body.len() + chunk.len() > 4096 {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    Some(body)
}

fn session(response: &Response) -> Option<Zeroizing<String>> {
    let mut headers = response.headers().get_all(header::SET_COOKIE).iter();
    let value = headers.next()?.to_str().ok()?;
    let token = value
        .strip_prefix("__Host-session=")?
        .strip_suffix("; Path=/; Secure; HttpOnly; SameSite=Strict")?;
    if headers.next().is_some()
        || !(16..=128).contains(&token.len())
        || !token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
    {
        return None;
    }
    Some(Zeroizing::new(format!("__Host-session={token}")))
}

pub(super) fn approved_url(value: &str) -> Option<Url> {
    let url = Url::parse(value).ok()?;
    (url.scheme() == "https"
        && url.host_str().is_some_and(|host| !host.ends_with('.'))
        && value == format!("{}/login", url.origin().ascii_serialization()))
    .then_some(url)
}

impl Portal {
    pub async fn inspect(url: Url) -> Option<Self> {
        let url = approved_url(url.as_str())?;
        let builder = Client::builder()
            .https_only(true)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .referer(false)
            .timeout(Duration::from_secs(8));
        // A local development CA must never extend trust for remote portals.
        #[cfg(any(debug_assertions, test))]
        let builder = if url.host_str() == Some("127.0.0.1")
            && let Ok(path) = std::env::var(if cfg!(test) {
                "NGERTIIN_WEBSITE_FIXTURE_CA"
            } else {
                "NGERTIIN_REPORT_CA"
            }) {
            let ca = reqwest::Certificate::from_pem(&std::fs::read(path).ok()?).ok()?;
            builder
                .tls_built_in_root_certs(false)
                .add_root_certificate(ca)
        } else {
            builder
        };
        let client = builder.build().ok()?;
        let response = client.get(url.clone()).send().await.ok()?;
        if response.url() != &url || response.status() != StatusCode::OK {
            return None;
        }
        let bytes = bounded(response, "text/html").await?;
        let form = std::str::from_utf8(&bytes).ok()?.trim();
        if form != FORM && form != USER {
            return None;
        }
        Some(Self {
            client,
            url,
            document: digest(&bytes),
            split: form == USER,
        })
    }

    pub async fn submit<
        C: Future<Output = bool> + Send,
        V: Future<Output = Option<Zeroizing<String>>> + Send,
    >(
        self,
        vault: &Vault,
        item: &Item,
        operation: &str,
        allowed: impl Fn() -> C + Send,
        verification: impl FnOnce() -> V + Send,
    ) -> Result<Outcome, ()> {
        // Reserve atomically before the read. A crash beyond this point must never replay.
        let id = operation.to_owned();
        let previous = vault
            .worker(move |store| {
                if store.reserve(&id)? {
                    Ok(None)
                } else {
                    store.receipt(&id)?.map(Some).ok_or(())
                }
            })
            .await?;
        if let Some(outcome) = previous {
            return Ok(outcome);
        }
        if !allowed().await {
            vault.record(operation, &Outcome::Failed).await?;
            return Ok(Outcome::Failed);
        }
        let item = item.clone();
        let url = self.url.to_string();
        let result = match vault
            .worker(move |store| store.for_submission(&item, &url))
            .await
        {
            Ok(login) => self
                .fetch(login, allowed, verification)
                .await
                .unwrap_or(Outcome::Unknown),
            Err(()) => Outcome::Failed,
        };
        vault.record(operation, &result).await?;
        Ok(result)
    }

    async fn fetch<
        C: Future<Output = bool> + Send,
        V: Future<Output = Option<Zeroizing<String>>> + Send,
    >(
        self,
        login: super::store::Login,
        allowed: impl Fn() -> C + Send,
        verification: impl FnOnce() -> V + Send,
    ) -> Option<Outcome> {
        // A Keychain read may block. Recheck authorization before even the first byte is sent.
        if !allowed().await {
            return Some(Outcome::Failed);
        }
        let post = || self.client.post(self.url.clone());
        let mut response = if self.split {
            let first = post()
                .form(&[("username", &login.username)])
                .send()
                .await
                .ok()?;
            if first.status() != StatusCode::OK {
                return Some(Outcome::Failed);
            }
            let cookie = session(&first)?;
            if bounded(first, "text/html").await?.as_slice() != PASSWORD.as_bytes() {
                return Some(Outcome::VerificationRequired);
            }
            if !allowed().await {
                return None;
            }
            post()
                .header(header::COOKIE, cookie.as_str())
                .form(&[("password", &login.password)])
        } else {
            post().form(&[("username", &login.username), ("password", &login.password)])
        }
        .send()
        .await
        .ok()?;
        drop(login);
        if response.status() == StatusCode::ACCEPTED {
            let cookie = session(&response)?;
            if bounded(response, "text/html").await?.as_slice() != CODE.as_bytes() {
                return Some(Outcome::VerificationRequired);
            }
            if !allowed().await {
                return None;
            }
            let Some(code) = verification().await else {
                return Some(Outcome::VerificationRequired);
            };
            if !allowed().await {
                return None;
            }
            response = self
                .client
                .post(self.url.join("/verify").ok()?)
                .header(header::COOKIE, cookie.as_str())
                .form(&[("code", code.as_str())])
                .send()
                .await
                .ok()?;
        }
        match response.status() {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => return Some(Outcome::Failed),
            StatusCode::NO_CONTENT => {}
            _ => return None,
        }
        let cookie = session(&response)?;
        if !allowed().await {
            return None;
        }
        let report = self
            .client
            .get(self.url.join("/report").ok()?)
            .header(header::COOKIE, cookie.as_str())
            .send()
            .await
            .ok()?;
        if report.status() != StatusCode::OK {
            return None;
        }
        let report: Report =
            serde_json::from_slice(&bounded(report, "application/json").await?).ok()?;
        if !(2000..=2100).contains(&report.year)
            || !(1..=12).contains(&report.month)
            || u16::from(report.present_days) + u16::from(report.absent_days) > 31
        {
            return None;
        }
        if !allowed().await {
            return None;
        }
        Some(Outcome::Completed { report })
    }
}
