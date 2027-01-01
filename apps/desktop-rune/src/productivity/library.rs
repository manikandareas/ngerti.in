use super::*;
use crate::client::productivity::{Knowledge, skill_key};

impl State {
    fn knowledge_request(&mut self, request: Knowledge) {
        if self.busy || self.queue_busy || self.productivity.page != Page::Knowledge {
            return;
        }
        let team = self.team.clone();
        let search = matches!(request, Knowledge::Search(_));
        self.productivity.preview = Value::Null;
        self.run(move |api, _| {
            let mut value = api.knowledge(&team, request)?;
            Ok(Box::new(move |s| {
                if s.team != team || s.productivity.page != Page::Knowledge {
                    return;
                }
                if !search {
                    s.productivity.edit(Form::default());
                }
                value["team"] = json!(team);
                s.productivity.preview = value;
            }))
        })
    }
    fn work_preview(&mut self, path: String, body: Value) {
        self.productivity.preview = Value::Null;
        self.run(move |api, _| {
            let data = api.post(&path, body)?;
            Ok(Box::new(move |s| s.productivity.preview = data))
        })
    }
}
pub(super) fn knowledge(s: &State, p: &Palette) -> El {
    let a = &s.productivity;
    let f = &a.form;
    let team = s
        .teams
        .iter()
        .find(|team| team["id"] == s.team)
        .and_then(|t| t["name"].as_str())
        .unwrap_or(tr("Team"));
    let stale = matches!(f.kind, "issue" | "contribute") && f.original["team"] != s.team;
    let mut view = pane()
        .key(format!(
            "knowledge-{}",
            if stale { "inactive" } else { f.kind }
        ))
        .child(heading(p, team))
        .child(
            actions()
                .child(p.button("Instructions", State::open_instructions))
                .child(p.button("Memories", State::open_memories)),
        );
    if stale {
        return view
            .child(note(p, tr("This form belongs to a different team.")))
            .child(cancel(p));
    }
    if f.kind == "issue" {
        let mut categories = actions();
        for (kind, name) in [
            ("outdated", "Outdated"),
            ("incorrect", "Incorrect"),
            ("missing", "Missing"),
        ] {
            categories = categories.child(option(p, tr(name), f.choice == kind, move |s| {
                s.productivity.form.choice = kind.into()
            }));
        }
        return view.child(
            card(p)
                .child(heading(p, tr("Report a knowledge issue")))
                .child(note(p, txt(&f.original["title"])))
                .child(categories)
                .child(field(s, p, 0, "Describe the issue", true))
                .child(actions().child(cancel(p)).child(p.primary(
                    "Submit",
                    !s.busy && !f.value(0).is_empty() && f.original["team"] == s.team,
                    |s| {
                        let f = &s.productivity.form;
                        if f.original["team"] == s.team {
                            s.knowledge_request(Knowledge::Report {
                                chunk: txt(&f.original["chunk_id"]).to_owned(),
                                category: f.choice.clone(),
                                detail: f.value(0).to_owned(),
                            })
                        }
                    },
                ))),
        );
    }
    if f.kind == "contribute" {
        return view.child(
            card(p)
                .child(field(s, p, 0, "Title", false))
                .child(field(s, p, 1, "Content", true))
                .child(field(s, p, 2, "Tags (comma-separated)", false))
                .child(note(
                    p,
                    tr("OpenAI receives the title and content to create embeddings. Your contribution is shared with this team."),
                ))
                .child(actions().child(cancel(p)).child(p.primary(
                    "Submit",
                    !s.busy
                        && !f.value(0).is_empty()
                        && !f.value(1).is_empty()
                        && f.original["team"] == s.team,
                    |s| {
                        let f = &s.productivity.form;
                        if f.original["team"] == s.team {
                            let tags = f
                                .value(2)
                                .split(',')
                                .map(str::trim)
                                .filter(|v| !v.is_empty())
                                .map(str::to_owned)
                                .collect();
                            s.knowledge_request(Knowledge::Contribute {
                                title: f.value(0).to_owned(),
                                content: f.value(1).to_owned(),
                                tags,
                            })
                        }
                    },
                ))),
        );
    }
    view = view
        .child(field(s, p, 0, "Search knowledge", false))
        .child(note(
            p,
            tr("Your search query is sent to OpenAI to create an embedding."),
        ))
        .child(
            actions()
                .child(p.primary("Search", !s.busy && !f.value(0).is_empty(), |s| {
                    s.knowledge_request(Knowledge::Search(s.productivity.form.value(0).to_owned()))
                }))
                .child(p.button("Contribute knowledge", |s| {
                    if !s.busy {
                        s.productivity.edit(Form {
                            kind: "contribute",
                            original: json!({"team":s.team}),
                            ..Default::default()
                        })
                    }
                })),
        );
    let data = &a.preview;
    if data["team"] != s.team {
        return view;
    }
    if f.value(0).is_empty() {
        match txt(&data["submitted"]) {
            "issue" => return view.child(note(p, tr("Issue reported"))),
            "contribution" => return view.child(note(p, tr("Knowledge submitted"))),
            _ => (),
        }
    }
    if data["query"] != f.value(0) {
        return view;
    }
    let rows = items(&data["results"]);
    if rows.is_empty() {
        return view.child(note(p, tr("No results")));
    }
    for (index, r) in rows.iter().enumerate() {
        let body = txt(&r["content"]);
        let tags = items(&r["tags"])
            .iter()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join(" · ");
        let mut entry = card(p)
            .key(format!("knowledge-result-{index}"))
            .child(heading(p, txt(&r["title"])));
        if !tags.is_empty() {
            entry = entry.child(note(p, &tags));
        }
        let mut snippet: String = body.chars().take(680).collect();
        let expanded = a.form.choice == txt(&r["chunk_id"]);
        if snippet.len() < body.len() {
            let chunk = txt(&r["chunk_id"]).to_owned();
            snippet.push('…');
            entry = entry
                .child(note(p, if expanded { body } else { &snippet }))
                .child(
                    actions().child(
                        p.button(if expanded { "Show less" } else { "Show more" }, move |s| {
                            if !s.busy {
                                s.productivity.form.choice = if expanded {
                                    String::new()
                                } else {
                                    chunk.clone()
                                };
                            }
                        })
                        .key(format!("expand-knowledge-{index}")),
                    ),
                );
        } else {
            entry = entry.child(note(p, body));
        }
        let original = json!({"team":s.team,"chunk_id":r["chunk_id"],"title":r["title"]});
        entry = entry.child(
            actions().child(
                p.button("Report issue", move |s| {
                    if !s.busy && original["team"] == s.team {
                        s.productivity.edit(Form {
                            kind: "issue",
                            choice: "incorrect".into(),
                            original: original.clone(),
                            ..Default::default()
                        })
                    }
                })
                .key(format!("report-knowledge-{index}")),
            ),
        );
        view = view.child(entry);
    }
    view
}
fn named(team: &str, personal: bool, endpoint: &str, name: &str) -> String {
    let mut url = reqwest::Url::parse("https://workspace.invalid").unwrap();
    url.query_pairs_mut().append_pair("name", name);
    format!(
        "{}&{}",
        skill_path(team, personal, endpoint),
        url.query().unwrap()
    )
}
pub(super) fn skills(s: &State, p: &Palette, personal: bool) -> El {
    let a = &s.productivity;
    let f = &a.form;
    let role = team_role(s);
    let can_share = matches!(role, "ADMINISTRATOR" | "EDITOR");
    let can_add = personal || can_share;
    let mut tabs = actions()
        .child(option(p, tr("Personal"), personal, |s| {
            s.productivity_page(Page::Skills(true))
        }))
        .child(option(p, tr("Team"), !personal, |s| {
            s.productivity_page(Page::Skills(false))
        }));
    if can_add {
        tabs = tabs.child(begin(p, "New skill", "new-skill")).child(begin(
            p,
            "Import from GitHub",
            "github",
        ));
    }
    let mut view = pane().child(tabs).child(note(
        p,
        tr("Ngertiin manages these packages. The runtime manages its own inherited skills."),
    ));
    if can_add && f.kind == "new-skill" {
        let valid =
            skill_key(f.value(0)).is_ok() && !f.value(1).is_empty() && !f.value(2).is_empty();
        return view.child(
            card(p)
                .child(field(s, p, 0, "Skill name", false))
                .child(field(s, p, 1, "Description", false))
                .child(field(s, p, 2, "Instructions", true))
                .child(actions().child(cancel(p)).child(p.primary(
                    "Create skill",
                    !s.busy && valid,
                    move |s| {
                        let f = &s.productivity.form;
                        let name = f.value(0).to_owned();
                        let document = format!(
                            "---\nname: {}\ndescription: {}\n---\n\n{}\n",
                            json!(name),
                            json!(f.value(1)),
                            f.value(2)
                        );
                        let team = s.team.clone();
                        s.run(move |api, _| {
                            api.create_skill(&team, personal, &name, document)?;
                            Ok(Box::new(move |s| {
                                s.productivity_page(Page::Skills(personal))
                            }))
                        });
                    },
                ))),
        );
    }
    if f.kind == "inspect-skill" {
        let mut detail = card(p)
            .child(heading(p, &f.choice))
            .child(note(p, txt(&a.preview["text"])));
        let history = items(&a.preview["history"]);
        if !history.is_empty() {
            detail = detail.child(heading(p, tr("History")));
            for event in history.iter().take(20) {
                let summary = format!(
                    "{} · {} · {}",
                    txt(&event["createdAt"]),
                    txt(&event["action"]).replace('_', " "),
                    txt(&event["status"])
                );
                detail = detail.child(note(p, &summary));
            }
        }
        return view
            .child(detail.child(p.button("Back", |s| s.productivity.edit(Form::default()))));
    }
    if can_add && f.kind == "github" {
        view = view
            .child(field(s, p, 0, "GitHub repository or folder URL", false))
            .child(actions().child(cancel(p)).child(p.primary(
                "Preview",
                !s.busy && !f.value(0).is_empty(),
                move |s| {
                    let source = s.productivity.form.value(0).to_owned();
                    s.productivity.form.choice = source.clone();
                    s.work_preview(
                        skill_path(&s.team, personal, "github/preview"),
                        json!({"source":source}),
                    )
                },
            )));
        if !a.preview.is_null() && f.choice == f.value(0) {
            view = view.child(note(
                p,
                &format!(
                    "{} · {}",
                    txt(&a.preview["repo"]),
                    txt(&a.preview["commitSha"])
                ),
            ));
            for v in items(&a.preview["skills"]) {
                let mut entry = card(p)
                    .child(heading(p, txt(&v["name"])))
                    .child(note(p, txt(&v["description"])));
                if v["problem"].is_null() {
                    let body = json!({"source":f.choice,"commitSha":a.preview["commitSha"],"names":[v["name"]]});
                    entry = entry.child(actions().child(p.button("Install", move |s| {
                        s.work_change(
                            Method::POST,
                            skill_path(&s.team, personal, "github/install"),
                            Some(body.clone()),
                            Page::Skills(personal),
                        )
                    })));
                } else {
                    entry = entry.child(note(p, txt(&v["problem"]["message"])))
                }
                view = view.child(entry)
            }
        }
        return view;
    }
    view = view.child(search(s, p));
    let mut count = 0;
    for v in items(&a.data["skills"]) {
        let name = txt(&v["name"]);
        if name.is_empty() || !a.matches(&[name, txt(&v["description"])]) {
            continue;
        }
        count += 1;
        if count > a.limit() {
            continue;
        }
        let mut entry = card(p)
            .child(heading(p, v["displayName"].as_str().unwrap_or(name)))
            .child(note(p, txt(&v["description"])));
        let mut options = actions();
        if v["hasSkillMd"] == true
            && let Ok(key) = skill_key(name)
        {
            let name = name.to_owned();
            let path = format!("{}&key={key}", skill_path(&s.team, personal, "object"));
            let history = named(&s.team, personal, "history", &name);
            options = options.child(p.button("Read skill", move |s| {
                let history = history.clone();
                let name = name.clone();
                let path = path.clone();
                let key = key.clone();
                s.run(move |api, _| {
                    let mut doc = api.get(&path)?;
                    ensure!(
                        doc["key"] == key && doc["text"].is_string(),
                        "This skill cannot be displayed as text"
                    );
                    let mut metadata = api.get(&history)?;
                    ensure!(metadata["name"] == name, "Unexpected skill history");
                    let preview =
                        json!({"text":doc["text"].take(),"history":metadata["events"].take()});
                    Ok(Box::new(move |s| {
                        s.productivity.edit(Form {
                            kind: "inspect-skill",
                            choice: name,
                            ..Default::default()
                        });
                        s.productivity.preview = preview;
                    }))
                });
            }));
        }
        if personal || role == "ADMINISTRATOR" {
            let path = named(&s.team, personal, "skill", name);
            options = options.child(confirm(
                s,
                p,
                format!("delete-{name}"),
                "Delete skill",
                move |s| s.work_change(Method::DELETE, path.clone(), None, Page::Skills(personal)),
            ));
        }
        if personal && can_share {
            let path = named(&s.team, false, "promote", name);
            options = options.child(confirm(
                s,
                p,
                format!("promote-{name}"),
                "Move to team",
                move |s| s.work_change(Method::POST, path.clone(), None, Page::Skills(false)),
            ));
        }
        entry = entry.child(options);
        view = view.child(entry);
    }
    if count == 0 {
        view = view.child(note(p, tr("No matching skills")))
    }
    a.more(p, view, count)
}
