use super::*;

fn scopes(s: &State, p: &Palette) -> El {
    let mut line = row().w_full().flex_wrap().gap(6.);
    for (workspace, name) in [(false, "Personal"), (true, "Workspace")] {
        line = line.child(tab(
            p,
            name,
            s.account.sections.query.workspace == workspace,
            move |s| {
                let area = &mut s.account.sections;
                area.query.workspace = workspace;
                area.query.removed = false;
                area.filter = TextEdit::default();
                s.load_section(false);
            },
        ));
    }
    line
}

fn valid_instruction(a: &Sections) -> bool {
    let rules = &a.data["limits"];
    let limit = |key: &str| rules[key].as_u64().unwrap_or_default() as usize;
    let title = a.edit.title.text.trim().encode_utf16().count();
    let content = a.edit.content.text.trim().encode_utf16().count();
    let Some(target) = a.edit.target.as_deref() else {
        return false;
    };
    let records = list(&a.data, a.query.scope());
    let others: usize = records
        .iter()
        .filter(|v| v["id"] != target)
        .map(|v| string(&v["content"]).encode_utf16().count())
        .sum();
    (!a.query.workspace || a.data["canManageTeam"] == true)
        && (1..=limit("titleChars")).contains(&title)
        && (1..=limit("contentChars")).contains(&content)
        && content + others <= limit("totalContentCharsPerScope")
        && if target.is_empty() {
            records.len() < limit("snippetsPerScope")
        } else {
            records.iter().any(|v| v["id"] == target)
        }
}

fn save(s: &mut State) {
    let a = &s.account.sections;
    if !valid_instruction(a) {
        return;
    }
    let mut body = json!({"title":a.edit.title.text.trim(),"content":a.edit.content.text.trim()});
    let path = format!("/teams/{}/instructions", s.team);
    match a.edit.target.as_deref() {
        Some("") => {
            body["scope"] = json!(a.query.scope());
            s.update_settings(Method::POST, path, Some(body));
        }
        Some(key) => s.update_settings(Method::PATCH, format!("{path}/{key}"), Some(body)),
        None => (),
    }
}

pub(super) fn instructions(s: &State, p: &Palette) -> El {
    let a = &s.account.sections;
    let records = list(&a.data, a.query.scope());
    let editable = !a.query.workspace || a.data["canManageTeam"] == true;
    let mut pane = panel().child(scopes(s, p));
    if a.edit.target.is_some() && editable {
        let len = a.edit.content.text.encode_utf16().count();
        let max = a.data["limits"]["contentChars"]
            .as_u64()
            .unwrap_or_default();
        return pane
            .child(field(p, &a.edit.title, "instruction-title", "Title", |s| {
                &mut s.account.sections.edit.title
            }))
            .child(
                p.field(
                    text_input(&a.edit.content, design::font(14., 400.))
                        .key("instruction-content")
                        .label(tr("Instructions"))
                        .placeholder(tr("Instructions"), p.muted)
                        .color(p.ink)
                        .fill(p.raised)
                        .w_full()
                        .h(164.)
                        .padding(12.)
                        .wrap()
                        .on_edit_opt(|s: &mut State| {
                            (!s.busy).then_some(&mut s.account.sections.edit.content)
                        }),
                    len as u64 > max,
                ),
            )
            .child(label(&format!("{len} / {max}"), 12., 400., p.muted))
            .child(
                row()
                    .flex_wrap()
                    .gap(8.)
                    .child(p.button("Cancel", |s| s.account.sections.edit = Editor::default()))
                    .child(p.primary("Save changes", !s.busy && valid_instruction(a), save)),
            );
    }
    pane = pane.child(hint(
        p,
        if a.query.workspace {
            "Shared with everyone in this workspace. Injected first."
        } else {
            "Only apply to your own Bots and tasks. Injected after team instructions."
        },
    ));
    if editable {
        let limit = a.data["limits"]["snippetsPerScope"]
            .as_u64()
            .unwrap_or_default();
        pane = pane.child(
            p.primary(
                "Add instruction",
                !s.busy && (records.len() as u64) < limit,
                |s| {
                    s.account.sections.edit = Editor {
                        target: Some(String::new()),
                        ..Default::default()
                    };
                    s.focus_account_field("instruction-title");
                },
            )
            .key("add-instruction"),
        );
    } else {
        pane = pane.child(hint(p, "Only administrators and editors can change them."));
    }
    if records.is_empty() {
        pane = pane.child(hint(
            p,
            if a.query.workspace {
                "No team instructions yet."
            } else {
                "No personal instructions yet."
            },
        ));
    }
    for record in records {
        let key = string(&record["id"]).to_owned();
        let path = format!("/teams/{}/instructions/{key}", s.team);
        let title = string(&record["title"]);
        let enabled = record["enabled"] == true;
        let mut card = panel()
            .padding(14.)
            .radius(12.)
            .border(1., p.line)
            .child(item(
                title,
                tr(if enabled { "Enabled" } else { "Disabled" }),
                p,
            ))
            .child(
                label(string(&record["content"]), 14., 400., p.secondary)
                    .wrap()
                    .selectable(true),
            );
        if editable {
            let toggle = path.clone();
            let record = record.clone();
            card = card.child(
                row()
                    .w_full()
                    .flex_wrap()
                    .gap(6.)
                    .child(p.button("Edit", move |s| {
                        s.account.sections.edit = Editor {
                            target: Some(key.clone()),
                            title: TextEdit::new(string(&record["title"])),
                            content: TextEdit::new(string(&record["content"])),
                            ..Default::default()
                        };
                        s.focus_account_field("instruction-title");
                    }))
                    .child(
                        p.button(if enabled { "Disable" } else { "Enable" }, move |s| {
                            s.update_settings(
                                Method::PATCH,
                                toggle.clone(),
                                Some(json!({"enabled": !enabled})),
                            )
                        }),
                    )
                    .child(confirm(
                        p,
                        "Delete",
                        tr("Delete “{title}”? New tasks will stop receiving it.")
                            .replace("{title}", title),
                        Method::DELETE,
                        path,
                        None,
                    )),
            );
        }
        pane = pane.child(card);
    }
    pane
}

