use super::*;
use crate::client::productivity::import_path;

pub(super) fn eligible(r: &Value) -> bool {
    r["status"] == "active"
        && r["local"]["online"] != false
        && r["online"] != false
        && r["local"]["signedIn"] != false
        && r["notReady"] != true
        && r["starting"] != true
        && r["deletion"].is_null()
        && r["apiKeyOf"].is_null()
        && id(&r["id"]).is_ok()
        && id(&r["provider"]).is_ok()
}
fn choose(s: &mut State) {
    let Some(handle) = &s.handle else { return };
    let Some(r) = items(&s.productivity.data["runtimes"])
        .iter()
        .find(|r| eligible(r) && r["id"] == s.productivity.form.choice)
    else {
        return;
    };
    let target = json!({"runtimeId":r["id"],"agentRuntime":r["provider"]});
    let team = s.team.clone();
    if let Some(bytes) = s.productivity.template.clone() {
        s.run(move |api, _| {
            let len = bytes.len() as u64;
            let data = api.preview_archive(&team, &target, std::io::Cursor::new(bytes), len)?;
            Ok(Box::new(move |s| s.productivity.set_import(data)))
        });
        return;
    }
    let generation = s.generation;
    handle.update(move |_, tx| {
        let options = rune::FileDialogOptions {
            title: tr("Choose a ZIP archive").into(),
            ..Default::default()
        };
        tx.open_files(options, move |s: &mut State, result, _| {
            if s.team != team
                || s.generation != generation
                || s.productivity.page != Page::Import
                || s.productivity.form.choice != target["runtimeId"]
            {
                return;
            }
            let paths = match result {
                Ok(None) => return,
                Ok(Some(v)) if v.len() == 1 => v,
                _ => {
                    s.notice = "Choose one ZIP archive".into();
                    return;
                }
            };
            s.run(move |api, _| {
                let data = api.preview_bots(&team, &target, &paths[0])?;
                Ok(Box::new(move |s| s.productivity.set_import(data)))
            })
        })
    })
}
impl Productivity {
    fn set_import(&mut self, data: Value) {
        if self.preview["id"] != data["id"] || data["selection"].is_object() {
            self.chosen = selection(&data);
        }
        self.form.flag = false;
        self.form.kind = "";
        self.template = None;
        self.confirm = None;
        self.preview = data;
    }
}
impl State {
    pub(crate) fn open_bot_template(&mut self, bytes: Vec<u8>) {
        if self.busy || self.queue_busy {
            return;
        }
        if bytes.is_empty() || bytes.len() > 100 * 1024 * 1024 {
            self.notice = "Invalid template archive".into();
            return;
        }
        self.open_marketplace_page(Page::Import);
        self.productivity.template = Some(bytes.into());
    }
    pub(super) fn import_status(&mut self) {
        self.import_request("", None)
    }
    fn import_request(&mut self, op: &'static str, body: Option<Value>) {
        let data = &self.productivity.preview;
        let target = data["target"].clone();
        let Ok(key) = id(&data["id"]) else { return };
        let key = key.to_owned();
        if self.busy || self.queue_busy {
            return;
        }
        // Any failure after dispatch requires a status read before retry.
        self.productivity.form.kind = "check-import";
        self.productivity.confirm = None;
        let team = self.team.clone();
        self.run(move |api, _| {
            let path = import_path(&team, &target, &format!("{key}{op}"))?;
            let response = match op {
                "/apply" => api.change(Method::POST, &path, body)?,
                "/stage" => {
                    api.change(Method::DELETE, &path, None)?;
                    return Ok(Box::new(|s| s.productivity_page(Page::Import)));
                }
                _ => api.get(&path)?,
            };
            ensure!(
                response["id"] == key && response["target"] == target,
                "Unexpected import response"
            );
            let applied = items(&response["items"])
                .iter()
                .any(|v| v["state"] == "applied");
            let rows = if applied {
                match api.chats(&team) {
                    Err(e) if crate::client::session_expired(&e) => return Err(e),
                    rows => rows.ok(),
                }
            } else {
                None
            };
            Ok(Box::new(move |s| {
                s.productivity.set_import(response);
                if let Some(rows) = rows {
                    s.rows = rows
                } else if applied {
                    s.notice = tr("Imported. Refresh to reload conversations.").into();
                }
            }))
        })
    }
}

