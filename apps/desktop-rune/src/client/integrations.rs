// Workspace routes only. Composio settles browser authorizations on the inventory read.
use super::*;
use reqwest::Url;

#[derive(Clone, Default)]
pub(crate) struct Catalog {
    pub search: String,
    pub category: String,
    pub page: usize,
}

#[derive(Clone, Default, PartialEq)]
pub(crate) struct Journal {
    pub team_wide: bool,
    pub mutations: bool,
    pub events: bool,
    pub days: i64,
    pub cursor: String,
    pub conversation: String,
}

#[derive(Clone)]
pub(crate) enum Query {
    Discover(Catalog),
    Templates,
    Connections,
    Bots(String),
    Access(String),
    Team,
    Account(String),
    Journal(Journal),
    Monitor(&'static str),
    Cloud,
    Activity(String, String),
}

fn query(path: &str, params: &[(&str, &str)]) -> Result<String> {
    let mut url = Url::parse("https://workspace.invalid/")?;
    for (key, value) in params {
        if !value.is_empty() {
            url.query_pairs_mut().append_pair(key, value);
        }
    }
    Ok(format!(
        "{path}?{}",
        url.query().context("Missing search parameters")?
    ))
}

fn segment(key: &str) -> Result<&str> {
    id(&json!(key))?;
    Ok(key)
}

impl Query {
    fn path(&self, team: &str) -> Result<String> {
        let base = format!("/teams/{}", segment(team)?);
        Ok(match self {
            Self::Templates => bail!("Templates are bundled with the desktop"),
            Self::Discover(q) => query(
                &format!("{base}/composio-connectors/catalog"),
                &[
                    ("group", "apps"),
                    ("q", q.search.trim()),
                    ("category", &q.category),
                    ("page", &q.page.min(100).to_string()),
                ],
            )?,
            Self::Bots(cursor) => query(
                "/agent/conversations",
                &[
                    ("teamId", team),
                    ("scope", "mine"),
                    ("bots", "true"),
                    ("archived", "exclude"),
                    ("limit", "100"),
                    ("cursor", cursor),
                ],
            )?,
            Self::Access(key) => format!(
                "/agent/conversations/{}?teamId={team}&messages=omit&runtimeState=omit",
                segment(key)?
            ),
            Self::Connections => format!("{base}/composio-connectors"),
            Self::Team => format!("{base}/connectors"),
            Self::Account(key) => format!("{base}/instabox-accounts/{}", segment(key)?),
            Self::Monitor(_) => format!("{base}/box-usage"),
            Self::Cloud => format!("{base}/cloud/summary"),
            Self::Activity(period, cursor) => query(
                &format!("{base}/cloud/activity"),
                &[("periodId", period), ("cursor", cursor)],
            )?,
            Self::Journal(j) if !j.conversation.is_empty() => {
                format!("/agent-journal/{}?teamId={team}", segment(&j.conversation)?)
            }
            Self::Journal(j) => j.path(team, false)?,
        })
    }
}

impl Journal {
    fn path(&self, team: &str, export: bool) -> Result<String> {
        let from = if self.days > 0 {
            use time::{OffsetDateTime, format_description::well_known::Rfc3339};
            (OffsetDateTime::now_utc() - time::Duration::days(self.days))
                .replace_nanosecond(0)?
                .format(&Rfc3339)?
        } else {
            String::new()
        };
        query(
            if export {
                "/agent-journal/export"
            } else {
                "/agent-journal"
            },
            &[
                (
                    "view",
                    if self.events || export {
                        "events"
                    } else {
                        "conversations"
                    },
                ),
                ("teamId", segment(team)?),
                ("scope", if self.team_wide { "team" } else { "mine" }),
                ("mutationsOnly", if self.mutations { "true" } else { "" }),
                ("from", &from),
                ("cursor", if export { "" } else { &self.cursor }),
                ("format", if export { "zip" } else { "" }),
            ],
        )
    }
}

pub(crate) fn export_journal(
    api: &Workspace,
    team: &str,
    journal: &Journal,
    path: &Path,
) -> Result<()> {
    let current = || {
        api.scope
            .as_ref()
            .is_some_and(|scope| scope.team == team && scope.current())
    };
    ensure!(
        current() && journal.conversation.is_empty(),
        "Workspace changed"
    );
    let response = api.checked(api.send(Method::GET, &journal.path(team, true)?, None)?)?;
    let headers = response.headers();
    ensure!(
        headers
            .get("content-type")
            .is_some_and(|v| v == "application/zip"),
        "Invalid audit download"
    );
    for name in [
        "x-audit-session-count",
        "x-audit-event-count",
        "x-audit-file-count",
    ] {
        ensure!(
            headers
                .get(name)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|n| n.parse::<usize>().is_ok()),
            "Missing audit summary"
        );
    }
    let length = response.content_length().context("Missing audit length")?;
    ensure!(
        (22..=64 * 1024 * 1024).contains(&length),
        "Invalid audit length"
    );
    let mut bytes = Vec::new();
    api.read_body(response)
        .take(length + 1)
        .read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() as u64 == length && bytes.starts_with(b"PK\x03\x04"),
        "Incomplete audit download"
    );
    save_export(api, team, path, &bytes)
}

