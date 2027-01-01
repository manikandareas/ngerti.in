use super::*;
use rune::{FileDialogOptions, Tx};

pub(super) fn stamp(value: &Value) -> String {
    let text = string(value);
    if text.ends_with('Z')
        && let Some(time) = text.get(..16)
    {
        return format!("{} UTC", time.replace('T', " "));
    }
    text.to_owned()
}

pub(super) fn paginate(mut pane: El, s: &State, p: &Palette, cursor: &Value) -> El {
    let mut buttons = row().w_full().center_y().gap(4.);
    if !s.integrations.history.is_empty() {
        buttons = buttons.child(p.button("Previous", |s| page(s, None)));
    }
    if let Some(next) = cursor.as_str().filter(|v| !v.is_empty()) {
        let key = next.to_owned();
        buttons = buttons.child(p.button("Next", move |s| page(s, Some(key.clone()))));
    }
    pane = pane.child(buttons);
    pane
}

fn page(s: &mut State, next: Option<String>) {
    let a = &mut s.integrations;
    let cursor = match &mut a.source {
        Some(Query::Journal(j)) => &mut j.cursor,
        Some(Query::Activity(_, cursor) | Query::Bots(cursor)) => cursor,
        _ => return,
    };
    if let Some(value) = next {
        a.history.push(std::mem::replace(cursor, value));
    } else {
        *cursor = a.history.pop().unwrap_or_default();
    }
    a.data = Value::Null;
    s.refresh_integrations();
}

fn journal_filter(s: &mut State, run: impl FnOnce(&mut Journal)) {
    let Some(Query::Journal(mut q)) = s.integrations.source.clone() else {
        return;
    };
    q.cursor.clear();
    run(&mut q);
    s.browse(Query::Journal(q));
}

fn show_journal(s: &mut State, session: String) {
    let Some(Query::Journal(j)) = &mut s.integrations.source else {
        return;
    };
    j.conversation = session;
    s.integrations.data = Value::Null;
    s.refresh_integrations();
}

fn export(s: &State, p: &Palette, q: &Journal) -> El {
    let user = s.user.clone();
    let team = s.team.clone();
    let query = q.clone();
    p.button_base(tr("Export ZIP"))
        .on_press(move |_: &mut State, tx: &mut Tx| {
            let (user, team, query) = (user.clone(), team.clone(), query.clone());
            tx.save_file(
                FileDialogOptions {
                    file_name: Some("ngertiin-compliance-audit.zip".into()),
                    add_to_recent: false,
                    ..Default::default()
                },
                move |s: &mut State, answer, _| {
                    if s.user != user
                        || s.team != team
                        || !s.viewing_integrations()
                        || !matches!(&s.integrations.source,Some(Query::Journal(j)) if j==&query)
                    {
                        return;
                    }
                    let Some(path) = s.dialog_selection(answer) else {
                        return;
                    };
                    s.run(move |api, _| {
                        api::export_journal(&api, &team, &query, &path)?;
                        Ok(Box::new(|s| s.notice = tr("File saved").into()))
                    });
                },
            );
        })
}

