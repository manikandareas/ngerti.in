use super::*;

fn conversation(s: &State, p: &Palette, sid: &str) -> Option<El> {
    let entry = s
        .rows
        .iter()
        .find(|r| r["sessionId"] == sid || target(r) == Some(sid))?;
    let id = id(&entry["sessionId"]).ok()?.to_owned();
    Some(p.button_raw(txt(&entry["title"]), move |s| s.open(id.clone())))
}

pub(super) fn goals(s: &State, p: &Palette) -> El {
    let a = &s.productivity;
    let mut view = pane()
        .child(heading(p, tr("Recent goals")))
        .child(search(s, p));
    let mut count = 0;
    for g in items(&a.data["goals"]) {
        let (Ok(sid), Ok(key)) = (id(&g["sessionId"]), id(&g["id"])) else {
            continue;
        };
        if !a.matches(&[txt(&g["title"]), txt(&g["objective"]), txt(&g["state"])]) {
            continue;
        }
        count += 1;
        let mut entry = card(p).child(heading(p, txt(&g["title"]))).child(note(
            p,
            &format!("{} · {}", txt(&g["state"]), txt(&g["workState"])),
        ));
        for v in [&g["objective"], &g["progress"], &g["nextRunAt"]] {
            if !txt(v).is_empty() {
                entry = entry.child(note(p, txt(v)))
            }
        }
        if let Some(link) = conversation(s, p, sid) {
            entry = entry.child(actions().child(link))
        }
        if matches!(txt(&g["state"]), "active" | "paused") {
            let active = g["state"] == "active";
            let path = format!("/agent/conversations/{sid}/goals/{key}?teamId={}", s.team);
            let revision = g["revision"].clone();
            let set = move |state: &'static str| {
                let path = path.clone();
                let body = json!({"state":state,"expected_revision":revision});
                move |s: &mut State| {
                    s.work_change(Method::PATCH, path.clone(), Some(body.clone()), Page::Goals)
                }
            };
            entry=entry.child(note(p,tr("Stopping the Goal ends future continuations and requests cancellation of its current run. Check the conversation for confirmation.")))
                .child(actions().child(p.button(if active{"Pause"}else{"Resume"},set(if active{"paused"}else{"active"})))
                .child(confirm(s,p,key.to_owned(),"Stop goal",set("stopped"))));
            if let Some(group) = s
                .rows
                .iter()
                .find(|r| r["sessionId"] == sid && r["group"] == true)
            {
                let mut options = actions();
                for bot in items(&group["faces"])
                    .iter()
                    .filter(|v| v["agent"].is_object())
                {
                    let Ok(bot_id) = id(&bot["id"]) else { continue };
                    let path = format!(
                        "/agent/conversations/{sid}/goals/{key}/coordinator?teamId={}",
                        s.team
                    );
                    let body = json!({"coordinator_id":bot_id,"expected_revision":g["revision"]});
                    let name = bot["name"]
                        .as_str()
                        .or(bot["agent"]["title"].as_str())
                        .unwrap_or("Bot");
                    options =
                        options.child(option(p, name, g["coordinatorId"] == bot_id, move |s| {
                            s.work_change(
                                Method::PATCH,
                                path.clone(),
                                Some(body.clone()),
                                Page::Goals,
                            )
                        }));
                }
                entry = entry.child(note(p, tr("Coordinator"))).child(options);
            }
        }
        view = view.child(entry);
    }
    if count == 0 {
        view = view.child(note(
            p,
            tr("No matching goals. Ask a Bot to track a responsibility in a conversation."),
        ))
    }
    view
}

fn target(thread: &Value) -> Option<&str> {
    if thread["archivedAt"].is_string() {
        return None;
    }
    if thread["kind"] == "channel" && thread["group"] != true {
        let faces = items(&thread["faces"]);
        let [bot] = faces else { return None };
        if !bot["agent"].is_object() {
            return None;
        }
        return id(&bot["id"]).ok();
    }
    id(&thread["sessionId"]).ok()
}