fn can_change_memory(s: &State, team: &Value, memory: &Value) -> bool {
    let query = s.account.sections.query;
    !query.workspace
        || team["role"] == "ADMINISTRATOR"
        || if query.removed {
            memory["disabledBy"] == s.user
        } else {
            team["role"] == "EDITOR"
        }
}

pub(super) fn memories(s: &State, p: &Palette, team: &Value) -> El {
    let a = &s.account.sections;
    let removed = a.query.removed;
    let mut pane = panel().child(scopes(s, p));
    if a.data["enabled"] == false {
        return pane.child(hint(
            p,
            "Memory is off. Your Bots can still work without saved memories.",
        ));
    }
    let mut tabs = row().w_full().flex_wrap().gap(6.);
    for (state, title) in [(false, "Active"), (true, "Removed")] {
        tabs = tabs.child(tab(p, title, removed == state, move |s| {
            s.account.sections.query.removed = state;
            s.load_section(false);
        }));
    }
    pane = pane.child(tabs).child(filter(s, p, "Search memories"));
    let mut count = 0;
    for m in list(&a.data, "memories") {
        let name = m["title"]
            .as_str()
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| string(&m["type"]));
        let tags = list(m, "categories")
            .iter()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join(" · ");
        if !a.matches(&[name, string(&m["text"]), &tags]) {
            continue;
        }
        count += 1;
        let key = string(&m["id"]).to_owned();
        let url = |suffix: &str| {
            format!(
                "/agent/memories/{key}{suffix}?teamId={}&scope={}",
                s.team,
                a.query.scope()
            )
        };
        let path = url("");
        let detail = a.detail.as_ref().filter(|d| d["id"] == key);
        let mut card = panel()
            .padding(14.)
            .radius(12.)
            .border(1., p.line)
            .child(item(name, &tags, p))
            .child(
                label(string(&detail.unwrap_or(m)["text"]), 14., 400., p.ink)
                    .wrap()
                    .selectable(true),
            );
        if let Some(reason) = m["disabledReason"].as_str() {
            card = card.child(label(reason, 13., 400., p.muted).wrap());
        }
        let read_path = path.clone();
        let mut controls = row().w_full().flex_wrap().gap(6.).child(p.button(
            if detail.is_none() { "Details" } else { "Close" },
            move |s| {
                if s.account
                    .sections
                    .detail
                    .as_ref()
                    .is_some_and(|d| d["id"] == key)
                {
                    s.account.sections.detail = None;
                    return;
                }
                let path = read_path.clone();
                let expected = key.clone();
                s.run(move |api, _| {
                    let detail = api.get(&path)?;
                    ensure!(detail["id"] == expected, "Unexpected memory");
                    Ok(Box::new(move |s| s.account.sections.detail = Some(detail)))
                });
            },
        ));
        if can_change_memory(s, team, m) {
            controls = controls.child(if removed {
                let restore = format!(
                    "/agent/memories/{}/restore?teamId={}&scope={}",
                    string(&m["id"]),
                    s.team,
                    a.query.scope()
                );
                p.button("Restore memory", move |s| {
                    s.update_settings(Method::POST, restore.clone(), None)
                })
            } else {
                confirm(
                    p,
                    "Remove",
                    format!("{} · {name}", tr("Remove memory")),
                    Method::DELETE,
                    path,
                    None,
                )
            });
        }
        if let Some(detail) = detail {
            let date = string(&detail["updatedAt"]).get(..10).unwrap_or_default();
            card = card.child(item(tr("Last updated"), date, p));
        }
        pane = pane.child(card.child(controls));
    }
    if count == 0 {
        pane = pane.child(hint(
            p,
            if a.filter.text.is_empty() {
                "No memories yet"
            } else {
                "No matches"
            },
        ));
    }
    pane
}