fn selection(d: &Value) -> Value {
    let keys = |group: &str, key: &str| {
        d["selection"][key].as_array().cloned().unwrap_or_else(|| {
            items(&d["manifest"][group])
                .iter()
                .map(|v| v["key"].clone())
                .collect()
        })
    };
    json!({"botKeys":keys("bots","botKeys"),"chatKeys":keys("chats","chatKeys")})
}
pub(super) fn render(s: &State, p: &Palette) -> El {
    let a = &s.productivity;
    let template = a.template.is_some()
        || a.preview["manifest"]["source"]["application"] == "ngertiin-template";
    let mut view = pane().child(heading(
        p,
        if template {
            tr("Install Bot template")
        } else {
            tr("Import from Grok Bot")
        },
    ));
    if a.form.kind == "check-import" {
        if s.busy {
            return view.child(note(p, tr("Checking import…")));
        }
        return view
            .child(note(
                p,
                tr("Refresh the import status before trying again."),
            ))
            .child(
                actions()
                    .child(p.button("Refresh import status", State::import_status))
                    .child(p.button("Choose another archive", |s| {
                        s.productivity_page(Page::Import)
                    })),
            );
    }
    if a.preview.is_null() {
        view=view.child(note(p,tr("Choose a destination. The workspace server checks the ZIP archive before you confirm.")));
        let mut available = 0;
        for r in items(&a.data["runtimes"]).iter().filter(|r| eligible(r)) {
            available += 1;
            let key = txt(&r["id"]).to_owned();
            let name = format!("{} · {}", txt(&r["label"]), txt(&r["provider"]));
            view = view.child(
                actions().child(option(p, &name, a.form.choice == key, move |s| {
                    s.productivity.form.choice = key.clone()
                })),
            );
        }
        if available == 0 {
            return view.child(note(
                p,
                tr("No available runtime. Connect a computer and sign in first."),
            ));
        }
        return view.child(
            actions().child(
                p.primary(
                    if template {
                        "Preview template"
                    } else {
                        "Choose ZIP"
                    },
                    !s.busy
                        && items(&a.data["runtimes"])
                            .iter()
                            .any(|r| eligible(r) && r["id"] == a.form.choice),
                    choose,
                ),
            ),
        );
    }
    let d = &a.preview;
    let mut schedules = false;
    let mut selected = a.chosen.clone();
    let locked = d["selection"].is_object() || d["running"] == true;
    let mut pending = false;
    let mut missing_members = false;
    let runtime = items(&a.data["runtimes"])
        .iter()
        .find(|v| v["id"] == d["target"]["runtimeId"]);
    view = view
        .child(heading(
            p,
            if locked {
                tr("Import results")
            } else {
                tr("Review before importing")
            },
        ))
        .child(note(
            p,
            &format!(
                "{} · {}",
                runtime.map(|r| txt(&r["label"])).unwrap_or(""),
                txt(&d["target"]["agentRuntime"])
            ),
        ));
    if template {
        view = view.child(note(p, tr("Template schedules are always created paused.")));
        for requirement in items(&d["manifest"]["requirements"]) {
            view = view.child(note(
                p,
                &format!(
                    "{} · {}",
                    txt(&requirement["provider"]),
                    txt(&requirement["reason"])
                ),
            ));
        }
    }
    for (group, keys) in [("bots", "botKeys"), ("chats", "chatKeys")] {
        for v in items(&d["manifest"][group]) {
            let key = v["key"].clone();
            let checked = items(&selected[keys]).contains(&key);
            if locked && !checked {
                continue;
            }
            let mut item = card(p).child(heading(p, txt(&v["name"])));
            if group == "chats"
                && checked
                && !items(&v["members"])
                    .iter()
                    .any(|key| items(&selected["botKeys"]).contains(key))
            {
                missing_members = true;
                item = item.child(note(p, tr("Select at least one member of this chat.")));
            }
            if !locked {
                item = item.child(actions().child(option(
                    p,
                    if checked {
                        tr("Selected")
                    } else {
                        tr("Select")
                    },
                    checked,
                    move |s| {
                        let a = &mut s.productivity;
                        let Some(list) = a.chosen[keys].as_array_mut() else {
                            return;
                        };
                        if checked {
                            list.retain(|v| v != &key)
                        } else {
                            list.push(key.clone())
                        }
                        a.form.flag = false;
                        a.confirm = None;
                    },
                )));
            }
            item = item.child(note(
                p,
                &format!(
                    "{} memories · {} files · {} skills · {} manual tasks",
                    items(&v["memories"]).len(),
                    items(&v["files"]).len(),
                    items(&v["skills"]).len(),
                    items(&v["manualTasks"]).len()
                ),
            ));
            for schedule in items(&v["schedules"]) {
                if !template && checked && schedule["requestedEnabled"] == true {
                    schedules = true
                }
                item = item.child(note(
                    p,
                    &format!(
                        "{} · {} · {} · {}",
                        txt(&schedule["name"]),
                        schedule["schedule"]["expression"]
                            .as_str()
                            .map(str::to_owned)
                            .unwrap_or_else(|| format!("{} s", schedule["schedule"]["seconds"])),
                        txt(&schedule["timeZone"]),
                        if !template && schedule["requestedEnabled"] == true {
                            tr("Requested active")
                        } else {
                            tr("Paused")
                        }
                    ),
                ));
            }
            let kind = if group == "bots" { "bot" } else { "chat" };
            if let Some(result) = items(&d["items"])
                .iter()
                .find(|i| i["kind"] == kind && i["key"] == v["key"])
            {
                pending |= checked && result["state"] != "applied";
                item = item.child(note(p, txt(&result["state"])));
                if let Some(message) = result["error"].as_str() {
                    item = item.child(note(p, message))
                }

                for warning in items(&result["warnings"]) {
                    item = item.child(note(p, txt(warning)))
                }
            }
            view = view.child(item);
        }
    }
    if d["running"] == true {
        return view.child(p.button("Refresh import status", State::import_status));
    }
    let requested = d["selection"]["enableSchedules"].as_bool();
    if schedules && pending && requested != Some(false) {
        view = view.child(
            actions()
                .child(option(p, tr("Keep schedules paused"), !a.form.flag, |s| {
                    s.productivity.form.flag = false;
                    s.productivity.confirm = None
                }))
                .child(option(
                    p,
                    tr("Enable requested schedules"),
                    a.form.flag,
                    |s| {
                        s.productivity.form.flag = true;
                        s.productivity.confirm = None
                    },
                )),
        );
    }
    let activate = schedules && a.form.flag && requested != Some(false);
    selected["enableSchedules"] = json!(activate);
    selected["scheduleActivationConfirmed"] = json!(activate);
    let mut buttons = actions().child(confirm(s, p, "discard".into(), "Discard archive", |s| {
        s.import_request("/stage", None)
    }));
    if pending && !missing_members && (requested != Some(true) || activate) {
        buttons = buttons.child(confirm(
            s,
            p,
            "apply".into(),
            "Import selection",
            move |s| s.import_request("/apply", Some(selected.clone())),
        ));
    }
    view.child(buttons)
}

#[test]
fn import_selection_is_bound_to_batch_and_never_activates_by_default() {
    let mut a = Productivity::default();
    let mut data = json!({"id":"batch","manifest":{"bots":[{"key":"bot-a"},{"key":"bot-b"}],"chats":[{"key":"chat-a"}]}});
    a.set_import(data.clone());
    assert_eq!(
        a.chosen,
        json!({"botKeys":["bot-a","bot-b"],"chatKeys":["chat-a"]})
    );
    a.chosen["botKeys"] = json!(["bot-b"]);
    a.form.flag = true;
    a.set_import(data.clone());
    assert_eq!(a.chosen["botKeys"], json!(["bot-b"]));
    assert!(!a.form.flag);
    data["selection"] = json!({"botKeys":["bot-a"],"chatKeys":[],"enableSchedules":true});
    a.set_import(data);
    assert_eq!(a.chosen, json!({"botKeys":["bot-a"],"chatKeys":[]}));
    assert!(!a.form.flag);
    let mut runtime = json!({"id":"r","status":"active","provider":"opencode"});
    assert!(eligible(&runtime));
    runtime["apiKeyOf"] = json!({"connectionId":"other"});
    assert!(!eligible(&runtime));
}