pub(super) fn trigger_body(f: &Form) -> Value {
    let mut body = json!({"name":f.value(0),"messageTemplate":f.value(1)});
    let interval = f.value(2).parse::<u32>().ok();
    match f.kind {
        "heartbeat" => body["heartbeatIntervalSeconds"] = json!(interval),
        "loop" => {
            body["loopSchedule"] = json!({"intervalSeconds":interval});
            if let Ok(max) = f.value(3).parse::<u32>() {
                body["loopSchedule"]["maxRuns"] = json!(max)
            }
        }
        "once" => body["onceAt"] = json!(f.value(2)),
        _ => {
            body["cronExpression"] = json!(f.value(2));
            body["timeZone"] = json!(f.value(3));
        }
    }
    if f.original.is_null() {
        body["triggerType"] = json!(if f.kind == "once" { "cron" } else { f.kind });
        body["targetSessionId"] = json!(f.choice);
        body["enabled"] = json!(f.flag);
        if !f.value(4).is_empty() && matches!(f.kind, "heartbeat" | "loop") {
            body["groupRoutineExecutor"] = json!(f.value(4));
        }
    }
    body
}
fn save(s: &mut State) {
    let f = &s.productivity.form;
    let mut body = trigger_body(f);
    if f.original.is_null() {
        body["teamId"] = json!(s.team);
        s.work_change(
            Method::POST,
            "/agent/triggers".into(),
            Some(body),
            Page::Routines,
        )
    } else if let Ok(key) = id(&f.original["id"]) {
        s.work_change(
            Method::PATCH,
            format!("/agent/triggers/{key}?teamId={}", s.team),
            Some(body),
            Page::Routines,
        )
    }
}
fn editor(s: &State, p: &Palette) -> El {
    let f = &s.productivity.form;
    let new = f.original.is_null();
    let selected = s.rows.iter().find(|r| target(r) == Some(f.choice.as_str()));
    let project = selected.is_some_and(|r| r["workspace"]["projectId"].is_string());
    let mut view = card(p).child(heading(
        p,
        if new {
            tr("New routine")
        } else {
            tr("Edit routine")
        },
    ));
    if new {
        let mut targets = actions();
        for thread in &s.rows {
            let Some(sid) = target(thread) else { continue };
            let sid = sid.to_owned();
            targets = targets.child(option(
                p,
                txt(&thread["title"]),
                f.choice == sid,
                move |s| {
                    let form = &mut s.productivity.form;
                    form.choice = sid.clone();
                    form.fields[4] = TextEdit::default();
                    if form.kind == "once" {
                        form.kind = "cron";
                        form.fields[2] = TextEdit::new("0 9 * * 1-5")
                    }
                },
            ));
        }
        let mut modes = actions();
        for (kind, title, initial, extra) in [
            ("cron", "Recurring", "0 9 * * 1-5", "UTC"),
            ("heartbeat", "Heartbeat", "3600", ""),
            ("loop", "Loop", "300", "10"),
            ("once", "Once", "", ""),
        ] {
            if kind == "once" && !project {
                continue;
            }
            modes = modes.child(option(p, tr(title), f.kind == kind, move |s| {
                let f = &mut s.productivity.form;
                if f.kind != kind {
                    f.kind = kind;
                    f.fields[2] = TextEdit::new(initial);
                    f.fields[3] = TextEdit::new(extra);
                    f.fields[4] = TextEdit::default();
                }
            }));
        }
        view = view
            .child(note(p, tr("Deliver to")))
            .child(targets)
            .child(modes);
        if let Some(group) =
            selected.filter(|r| r["group"] == true && matches!(f.kind, "heartbeat" | "loop"))
        {
            let mut bots =
                actions().child(option(p, tr("Automatic"), f.value(4).is_empty(), |s| {
                    s.productivity.form.fields[4] = TextEdit::default()
                }));
            for face in items(&group["faces"])
                .iter()
                .filter(|v| v["agent"].is_object())
            {
                let Ok(key) = id(&face["id"]) else { continue };
                let key = key.to_owned();
                bots = bots.child(option(p, txt(&face["name"]), f.value(4) == key, move |s| {
                    s.productivity.form.fields[4] = TextEdit::new(&key)
                }));
            }
            view = view.child(note(p, tr("Bot"))).child(bots);
        }
    }
    view = view
        .child(field(s, p, 0, "Name", false))
        .child(field(s, p, 1, "Message", true));
    let valid = match f.kind {
        "heartbeat" | "loop" => {
            let min = if f.kind == "loop" { 1 } else { 60 };
            view = view.child(field(s, p, 2, "Interval in seconds", false));
            if f.kind == "loop" {
                view = view.child(field(s, p, 3, "Maximum runs (optional)", false))
            }
            f.value(2)
                .parse::<u32>()
                .is_ok_and(|v| (min..=31_536_000).contains(&v))
                && (f.value(3).is_empty()
                    || f.value(3)
                        .parse::<u32>()
                        .is_ok_and(|v| (1..=10_000).contains(&v)))
        }
        "once" => {
            view = view.child(field(
                s,
                p,
                2,
                "Run at (ISO date and time in UTC, ending in Z)",
                false,
            ));
            project && f.value(2).contains('T') && f.value(2).ends_with('Z')
        }
        _ => {
            view = view
                .child(field(
                    s,
                    p,
                    2,
                    "Cron (minute hour day month weekday)",
                    false,
                ))
                .child(field(
                    s,
                    p,
                    3,
                    "Time zone (IANA, e.g. Asia/Makassar)",
                    false,
                ));
            !f.value(3).is_empty() && f.value(2).split_whitespace().count() == 5
        }
    };
    if new {
        view = view.child(
            actions()
                .child(option(p, tr("Save paused"), !f.flag, |s| {
                    s.productivity.form.flag = false
                }))
                .child(option(p, tr("Enable schedule"), f.flag, |s| {
                    s.productivity.form.flag = true
                })),
        );
    }
    let valid =
        valid && !f.value(0).is_empty() && !f.value(1).is_empty() && (!new || selected.is_some());
    view.child(
        actions()
            .child(cancel(p))
            .child(p.primary("Save", !s.busy && valid, save)),
    )
}
fn status(s: &State, p: &Palette) -> El {
    if s.productivity.data["scheduler"]["cronEnabled"] == true {
        note(
            p,
            tr("Next runs come from the server. All timestamps are shown in UTC."),
        )
    } else {
        label(
            tr("The cron scheduler is offline. Heartbeats and loops use a separate scheduler. Times are shown in UTC."),
            13.,
            500.,
            p.danger,
        )
        .wrap()
    }
}

