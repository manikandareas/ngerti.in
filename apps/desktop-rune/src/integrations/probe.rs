// The script owns a private loopback API, inbox and empty replica. No browser or runtime starts.
use super::*;
#[cfg(unix)]
#[path = "slack.rs"]
mod slack;
use anyhow::{Context, Result, ensure};
use client::Workspace;
use std::{env, fs::File, path::Path};

fn login(root: &Path, email: &str) -> Result<(Workspace, String)> {
    let api = Workspace::open(root)?;
    api.post("/auth/email/request-code", json!({"email":email}))?;
    println!("inbox {email}");
    let mut code = String::new();
    std::io::stdin().read_line(&mut code)?;
    let account = api.login(email, code.trim())?;
    Ok((api, id(&account["id"])?.to_owned()))
}

fn synthetic_message(bot: &str, key: &str, step: &str) -> Result<()> {
    println!("messaging {step} {bot} {key}");
    let mut status = String::new();
    std::io::stdin().read_line(&mut status)?;
    ensure!(status.trim() == "ok", "Unexpected synthetic message result");
    Ok(())
}

fn verify_access(
    api: &Workspace,
    team: &str,
    bot: &str,
    key: &str,
    synthetic_slack: bool,
) -> Result<()> {
    let read = || api::load(api, team, &Query::Access(bot.to_owned()));
    let before = read()?;
    ensure!(before["selected"] == json!([]), "Unexpected default grant");
    api::update_access(api, team, bot, key, &before["selected"], true)?;
    let granted = read()?;
    ensure!(granted["selected"] == json!([key]), "Grant not persisted");
    if synthetic_slack {
        synthetic_message(bot, key, "granted")?;
    }
    ensure!(api::update_access(api, team, bot, key, &before["selected"], false).is_err());
    api::update_access(api, team, bot, key, &granted["selected"], false)?;
    ensure!(read()?["selected"] == json!([]), "Grant not revoked");
    if synthetic_slack {
        synthetic_message(bot, key, "revoked")?;
        println!("Verified simulated Slack delivery once and denial after revoke");
    }
    Ok(())
}

fn audit(api: &Workspace, root: &Path, team: &str, owner: &str) -> Result<()> {
    let path = root.join("private-audit.zip");
    let scope = Journal::default();
    api::export_journal(api, team, &scope, &path)?;
    let mut archive = zip::ZipArchive::new(File::open(&path)?)?;
    let manifest: Value = serde_json::from_reader(archive.by_name("manifest.json")?)?;
    ensure!(
        manifest["scope"] == "mine"
            && manifest["teamId"] == team
            && manifest["generatedByUserId"] == owner,
        "Wrong audit scope"
    );
    for name in ["audit-events.csv", "resource-events.csv", "SHA256SUMS.txt"] {
        ensure!(archive.by_name(name)?.size() > 0, "Missing audit evidence");
    }
    drop(archive);
    ensure!(
        api::export_journal(api, team, &scope, &path).is_err(),
        "Audit export overwrote a file"
    );
    std::fs::remove_file(path)?;
    println!(
        "Verified private audit ZIP, caller and team, evidence files and overwrite protection"
    );
    Ok(())
}

fn oauth(api: &Workspace, team: &str, bot: &str, live: bool) -> Result<()> {
    let base = format!("/teams/{team}/composio-connectors");
    let reply = api.post(&base, json!({"toolkit":"slack","scope":"personal"}))?;
    let key = id(&reply["connection"]["id"])?;
    // Remove the pending upstream account even if validating the response fails.
    let result = (|| -> Result<()> {
        ensure!(
            api::authorization(&reply)?.is_some(),
            "Missing pending link"
        );
        let mut screen = Integrations::default();
        screen.start(Query::Connections);
        screen.pending = Some(key.to_owned());
        screen.accept(api::load(api, team, &Query::Connections));
        ensure!(
            screen.pending.as_deref() == Some(key)
                && list(&screen.data, "connections")
                    .iter()
                    .any(|r| r["id"] == key && r["status"] == "pending"),
            "Unconfirmed connection was activated"
        );
        if live {
            let checked = api.post(&format!("{base}/{key}/refresh"), json!({}))?;
            ensure!(checked["status"] == "pending", "Expected unclaimed link");
            let options = api::load(api, team, &Query::Access(bot.to_owned()))?;
            ensure!(
                !list(&options, "connections")
                    .iter()
                    .any(|row| row["id"] == key)
            );
            ensure!(api::update_access(api, team, bot, key, &json!([]), true).is_err());
        } else {
            screen.accept(api::load(api, team, &Query::Connections));
            ensure!(
                screen.pending.is_none()
                    && list(&screen.data, "connections")
                        .iter()
                        .any(|r| r["id"] == key && r["status"] == "active"),
                "Pending link did not settle"
            );
            verify_access(api, team, bot, key, true)?;
        }
        Ok(())
    })();
    api.change(Method::DELETE, &format!("{base}/{key}"), None)?;
    ensure!(list(&api::load(api, team, &Query::Connections)?, "connections").is_empty());
    result?;
    if live {
        println!(
            "Verified live pending Slack Link, refresh, grant denial and removal without sign-in"
        );
    } else {
        println!("Verified simulated Slack return, rejection of wrong identity, grant and revoke");
    }
    Ok(())
}

