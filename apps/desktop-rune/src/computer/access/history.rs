//! Only the signed-in owner can review website activity. Export a fresh
//! projection of events, never the in-memory report or credential rows.
use super::*;
use rune::{FileDialogOptions, Tx};

#[derive(PartialEq)]
pub(super) struct Activity {
    one: bool,
    events: Vec<Value>,
    reports: Vec<String>,
}

fn description(action: &str) -> &'static str {
    match action {
        "created" => "Credential added",
        "updated" => "Credential replaced",
        "deleted" => "Credential revoked",
        "disabled" => "Credential disabled",
        "enabled" => "Credential enabled",
        "removed" => "Removed from Mac Keychain",
        "requested" => "Sign-in requested",
        "approved" => "Approved once",
        "denied" => "Sign-in denied",
        "cancelled" => "Request cancelled",
        "expired" => "Request expired",
        "manual" => "Manual sign-in selected",
        "started" => "Protected sign-in started",
        "failed" => "Sign-in failed",
        "completed" => "Report retrieved",
        "verification_required" => "Owner verification needed",
        "unknown" => "Sign-in outcome unknown",
        "reconciled" => "Outcome confirmed after reconnecting",
        "stop_requested" => "Stop requested",
        _ => "Activity",
    }
}

fn events(data: &Value) -> Result<Vec<Value>> {
    let events = data["events"]
        .as_array()
        .context("Missing website activity")?;
    events
        .iter()
        .map(|entry| {
            let action = id(&entry["action"])?;
            let at = entry["at"].as_str().context("Missing activity time")?;
            OffsetDateTime::parse(at, &Rfc3339)?;
            let mut item = json!({"action":action,"at":at,"id":id(&entry["id"])?});
            for key in [
                "credentialId",
                "requestId",
                "operationId",
                "botId",
                "workId",
            ] {
                if let Ok(value) = id(&entry[key]) {
                    item[key] = json!(value);
                }
            }
            Ok(item)
        })
        .collect()
}

fn report(row: &Value) -> Option<String> {
    let r = &row["report"];
    Some(format!(
        "{}-{:02} · {} {} · {} {}",
        r["year"].as_u64()?,
        r["month"].as_u64()?,
        r["presentDays"].as_u64()?,
        tr("present"),
        r["absentDays"].as_u64()?,
        tr("absent")
    ))
}

pub(super) fn open(s: &mut State, login: Option<(Uuid, u64)>) {
    let access = &mut s.computer.access;
    let suffix = if let Some((key, revision)) = login {
        if access.current_login(key, revision).is_none() {
            return;
        }
        format!("/{key}/activity")
    } else {
        "/activity".into()
    };
    if s.busy || s.queue_busy || !s.viewing_credentials() || !s.platform.foreground() {
        return;
    }
    let ticket = Uuid::new_v4();
    let team = s.team.clone();
    let owner = s.user.clone();
    s.clear_website_access();
    s.computer.access.ticket = Some(ticket);
    s.run(move |api, _| {
        let result = api
            .get(&format!("/teams/{team}/website-credentials{suffix}"))
            .and_then(|data| {
                Ok(Activity {
                    one: login.is_some(),
                    events: events(&data)?,
                    reports: data["reports"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(report)
                        .collect(),
                })
            });
        Ok(Box::new(move |s| {
            if !s.viewing_credentials() || !s.current_website_request(&owner, &team, ticket) {
                return;
            }
            s.clear_website_access();
            match result {
                Ok(data) => s.computer.access.activity = Some(data),
                Err(e) if client::session_expired(&e) => s.expire_session(),
                _ => s.computer.access.status = Some("Could not load activity."),
            }
        }))
    })
}

fn export(s: &State, p: &Palette) -> El {
    let user = s.user.clone();
    let team = s.team.clone();
    p.button_base(tr("Export activity"))
        .border(1., p.line)
        .on_press(move |_: &mut State, tx: &mut Tx| {
            let (user, team) = (user.clone(), team.clone());
            tx.save_file(
                FileDialogOptions {
                    file_name: Some("credential-activity.json".into()),
                    add_to_recent: false,
                    ..Default::default()
                },
                move |s: &mut State, answer, _| {
                    if s.user != user || s.team != team || !s.viewing_credentials() {
                        return;
                    }
                    let Some(path) = s.dialog_selection(answer) else {
                        return;
                    };
                    s.run(move |api, _| {
                        let data = api.get(&format!(
                            "/teams/{team}/website-credentials/activity/export"
                        ))?;
                        let bytes = serde_json::to_vec_pretty(&events(&data)?)?;
                        client::integrations::save_export(&api, &team, &path, &bytes)?;
                        Ok(Box::new(|s| s.notice = tr("File saved").into()))
                    });
                },
            )
        })
}

pub(super) fn render(s: &State, p: &Palette, mut pane: El, activity: &Activity) -> El {
    let mut toolbar = row()
        .w_full()
        .center_y()
        .flex_wrap()
        .gap(6.)
        .child(p.button("Back to website logins", |s| s.refresh_logins(None)))
        .child(spacer());
    if !activity.one && !activity.events.is_empty() {
        toolbar = toolbar.child(export(s, p));
    }
    pane = pane
        .child(toolbar)
        .child(label(tr("My credential activity"), 16., 600., p.ink))
        .child(
            label(
                tr("Only you can see this history. Exports exclude login details and reports."),
                13.,
                400.,
                p.secondary,
            )
            .wrap(),
        );
    if activity.events.is_empty() {
        return pane.child(label(tr("No activity yet."), 13., 400., p.muted));
    }
    if !activity.reports.is_empty() {
        pane = pane.child(label(tr("Recent attendance reports"), 14., 500., p.ink));
        for entry in &activity.reports {
            pane = pane.child(label(entry, 13., 400., p.secondary).wrap());
        }
    }
    for event in &activity.events {
        let title = description(event["action"].as_str().unwrap_or_default());
        let at = event["at"].as_str().unwrap_or_default();
        pane = pane.child(
            row()
                .w_full()
                .gap(6.)
                .center_y()
                .flex_wrap()
                .child(label(tr(title), 14., 500., p.ink).wrap())
                .child(spacer())
                .child(label(at, 12., 400., p.secondary).wrap()),
        );
    }
    pane
}

#[test]
fn export_keeps_only_public_event_fields() {
    let entry =
        json!({"id":"event","credentialId":"key","action":"requested","at":"2026-12-31T20:00:00Z"});
    let mut raw = entry.clone();
    raw["report"] = json!({"year":2026});
    raw["username"] = json!("private");
    raw["loginUrl"] = json!("local");
    let result = events(&json!({"events":[raw],"reports":[{}]})).unwrap();
    assert_eq!(result, [entry]);
}
