use super::*;
use std::collections::BTreeSet;

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Local,
    Box,
    Provider,
}

pub(super) struct Access {
    title: String,
    path: String,
    kind: Kind,
    owner: bool,
    everyone: bool,
    members: Vec<Value>,
    users: BTreeSet<String>,
    managers: BTreeSet<String>,
}

fn ids(data: &Value, key: &str) -> Result<BTreeSet<String>> {
    list(data, key)
        .iter()
        .map(|v| id(v).map(str::to_owned))
        .collect()
}

impl Access {
    fn request(&self) -> Value {
        let mut body = json!({"everyone":self.everyone,"userIds":self.users});
        if self.kind == Kind::Local {
            body["level"] = json!(if self.everyone || !self.users.is_empty() {
                "full"
            } else {
                "off"
            });
        } else if self.everyone {
            body["userIds"] = json!([]);
        }
        if self.kind == Kind::Provider || self.kind == Kind::Local && self.owner {
            body["managerIds"] = json!(self.managers);
        }
        body
    }
}

pub(super) fn sharing_button(p: &Palette, target: &Value, provider: bool) -> El {
    let kind = if provider {
        Kind::Provider
    } else if target["box"].is_object() {
        Kind::Box
    } else {
        Kind::Local
    };
    let key = string(&target[if provider { "connectionId" } else { "deviceId" }]).to_owned();
    let title = string(&target["label"]).to_owned();
    let owner_id = string(&target[if provider { "ownerId" } else { "ownerUserId" }]).to_owned();
    let owner = target["access"] == "owner";
    let access = if provider {
        target["access"].clone()
    } else {
        target["box"]["access"].clone()
    };
    p.button("Manage access", move |s| {
        let team = s.team.clone();
        let viewer = s.user.clone();
        let path = match kind {
            Kind::Provider => format!("/teams/{team}/providers/{key}/access"),
            Kind::Box => format!("/agent/devices/{key}/box/access?teamId={team}"),
            Kind::Local => format!("/agent/devices/{key}/share?teamId={team}"),
        };
        let title = title.clone();
        let owner_id = owner_id.clone();
        let access = access.clone();
        s.run(move |api, _| {
            let mut members = rows(
                &api,
                &format!("/teams/{team}/members?includeRemoved=false"),
                "members",
            )?;
            members.retain(|m| {
                m["removedAt"].is_null()
                    && m["id"] != owner_id
                    && (kind != Kind::Local || m["id"] != viewer)
            });
            let (grant, managers) = if kind == Kind::Local {
                let data = api.get(&path)?;
                (data["share"].clone(), ids(&data, "managerIds")?)
            } else {
                let managers = ids(&access, "managerIds")?;
                (access, managers)
            };
            let everyone = grant["everyone"]
                .as_bool()
                .context("Missing access rules")?;
            ensure!(grant["userIds"].is_array(), "Missing access list");
            let users = ids(&grant, "userIds")?;
            let access = Access {
                title,
                path,
                kind,
                owner,
                everyone,
                members,
                users,
                managers,
            };
            Ok(Box::new(move |s| {
                if s.team == team && s.user == viewer {
                    s.account.sections.access = Some(access);
                }
            }))
        });
    })
}

pub(super) fn sharing(s: &State, p: &Palette, access: &Access) -> El {
    let mut pane = panel()
        .child(item(&access.title, tr("Manage access"), p))
        .child(
            row()
                .w_full()
                .flex_wrap()
                .gap(4.)
                .child(tab(p, "Everyone", access.everyone, |s| {
                    if let Some(a) = s.account.sections.access.as_mut() {
                        a.everyone = true;
                    }
                }))
                .child(tab(p, "Specific people", !access.everyone, |s| {
                    if let Some(a) = s.account.sections.access.as_mut() {
                        a.everyone = false;
                    }
                })),
        );
    if !access.everyone || access.kind == Kind::Local && access.owner {
        if access.members.is_empty() {
            pane = pane.child(hint(p, "No other members."));
        }
        for member in &access.members {
            let user = string(&member["id"]);
            let manager = access.managers.contains(user);
            let active = access.everyone || access.users.contains(user);
            let mut controls = row().w_full().flex_wrap().gap(4.);
            if manager && !(access.kind == Kind::Local && access.owner) {
                controls = controls.child(hint(p, "Manage"));
            } else {
                for (role, name) in [(0, "No access"), (1, "Use"), (2, "Manage")] {
                    if role == 0 && access.everyone
                        || role == 2 && !(access.kind == Kind::Local && access.owner)
                    {
                        continue;
                    }
                    let uid = user.to_owned();
                    let current = if manager {
                        2
                    } else if active {
                        1
                    } else {
                        0
                    };
                    controls = controls.child(tab(p, name, role == current, move |s| {
                        let Some(a) = s.account.sections.access.as_mut() else {
                            return;
                        };
                        a.users.remove(&uid);
                        a.managers.remove(&uid);
                        if role > 0 {
                            a.users.insert(uid.clone());
                        }
                        if role == 2 {
                            a.managers.insert(uid.clone());
                        }
                    }));
                }
            }
            pane = pane
                .child(item(string(&member["name"]), string(&member["email"]), p))
                .child(controls);
        }
    }
    pane.child(
        row()
            .w_full()
            .flex_wrap()
            .gap(6.)
            .child(p.button("Cancel", |s| s.account.sections.access = None))
            .child(
                confirm(
                    p,
                    "Save changes",
                    format!("{} · {}", tr("Manage access"), access.title),
                    Method::PUT,
                    access.path.clone(),
                    Some(access.request()),
                )
                .disabled(s.busy),
            ),
    )
}

