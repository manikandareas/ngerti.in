//! Read-only task tools use the same authenticated, bound checkout as the editor.
//! Project changes, terminal input and external actions still use their explicit controls.
use super::*;
use Command::*;

impl State {
    pub(super) fn show_tool(&mut self, command: Command) {
        self.code_workspace.panel = Panel::Tool(command);
        self.code_workspace.tool = Value::Null;
        self.project_job(move |api,t|{
            let chat=api.thread(&t.team,&t.sid)?;
            ensure!(t==Project::from_chat(&t.team,&chat)?,"Checkout changed. Reopen the task.");
            let sid=&t.sid;
            let team=&t.team;
            let data=match command {
                Usage => {
                    ensure!(chat["isOwner"]==true,"Only the task owner can inspect its usage and connection.");
                    t.post(&api,"status",t.binding.clone())?
                }
                Links=> t.get(&api,"links",&[])?,
                Pulls=> t.get(&api,"pulls",&[])?,
                Jobs =>api.get(&format!("/agent/triggers?teamId={team}&targetSessionId={sid}"))?,
                Attempts=>{
                    let project=id(&chat["workspace"]["projectId"])?;
                    api.get(&format!("/agent/projects/{project}/attempts?teamId={team}&sessionId={sid}"))?
                }
                Subagents | Chats => {
                    let rows=api.chats(team)?;
                    let visible=rows.iter().filter(|row|{
                        if row["sessionId"]==*sid || row["archivedAt"].is_string() {return false;}
                        if command==Chats {return row["workspace"]["projectId"].is_string();}
                        // Walk only visible parents. Stop on missing ancestors and cycles.
                        let mut current=*row;
                        let mut seen=std::collections::HashSet::new();
                        while let Some(parent)=current["projectFork"]["sourceSessionId"].as_str().or(current["parentSessionId"].as_str()) {
                            if parent==sid {return true;}
                            if !seen.insert(parent) {break;}
                            let Some(found)=rows.iter().find(|r|r["sessionId"]==parent) else {break};
                            current=found;
                        }
                        false
                    }).cloned().collect::<Vec<_>>();
                    Value::Array(visible)
                }
                _=>json!({"title":chat["title"],"state":chat["workspace"]["state"],"path":chat["workspace"]["path"],"runtime":chat["agentRuntime"],"count":chat["messageCount"]}),
            };
            Ok(Box::new(move |s|{
                if s.code_workspace.panel==Panel::Tool(command) && s.code_workspace.project.as_ref()==Some(&t){
                    s.code_workspace.tool=data;
                }
            }))
        });
    }
}

fn field_value(mut body: El, p: &Palette, name: &'static str, value: &Value) -> El {
    let text = match value {
        Value::String(s) if !s.trim().is_empty() => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => return body,
    };
    body = body.child(
        controls().child(label(tr(name), 12., 500., p.muted)).child(
            label(&text, 13., 400., p.ink)
                .wrap()
                .selectable(true)
                .min_w(0.),
        ),
    );
    body
}