fn description(t: &Value) -> String {
    let label = t["scheduleDescription"]
        .as_str()
        .unwrap_or(txt(&t["triggerType"]));
    match t["timeZone"]
        .as_str()
        .filter(|zone| !zone.is_empty() && !label.contains(zone))
    {
        Some(zone) => format!("{label} · {zone}"),
        None => label.to_owned(),
    }
}

pub(super) fn routines(s: &State, p: &Palette) -> El {
    let a = &s.productivity;
    let mut view = pane().child(status(s, p));
    if !a.form.kind.is_empty() {
        return view.child(editor(s, p));
    }
    view = view
        .child(actions().child(p.button("New routine", |s| {
            if !s.busy {
                s.productivity
                    .edit(Form::start("cron", &["", "", "0 9 * * 1-5", "UTC"]))
            }
        })))
        .child(search(s, p));
    let mut count = 0;
    for t in items(&a.data["triggers"]) {
        let Ok(key) = id(&t["id"]) else { continue };
        if !a.matches(&[
            txt(&t["name"]),
            txt(&t["timeZone"]),
            txt(&t["scheduleDescription"]),
        ]) {
            continue;
        }
        count += 1;
        if count > a.limit() {
            continue;
        }
        let enabled = t["enabled"] == true;
        let completed = t["triggerType"] == "loop"
            && matches!(
                txt(&t["loopProgress"]["reason"]),
                "run_limit" | "condition_met"
            );
        let mut entry = card(p).child(heading(p, txt(&t["name"]))).child(note(
            p,
            &format!(
                "{} · {}",
                if completed {
                    tr("Completed")
                } else if enabled {
                    tr("Enabled")
                } else {
                    tr("Paused")
                },
                description(t)
            ),
        ));
        for (name, field) in [
            ("Next run", "nextRunAt"),
            (
                "Last run",
                if t["lastRunAt"].is_string() {
                    "lastRunAt"
                } else {
                    "lastFiredAt"
                },
            ),
            ("Missed run", "missedRunAt"),
        ] {
            if let Some(date) = t[field].as_str() {
                entry = entry.child(note(p, &format!("{}  {}", tr(name), date)))
            }
        }
        if let Some(runs) = t["loopProgress"]["runs"].as_u64() {
            let reason = match txt(&t["loopProgress"]["reason"]) {
                "run_limit" => Some(tr("Run limit reached")),
                "safety_limit" => Some(tr("Safety limit reached")),
                "condition_met" => Some(tr("Stop condition met")),
                _ => None,
            };
            let mut text = format!("{} · {runs}", tr("Runs"));
            if let Some(reason) = reason {
                text.push_str(" · ");
                text.push_str(reason);
            }
            entry = entry.child(note(p, &text));
        }
        if let Some(outcome) = match txt(&t["heartbeatOutcome"]) {
            "reported" => Some(tr("Last update delivered")),
            "quiet" => Some(tr("No update needed")),
            "failed" => Some(tr("Last run failed")),
            "unknown" => Some(tr("Delivery unconfirmed")),
            _ => None,
        } {
            entry = entry.child(note(p, outcome));
        }
        if let Some(link) = conversation(s, p, txt(&t["targetSessionId"])) {
            entry = entry.child(actions().child(link))
        }
        if t["canManage"] == true {
            let path = format!("/agent/triggers/{key}?teamId={}", s.team);
            let toggle = path.clone();
            let mut controls = actions();
            if !completed {
                controls = controls.child(p.button(
                    if enabled {
                        "Pause schedule"
                    } else {
                        "Enable schedule"
                    },
                    move |s| {
                        s.work_change(
                            Method::PATCH,
                            toggle.clone(),
                            Some(json!({"enabled":!enabled})),
                            Page::Routines,
                        )
                    },
                ));
            }
            if t["triggerType"] == "cron"
                && t["cronExpression"].is_string()
                && t["source"] != "automation"
            {
                let original = t.clone();
                controls = controls.child(p.button("Edit", move |s| {
                    if !s.busy {
                        s.productivity.edit(Form {
                            original: original.clone(),
                            ..Form::start(
                                "cron",
                                &[
                                    txt(&original["name"]),
                                    txt(&original["messageTemplate"]),
                                    txt(&original["cronExpression"]),
                                    original["timeZone"].as_str().unwrap_or("UTC"),
                                ],
                            )
                        })
                    }
                }));
            }
            if !completed && t["source"] != "automation" {
                let fire = format!("/agent/triggers/{key}/test-fire?teamId={}", s.team);
                controls =
                    controls.child(confirm(s, p, format!("fire-{key}"), "Run now", move |s| {
                        s.work_change(Method::POST, fire.clone(), Some(json!({})), Page::Routines)
                    }));
            }
            if t["canDelete"] == true {
                controls = controls.child(confirm(
                    s,
                    p,
                    format!("delete-{key}"),
                    "Delete routine",
                    move |s| s.work_change(Method::DELETE, path.clone(), None, Page::Routines),
                ));
            }
            if !completed {
                entry = entry.child(note(
                    p,
                    tr("Pausing prevents future runs. Stop an active run in its conversation."),
                ));
            }
            entry = entry.child(controls);
        }
        view = view.child(entry);
    }
    if count == 0 {
        view = view.child(note(p, tr("No matching routines")))
    }
    a.more(p, view, count)
}

