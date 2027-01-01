use super::*;

fn writable(s: &State) -> bool {
    let b = &s.productivity.data["board"];
    if b["visibility"] == "private" {
        return b["owner_id"] == s.user;
    }
    matches!(team_role(s), "EDITOR" | "ADMINISTRATOR" | "MEMBER")
}
fn back(p: &Palette, page: Page, name: &str) -> El {
    p.button_raw(&format!("‹ {name}"), move |s| {
        s.productivity_page(page.clone())
    })
}

pub(super) fn boards(s: &State, p: &Palette) -> El {
    let a = &s.productivity;
    let f = &a.form;
    if f.kind == "board" {
        let private = f.flag || team_role(s) == "VIEWER";
        let mut modes = actions();
        if team_role(s) != "VIEWER" {
            modes = modes.child(option(p, tr("Team"), !private, |s| {
                s.productivity.form.flag = false
            }));
        }
        modes = modes.child(option(p, tr("Private"), private, |s| {
            s.productivity.form.flag = true
        }));
        let create=p.primary("Create board",!s.busy&&!f.value(0).is_empty(),move|s|{
            let f=&s.productivity.form;
            let body=json!({"name":f.value(0),"description":f.value(1),"visibility":if private{"private"}else{"team"}});
            s.work_change(Method::POST,format!("/agent/boards?teamId={}",s.team),Some(body),Page::Boards);
        });
        return card(p)
            .child(heading(p, tr("New board")))
            .child(field(s, p, 0, "Board name", false))
            .child(field(s, p, 1, "Description", true))
            .child(modes)
            .child(actions().child(cancel(p)).child(create));
    }
    let mut view = pane()
        .child(actions().child(begin(p, "New board", "board")))
        .child(search(s, p));
    let entries: Vec<_> = items(&a.data["boards"])
        .iter()
        .filter(|b| a.matches(&[txt(&b["name"]), txt(&b["description"])]))
        .collect();
    if entries.is_empty() {
        return view.child(note(p, tr("No boards found")));
    }
    for b in entries.iter().take(a.limit()) {
        let Ok(key) = id(&b["id"]) else { continue };
        let page = Page::Board(key.into());
        let name = txt(&b["name"]);
        let summary = format!(
            "{} · {}  {}",
            txt(&b["key_prefix"]),
            txt(&b["visibility"]),
            txt(&b["description"])
        );
        view = view.child(
            p.control(name)
                .w_full()
                .radius(12.)
                .fill(p.raised)
                .padding(12.)
                .child(
                    pane()
                        .child(heading(p, name))
                        .child(note(p, summary.trim())),
                )
                .on_press(move |s: &mut State| s.productivity_page(page.clone())),
        );
    }
    a.more(p, view, entries.len())
}

fn create(s: &mut State) {
    let a = &s.productivity;
    let Page::Board(b) = &a.page else { return };
    let f = &a.form;
    let (kind, body) = if f.kind == "column" {
        ("columns", json!({"name":f.value(0)}))
    } else {
        (
            "cards",
            json!({"title":f.value(0),"instruction":f.value(1),"column_id":f.choice,
            "assignee_agent_id":if f.value(2).is_empty(){Value::Null}else{json!(f.value(2))}}),
        )
    };
    s.work_change(
        Method::POST,
        format!("/agent/boards/{b}/{kind}?teamId={}", s.team),
        Some(body),
        a.page.clone(),
    );
}