fn agent_of(row: &Value) -> Option<&str> {
    let faces = list(row, "faces");
    if row["group"] == true || faces.len() != 1 || faces[0]["agent"] != true {
        return None;
    }
    faces[0]["id"].as_str()
}

fn archived_pair(rows: &[Value], row: &Value) -> Vec<String> {
    let sid = string(&row["sessionId"]);
    rows.iter()
        .filter_map(|c| {
            let other = string(&c["sessionId"]);
            (other == sid || agent_of(c) == Some(sid) || agent_of(row) == Some(other))
                .then(|| other.to_owned())
        })
        .collect()
}

fn unarchive(s: &mut State, keys: Vec<String>) {
    let team = s.team.clone();
    s.run(move |api, _| {
        for key in keys {
            let path = format!("/agent/conversations/{key}/archive?teamId={team}");
            if let Err(e) = api.change(Method::PATCH, &path, Some(json!({"archived":false}))) {
                if client::session_expired(&e) {
                    return Err(e);
                }
                return Ok(Box::new(move |s| {
                    s.load_section(false);
                    s.notice = e.to_string();
                }));
            }
        }
        let chats = api.chats(&team)?;
        Ok(Box::new(move |s| {
            s.rows = chats;
            s.load_section(false);
        }))
    });
}

pub(super) fn archived(s: &State, p: &Palette) -> El {
    let a = &s.account.sections;
    let rows = list(&a.data, "conversations");
    let mut pane = panel().child(filter(s, p, "Search archived Bots and tasks"));
    let mut count = 0;
    for chat in rows {
        let title = crate::view::title(chat);
        if !a.matches(&[title])
            || rows
                .iter()
                .any(|r| agent_of(r) == chat["sessionId"].as_str())
        {
            continue;
        }
        count += 1;
        let keys = archived_pair(rows, chat);
        let date = string(&chat["archivedAt"]).get(..10).unwrap_or_default();
        pane = pane.child(
            item(title, date, p).child(p.button("Unarchive", move |s| unarchive(s, keys.clone()))),
        );
    }
    if count == 0 {
        pane = pane.child(hint(
            p,
            if rows.is_empty() {
                "No archived Bots or tasks"
            } else {
                "No archived Bots or tasks match your search."
            },
        ));
    }
    pane
}

#[test]
fn instruction_limits_match_utf16_and_current_edit_scope() {
    let mut area = Sections {
        data: json!({"limits":{"titleChars":4,"contentChars":4,"snippetsPerScope":2,
            "totalContentCharsPerScope":5},"personal":[{"id":"one","content":"abc"}],"team":[]}),
        edit: Editor {
            target: Some(String::new()),
            title: TextEdit::new("Tips"),
            content: TextEdit::new("🙂🙂"),
            ..Default::default()
        },
        ..Default::default()
    };
    assert!(!valid_instruction(&area));
    area.edit.target = Some("one".into());
    assert!(valid_instruction(&area));
    area.edit.target = Some(String::new());
    area.query.workspace = true;
    assert!(!valid_instruction(&area));
    area.data["canManageTeam"] = json!(true);
    assert!(valid_instruction(&area));
}

#[test]
fn archive_restores_only_a_bot_and_its_associated_dm() {
    let rows = [
        json!({"sessionId":"bot"}),
        json!({"sessionId":"dm","faces":[{"id":"bot","agent":true}]}),
        json!({"sessionId":"group","group":true,"faces":[{"id":"bot","agent":true}]}),
        json!({"sessionId":"dm2","faces":[{"id":"human","agent":false}]}),
    ];
    assert_eq!(archived_pair(&rows, &rows[0]), ["bot", "dm"]);
    assert_eq!(archived_pair(&rows, &rows[1]), ["bot", "dm"]);
    assert_eq!(archived_pair(&rows, &rows[2]), ["group"]);
}