// The server applies timezone, DST and per-trigger second offsets. Never synthesize
// a local next run, especially when an enabled trigger has no scheduled date.
pub(super) fn upcoming(data: &Value) -> Vec<&Value> {
    let mut next: Vec<_> = items(&data["triggers"])
        .iter()
        .filter(|v| {
            v["enabled"] == true
                && v["nextRunAt"]
                    .as_str()
                    .is_some_and(|d| d.ends_with('Z') && d.get(..16).is_some())
        })
        .collect();
    next.sort_by_key(|t| txt(&t["nextRunAt"]));
    next
}
pub(super) fn calendar(s: &State, p: &Palette) -> El {
    let a = &s.productivity;
    let mut view = pane()
        .child(heading(p, tr("Upcoming runs")))
        .child(status(s, p))
        .child(note(
            p,
            tr("One next run per enabled routine, grouped by UTC date."),
        ));
    let mut day = "";
    let next = upcoming(&a.data);
    if next.is_empty() {
        return view.child(note(p, tr("Nothing scheduled")));
    }
    for t in next.iter().take(a.limit()) {
        let date = txt(&t["nextRunAt"]);
        let (Some(d), Some(at)) = (date.get(..10), date.get(11..16)) else {
            continue;
        };
        if d != day {
            view = view.child(heading(p, d));
            day = d;
        }
        let name = txt(&t["name"]).to_owned();
        view = view.child(
            card(p)
                .child(label(&format!("{at} UTC  ·  {name}"), 14., 600., p.ink).wrap())
                .child(note(p, &description(t)))
                .child(actions().child(p.button("View routine", move |s| {
                    if !s.busy && !s.queue_busy {
                        s.productivity_page(Page::Routines);
                        s.productivity.filter = TextEdit::new(&name)
                    }
                }))),
        );
    }
    a.more(p, view, next.len())
}