pub(crate) fn save_export(api: &Workspace, team: &str, path: &Path, bytes: &[u8]) -> Result<()> {
    use std::{fs::OpenOptions, io::Write};
    ensure!(
        api.scope
            .as_ref()
            .is_some_and(|s| s.team == team && s.current()),
        "Workspace changed"
    );
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .context("Choose a new file for the export")?;
    if let Err(e) = file.write_all(bytes).and_then(|_| file.flush()) {
        drop(file);
        let _ = std::fs::remove_file(path);
        return Err(e.into());
    }
    Ok(())
}

pub(crate) fn templates() -> Result<Value> {
    Ok(serde_json::from_str(include_str!(concat!(
        env!("OUT_DIR"),
        "/marketplace.json"
    )))?)
}

pub(crate) fn load(api: &Workspace, team: &str, source: &Query) -> Result<Value> {
    let mut data = api.get(&source.path(team)?)?;
    let valid = match source {
        Query::Templates => false,
        Query::Discover(_) => data["items"].is_array() && data["enabled"].is_boolean(),
        Query::Connections => data["connections"].is_array() && data["canConnect"].is_boolean(),
        Query::Bots(_) => {
            let rows = data["conversations"].as_array().context("Missing Bots")?;
            let bots: Vec<_> = rows
                .iter()
                .filter(|r| owned_bot(r, team))
                .map(|r| json!({"sessionId":r["sessionId"],"title":r["title"]}))
                .collect();
            data = json!({"bots":bots,"nextCursor":data["nextCursor"]});
            true
        }
        Query::Access(key) => {
            ensure!(
                owned_bot(&data, team)
                    && data["sessionId"] == *key
                    && data["credentialSource"].is_null(),
                "Choose a Bot you own"
            );
            let options = api.get(&format!("/agent/credential-options?teamId={team}"))?;
            let available = options["composioConnections"]
                .as_array()
                .context("Missing connection options")?;
            let selected = &data["credentialAccess"]["composioConnectionIds"];
            ensure!(
                selected.is_null() || selected.is_array(),
                "Missing Bot selection"
            );
            data = json!({"title":data["title"], "connections":available,"selected":selected.as_array().cloned().unwrap_or_default()});
            true
        }
        Query::Team => data["instabox"].is_array(),
        Query::Account(key) => data["sizes"].is_array() && data["id"] == *key,
        Query::Cloud => data["meters"].is_array() && data["seat"].is_string(),
        Query::Activity(..) => data["entries"].is_array(),
        Query::Monitor(range) => {
            let history = api.get(&format!("/teams/{team}/box-usage/history?range={range}"))?;
            ensure!(
                data.is_object() && history["points"].is_array(),
                "Missing Box history"
            );
            data["points"] = history["points"].clone();
            data.get("usedVcpus").is_some()
        }
        Query::Journal(j) if !j.conversation.is_empty() || j.events => {
            // The native journal shows event metadata and integrity only. Drop private payloads.
            if let Some(events) = data["events"].as_array_mut() {
                for event in events {
                    if let Some(fields) = event.as_object_mut() {
                        fields.retain(|key, _| {
                            matches!(key.as_str(), "type" | "eventId" | "ts" | "actor" | "kind")
                        });
                    }
                }
            }
            data["events"].is_array()
                && (j.conversation.is_empty() || data["sessionId"] == j.conversation)
        }
        Query::Journal(_) => data["conversations"].is_array(),
    };
    ensure!(valid, "Unexpected workspace response");
    Ok(data)
}

