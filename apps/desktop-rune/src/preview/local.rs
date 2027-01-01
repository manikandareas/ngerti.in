//! User-initiated snapshots of a development server on this device. Remote
//! projects use the scoped project browser. Never send workspace headers here.
use super::*;
use reqwest::{Client, Url, header, redirect};

fn endpoint(address: &str) -> Result<Url> {
    let address = address.trim();
    ensure!(address.len() <= 2048 && !address.contains(['\\', '@', '#', '?']));
    let mut url = Url::parse(address)?;
    ensure!(
        url.scheme() == "http"
            && url.username().is_empty()
            && url.password().is_none()
            && url.port().is_some_and(|port| port >= 1024)
    );
    match url.host_str() {
        Some("localhost") => url.set_host(Some("127.0.0.1"))?,
        Some("127.0.0.1" | "[::1]") => {}
        _ => anyhow::bail!("Expected a loopback address"),
    }
    Ok(url)
}

async fn fetch(url: Url) -> Result<String> {
    let mut response = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .redirect(redirect::Policy::none())
        .build()?
        .get(url)
        .header(header::ACCEPT, "text/html")
        .send()
        .await?;
    ensure!(
        response.status().is_success()
            && response
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|h| h.to_str().ok())
                .and_then(|h| h.split(';').next())
                .is_some_and(|mime| mime.trim().eq_ignore_ascii_case("text/html"))
    );
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        ensure!(bytes.len() + chunk.len() <= LIMIT);
        bytes.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8(bytes)?)
}

pub(crate) fn open(s: &mut State, tx: &mut Tx) {
    let Ok(url) = endpoint(&s.preview_address.text) else {
        s.notice =
            tr("Enter a local HTTP address with a port, such as http://localhost:3000/.").into();
        return;
    };
    start(s, tx.window_key().map(String::from), url)
}

pub(super) fn start(s: &mut State, window: Option<String>, url: Url) {
    let Some(handle) = s.handle.clone() else {
        return;
    };
    let mut preview = Preview::new(window, url.as_str());
    preview.local = Some(url.clone());
    let id = preview.id;
    let cancel = preview.cancel.clone();
    s.notice.clear();
    preview.status = tr("Loading…");
    s.preview = Some(preview);
    std::thread::spawn(move || {
        let result = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(anyhow::Error::from)
            .and_then(|rt| {
                rt.block_on(async {
                    tokio::select! {
                        _ = cancel.cancelled() => anyhow::bail!("Closed preview"),
                        page = fetch(url) => page,
                    }
                })
            })
            .and_then(|html| document(&html));
        handle.update(move |s, _| {
            if let Some(p) = s.preview.as_mut().filter(|v| v.id == id) {
                match result {
                    Ok(page) => {
                        p.html = Some(page);
                        p.status = "";
                    }
                    Err(_) => p.status = tr("Could not load a local HTML page of up to 1 MiB."),
                }
            }
        })
    });
}

#[test]
fn only_the_local_development_server_is_eligible() {
    for bad in [
        "http://localhost",
        "https://localhost:3000",
        "http://user@localhost:3000",
        "file:///tmp/test",
        "http://localhost.example:3000",
        "http://localhost:3000/?secret=x",
        "http://127.0.0.1:22",
        "http://10.0.0.2:3000",
        "http://[::]:8080",
    ] {
        assert!(endpoint(bad).is_err(), "{bad}");
    }
    assert_eq!(
        endpoint("http://localhost:3000/app").unwrap().as_str(),
        "http://127.0.0.1:3000/app"
    );
    assert!(endpoint("http://[::1]:8080").is_ok());
}
