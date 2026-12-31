// Restricted to the 128 × 96 synthetic RFB 3.8 source in desktop/tests/native/box-source.mjs.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    io::{self, Write},
    time::Instant,
};

fn ask(stage: &str) -> Result<String> {
    println!("{stage}");
    io::stdout().flush()?;
    let mut answer = String::new();
    ensure!(io::stdin().read_line(&mut answer)? > 0, "Fixture closed");
    Ok(answer.trim().to_owned())
}

fn send(socket: &mut Socket, bytes: &[u8]) -> Result<()> {
    socket.send(STANDARD.encode(bytes).into())?;
    Ok(())
}

fn read(socket: &mut Socket, n: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::with_capacity(n);
    while bytes.len() < n {
        let frame = socket.read()?;
        ensure!(
            frame.is_text() && frame.len() <= (n - bytes.len()).div_ceil(3) * 4,
            "Unexpected display frame"
        );
        let chunk = STANDARD.decode(frame.to_text()?)?;
        ensure!(
            !chunk.is_empty() && bytes.len() + chunk.len() <= n,
            "Unexpected packet length"
        );
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[test]
#[ignore = "Run through scripts/box.ts with a disposable synthetic display"]
fn synthetic_box() -> Result<()> {
    let root = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing fixture")?,
    );
    let api = Workspace::open(&root)?;
    let email = "viewer@example.test";
    api.post("/auth/email/request-code", json!({"email":email}))?;
    let user = api.login(email, &ask("box-inbox")?)?;
    let owner = id(&user["id"])?;
    api.post("/teams", json!({"name":"Viewer Lab"}))?;
    let teams = api.get("/teams")?;
    let team = id(&teams["teams"][0]["id"])?;
    let api = api.select(owner, team)?;
    let checkpoint = |step: &str| -> Result<()> {
        ensure!(
            ask(&format!("box-{step} {owner} {team}"))? == "ok",
            "Display checkpoint failed"
        );
        Ok(())
    };
    checkpoint("start")?;
    let devices = api.get(&format!("/agent/devices?teamId={team}"))?;
    let d = &devices["devices"][0];
    ensure!(
        d["label"] == "Disposable Box" && d["online"] == true && d["box"].is_object(),
        "Expected only the disposable Box"
    );
    let runtime = id(&d["desktopRuntimeId"])?;
    ensure!(
        runtime == format!("local_{owner}_{}", id(&d["deviceId"])?),
        "Wrong display owner"
    );
    let path = format!("teams/{team}/runtime-desktop/runtime/{runtime}");
    let connect = || -> Result<Socket> {
        let started = Instant::now();
        let display = api.post(&format!("/{path}"), json!({}))?;
        ensure!(display["display"] == 7, "Wrong test display");
        let mut ws = api.socket(
            &root,
            reqwest::Url::parse(&format!("{}/streams/{path}/7", api.base))?,
        )?;
        let banner = read(&mut ws, 12)?;
        assert_eq!(banner, b"RFB 003.008\n");
        send(&mut ws, &banner)?;
        assert_eq!(read(&mut ws, 2)?, [1, 1]);
        send(&mut ws, &[1])?;
        assert_eq!(read(&mut ws, 4)?, [0; 4]);
        send(&mut ws, &[1])?;
        let info = read(&mut ws, 25)?;
        assert_eq!(&info[..8], &[0, 128, 0, 96, 32, 24, 0, 1]);
        send(&mut ws, &[3, 0, 0, 0, 0, 0, 0, 128, 0, 96])?;
        let pixels = read(&mut ws, 16 + 128 * 96 * 4)?;
        assert_eq!(
            &pixels[..16],
            &[0, 0, 0, 1, 0, 0, 0, 0, 0, 128, 0, 96, 0, 0, 0, 0]
        );
        let (colors, extra) = pixels[16..].as_chunks::<4>();
        ensure!(
            extra.is_empty() && colors.iter().all(|p| *p == [255, 0, 255, 0]),
            "Incorrect display pixels"
        );
        eprintln!(
            "Verified synthetic first frame in {} ms",
            started.elapsed().as_millis()
        );
        Ok(ws)
    };
    let mut socket = connect()?;
    socket.send(
        json!({"t":"control","owner":"human","confirm":true})
            .to_string()
            .into(),
    )?;
    let reply: Value = serde_json::from_str(socket.read()?.to_text()?)?;
    ensure!(
        reply["t"] == "control" && reply["owner"] == "human",
        "No display lease"
    );
    send(&mut socket, &[5, 0, 0, 44, 0, 66])?;
    std::thread::sleep(Duration::from_millis(400));
    checkpoint("control")?;
    drop(socket);
    checkpoint("released")?;
    let mut second = connect()?;
    checkpoint("released")?;
    second.close(None)?;
    checkpoint("close")?;
    api.sign_out()?;
    eprintln!("Verified pointer, lease release after disconnect and view-only reconnect.");
    Ok(())
}