fn owned_bot(row: &Value, team: &str) -> bool {
    row["teamId"] == team
        && row["isOwner"] == true
        && row["kind"] != "channel"
        && row["archivedAt"].is_null()
        && row["avatar"].as_str().is_some_and(|v| !v.is_empty())
        && id(&row["sessionId"]).is_ok()
}

fn selection(data: &Value, previous: &Value, key: &str, grant: bool) -> Result<Value> {
    ensure!(
        &data["selected"] == previous,
        "Bot access changed. Review the current selection."
    );
    let connections = data["connections"]
        .as_array()
        .context("Missing connection options")?;
    ensure!(
        connections
            .iter()
            .any(|r| r["id"] == key && r["status"] == "active"),
        "Connection no longer available"
    );
    let mut chosen = previous
        .as_array()
        .context("Missing Bot selection")?
        .clone();
    chosen.retain(|id| id != key);
    if grant {
        chosen.push(json!(key));
    }
    // The workspace merges omitted categories. Do not resubmit a stale snapshot of unrelated grants.
    Ok(json!({"composioConnectionIds":chosen}))
}

pub(crate) fn update_access(
    api: &Workspace,
    team: &str,
    bot: &str,
    key: &str,
    previous: &Value,
    grant: bool,
) -> Result<()> {
    let current = load(api, team, &Query::Access(bot.to_owned()))?;
    let access = selection(&current, previous, key, grant)?;
    let result = api.change(
        Method::PATCH,
        &format!("/agent/conversations/{bot}/credentials?teamId={team}"),
        Some(json!({"teamId":team,"credentialAccess":access})),
    )?;
    ensure!(
        result["credentialAccess"]["composioConnectionIds"]
            .as_array()
            .is_some_and(|ids| ids.contains(&json!(key)) == grant),
        "Bot access changed. Review the current selection."
    );
    Ok(())
}

pub(crate) fn cloud_action(
    api: &Workspace,
    team: &str,
    path: &str,
    body: &Value,
    key: Uuid,
) -> Result<u16> {
    ensure!(
        api.scope
            .as_ref()
            .is_some_and(|scope| scope.team == team && scope.current()),
        "Workspace changed"
    );
    let path = format!("/teams/{}/cloud/{path}", segment(team)?);
    ensure!(desktop_core::valid_path(&path), "Invalid cloud action");
    // Cloud accepts the same key after a lost answer. Only an explicit retry sends it again.
    api.invalidate_reads();
    let response = api.execute(
        api.client
            .post(format!("{}{path}", api.base))
            .header("x-ngertiin-client", "workspace")
            .header("Idempotency-Key", key.to_string())
            .json(body)
            .timeout(Duration::from_secs(15)),
    );
    api.invalidate_reads();
    let response = response.context("Cloud request not confirmed")?;
    if response.status() == 401 {
        return Err(SessionExpired.into());
    }
    Ok(response.status().as_u16())
}

pub(crate) fn authorization(reply: &Value) -> Result<Option<String>> {
    let Some(value) = reply.get("authorizeUrl") else {
        ensure!(
            reply["connection"]["status"] != "pending",
            "Missing connection link"
        );
        return Ok(None);
    };
    let raw = value.as_str().context("Missing connection link")?;
    ensure!(
        raw.len() <= 8192 && !raw.chars().any(char::is_control),
        "Invalid connection link"
    );
    let url = Url::parse(raw).context("Invalid connection link")?;
    ensure!(
        url.scheme() == "https"
            && url.host_str() == Some("connect.composio.dev")
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && reply["connection"]["status"] == "pending"
            && id(&reply["connection"]["id"]).is_ok(),
        "Invalid connection link"
    );
    Ok(Some(url.into()))
}