pub(super) fn board(s: &State, p: &Palette, b: &str) -> El {
    let a = &s.productivity;
    let f = &a.form;
    let can_edit = writable(s);
    let mut buttons = actions().child(back(p, Page::Boards, tr("Boards")));
    if can_edit {
        buttons = buttons.child(begin(p, "New column", "column"));
        if a.data["board"]["is_default"] != true {
            let path = format!("/agent/boards/{b}?teamId={}", s.team);
            let body = json!({"archived":true,"expected_revision":a.data["board"]["revision"]});
            buttons = buttons.child(confirm(
                s,
                p,
                "archive-board".into(),
                "Archive board",
                move |s| {
                    s.work_change(
                        Method::PATCH,
                        path.clone(),
                        Some(body.clone()),
                        Page::Boards,
                    )
                },
            ));
        }
    }
    let mut view = pane()
        .child(buttons)
        .child(heading(p, txt(&a.data["board"]["name"])));
    if can_edit && matches!(f.kind, "column" | "ticket") {
        let mut form = card(p).child(field(
            s,
            p,
            0,
            if f.kind == "ticket" {
                "Ticket title"
            } else {
                "Column name"
            },
            false,
        ));
        if f.kind == "ticket" {
            let mut choose =
                actions().child(option(p, tr("Unassigned"), f.value(2).is_empty(), |s| {
                    s.productivity.form.fields[2] = TextEdit::default()
                }));
            for bot in items(&a.data["bots"]) {
                if let Ok(key) = id(&bot["id"]) {
                    let key = key.to_owned();
                    choose =
                        choose.child(option(p, txt(&bot["name"]), f.value(2) == key, move |s| {
                            s.productivity.form.fields[2] = TextEdit::new(&key)
                        }));
                }
            }
            form = form
                .child(field(s, p, 1, "Instructions", true))
                .child(note(p, tr("Assignee")))
                .child(choose);
            if items(&a.data["columns"])
                .iter()
                .any(|c| c["id"] == f.choice && c["auto_start"] == true)
            {
                form = form.child(note(
                    p,
                    tr("This column starts assigned tickets automatically."),
                ));
            }
        }
        return view.child(form.child(actions().child(cancel(p)).child(p.primary(
            "Create",
            !s.busy && !f.value(0).is_empty(),
            create,
        ))));
    }
    view = view.child(search(s, p));
    let mut displayed = 0;
    for column in items(&a.data["columns"]) {
        let Ok(key) = id(&column["id"]) else { continue };
        let column_id = key.to_owned();
        let cards = items(&a.data["cards"]).iter().filter(|c| {
            c["column_id"] == key
                && a.matches(&[txt(&c["key"]), txt(&c["title"]), txt(&c["assignee_name"])])
        });
        let mut header = actions().child(heading(p, txt(&column["name"])));
        if can_edit {
            header = header.child(p.button("New ticket", move |s| {
                if !s.busy {
                    s.productivity.edit(Form {
                        choice: column_id.clone(),
                        ..Form::start("ticket", &[])
                    })
                }
            }));
        }
        let mut group = pane().child(header);
        for ticket in cards {
            displayed += 1;
            if displayed > a.limit() {
                continue;
            }
            let Ok(key) = id(&ticket["id"]) else { continue };
            let dest = Page::Ticket(b.into(), key.into());
            let name = format!("{}  {}", txt(&ticket["key"]), txt(&ticket["title"]));
            let detail = [
                txt(&ticket["assignee_name"]),
                txt(&ticket["priority"]),
                txt(&ticket["run_status"]),
            ]
            .into_iter()
            .filter(|v| !v.is_empty() && *v != "none")
            .collect::<Vec<_>>()
            .join(" · ");
            let mut content = pane().child(label(&name, 14., 500., p.ink).wrap());
            if !detail.is_empty() {
                content = content.child(note(p, &detail))
            }
            group = group.child(
                p.control(&name)
                    .w_full()
                    .radius(10.)
                    .padding(10.)
                    .fill(p.raised)
                    .child(content)
                    .on_press(move |s: &mut State| s.productivity_page(dest.clone())),
            );
        }
        view = view.child(group)
    }
    a.more(p, view, displayed)
}

fn command(s: &mut State, op: &str, mut body: Value) {
    let a = &s.productivity;
    let Page::Ticket(b, c) = &a.page else { return };
    if op != "/comments" {
        body["expected_revision"] = if !a.form.original.is_null() && matches!(op, "" | "/resume") {
            a.form.original["revision"].clone()
        } else {
            a.data["card"]["revision"].clone()
        };
    }
    let path = format!("/agent/boards/{b}/cards/{c}{op}?teamId={}", s.team);
    let method = if op.is_empty() {
        Method::PATCH
    } else {
        Method::POST
    };
    s.work_change(method, path, Some(body), a.page.clone())
}