pub(super) fn journal(mut pane: El, s: &State, p: &Palette, q: &Journal) -> El {
    let data = &s.integrations.data;
    if !q.conversation.is_empty() {
        let integrity = &data["integrity"];
        let compromised = integrity["level"] == "violated" || integrity["chainOk"] != true;
        let status = string(&integrity["level"]);
        pane = pane
            .child(p.button("Back", |s| show_journal(s, String::new())))
            .child(label(
                &format!("{} · {}", tr("Integrity"), status),
                16.,
                600.,
                if compromised { p.danger } else { p.ink },
            ))
            .child(label(
                &format!(
                    "{} {} · {} {}",
                    integrity["eventCount"],
                    tr("Events"),
                    tr("Verified through"),
                    integrity["verifiedThroughSeq"]
                ),
                13.,
                400.,
                p.secondary,
            ));
        if integrity["truncated"] == true {
            pane = pane.child(hint(p, "Only part of the history is shown."));
        }
    } else {
        pane = pane.child(
            row()
                .w_full()
                .flex_wrap()
                .gap(5.)
                .child(tab(p, "Mine", !q.team_wide, |s| {
                    journal_filter(s, |j| j.team_wide = false)
                }))
                .child(tab(p, "Workspace", q.team_wide, |s| {
                    journal_filter(s, |j| j.team_wide = true)
                }))
                .child(tab(p, "Conversations", !q.events, |s| {
                    journal_filter(s, |j| j.events = false)
                }))
                .child(tab(p, "Events", q.events, |s| {
                    journal_filter(s, |j| j.events = true)
                }))
                .child(tab(p, "Changes only", q.mutations, |s| {
                    journal_filter(s, |j| j.mutations = !j.mutations)
                })),
        );
        let mut dates = row().w_full().flex_wrap().gap(5.);
        for (days, name) in [
            (0, "All time"),
            (1, "Past 24h"),
            (7, "7 days"),
            (30, "30 days"),
        ] {
            dates = dates.child(tab(p, name, q.days == days, move |s| {
                journal_filter(s, |j| j.days = days)
            }));
        }
        pane = pane.child(dates.child(export(s, p, q)));
    }
    if q.events || !q.conversation.is_empty() {
        let events = list(data, "events");
        if events.is_empty() {
            pane = pane.child(hint(p, "No events"));
        }
        let start = s.integrations.local_page * 100;
        for event in events.iter().skip(start).take(100) {
            let actor = &data["users"][string(&event["actor"]["userId"])]["name"];
            let mut text = stamp(&event["ts"]);
            if let Some(name) = actor.as_str() {
                text.push_str(" · ");
                text.push_str(name);
            }
            let title = string(&event["type"]).replace('_', " ");
            pane = pane.child(row().w_full().py(5.).child(description(&title, &text, p)));
        }
        if !q.conversation.is_empty() {
            let mut pages = row().w_full().gap(6.);
            if start > 0 {
                pages = pages.child(p.button("Previous", |s| {
                    s.integrations.local_page = s.integrations.local_page.saturating_sub(1)
                }));
            }
            if start + 100 < events.len() {
                pages = pages.child(p.button("Next", |s| s.integrations.local_page += 1));
            }
            return pane.child(pages);
        }
    } else {
        let sessions = list(data, "conversations");
        if sessions.is_empty() {
            pane = pane.child(hint(p, "No conversations"));
        }
        for r in sessions {
            let Ok(session) = id(&r["sessionId"]) else {
                continue;
            };
            let session = session.to_owned();
            let title = r["title"]
                .as_str()
                .filter(|v| !v.is_empty())
                .unwrap_or(tr("Conversation"));
            let subtitle = format!(
                "{} · {} {} · {} {}",
                stamp(&r["lastTs"]),
                r["eventCount"],
                tr("Events"),
                r["mutationCount"],
                tr("Changes")
            );
            pane = pane.child(
                p.control(title)
                    .w_full()
                    .min_h(58.)
                    .padding(10.)
                    .radius(8.)
                    .child(description(title, &subtitle, p))
                    .child(design::icon("chevron-right", 16., p.muted))
                    .on_press(move |s: &mut State| show_journal(s, session.clone())),
            );
        }
    }
    paginate(pane, s, p, &data["nextCursor"])
}

fn meter(p: &Palette, used: f64, limit: f64) -> El {
    row()
        .h(5.)
        .w_full()
        .radius(3.)
        .fill(p.hover)
        .a11y_hidden()
        .child(
            rune::el()
                .h(5.)
                .radius(3.)
                .fill(p.active)
                .w_frac((used / limit.max(1.)).clamp(0., 1.) as f32),
        )
}

fn usage(row: &Value) -> String {
    let used = row["usedVcpus"]
        .as_u64()
        .map(|v| v.to_string())
        .unwrap_or_else(|| tr("Unknown").to_owned());
    let limit = row["limitVcpus"]
        .as_u64()
        .map(|v| v.to_string())
        .unwrap_or_else(|| tr("Unlimited").to_owned());
    format!("{used} / {limit} vCPU")
}

pub(super) fn monitor(mut pane: El, s: &State, p: &Palette, range: &str) -> El {
    let data = &s.integrations.data;
    let mut controls = row().w_full().flex_wrap().gap(6.);
    for (value, name) in [("1d", "Past 24h"), ("7d", "7 days"), ("30d", "30 days")] {
        controls = controls.child(tab(p, name, range == value, move |s| {
            s.browse(Query::Monitor(value))
        }));
    }
    let mut summary = card(p).child(label(tr("Box usage"), 16., 600., p.ink));
    if let Some(used) = data["usedVcpus"].as_f64() {
        let boxes = list(data, "boxes");
        let running = boxes.iter().filter(|v| v["running"] == true).count();
        summary = summary.child(description(
            &usage(data),
            &format!("{} / {} {}", running, boxes.len(), tr("running")),
            p,
        ));
        if let Some(limit) = data["limitVcpus"].as_f64() {
            summary = summary.child(meter(p, used, limit));
        }
    } else {
        summary = summary.child(hint(p, "Current usage unavailable"));
        if let Some(limit) = data["limitVcpus"].as_u64() {
            summary = summary.child(label(
                &format!("{} · {limit} vCPU", tr("Limit")),
                13.,
                400.,
                p.secondary,
            ));
        }
    }
    pane = pane
        .child(summary)
        .child(hint(
            p,
            "Instabox tracks and bills usage separately for accounts linked by your team.",
        ))
        .child(controls);
    let points = list(data, "points");
    if points.is_empty() {
        return pane.child(hint(p, "No usage history available."));
    }
    let max = points
        .iter()
        .filter_map(|r| r["usedVcpus"].as_f64())
        .fold(1., f64::max);
    for r in points.iter().rev() {
        let scale = r["limitVcpus"].as_f64().unwrap_or(max);
        pane = pane
            .child(
                row()
                    .w_full()
                    .center_y()
                    .gap(10.)
                    .child(label(&stamp(&r["at"]), 12., 400., p.secondary))
                    .child(spacer())
                    .child(label(&usage(r), 13., 500., p.ink)),
            )
            .child(meter(p, r["usedVcpus"].as_f64().unwrap_or_default(), scale));
    }
    pane
}

