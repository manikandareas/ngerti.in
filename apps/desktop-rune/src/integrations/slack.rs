// Test-only interactive flow. A fresh identity and workspace, no Bot or tool execution.
use super::*;
use std::{
    io::{BufRead, Write},
    os::unix::net::UnixStream,
    sync::mpsc,
    thread,
    time::Instant,
};

fn status(api: &Workspace, team: &str, key: &str, refresh: bool) -> Result<bool> {
    if refresh {
        let row = api.post(
            &format!("/teams/{team}/composio-connectors/{key}/refresh"),
            json!({}),
        )?;
        ensure!(row["id"] == key && row["toolkit"] == "slack" && row["scope"] == "personal");
    }
    let mut screen = Integrations::default();
    screen.start(Query::Connections);
    screen.accept(api::load(api, team, &Query::Connections));
    let [row] = list(&screen.data, "connections") else {
        anyhow::bail!("Expected a single test connection")
    };
    ensure!(
        row["id"] == key
            && row["toolkit"] == "slack"
            && row["scope"] == "personal"
            && row["canManage"] == true
    );
    match row["status"].as_str() {
        Some("active") if screen.pending.is_none() => Ok(true),
        Some("pending") if screen.pending.as_deref() == Some(key) => Ok(false),
        _ => anyhow::bail!("Unexpected connection state"),
    }
}

fn revoke(api: &Workspace, team: &str, key: &str) -> Result<()> {
    let path = format!("/teams/{team}/composio-connectors/{key}");
    // Only retry a delete if a fresh read still shows the exact test connection.
    for _ in 0..3 {
        let _ = api.change(Method::DELETE, &path, None);
        let inventory = api::load(api, team, &Query::Connections)?;
        if !list(&inventory, "connections")
            .iter()
            .any(|row| row["id"] == key)
        {
            println!("slack revoked");
            return Ok(());
        }
        thread::sleep(Duration::from_secs(1));
    }
    anyhow::bail!("Test connection removal unconfirmed")
}

#[test]
#[ignore = "Run with scripts/slack.ts only. Requires an explicit browser action."]
fn slack_consent() -> Result<()> {
    let root = env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing fixture")?;
    let root = Path::new(&root);
    ensure!(env::var("NGERTIIN_RUNE_SLACK")? == "consent");
    let (mut api, owner) = login(root, "owner@example.test")?;
    let created = api.post("/teams", json!({"name":"Slack consent test"}))?;
    let team = id(&created["team"]["id"])?;
    api.select_scope(&owner, team);
    let catalog = api::load(
        &api,
        team,
        &Query::Discover(Catalog {
            search: "slack".into(),
            ..Default::default()
        }),
    )?;
    ensure!(
        catalog["canConnect"] == true
            && list(&catalog, "items")
                .iter()
                .any(|r| r["slug"] == "slack" && r["managed"] == true && r["noAuth"] != true)
    );
    ensure!(list(&api::load(&api, team, &Query::Connections)?, "connections").is_empty());
    let (send, commands) = mpsc::channel();
    thread::spawn(move || {
        for line in std::io::stdin()
            .lock()
            .lines()
            .map_while(std::result::Result::ok)
        {
            if send.send(line).is_err() {
                break;
            }
        }
    });
    println!("slack ready");
    if commands.recv_timeout(Duration::from_secs(1800)).as_deref() != Ok("consent") {
        println!("slack unused");
        return Ok(());
    }
    let deadline = Instant::now() + Duration::from_secs(600);
    let endpoint = format!("/teams/{team}/composio-connectors");
    let reply = match api.post(&endpoint, json!({"toolkit":"slack","scope":"personal"})) {
        Ok(reply) => reply,
        Err(error) => {
            // An unanswered POST must not be replayed. This one-use workspace was empty.
            let inventory = api::load(&api, team, &Query::Connections)?;
            if let [row] = list(&inventory, "connections")
                && row["toolkit"] == "slack"
                && row["scope"] == "personal"
                && row["canManage"] == true
            {
                revoke(&api, team, id(&row["id"])?)?;
            }
            return Err(error);
        }
    };
    let key = id(&reply["connection"]["id"])?.to_owned();
    let result = (|| -> Result<()> {
        ensure!(
            reply["connection"]["toolkit"] == "slack" && reply["connection"]["scope"] == "personal"
        );
        {
            let link = api::authorization(&reply)?.context("Missing link")?;
            drop(reply);
            ensure!(!status(&api, team, &key, false)?);
            // A private, single-use Unix socket delivers the URL to the browser redirect.
            // It must never be printed or passed in the environment or command arguments.
            let mut handoff = UnixStream::connect(root.join("link.sock"))?;
            handoff.set_write_timeout(Some(Duration::from_secs(2)))?;
            handoff.write_all(link.as_bytes())?;
        }
        println!("slack pending");
        while let Ok(command) =
            commands.recv_timeout(deadline.saturating_duration_since(Instant::now()))
        {
            if command == "quit" || command == "revoke" {
                return Ok(());
            }
            if !matches!(command.as_str(), "status" | "refresh" | "finish") {
                continue;
            }
            match status(&api, team, &key, command != "status") {
                Ok(true) => {
                    println!("slack active");
                    if command == "finish" {
                        return Ok(());
                    }
                }
                Ok(false) => println!("slack pending"),
                Err(_) => println!("slack unknown"),
            }
        }
        println!("slack expired");
        Ok(())
    })();
    revoke(&api, team, &key)?;
    result
}