pub(super) fn ticket(s: &State, p: &Palette, b: &str, c: &str) -> El {
    let a = &s.productivity;
    let d = &a.data;
    let t = &d["card"];
    let mut view = pane()
        .child(actions().child(back(p, Page::Board(b.into()), txt(&d["board"]["name"]))))
        .child(heading(
            p,
            &format!("{}  {}", txt(&t["key"]), txt(&t["title"])),
        ));
    for field in [
        &t["instruction"],
        &t["assignee_name"],
        &t["blocker"],
        &t["submission"]["summary"],
        &t["review_feedback"],
    ] {
        if !txt(field).is_empty() {
            view = view.child(note(p, txt(field)))
        }
    }
    let run = txt(&t["run_status"]);
    let can_edit = writable(s);
    let mut controls = actions();
    match run {
        "running" | "queued" | "waiting_deps" => {
            controls = controls.child(p.button("Request stop", |s| command(s, "/stop", json!({}))));
        }
        "blocked" => {
            controls = controls.child(p.button("Resume", |s| {
                let original = s.productivity.data["card"].clone();
                s.productivity.edit(Form {
                    kind: "resume",
                    original,
                    ..Default::default()
                });
            }))
        }
        "" if t["is_done"] != true && !t["assignee_agent_id"].is_null() => {
            controls = controls.child(p.button("Start", |s| command(s, "/start", json!({}))));
        }
        _ => (),
    }
    if !run.is_empty() {
        view = view.child(note(
            p,
            match run {
                "cancel_requested" => tr("Stop requested. Waiting for confirmation."),
                "unknown" => tr("Outcome unknown. Refresh to check before continuing."),
                _ => run,
            },
        ))
    }
    if can_edit {
        controls = controls.child(p.button("Edit", |s| {
            let t = &s.productivity.data["card"];
            let mut form = Form::start("edit-ticket", &[txt(&t["title"]), txt(&t["instruction"])]);
            form.original = t.clone();
            s.productivity.edit(form);
        }));
        view = view.child(controls);
    }
    let f = &a.form;
    if can_edit && matches!(f.kind, "edit-ticket" | "resume") {
        let edit = f.kind == "edit-ticket";
        let mut box_ = card(p);
        if edit {
            box_ = box_.child(field(s, p, 0, "Ticket title", false))
        }
        return view.child(
            box_.child(field(
                s,
                p,
                1,
                if edit {
                    "Instructions"
                } else {
                    "Additional information"
                },
                true,
            ))
            .child(actions().child(cancel(p)).child(p.primary(
                if edit { "Save changes" } else { "Resume" },
                !s.busy && (!edit || !f.value(0).is_empty()),
                move |s| {
                    let f = &s.productivity.form;
                    if edit {
                        command(s, "", json!({"title":f.value(0),"instruction":f.value(1)}))
                    } else {
                        command(s, "/resume", json!({"information":f.value(1)}))
                    }
                },
            ))),
        );
    }
    if can_edit {
        let mut moves = actions();
        for column in items(&d["columns"]) {
            let Ok(key) = id(&column["id"]) else { continue };
            let key = key.to_owned();
            let current = t["column_id"] == key;
            let name = format!(
                "{}{}",
                txt(&column["name"]),
                if column["auto_start"] == true {
                    " · auto-start"
                } else {
                    ""
                }
            );
            moves = moves.child(option(p, &name, current, move |s| {
                if !current {
                    command(s, "/move", json!({"column_id":key}))
                }
            }))
        }
        view = view.child(note(p, tr("Move to column"))).child(moves);
    }
    view = view.child(heading(p, tr("Comments")));
    for comment in items(&d["comments"]).iter().rev().take(a.limit()).rev() {
        view = view.child(
            card(p)
                .child(heading(p, txt(&comment["author_name"])))
                .child(note(p, txt(&comment["body"]))),
        )
    }
    view = a.more(p, view, items(&d["comments"]).len());
    let mut buttons = actions().child(p.primary(
        "Post comment",
        !s.busy && !f.value(3).is_empty(),
        |s| command(s, "/comments", json!({"body":s.productivity.form.value(3)})),
    ));
    if can_edit {
        buttons=buttons.child(confirm(s,p,format!("archive-{c}"),"Archive ticket",|s|{
            let Page::Ticket(b,c)=&s.productivity.page else{return};
            let path=format!("/agent/boards/{b}/cards/{c}?teamId={}",s.team);
            let body=json!({"archived":true,"expected_revision":s.productivity.data["card"]["revision"]});
            s.work_change(Method::PATCH,path,Some(body),Page::Board(b.clone()))
        }));
    }
    view.child(field(s, p, 3, "Add comment", true))
        .child(buttons)
}