#[test]
fn instabox_monitor_does_not_show_unavailable_usage_as_an_empty_fleet() {
    for dark in [false, true] {
        let mut state = State {
            dark,
            ..Default::default()
        };
        state.integrations.data = json!({"usedVcpus":null,"limitVcpus":4,"boxes":[],"points":[]});
        let mut ui = rune::Runtime::new(
            state,
            |s, _| monitor(col().w_full(), s, &Palette::new(s.dark), "7d"),
            (420., 620.),
            rune::Env::default(),
        );
        ui.frame(0.);
        let text = |ui: &rune::Runtime<State>| {
            ui.elements()
                .iter()
                .filter_map(|el| el.text.clone())
                .collect::<Vec<_>>()
                .join(
                    "
",
                )
        };
        assert!(text(&ui).contains(tr("Current usage unavailable")));
        assert!(!text(&ui).contains("0 / 0"));
        ui.update(|s,_|s.integrations.data=json!({"usedVcpus":2,"limitVcpus":4,"boxes":[{"running":true},{"running":false}],"points":[]}));
        ui.frame(0.5);
        assert!(text(&ui).contains("2 / 4 vCPU") && text(&ui).contains("1 / 2"));
    }
}

fn units(unit: &Value, amount: &Value) -> String {
    let Some(n) = amount.as_u64() else {
        return tr("Pending").into();
    };
    match unit.as_str() {
        Some("computer_seconds") => format!("{}h {}m {}s", n / 3600, n % 3600 / 60, n % 60),
        Some("ai_nano_usd") => {
            let credits = n as f64 / 10_000_000.;
            let value = if n > 0 && credits < 0.01 {
                "<0.01".to_owned()
            } else {
                format!("{credits:.2}")
            };
            format!("{value} {}", tr("credits"))
        }
        _ => tr("Unknown").into(),
    }
}

pub(super) fn cloud(mut pane: El, s: &State, p: &Palette) -> El {
    let data = &s.integrations.data;
    let title = format!("{} · {}", string(&data["teamName"]), string(&data["seat"]));
    pane = pane.child(description(&title, &stamp(&data["asOf"]), p));
    for r in list(data, "meters") {
        let available = if r["unlimited"] == true {
            tr("Unlimited").into()
        } else {
            units(&r["unit"], &r["available"])
        };
        let detail = format!(
            "{} {} · {} {}",
            units(&r["unit"], &r["spent"]),
            tr("used"),
            available,
            tr("remaining")
        );
        let mut block = card(p).child(description(
            if r["unit"] == "computer_seconds" {
                tr("Computer time")
            } else {
                tr("AI credits")
            },
            &detail,
            p,
        ));
        if r["unlimited"] != true
            && let (Some(used), Some(limit)) = (r["spent"].as_f64(), r["included"].as_f64())
        {
            let covered = r["unlimitedSpent"].as_f64().unwrap_or_default();
            block = block.child(meter(p, used - covered, limit - covered));
        }
        pane = pane.child(block);
    }
    if let Some(period) = data["period"]["id"].as_str() {
        let period = period.to_owned();
        pane = pane.child(p.button("Activity", move |s| {
            s.browse(Query::Activity(period.clone(), String::new()))
        }));
    }
    cloud::controls(pane, s, p)
}

pub(super) fn activity(mut pane: El, s: &State, p: &Palette) -> El {
    let data = &s.integrations.data;
    pane = pane.child(p.button("Back", |s| s.browse(Query::Cloud)));
    let entries = list(data, "entries");
    if entries.is_empty() {
        pane = pane.child(hint(p, "No activity"));
    }
    for r in entries {
        let title = format!("{} · {}", string(&r["source"]), string(&r["state"]));
        let text = format!("{} · {}", stamp(&r["at"]), units(&r["unit"], &r["charged"]));
        pane = pane.child(card(p).child(description(&title, &text, p)));
    }
    paginate(pane, s, p, &data["next"])
}
