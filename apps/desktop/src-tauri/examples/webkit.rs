//! Separate debug executable for native WebKit, which has no macOS Tauri
//! WebDriver. Only fixed test scripts run, against a temporary loopback profile.
//! No test hook, command channel or script is bundled with the product.

#[cfg(all(debug_assertions, unix))]
fn main() -> anyhow::Result<()> {
    use anyhow::{Context, ensure};
    use std::{io::IsTerminal, path::PathBuf};
    let home = PathBuf::from(std::env::var("NGERTIIN_DESKTOP_HOME")?).canonicalize()?;
    ensure!(std::env::var("NGERTIIN_TEST_SESSION")? == "1" && !std::io::stdin().is_terminal());
    ensure!(home.starts_with(std::env::temp_dir().canonicalize()?));
    let profile: serde_json::Value =
        serde_json::from_slice(&std::fs::read(home.join("profile.json"))?)?;
    let origin = url::Url::parse(profile["serverOrigin"].as_str().context("No test API")?)?;
    ensure!(origin.host_str() == Some("127.0.0.1") && origin.scheme() == "https");
    use sha2::{Digest, Sha256};
    let viewer = std::fs::read_to_string(home.join("viewer.js"))?;
    ensure!(
        format!("{:x}", Sha256::digest(viewer.as_bytes()))
            == std::env::var("NGERTIIN_TEST_VIEWER_DIGEST")?
    );
    let port = profile["uiPort"].as_u64().context("No test gateway")?;
    ngertiin_desktop_lib::run_ui(move |app| {
        let app = app.clone();
        std::thread::spawn(move || {
            if exercise(&app, port, &viewer).is_ok() {
                println!("webkit.passed");
            } else {
                println!("webkit.failed");
            }
            app.exit(0);
        });
    });
    Ok(())
}

#[cfg(all(debug_assertions, unix))]
fn exercise(app: &tauri::AppHandle, port: u64, viewer: &str) -> anyhow::Result<()> {
    use anyhow::{Context, ensure};
    use std::time::{Duration, Instant};
    use tauri::Manager;
    let window = app
        .get_webview_window("main")
        .context("No workspace window")?;
    let origin = format!("http://127.0.0.1:{port}");
    let mut progress = 0;
    let deadline = Instant::now() + Duration::from_secs(200);
    let mut sent = false;
    let mut logged_in = false;
    while Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(250));
        if !window
            .url()
            .is_ok_and(|url| url.origin().ascii_serialization() == origin)
        {
            continue;
        }
        let (tx, rx) = std::sync::mpsc::channel();
        let probe = "window.__testStep || (window.ngertiinDesktop && document.querySelector('#root')?.children.length ? 1 : 0)";
        window.eval_with_callback(probe, move |value| {
            let _ = tx.send(value.parse::<i32>().unwrap_or(0));
        })?;
        // On macOS wry queues scripts during navigation without their
        // callbacks. Probe again after WebKit has finished loading. Only
        // this read is repeatable, never the sign-in or workspace action.
        let Ok(step) = rx.recv_timeout(Duration::from_secs(5)) else {
            continue;
        };
        if step == 0 || step == progress {
            continue;
        }
        ensure!((1..=100).contains(&step));
        progress = step;
        if step == 61 {
            let (tx, rx) = std::sync::mpsc::channel();
            window.eval_with_callback("window.__testScope", move |value| {
                let _ = tx.send(serde_json::from_str::<[String; 2]>(&value));
            })?;
            let ids = rx.recv_timeout(Duration::from_secs(5))??;
            ensure!(
                ids.iter()
                    .all(|id| id.len() == 24 && id.bytes().all(|b| b.is_ascii_hexdigit()))
            );
            // Private pipe to the isolated API. This line is never relayed
            // to the CI log, and the input channel accepts only a fixed ack.
            println!("webkit.scope.{}.{}", ids[0], ids[1]);
        }
        println!("webkit.step.{step}");
        match step {
            1 if !sent => {
                window.eval(include_str!("../../tests/native/webkit-login.mjs"))?;
                sent = true;
            }
            3 if !logged_in => {
                let mut code = String::new();
                std::io::stdin().read_line(&mut code)?;
                let code = code.trim();
                ensure!(code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit()));
                window.eval(format!("window.__testVerify('{code}')"))?;
                logged_in = true;
            }
            1 if logged_in => {
                window.eval(format!("window.__testViewer=(async()=>{{\n{viewer}\nreturn true;\n}})().catch(()=>false);void 0;"))?;
                window.eval(concat!(
                    include_str!("../../tests/native/conversation.mjs"),
                    "\n",
                    include_str!("../../tests/native/webkit.mjs")
                ))?;
            }
            61 | 62 | 71..=73 => {
                let mut ack = String::new();
                std::io::stdin().read_line(&mut ack)?;
                ensure!(ack.trim() == "ok");
                window.eval(format!("window.__testAck={step}"))?;
            }
            98 | 99 => return Ok(()),
            100 => anyhow::bail!("The webview rejected a test step."),
            _ => {}
        }
    }
    anyhow::bail!("Native WebKit test timed out.")
}

#[cfg(not(all(debug_assertions, unix)))]
fn main() {}
