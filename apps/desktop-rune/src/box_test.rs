// Only the disposable Box owned by scripts/box.ts may receive test input.
use super::stream::Stream;
use super::*;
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

#[test]
#[ignore = "Run through scripts/box.ts with a disposable display"]
fn disposable_box() -> Result<()> {
    let root = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing fixture")?,
    );
    let fixture = Workspace::open(&root)?;
    // Use the same server selection and WebSocket trust path as a normal window.
    let (mut api, _) = client::server::remote(&root, fixture.conversation_origin())?;
    let xvnc = std::env::var("NGERTIIN_TEST_BOX").as_deref() == Ok("1");
    let email = "viewer@example.test";
    api.post("/auth/email/request-code", json!({"email":email}))?;
    let user = api.login(email, &ask("box-inbox")?)?;
    let owner = id(&user["id"])?;
    api.post("/teams", json!({"name":"Viewer Lab"}))?;
    let teams = api.get("/teams")?;
    let team = id(&teams["teams"][0]["id"])?;
    api.select_scope(owner, team);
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
    let target = Target {
        route: format!("runtime/{runtime}"),
        display: None,
    };
    let connect = || -> Result<Stream> {
        let start = Instant::now();
        let mut stream = Stream::connect(&api, team, &target)?;
        while stream.read()? != Some(true) {
            ensure!(start.elapsed() < Duration::from_secs(12));
        }
        assert_eq!(
            stream.decoder.size,
            if xvnc { (420, 300) } else { (128, 96) }
        );
        let (pixels, extra) = stream.decoder.pixels.as_chunks::<4>();
        assert!(extra.is_empty());
        let (width, height) = stream.decoder.size;
        assert_eq!(pixels.len(), width as usize * height as usize);
        let different = pixels.iter().filter(|p| **p != [255, 0, 255, 255]).count();
        // Xvnc composites its cursor into the otherwise solid test surface.
        assert!(different <= if xvnc { 1024 } else { 0 });
        assert!(stream.send(Command::Input(pointer(44, 66, 1))).is_err());
        eprintln!(
            "Verified view-only {} first frame in {} ms",
            if xvnc { "Xvnc" } else { "synthetic" },
            start.elapsed().as_millis()
        );
        Ok(stream)
    };
    let decide = |s: &mut Stream, cmd, expected| -> Result<()> {
        s.send(cmd)?;
        while matches!(s.lease, Lease::Asking | Lease::Releasing) {
            s.read()?;
        }
        assert_eq!(s.lease, expected);
        Ok(())
    };
    let mut first = connect()?;
    let mut second = connect()?;
    decide(&mut first, Command::Take, Lease::Held)?;
    decide(&mut second, Command::Take, Lease::Busy)?;
    assert!(second.send(Command::Input(pointer(44, 66, 1))).is_err());
    let started = Instant::now();
    first.send(Command::Input(pointer(44, 66, 0)))?;
    if !xvnc {
        std::thread::sleep(Duration::from_millis(400));
    }
    checkpoint("control")?;
    if xvnc {
        eprintln!(
            "Verified Xvnc pointer through the tunnel in {} ms including polling",
            started.elapsed().as_millis()
        );
    }
    decide(&mut first, Command::Release, Lease::Watching)?;
    assert!(first.send(Command::Input(pointer(44, 66, 1))).is_err());
    checkpoint("released")?;
    decide(&mut second, Command::Take, Lease::Held)?;
    drop(second);
    checkpoint("released")?;
    drop(first);
    drop(connect()?);
    checkpoint("released")?;
    checkpoint("close")?;
    api.sign_out()?;
    eprintln!(
        "Verified two viewers, exclusive control, handoff, disconnect and view-only reconnect."
    );
    Ok(())
}