#[cfg(test)]
pub(crate) fn probe(api: &Workspace, team: &str) -> Result<()> {
    ensure!(api.fixture, "Requires the disposable API");
    for query in [
        Query::Discover(Catalog::default()),
        Query::Connections,
        Query::Bots(String::new()),
        Query::Team,
        Query::Monitor("7d"),
        Query::Journal(Journal::default()),
        Query::Journal(Journal {
            events: true,
            mutations: true,
            ..Default::default()
        }),
    ] {
        let data = load(api, team, &query)?;
        if matches!(query, Query::Bots(_))
            && let Some(key) = data["bots"][0]["sessionId"].as_str()
        {
            let access = load(api, team, &Query::Access(key.to_owned()))?;
            ensure!(access["connections"].is_array() && access["selected"].is_array());
        }
    }
    if api.get("/auth/me")?["cloudEnabled"] == true {
        let summary = load(api, team, &Query::Cloud)?;
        if let Some(period) = summary["period"]["id"].as_str() {
            load(
                api,
                team,
                &Query::Activity(period.to_owned(), String::new()),
            )?;
        }
    }
    eprintln!(
        "Verified Marketplace, connections, Bot list, team tools, Box usage history, and audit lists"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn workspace_scope_and_pagination_are_not_supplied_by_search() -> Result<()> {
        let cat = Query::Discover(Catalog {
            search: "  A & B/page?x=#1  ".into(),
            ..Default::default()
        });
        assert_eq!(
            cat.path("west")?,
            "/teams/west/composio-connectors/catalog?group=apps&q=A+%26+B%2Fpage%3Fx%3D%231&page=0"
        );
        assert!(cat.path("east/foo").is_err());
        let list = Query::Journal(Journal {
            cursor: "one~two&teamId=east".into(),
            ..Default::default()
        });
        assert_eq!(
            list.path("west")?,
            "/agent-journal?view=conversations&teamId=west&scope=mine&cursor=one%7Etwo%26teamId%3Deast"
        );
        assert!(Query::Account("../admin".into()).path("west").is_err());
        Ok(())
    }

    #[test]
    fn bot_access_excludes_shared_chats_and_respects_a_changed_selection() -> Result<()> {
        let mut bot = json!({"teamId":"west","isOwner":true,"sessionId":"bot","avatar":"avatar","title":"Dara"});
        assert!(owned_bot(&bot, "west"));
        assert!(!owned_bot(&bot, "other"));
        bot["isOwner"] = json!(false);
        assert!(!owned_bot(&bot, "west"));
        let state = json!({"selected":["a"],"connections":[{"id":"a","status":"active"},{"id":"b","status":"active"},{"id":"c","status":"pending"}]});
        assert_eq!(
            selection(&state, &json!(["a"]), "b", true)?,
            json!({"composioConnectionIds":["a","b"]})
        );
        assert_eq!(
            selection(&state, &json!(["a"]), "a", false)?,
            json!({"composioConnectionIds":[]})
        );
        assert!(selection(&state, &json!([]), "b", true).is_err());
        assert!(selection(&state, &json!(["a"]), "c", true).is_err());
        Ok(())
    }

    #[test]
    fn only_a_pending_composio_link_opens_the_browser() -> Result<()> {
        let mut reply = json!({"connection":{"status":"pending","id":"one"},"authorizeUrl":"https://connect.composio.dev/auth"});
        assert!(authorization(&reply)?.is_some());
        for url in [
            "https://connect.composio.dev:3000",
            "http://connect.composio.dev",
            "https://a@connect.composio.dev",
            "https://connect.composio.dev.example.org",
            "file:///tmp/data",
        ] {
            reply["authorizeUrl"] = json!(url);
            assert!(authorization(&reply).is_err());
        }
        reply["authorizeUrl"] = json!("https://connect.composio.dev/auth");
        reply["connection"]["status"] = json!("active");
        assert!(authorization(&reply).is_err());
        assert!(authorization(&json!({}))?.is_none());
        assert!(authorization(&json!({"connection":{"status":"pending","id":"one"}})).is_err());
        Ok(())
    }
}
