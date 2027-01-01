use super::*;

#[derive(Clone, PartialEq)]
pub(super) struct Action {
    path: String,
    body: Value,
    label: &'static str,
    warning: &'static str,
}

fn computer(data: &Value) -> Option<Action> {
    let c = &data["computer"];
    let mut body = json!({"source":"manual","revision":data["revision"].as_u64()?});
    let mut label = "Start Computer";
    if !c.is_null() {
        let key = Uuid::parse_str(c["id"].as_str()?).ok()?;
        let generation = c["generation"].as_u64()?;
        if c["canPause"] == true {
            return Some(Action {
                path: format!("computers/{key}/pause"),
                body: json!({"generation":generation,"confirm":true}),
                label: "Pause now",
                warning: "Work in progress will be interrupted. Files stay saved. Active routines can start the Computer again.",
            });
        }
        if c["canResume"] != true {
            return None;
        }
        body["allocationId"] = json!(key.to_string());
        body["generation"] = json!(generation);
        label = "Resume Computer";
    }
    if data["actions"]["provision"] != true
        || list(data, "operations").iter().any(|op| {
            op["source"] == "manual"
                && !matches!(string(&op["state"]), "completed" | "canceled" | "failed")
        })
    {
        return None;
    }
    Some(Action {
        path: "starts".into(),
        body,
        label,
        warning: "Computer time is charged to this workspace while the Computer is awake, even when idle. It pauses after 15 idle minutes.",
    })
}

fn cancel(op: &Value) -> Option<Action> {
    let key = Uuid::parse_str(op["id"].as_str()?).ok()?;
    (op["canCancel"] == true).then(|| Action {
        path: format!("operations/{key}/cancel"),
        body: json!({}),
        label: if op["state"] == "running" {
            "Stop"
        } else {
            "Cancel request"
        },
        warning: "Check what finished before running the work again.",
    })
}

fn submit(s: &mut State, action: &Action) {
    let a = &mut s.integrations;
    if s.busy
        || s.queue_busy
        || a.request.is_some()
        || a.confirm.as_ref() != Some(&action.path)
        || s.account.profile["cloudEnabled"] != true
        || !matches!(a.source, Some(Query::Cloud))
    {
        return;
    }
    let available = computer(&a.data)
        .into_iter()
        .chain(list(&a.data, "operations").iter().filter_map(cancel))
        .any(|current| &current == action);
    if !available {
        return;
    }
    let key = a
        .unanswered
        .as_ref()
        .filter(|(last, _)| last == action)
        .map(|(_, key)| *key)
        .unwrap_or_else(Uuid::new_v4);
    a.unanswered = Some((action.clone(), key));
    a.confirm = None;
    let team = s.team.clone();
    let navigation = a.navigation;
    let action = action.clone();
    s.run(move |api, _| {
        let result = api::cloud_action(&api, &team, &action.path, &action.body, key);
        let (answered, ok) = match result {
            Err(e) if client::session_expired(&e) => return Err(e),
            Err(_) => (false, false),
            Ok(status) => (status < 500, (200..300).contains(&status)),
        };
        Ok(Box::new(move |s| {
            if s.team != team || s.integrations.navigation != navigation {
                return;
            }
            if answered {
                s.integrations.unanswered = None;
            }
            s.integrations.data = Value::Null;
            s.refresh_integrations();
            if !ok {
                s.notice =
                    tr("Could not confirm this request. Check the status before trying again.")
                        .into();
            }
        }))
    });
}

fn control(block: El, s: &State, p: &Palette, action: Action) -> El {
    if s.integrations.confirm.as_ref() != Some(&action.path) {
        return block.child(p.button(action.label, move |s| {
            s.integrations.confirm = Some(action.path.clone())
        }));
    }
    block.child(hint(p, action.warning)).child(
        row()
            .w_full()
            .flex_wrap()
            .gap(8.)
            .child(p.primary(
                action.label,
                !s.busy && !s.queue_busy && s.integrations.request.is_none(),
                move |s| submit(s, &action),
            ))
            .child(p.button("Cancel", |s| s.integrations.confirm = None)),
    )
}

pub(super) fn controls(mut pane: El, s: &State, p: &Palette) -> El {
    let data = &s.integrations.data;
    let state = data["computer"]["state"]
        .as_str()
        .unwrap_or(tr("Not started"));
    let mut summary = card(p).child(description(tr("Private Computer"), state, p));
    if let Some(action) = computer(data) {
        summary = control(summary, s, p, action);
    }
    pane = pane.child(summary);
    for operation in list(data, "operations") {
        let mut block = card(p).child(description(
            string(&operation["source"]),
            &format!(
                "{} · {}",
                string(&operation["state"]),
                reports::stamp(&operation["createdAt"])
            ),
            p,
        ));
        if let Some(action) = cancel(operation) {
            block = control(block, s, p, action);
        }
        pane = pane.child(block);
    }
    pane
}

#[cfg(test)]
#[test]
fn start_is_gated_and_pause_binds_the_reviewed_generation() {
    let mut data = json!({"revision":10,"actions":{"provision":true}});
    assert_eq!(
        computer(&data).unwrap().body,
        json!({"source":"manual","revision":10})
    );
    data["operations"] = json!([{"source":"manual","state":"preparing"}]);
    assert!(computer(&data).is_none());
    data["computer"] = json!({"id":Uuid::new_v4().to_string(),"generation":5,"canPause":true});
    let pause = computer(&data).unwrap();
    assert_eq!(pause.body, json!({"confirm":true,"generation":5}));
    data["computer"]["generation"] = json!(6);
    assert!(computer(&data).as_ref() != Some(&pause));
    data["computer"]["canPause"] = json!(false);
    assert!(computer(&data).is_none());
}

#[cfg(test)]
pub(super) fn probe(root: &std::path::Path) -> anyhow::Result<()> {
    use anyhow::{Context, ensure};
    let mut client = client::Workspace::open(&root.join("ngertiin-parity-cloud"))?;
    client.select_scope("owner", "lab");
    let summary = || api::load(&client, "lab", &Query::Cloud);
    let first = summary()?;
    let period = id(&first["period"]["id"])?;
    let history = api::load(
        &client,
        "lab",
        &Query::Activity(period.into(), String::new()),
    )?;
    ensure!(history["entries"][0]["charged"] == 90);
    let post =
        |action: &Action, key| api::cloud_action(&client, "lab", &action.path, &action.body, key);
    let start = computer(&first).context("Missing start")?;
    let key = Uuid::new_v4();
    ensure!(api::cloud_action(&client, "other", &start.path, &start.body, key).is_err());
    ensure!(post(&start, key)? == 503);
    ensure!(post(&start, key)? == 202);
    let pause = computer(&summary()?).context("Missing pause")?;
    ensure!(post(&pause, Uuid::new_v4())? == 202);
    let resume = computer(&summary()?).context("Missing resume")?;
    ensure!(post(&resume, Uuid::new_v4())? == 202);
    let pending = summary()?;
    ensure!(computer(&pending).is_none());
    let stop = cancel(&pending["operations"][0]).context("Missing cancellation")?;
    ensure!(post(&stop, Uuid::new_v4())? == 202);
    ensure!(list(&summary()?, "operations").is_empty());
    println!(
        "Verified simulated Cloud activity, start, idempotent retry, pause, resume and cancel"
    );
    Ok(())
}
