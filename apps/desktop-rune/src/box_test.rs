// Restricted to the 128 × 96 synthetic RFB 3.8 source in desktop/tests/native/box-source.mjs.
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
#[ignore = "Run through scripts/box.ts with a disposable synthetic display"]
fn synthetic_box() -> Result<()> {
    let root = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing fixture")?,
    );
    let mut api = Workspace::open(&root)?;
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
        while !stream.read()? {
            ensure!(start.elapsed() < Duration::from_secs(12));
        }
        assert_eq!(stream.decoder.size, (128, 96));
        assert!(
            stream
                .decoder
                .pixels
                .as_chunks::<4>()
                .0
                .iter()
                .all(|p| *p == [255, 0, 255, 255])
        );
        assert!(stream.send(Command::Input(pointer(44, 66, 1))).is_err());
        eprintln!(
            "Verified view-only synthetic first frame in {} ms",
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
    first.send(Command::Input(pointer(44, 66, 0)))?;
    std::thread::sleep(Duration::from_millis(400));
    checkpoint("control")?;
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
