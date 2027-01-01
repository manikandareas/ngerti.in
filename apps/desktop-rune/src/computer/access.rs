//! Only the owner-facing request projection belongs here. Protected entry and
//! submission stay on the approved device. Nothing is stored with the chat.
use super::*;
mod history;
use std::time::Instant;
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

#[derive(Default)]
#[cfg_attr(test, derive(PartialEq))]
pub(super) struct Access {
    rows: Vec<Value>,
    saved: Option<Vec<Value>>,
    activity: Option<history::Activity>,
    removing: Option<(Uuid, u64)>,
    ticket: Option<Uuid>,
    next: Option<Instant>,
    status: Option<&'static str>,
}
impl Access {
    fn current_login(&self, key: Uuid, revision: u64) -> Option<&str> {
        self.saved.as_ref()?.iter().find(|entry| {
            entry["id"].as_str().and_then(|v| Uuid::parse_str(v).ok()) == Some(key)
                && entry["revision"].as_u64() == Some(revision)
        })?["status"]
            .as_str()
    }
    fn change(
        &self,
        key: Uuid,
        revision: u64,
        action: &str,
    ) -> Option<(reqwest::Method, String, u64)> {
        let status = self.current_login(key, revision)?;
        let (method, path) = match (status, action) {
            ("enabled", "disable") | ("disabled", "enable") => {
                (reqwest::Method::POST, format!("{key}/{action}"))
            }
            ("enabled" | "disabled", "remove") if self.removing == Some((key, revision)) => {
                (reqwest::Method::DELETE, key.to_string())
            }
            _ => return None,
        };
        Some((method, path, revision))
    }
}
fn valid(row: &Value) -> bool {
    row["stopping"] != true
        && (row["status"] == "executing"
            || row["expiresAt"].as_str().is_some_and(|v| {
                OffsetDateTime::parse(v, &Rfc3339)
                    .is_ok_and(|expires| expires > OffsetDateTime::now_utc())
            }))
}
fn answer(row: &Value, action: &str, account: Option<&Value>) -> Result<Value> {
    ensure!(valid(row), "Request expired");
    let revision = row["revision"]
        .as_u64()
        .filter(|n| *n > 0)
        .context("Missing request revision")?;
    let mut body = json!({"revision":revision});
    if action == "cancel" {
        ensure!(row["status"] == "executing" || row["status"] == "approved");
        return Ok(body);
    }
    ensure!(row["status"] == "pending");
    match (action, account) {
        ("approve", Some(a)) => {
            ensure!(
                row["available"] == true
                    && row["accounts"].as_array().is_some_and(|v| v.contains(a))
            );
            let url = reqwest::Url::parse(row["loginUrl"].as_str().context("Missing site")?)?;
            ensure!(
                url.scheme() == "https"
                    && url.origin().ascii_serialization() == row["origin"]
                    && url.username().is_empty()
                    && url.password().is_none()
            );
            ensure!(
                a["revision"].as_u64().unwrap_or(0) > 0 && a["version"].as_u64().unwrap_or(0) > 0
            );
            body["credentialId"] = json!(Uuid::parse_str(id(&a["id"])?)?.to_string());
            body["credentialRevision"] = a["revision"].clone();
            body["version"] = a["version"].clone();
        }
        ("deny" | "manual", None) => {}
        _ => anyhow::bail!("Unknown decision"),
    }
    Ok(body)
}

