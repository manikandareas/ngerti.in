//! Live account metadata only. No provider machine actions or screen access.
use super::*;
use crate::{
    Workspace,
    client::integrations::{Query, load},
};
use anyhow::{Context, Result};

#[test]
#[ignore = "Requires scripts/instabox.ts --live and a disposable loopback workspace"]
fn live_instabox_account() -> Result<()> {
    ensure!(
        std::env::var("NGERTIIN_RUNE_INSTABOX_PROBE").as_deref() == Ok("1"),
        "Explicit live probe required"
    );
    let root = std::env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing disposable fixture")?;
    let mut api = Workspace::open(std::path::Path::new(&root))?;
    ensure!(api.fixture, "A disposable loopback API is required");
    let email = "instabox@example.test";
    api.post("/auth/email/request-code", json!({"email":email}))?;
    let line = || -> Result<String> {
        let mut s = String::new();
        std::io::stdin().read_line(&mut s)?;
        ensure!(!s.trim().is_empty(), "Missing runner input");
        Ok(s)
    };
    let owner = api.login(email, line()?.trim())?;
    let user = id(&owner["id"])?;
    let created = api.post("/teams", json!({"name":"Box lab"}))?;
    let team = id(&created["team"]["id"])?;
    let other = api.post("/teams", json!({"name":"Private lab"}))?;
    let second = id(&other["team"]["id"])?;
    api.select_scope(user, team);
    let path = format!("/teams/{team}/instabox-accounts");
    ensure!(items(&load(&api, team, &Query::Team)?["instabox"]).is_empty());
    let key = line()?;
    let label = "Temporary account";
    let binding = api
        .post(&path, json!({"label":label,"apiKey":key.trim()}))
        .context("Validate and bind the temporary account")?;
    let id = id(&binding["id"])?;
    let check = (|| -> Result<()> {
        let listing = load(&api, team, &Query::Team)?;
        ensure!(
            items(&listing["instabox"])
                .iter()
                .any(|r| r["id"] == id && r["label"] == label),
            "Missing team connection"
        );
        let account = load(&api, team, &Query::Account(id.into()))?;
        let sizes = items(&account["sizes"]);
        ensure!(
            !sizes.is_empty()
                && sizes
                    .iter()
                    .all(|v| v["vcpus"].as_u64().is_some_and(|n| n > 0)
                        && v["memMiB"].as_u64().is_some_and(|n| n > 0)),
            "Invalid provider sizes"
        );
        ensure!(
            sizes
                .windows(2)
                .all(|rows| rows[0]["vcpus"].as_u64() <= rows[1]["vcpus"].as_u64()),
            "Unsorted sizes"
        );
        for data in [&binding, &listing, &account] {
            let result = data.to_string();
            ensure!(
                !result.contains(key.trim())
                    && !result.contains("encryptedApiKey")
                    && !result.contains("apiKey"),
                "Credential present in public metadata"
            );
        }
        println!(
            "Verified live Instabox, team connection and {} available size(s) with no credential in responses",
            sizes.len()
        );
        let usage = load(&api, team, &Query::Monitor("7d"))?;
        ensure!(
            usage["usedVcpus"].is_null()
                && items(&usage["boxes"]).is_empty()
                && items(&usage["points"]).is_empty(),
            "A team-linked account must not populate deployment usage"
        );
        api.select_scope(user, second);
        let other = load(&api, second, &Query::Team)?;
        ensure!(items(&other["instabox"]).is_empty());
        let denied = load(&api, second, &Query::Account(id.into()))
            .err()
            .context("Account crossed the team boundary")?;
        ensure!(
            denied.to_string().contains("instabox_account_not_bound"),
            "Unexpected second-team response"
        );
        println!("Verified separate deployment usage and second-team refusal");
        Ok(())
    })();
    api.select_scope(user, team);
    api.change(Method::DELETE, &format!("{path}/{id}"), None)
        .context("Unbind the temporary account")?;
    ensure!(items(&load(&api, team, &Query::Team)?["instabox"]).is_empty());
    ensure!(load(&api, team, &Query::Account(id.into())).is_err());
    println!("Verified account removal without touching provider machines");
    check
}
