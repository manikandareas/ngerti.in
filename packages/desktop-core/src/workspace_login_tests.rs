use super::*;
use crate::{
    profile::Profile,
    workspace_login::{PATH, REDEEM},
};
use reqwest::{Client, header};
use url::Url;

fn location(response: &reqwest::Response) -> Result<Url> {
    ensure!(
        response.status().is_redirection(),
        "Expected a sign-in redirect."
    );
    Ok(Url::parse(
        response
            .headers()
            .get(header::LOCATION)
            .context("No redirect.")?
            .to_str()?,
    )?)
}

use anyhow::Context;

#[tokio::test]
#[ignore = "Run with scripts/workspace-login.ts and its isolated HTTPS API"]
async fn native_workspace_browser_login() -> Result<()> {
    let home = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_LOGIN_TEST_HOME").context("No test profile.")?,
    );
    let profile: Profile = serde_json::from_slice(&std::fs::read(home.join("profile.json"))?)?;
    let issuer = std::env::var("NGERTIIN_LOGIN_TEST_ISSUER")?;
    ensure!(
        profile.server_origin.starts_with("https://127.0.0.1:")
            && issuer.starts_with("http://127.0.0.1:")
    );
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .timeout(Duration::from_secs(20))
        .build()?;
    let (open, mut browser) = tokio::sync::mpsc::unbounded_channel();
    let mut session = DesktopSession::new(
        profile,
        RuntimePaths {
            assets: home.join("web"),
            packaged: false,
        },
        Log::new(&home, vec![]),
    )?;
    Arc::get_mut(&mut Arc::get_mut(&mut session).unwrap().remote)
        .unwrap()
        .test_browser = Some(open);
    let remote = session.remote.clone();
    let gateway = gateway::start(session, None, &home).await?;
    let request = |method, path: &str| {
        client
            .request(method, format!("{}{path}", gateway.origin))
            .header("origin", &gateway.origin)
            .header("x-ngertiin-client", "workspace")
    };
    let login = |method| {
        request(method, PATH).header("x-ngertiin-desktop", &gateway.workspace_server_token)
    };
    use reqwest::Method;
    ensure!(request(Method::GET, PATH).send().await?.status() == StatusCode::FORBIDDEN);
    ensure!(request(Method::POST, REDEEM).send().await?.status() == StatusCode::FORBIDDEN);
    let options = login(Method::GET).send().await?;
    ensure!(
        options.status().is_success()
            && options.json::<Value>().await?
                == json!([{"provider":"oidc","name":"Test Workspace"}]),
        "Incorrect enabled providers."
    );
    let launch = || tokio::spawn(login(Method::POST).json(&json!({"provider":"oidc"})).send());
    let cancelled = launch();
    let stale = tokio::time::timeout(Duration::from_secs(10), browser.recv())
        .await?
        .context("No initial browser visit")?;
    ensure!(login(Method::DELETE).send().await?.status().is_success());
    ensure!(cancelled.await??.status() == StatusCode::CONFLICT);
    for deny in [true, false] {
        let pending = launch();
        let visit = tokio::time::timeout(Duration::from_secs(10), browser.recv())
            .await?
            .context("No provider visit")?;
        ensure!(
            visit != stale
                && visit.starts_with(&format!("{}/auth/social/oidc/start?handle=", remote.origin))
        );
        let start = remote
            .client
            .get(visit)
            .send()
            .await
            .map_err(|_| anyhow::anyhow!("Missing start response."))?;
        let provider = location(&start)?;
        ensure!(provider.origin().ascii_serialization() == issuer);
        let cookie = start
            .headers()
            .get(header::SET_COOKIE)
            .context("No state binding.")?
            .to_str()?
            .split(';')
            .next()
            .unwrap();
        let consent = client
            .get(provider)
            .header("x-test-choice", if deny { "deny" } else { "allow" })
            .send()
            .await
            .map_err(|_| anyhow::anyhow!("Missing OIDC response."))?;
        let callback = location(&consent)?;
        ensure!(callback.origin().ascii_serialization() == remote.origin);
        let result = remote
            .client
            .get(callback)
            .header(header::COOKIE, cookie)
            .send()
            .await
            .map_err(|_| anyhow::anyhow!("Missing callback response."))?;
        let target = location(&result)?;
        ensure!(
            target.host_str() == Some("127.0.0.1")
                && target.path() == "/callback"
                && target.scheme() == "http"
        );
        let mut duplicate = target.clone();
        duplicate.query_pairs_mut().append_pair("state", "previous");
        ensure!(
            client
                .get(duplicate)
                .send()
                .await
                .map_err(|_| anyhow::anyhow!("No loopback listener."))?
                .status()
                == StatusCode::BAD_REQUEST
        );
        ensure!(
            client
                .get(target.clone())
                .send()
                .await
                .map_err(|_| anyhow::anyhow!("No return response."))?
                .status()
                .is_success()
        );
        let outcome = pending.await??;
        ensure!(
            client.get(target).send().await.is_err(),
            "A spent callback was still listening."
        );
        if deny {
            ensure!(
                !outcome.status().is_success()
                    && !outcome.headers().contains_key(header::SET_COOKIE)
            );
            continue;
        }
        ensure!(
            outcome.status().is_success(),
            "The native workspace exchange failed."
        );
        let cookie = outcome
            .headers()
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(|h| h.to_str().ok())
            .find(|s| s.starts_with("ngertiin_session="))
            .context("No workspace session.")?;
        ensure!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
        let cookie = cookie.split(';').next().unwrap().to_owned();
        let user = outcome.json::<Value>().await?;
        ensure!(user["email"] == "social@example.test" && user.get("token").is_none());
        let me = || request(Method::GET, "/_workspace/auth/me").header(header::COOKIE, &cookie);
        ensure!(me().send().await?.json::<Value>().await?["id"] == user["id"]);
        ensure!(
            request(Method::DELETE, "/_workspace/auth/sessions/current")
                .header(header::COOKIE, &cookie)
                .send()
                .await?
                .status()
                .is_success()
        );
        ensure!(me().send().await?.status() == StatusCode::UNAUTHORIZED);
    }
    if let Ok(key) = std::env::var("NGERTIIN_LOGIN_TEST_BROWSER") {
        let visit = |data: Value| {
            client
                .post(format!("{issuer}/passkey"))
                .bearer_auth(&key)
                .json(&data)
                .send()
        };
        let challenge = visit(json!({"start":true})).await?.json::<Value>().await?;
        ensure!(challenge["mfaToken"].is_string());
        for cancel in [true, false] {
            let pending = tokio::spawn(login(Method::POST).json(&challenge).send());
            let href = tokio::time::timeout(Duration::from_secs(10), browser.recv())
                .await?
                .context("No browser passkey request")?;
            let url = Url::parse(&href)?;
            ensure!(
                url.host_str() == Some("localhost")
                    && url.scheme() == "https"
                    && url.query().is_none()
                    && url.path() == "/_workspace/desktop-passkey"
            );
            ensure!(
                visit(json!({"href":href})).await?.status().is_success(),
                "Browser did not return."
            );
            let outcome = pending.await??;
            if cancel {
                ensure!(
                    !outcome.status().is_success()
                        && !outcome.headers().contains_key(header::SET_COOKIE)
                );
                continue;
            }
            ensure!(
                outcome.status().is_success() && outcome.headers().contains_key(header::SET_COOKIE),
                "Passkey return did not start a session."
            );
            let user = outcome.json::<Value>().await?;
            ensure!(user["email"] == "mfa@example.test" && user.get("token").is_none());
        }
    }
    gateway.shutdown.cancel();
    Ok(())
}