pub(super) fn render(s: &State, p: &Palette, command: Command) -> El {
    let c = &s.code_workspace;
    let data = &c.tool;
    let mut body = scroll().child(
        controls()
            .child(label(command.name(), 16., 600., p.ink))
            .child(spacer())
            .child(
                p.button("Refresh", move |s| s.show_tool(command))
                    .disabled(s.busy),
            ),
    );
    if data.is_null() {
        return body.child(
            label(
                tr(if s.busy {
                    "Loading…"
                } else {
                    "Could not open this tool. Check your access and refresh."
                }),
                13.,
                400.,
                p.muted,
            )
            .wrap(),
        );
    }
    let empty = |name| label(tr(name), 13., 400., p.muted).wrap();
    match command {
        Details | Actions => {
            for (name, field) in [
                ("Task", "title"),
                ("State", "state"),
                ("Workspace", "path"),
                ("Runtime", "runtime"),
                ("Messages", "count"),
            ] {
                body = field_value(body, p, name, &data[field]);
            }
            if command == Actions {
                for id in [Files, Diff, History, Terminal, Browser, Attempts] {
                    body = body.child(p.button_raw(id.name(), move |s| s.execute_code(id)));
                }
                body = body.child(
                    p.button("Fork into a new worktree", State::fork_code_task)
                        .disabled(s.busy || c.dirty()),
                );
            }
        }
        Usage => {
            if data["revision"] != 1 {
                return body.child(empty("Update the app and server to inspect this session."));
            }
            for (name, v) in [
                ("Computer", &data["host"]["state"]),
                ("Version", &data["host"]["version"]),
                ("Model", &data["pick"]["model"]),
                ("Reasoning", &data["pick"]["effort"]),
                ("Billing", &data["billing"]),
                ("Total tokens", &data["usage"]["totalTokens"]),
                ("Input", &data["usage"]["inputTokens"]),
                ("Output", &data["usage"]["outputTokens"]),
                ("Model calls", &data["usage"]["modelCallCount"]),
                ("Tool calls", &data["usage"]["toolCallCount"]),
                ("Context used", &data["contextWindow"]["used"]),
                ("Context size", &data["contextWindow"]["size"]),
            ] {
                body = field_value(body, p, name, v);
            }
        }
        Jobs => {
            if list(data).is_empty() {
                body = body.child(empty("No jobs for this task."));
            }
            for job in list(data) {
                body = field_value(body, p, "Job", &job["name"]);
                body = field_value(body, p, "Next run", &job["nextRunAt"]);
                body = body.child(empty(if job["enabled"] == true {
                    "Enabled"
                } else {
                    "Paused"
                }));
            }
            body = body.child(p.button("Board", State::go_board));
        }
        Pulls => {
            body = field_value(body, p, "Branch", &data["head"]);
            if list(&data["remotes"]).is_empty() {
                body = body.child(empty("No Git remotes for this checkout."));
            }
            for remote in list(&data["remotes"]) {
                body = field_value(body, p, "Remote", &remote["name"]);
            }
            if list(&data["operations"]).is_empty() {
                body = body.child(empty("No pull requests created here."));
            }
            for pr in list(&data["operations"]) {
                for (name, field) in [
                    ("Repository", "repository"),
                    ("Pull request", "number"),
                    ("State", "state"),
                    ("Updated", "updatedAt"),
                ] {
                    body = field_value(body, p, name, &pr[field]);
                }
            }
            body = body.child(p.button("Linked PRs and issues", |s| s.execute_code(Links)));
        }
        Links => {
            if list(&data["resources"]).is_empty() {
                body = body.child(empty("No linked PRs or issues."));
            }
            for link in list(&data["resources"]) {
                body = field_value(body, p, "Title", &link["title"]);
                body = field_value(body, p, "Number", &link["number"]);
                body = field_value(body, p, "Linked", &link["linkedAt"]);
            }
        }
        Chats | Subagents | Attempts => {
            let mut rows = list(data).iter().collect::<Vec<_>>();
            if command == Attempts {
                rows = rows
                    .into_iter()
                    .flat_map(|group| list(&group["children"]))
                    .collect();
            }
            if rows.is_empty() {
                body = body.child(empty(match command {
                    Attempts => "No attempts for this task.",
                    Subagents => "No subagents for this task.",
                    _ => "No other tasks.",
                }));
            }
            for task in rows {
                if let Some(chat) = s.rows.iter().find(|r| r["sessionId"] == task["sessionId"]) {
                    let sid = string(&chat["sessionId"]).to_owned();
                    body =
                        body.child(p.button_raw(view::title(chat), move |s| s.open(sid.clone())));
                }
                body = field_value(body, p, "State", &task["state"]);
                body = field_value(body, p, "Model", &task["model"]);
            }
        }
        _ => {}
    }
    body
}