fn device(s: &State, p: &Palette, record: &Value) -> El {
    let key = string(&record["deviceId"]);
    let name = string(&record["label"]);
    let status = tr(if record["online"] == true {
        "Online"
    } else {
        "Offline"
    });
    let platform = string(&record["platform"]);
    let role = tr(match record["access"].as_str() {
        Some("owner") => "Owner",
        Some("manage") => "Manage",
        _ => "Use",
    });
    let mut card = panel()
        .padding(14.)
        .radius(12.)
        .border(1., p.line)
        .child(item(name, &format!("{status} · {platform} · {role}"), p));
    if !matches!(record["access"].as_str(), Some("owner" | "manage")) {
        return card;
    }
    let path = format!("/agent/devices/{key}?teamId={}", s.team);
    let edit = &s.account.sections.edit;
    if edit.target.as_deref() == Some(key) {
        let title = edit.title.text.trim().to_owned();
        return card
            .child(field(
                p,
                &edit.title,
                "computer-name",
                "Computer name",
                |s| &mut s.account.sections.edit.title,
            ))
            .child(
                row()
                    .w_full()
                    .flex_wrap()
                    .gap(6.)
                    .child(p.button("Cancel", |s| s.account.sections.edit = Editor::default()))
                    .child(p.primary(
                        "Save changes",
                        !s.busy
                            && (1..=200).contains(&title.encode_utf16().count())
                            && title != name,
                        move |s| {
                            s.update_settings(
                                Method::PATCH,
                                path.clone(),
                                Some(json!({"label":title})),
                            )
                        },
                    )),
            );
    }
    let device_id = key.to_owned();
    let title = name.to_owned();
    let mut actions = row()
        .w_full()
        .flex_wrap()
        .gap(4.)
        .child(p.button("Rename", move |s| {
            s.account.sections.edit = Editor {
                target: Some(device_id.clone()),
                title: TextEdit::new(title.clone()),
                ..Default::default()
            };
            s.focus_account_field("computer-name");
        }));
    if record["mode"] != "bridge"
        && (record["box"].is_null() || record["box"]["access"].is_object())
    {
        actions = actions.child(sharing_button(p, record, false));
    }
    card = card.child(actions);
    if let Some(enabled) = record["autoInstall"].as_bool() {
        let action = if enabled { "Disable" } else { "Enable" };
        card = card.child(
            item(
                tr("Install updates automatically"),
                tr(if enabled { "On" } else { "Off" }),
                p,
            )
            .child(
                confirm(
                    p,
                    action,
                    format!(
                        "{name} · {} · {}",
                        tr("Install updates automatically"),
                        tr(action)
                    ),
                    Method::PUT,
                    format!("/teams/{}/computers/{key}/auto-install", s.team),
                    Some(json!({"enabled":!enabled})),
                )
                .disabled(record["online"] != true),
            ),
        );
    }
    card
}

pub(super) fn render(s: &State, p: &Palette, team: &Value) -> El {
    let a = &s.account.sections;
    if let Some(access) = &a.access {
        return sharing(s, p, access);
    }
    let mut pane = panel().child(filter(s, p, "Search computers"));
    let devices = list(&a.data, "devices");
    if devices.is_empty() {
        pane = pane.child(hint(p, "No computers connected."));
    }
    for record in devices {
        if a.matches(&[
            string(&record["label"]),
            string(&record["platform"]),
            string(&record["model"]),
        ]) {
            pane = pane.child(device(s, p, record));
        }
    }
    let runtimes = list(&a.data, "runtimes");
    if !runtimes.is_empty() {
        pane = pane.child(heading("Runtimes", p));
    }
    for runtime in runtimes {
        let title = string(&runtime["label"]);
        let provider = string(&runtime["provider"]);
        if !a.matches(&[title, provider]) {
            continue;
        }
        let status = if runtime["status"] == "disabled" {
            "Disabled"
        } else if runtime["notReady"] == true || runtime["local"]["online"] == false {
            "Offline"
        } else {
            "Active"
        };
        pane =
            pane.child(item(title, provider, p).child(label(tr(status), 13., 500., p.secondary)));
    }
    if team["role"] == "ADMINISTRATOR" && team["allowPersonalComputers"].is_boolean() {
        pane = pane.child(
            item(
                tr("Personal computers"),
                tr("Allow members to connect personal computers"),
                p,
            )
            .child(p.button("Settings", State::open_team_settings)),
        );
    }
    pane
}

#[test]
fn access_preserves_managers_without_granting_new_ones() {
    let mut grant = Access {
        title: "Test".into(),
        path: "test".into(),
        kind: Kind::Local,
        owner: false,
        everyone: false,
        members: vec![],
        users: BTreeSet::from(["a".into()]),
        managers: BTreeSet::from(["a".into()]),
    };
    assert_eq!(
        grant.request(),
        json!({"level":"full","everyone":false,"userIds":["a"]})
    );
    grant.owner = true;
    assert_eq!(grant.request()["managerIds"], json!(["a"]));
    grant.kind = Kind::Provider;
    grant.everyone = true;
    assert_eq!(
        grant.request(),
        json!({"everyone":true,"userIds":[],"managerIds":["a"]})
    );
    grant.kind = Kind::Box;
    assert_eq!(grant.request(), json!({"everyone":true,"userIds":[]}));
}