impl State {
    pub(crate) fn clear_website_access(&mut self) {
        self.computer.access = Access::default();
        self.computer.filter = TextEdit::default();
    }
    fn current_website_request(&self, owner: &str, team: &str, ticket: Uuid) -> bool {
        self.user == owner
            && self.team == team
            && self.platform.foreground()
            && self.computer.access.ticket == Some(ticket)
    }
    pub(crate) fn has_website_requests(&self) -> bool {
        !self.computer.access.rows.is_empty()
    }
    pub(crate) fn poll_website_access(&mut self, tx: &mut rune::Tx) {
        if self.user.is_empty() || self.team.is_empty() || !self.platform.foreground() {
            return;
        }
        let a = &self.computer.access;
        if a.ticket.is_some() {
            return;
        }
        if let Some(next) = a.next
            && next > Instant::now()
        {
            tx.wake_after(next.saturating_duration_since(Instant::now()));
            return;
        }
        self.website_request(None);
    }
    fn website_request(&mut self, submission: Option<(String, Value)>) {
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let owner = self.user.clone();
        let team = self.team.clone();
        let ticket = Uuid::new_v4();
        let a = &mut self.computer.access;
        a.ticket = Some(ticket);
        if submission.is_some() {
            a.rows.clear();
            a.status = Some("Checking the decision…");
        }
        std::thread::spawn(move || {
            let path = format!("/teams/{team}/credential-access");
            let status = if let Some((suffix, body)) = submission {
                let ok = api
                    .post(&format!("{path}/{suffix}"), body)
                    .is_ok_and(|v| v["ok"] == true);
                Some(if ok {
                    "Decision recorded"
                } else {
                    "Decision unconfirmed. Check the current request before acting again."
                })
            } else {
                None
            };
            let result = api.get(&path);
            handle.update(move |s, _| {
                if !s.current_website_request(&owner, &team, ticket) {
                    return;
                }
                let a = &mut s.computer.access;
                a.ticket = None;
                a.rows.clear();
                if status.is_some() {
                    a.status = status
                }
                let delay = match result {
                    Ok(mut list) if list["enabled"] == true => {
                        if let Some(rows) = list["requests"].as_array_mut() {
                            a.rows = std::mem::take(rows);
                            a.rows.retain(|row| valid(row) && id(&row["id"]).is_ok());
                        }
                        5
                    }
                    Ok(_) => 60,
                    Err(e) if client::session_expired(&e) => {
                        s.expire_session();
                        return;
                    }
                    Err(_) => {
                        a.status = Some("Website access unavailable. Refresh before deciding.");
                        15
                    }
                };
                a.next = Some(Instant::now() + Duration::from_secs(delay));
            })
        });
    }
    pub(crate) fn open_login_history(&mut self) {
        history::open(self, None)
    }
    pub(crate) fn refresh_logins(&mut self, change: Option<(Uuid, u64, &'static str)>) {
        if self.busy
            || self.queue_busy
            || !(self.on_surface(&Surface::Computer) || self.viewing_credentials())
            || !self.platform.foreground()
        {
            return;
        }
        // A button from an earlier frame cannot change a login after lock or team switch.
        let change = if let Some((key, revision, action)) = change {
            let Some(change) = self.computer.access.change(key, revision, action) else {
                return;
            };
            Some(change)
        } else {
            None
        };
        self.clear_website_access();
        let owner = self.user.clone();
        let team = self.team.clone();
        let ticket = Uuid::new_v4();
        self.computer.access.ticket = Some(ticket);
        self.run(move |api, _| {
            let path = format!("/teams/{team}/website-credentials");
            let confirmed = change.is_none_or(|(method, suffix, revision)| {
                api.change(
                    method,
                    &format!("{path}/{suffix}"),
                    Some(json!({"revision":revision})),
                )
                .is_ok_and(|v| v["ok"] == true)
            });
            let result = api.get(&path);
            Ok(Box::new(move |s| {
                if !s.current_website_request(&owner, &team, ticket) {
                    return;
                }
                s.clear_website_access();
                if !(s.on_surface(&Surface::Computer) || s.viewing_credentials()) {
                    return;
                }
                let a = &mut s.computer.access;
                match result {
                    Ok(mut data) if data["credentials"].is_array() => {
                        a.saved = data["credentials"].as_array_mut().map(|rows| {
                            let mut visible = std::mem::take(rows);
                            for row in &mut visible {
                                if let Some(fields) = row.as_object_mut() {
                                    fields.retain(|key, _| {
                                        matches!(
                                            key.as_str(),
                                            "id" | "revision"
                                                | "name"
                                                | "maskedUsername"
                                                | "origin"
                                                | "device"
                                                | "status"
                                                | "availability"
                                                | "lastUsedAt"
                                        )
                                    });
                                }
                            }
                            visible
                        });
                        if !confirmed {
                            a.status =
                                Some("Could not confirm the change. Check the latest status.")
                        }
                    }
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    _ => a.status = Some("Website logins unavailable. Refresh before deciding."),
                }
            }))
        })
    }
    fn decide_website(&mut self, request: &Value, action: &str, account: Option<&Value>) {
        if !self.on_surface(&Surface::Computer)
            || !self.platform.foreground()
            || self.viewing_display()
            || self.computer.access.ticket.is_some()
            || !self.computer.access.rows.contains(request)
        {
            return;
        }
        let (Ok(key), Ok(body)) = (id(&request["id"]), answer(request, action, account)) else {
            self.clear_website_access();
            return;
        };
        self.website_request(Some((format!("{key}/{action}"), body)));
    }
}

pub(super) fn render(s: &State, p: &Palette, mut pane: El) -> El {
    let access = &s.computer.access;
    if let Some(status) = access.status {
        pane = pane.child(label(tr(status), 13., 500., p.secondary).wrap());
    }
    for request in &access.rows {
        let value = |field: &str| request[field].as_str().unwrap_or_default();
        let mut card = col()
            .w_full()
            .gap(6.)
            .padding(14.)
            .radius(10.)
            .border(1., p.line)
            .child(label(tr("Website access"), 16., 600., p.ink))
            .child(
                label(
                    &format!("{} · {} · {}", value("bot"), value("work"), value("device")),
                    14.,
                    500.,
                    p.ink,
                )
                .wrap(),
            )
            .child(label(value("origin"), 14., 550., p.ink).wrap())
            .child(label(value("purpose"), 13., 400., p.secondary).wrap());
        let button = |name: &'static str, action: &'static str, account: Option<Value>| {
            let request = request.clone();
            p.button(name, move |s| {
                s.decide_website(&request, action, account.as_ref())
            })
            .disabled(access.ticket.is_some())
            .border(1., p.line)
        };
        let mut actions = row().w_full().flex_wrap().gap(6.);
        if request["status"] == "pending" {
            card = card.child(
                label(
                    tr("Each approval permits one use on the named device."),
                    13.,
                    400.,
                    p.secondary,
                )
                .wrap(),
            );
            for a in request["accounts"].as_array().into_iter().flatten() {
                if answer(request, "approve", Some(a)).is_ok() {
                    let account = format!(
                        "{} · {}",
                        a["name"].as_str().unwrap_or_default(),
                        a["maskedUsername"].as_str().unwrap_or_default()
                    );
                    card = card.child(
                        row()
                            .w_full()
                            .center_y()
                            .flex_wrap()
                            .gap(5.)
                            .child(label(&account, 13., 500., p.ink).wrap())
                            .child(button("Approve once", "approve", Some(a.clone()))),
                    );
                }
            }
            actions = actions.child(button("Deny", "deny", None)).child(button(
                "I'll sign in",
                "manual",
                None,
            ));
        } else {
            card = card.child(label(
                tr(if request["status"] == "executing" {
                    "In progress on the approved device"
                } else {
                    "Waiting for the approved device"
                }),
                13.,
                400.,
                p.secondary,
            ));
            actions = actions.child(button("Request stop", "cancel", None));
        }
        pane = pane.child(card.child(actions));
    }
    login_list(s, p, pane)
}

pub(crate) fn credentials(s: &State, p: &Palette, mut pane: El) -> El {
    let access = &s.computer.access;
    if let Some(status) = access.status {
        pane = pane.child(label(tr(status), 13., 500., p.secondary).wrap());
    }
    if let Some(activity) = &access.activity {
        return history::render(s, p, pane, activity);
    }
    login_list(s, p, pane)
}

fn login_list(s: &State, p: &Palette, mut pane: El) -> El {
    let access = &s.computer.access;
    let settings = s.viewing_credentials();
    let Some(saved) = &access.saved else {
        if settings && s.busy {
            return pane;
        }
        return pane.child(
            row().child(
                p.button(
                    if settings {
                        "Refresh logins"
                    } else {
                        "Website logins"
                    },
                    |s| s.refresh_logins(None),
                )
                .border(1., p.line),
            ),
        );
    };
    let mut head = row()
        .w_full()
        .center_y()
        .flex_wrap()
        .gap(6.)
        .child(label(tr("Website logins"), 15., 600., p.ink))
        .child(spacer());
    if settings {
        head = head.child(
            p.button("My credential activity", State::open_login_history)
                .border(1., p.line),
        );
    } else {
        head = head
            .child(p.button("Refresh logins", |s| s.refresh_logins(None)))
            .child(p.button("Hide", State::clear_website_access));
    }
    pane=pane.child(head).child(label(tr("You can review and revoke website logins here. Saving a login requires a trusted device with protected entry."),13.,400.,p.secondary).wrap());
    if settings && !saved.is_empty() {
        pane = pane.child(
            p.field(
                rune::text_input(&s.computer.filter, crate::design::font(14., 400.))
                    .key("search-credentials")
                    .w_full()
                    .single_line()
                    .px(10.)
                    .py(8.)
                    .label(tr("Search credentials"))
                    .placeholder(tr("Search credentials"), p.muted)
                    .on_edit(|s: &mut State| &mut s.computer.filter),
                false,
            ),
        );
    }
    let query = s.computer.filter.text.trim().to_lowercase();
    let mut count = 0;
    for entry in saved {
        let text = |k: &str| entry[k].as_str().unwrap_or_default();
        let (Ok(key), Some(revision)) = (
            Uuid::parse_str(text("id")),
            entry["revision"].as_u64().filter(|n| *n > 0),
        ) else {
            continue;
        };
        let title = format!(
            "{} · {} · {}",
            text("name"),
            text("maskedUsername"),
            text("origin")
        );
        if !title.to_lowercase().contains(&query) {
            continue;
        }
        let mut line = row()
            .key(format!("credential-{key}"))
            .w_full()
            .center_y()
            .flex_wrap()
            .gap(6.)
            .py(6.)
            .child(
                col()
                    .grow(1.)
                    .min_w(0.)
                    .gap(4.)
                    .child(label(&title, 14., 500., p.ink).wrap())
                    .child(
                        label(
                            &format!(
                                "{} · {} · {}",
                                text("device"),
                                text("status"),
                                text("availability")
                            ),
                            13.,
                            400.,
                            p.secondary,
                        )
                        .wrap(),
                    ),
            );
        if settings {
            line =
                line.child(p.button("Activity", move |s| history::open(s, Some((key, revision)))));
        }
        match text("status") {
            "enabled" | "disabled" => {
                let enabled = text("status") == "enabled";
                let action = if enabled { "disable" } else { "enable" };
                line = line.child(
                    p.button(if enabled { "Disable" } else { "Enable" }, move |s| {
                        s.refresh_logins(Some((key, revision, action)))
                    }),
                );
                if access.removing == Some((key, revision)) {
                    line = line
                        .child(p.button("Cancel", |s| s.computer.access.removing = None))
                        .child(p.button("Confirm removal", move |s| {
                            s.refresh_logins(Some((key, revision, "remove")))
                        }));
                } else {
                    line = line.child(p.button("Remove…", move |s| {
                        if s.computer.access.current_login(key, revision).is_some() {
                            s.computer.access.removing = Some((key, revision));
                        }
                    }));
                }
            }
            "deleted" => {
                line = line.child(label(tr("Waiting for device cleanup"), 13., 400., p.muted))
            }
            _ => continue,
        }
        pane = pane.child(line);
        count += 1;
    }
    if count == 0 {
        pane = pane.child(label(
            tr(if query.is_empty() {
                "No website logins yet"
            } else {
                "No matching credentials"
            }),
            13.,
            400.,
            p.muted,
        ));
    }
    pane
}

#[test]
fn approval_is_one_versioned_owner_choice() {
    let a = json!({"id":Uuid::new_v4().to_string(),"revision":3,"version":1,"name":"Demo"});
    let mut row = json!({"id":"website-example","available":true,"status":"pending","revision":2,"expiresAt":"2099-01-01T00:00:00Z","origin":"https://example.test","loginUrl":"https://example.test/login","accounts":[a]});
    assert_eq!(answer(&row, "deny", None).unwrap(), json!({"revision":2}));
    assert_eq!(
        answer(&row, "approve", Some(&a)).unwrap(),
        json!({"revision":2,"credentialRevision":3,"version":1,"credentialId":a["id"]})
    );
    row["accounts"][0]["revision"] = json!(4);
    assert!(answer(&row, "approve", Some(&a)).is_err());
    row["status"] = json!("approved");
    assert!(answer(&row, "approve", Some(&a)).is_err());
    assert!(answer(&row, "cancel", None).is_ok());
    row["status"] = json!("pending");
    row["expiresAt"] = json!("2021-01-01T00:00:00Z");
    assert!(answer(&row, "deny", None).is_err());
}

#[cfg(test)]
impl State {
    pub(crate) fn seed_website_decision(&mut self) -> Uuid {
        let key = Uuid::new_v4();
        let ticket = Uuid::new_v4();
        let login = json!({"id":key.to_string(),"revision":3,"version":1,"status":"enabled"});
        self.computer.access = Access {
            rows: vec![
                json!({"id":"website-example","available":true,"status":"pending","revision":2,"expiresAt":"2099-01-01T00:00:00Z","origin":"https://example.test","loginUrl":"https://example.test/login","accounts":[login]}),
            ],
            saved: Some(vec![login]),
            activity: None,
            removing: Some((key, 3)),
            ticket: Some(ticket),
            next: Some(Instant::now()),
            status: Some("Checking the decision…"),
        };
        assert!(self.has_website_requests());
        assert!(self.current_website_request(&self.user, &self.team, ticket));
        ticket
    }

    pub(crate) fn assert_website_decision_cleared(&self, old_ticket: Uuid) {
        assert!(self.computer.access == Access::default());
        assert!(!self.current_website_request(&self.user, &self.team, old_ticket));
    }
}

#[test]
fn saved_login_actions_require_a_current_revision_and_removal_confirmation() {
    let key = Uuid::new_v4();
    let mut access = Access {
        saved: Some(vec![
            json!({"id":key.to_string(),"revision":3,"status":"enabled"}),
        ]),
        ..Default::default()
    };
    assert!(access.change(key, 3, "disable").is_some());
    assert!(access.change(key, 3, "enable").is_none());
    assert!(access.change(key, 2, "disable").is_none());
    assert!(access.change(key, 3, "remove").is_none());
    access.removing = Some((key, 2));
    assert!(access.change(key, 3, "remove").is_none());
    access.removing = Some((key, 3));
    assert!(access.change(key, 3, "remove").is_some());
    access = Access::default();
    assert!(access.change(key, 3, "disable").is_none());
    assert!(access.change(key, 3, "remove").is_none());
}