#[test]
#[ignore = "Run with scripts/integrations.ts against its isolated API"]
fn integrations_flow() -> Result<()> {
    let root = env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing fixture")?;
    let root = Path::new(&root);
    let live = match env::var("NGERTIIN_RUNE_INTEGRATIONS")?.as_str() {
        "live" => true,
        "synthetic" => false,
        _ => anyhow::bail!("Unknown fixture mode"),
    };
    let (mut api, owner) = login(root, "owner@example.test")?;
    let created = api.post("/teams", json!({"name":"Integration lab"}))?;
    let team = id(&created["team"]["id"])?;
    api.select_scope(&owner, team);
    let row = api.post(
        &format!("/agent/bots?teamId={team}"),
        json!({"title":"Ada"}),
    )?;
    let bot = id(&row["sessionId"])?;
    let catalog = |search: &str| {
        api::load(
            &api,
            team,
            &Query::Discover(Catalog {
                search: search.to_owned(),
                ..Default::default()
            }),
        )
    };
    let apps = catalog("")?;
    ensure!(
        apps["enabled"] == true && apps["canConnect"] == true,
        "Catalog disabled"
    );
    let slug = if live { "test_app" } else { "reference" };
    ensure!(
        list(&catalog(slug)?, "items")
            .iter()
            .any(|v| v["slug"] == slug && v["noAuth"] == true),
        "Missing no-auth test toolkit"
    );
    let chat = catalog("messaging")?;
    ensure!(!list(&chat, "items").is_empty(), "No messaging toolkits");
    ensure!(
        list(&catalog("slack")?, "items")
            .iter()
            .any(|v| v["slug"] == "slack" && v["managed"] == true)
    );
    let count = apps["total"].as_u64().unwrap_or_default() + list(&apps, "featured").len() as u64;
    println!("Verified {count} catalog entries, messaging search and managed Slack");
    let base = format!("/teams/{team}/composio-connectors");
    let body = json!({"toolkit":slug,"scope":"personal"});
    let inserted = api.post(&base, body.clone())?;
    ensure!(
        api::authorization(&inserted)?.is_none() && inserted["connection"]["status"] == "active"
    );
    let key = id(&inserted["connection"]["id"])?;
    verify_access(&api, team, bot, key, false)?;
    let guest_email = "guest@example.test";
    let invitation = api.post(
        &format!("/teams/{team}/invitations"),
        json!({"inviteeEmail":guest_email,"role":"VIEWER"}),
    )?;
    let invite = id(&invitation["invitation"]["id"])?;
    let (mut guest, guest_id) = login(root, guest_email)?;
    guest.post(&format!("/invitations/{invite}/accept"), json!({}))?;
    guest.select_scope(&guest_id, team);
    let visible = api::load(&guest, team, &Query::Connections)?;
    ensure!(visible["canConnect"] == false && list(&visible, "connections").is_empty());
    ensure!(
        guest.post(&base, body).is_err()
            && api::load(&guest, team, &Query::Access(bot.to_owned())).is_err()
    );
    api.change(Method::DELETE, &format!("{base}/{key}"), None)?;
    ensure!(api::update_access(&api, team, bot, key, &json!([]), true).is_err());
    println!(
        "Verified Bot grant and revoke, stale selection, viewer denial and disconnected grant denial"
    );
    audit(&api, root, team, &owner)?;
    oauth(&api, team, bot, live)?;
    if !live {
        cloud::probe(root)?;
    }
    println!("verified");
    Ok(())
}