#[test]
fn pauses_and_server_times_control_calendar() {
    let data = json!({"triggers":[{"enabled":true,"nextRunAt":"2027-11-07T09:30:03.000Z"},{"enabled":false,"nextRunAt":"2027-11-07T08:30:03.000Z"},{"enabled":true,"nextRunAt":null},{"enabled":true,"nextRunAt":"2027-11-07T08:30:18.000Z"}]});
    let runs = upcoming(&data);
    assert_eq!(runs.len(), 2);
    assert_eq!(runs[0]["nextRunAt"], "2027-11-07T08:30:18.000Z");
    let edit = Form {
        original: json!({"id":"trigger"}),
        ..Form::start("cron", &["Name", "Msg", "0 9 * * *", "Asia/Makassar"])
    };
    let body = trigger_body(&edit);
    assert_eq!(body["timeZone"], "Asia/Makassar");
    assert!(body.get("enabled").is_none() && body.get("targetSessionId").is_none());
}

#[test]
fn scoped_routine_targets_keep_bot_and_group_distinct() {
    let dm = json!({"kind":"channel","sessionId":"dm","faces":[{"id":"bot","agent":{}}]});
    let group = json!({"kind":"channel","sessionId":"group","group":true,"faces":[{"id":"bot","agent":{}}]});
    assert_eq!(target(&dm), Some("bot"));
    assert_eq!(target(&group), Some("group"));
    assert_eq!(
        target(&json!({"kind":"channel","sessionId":"human","faces":[{"id":"person"}]})),
        None
    );
    let mut f = Form::start("loop", &["Check", "Run", "120", "8", "bot"]);
    f.choice = "group".into();
    let body = trigger_body(&f);
    assert_eq!(body["enabled"], false);
    assert_eq!(body["targetSessionId"], "group");
    assert_eq!(body["groupRoutineExecutor"], "bot");
    assert_eq!(
        body["loopSchedule"],
        json!({"intervalSeconds":120,"maxRuns":8})
    );
    assert!(body.get("cronExpression").is_none());
}
