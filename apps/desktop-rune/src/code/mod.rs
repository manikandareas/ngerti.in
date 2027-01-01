//! Project tools share the conversation's existing workspace and runtime.
use super::*;
use crate::{
    client::code::{Project, relative},
    design::{Palette, label},
    i18n::tr,
};
use rune::{El, ScrollSpec, col, el, row, spacer, text_input};
use rune_kit::{CodeEditor, Kit, diff::DiffView};
use std::sync::Arc;

mod browser;
mod commands;
mod tools;
pub(crate) use commands::{Bindings, Command, bindings, record, shortcut};
mod files;
#[cfg(test)]
#[path = "probe.rs"]
mod fixture;
mod review;
mod ssh;
mod transfers;

#[derive(Default, PartialEq, Clone, Copy)]
enum Panel {
    #[default]
    Files,
    Git,
    History,
    Attachments,
    Browser,
    Tasks,
    Launcher,
    Tool(Command),
}

#[derive(Default)]
pub(crate) struct CodeWorkspace {
    lifetime: Arc<()>,
    project: Option<Project>,
    panel: Panel,
    folder: String,
    listing: Value,
    query: TextEdit,
    searching: bool,
    content_search: bool,
    tool: Value,
    pending: Option<Command>,
    file: Option<files::File>,
    playback: Option<media::Media>,
    editors: Value,
    attachments: Vec<transfers::Attachment>,
    importing: Option<Value>,
    review: review::Review,
    browser: Option<browser::Browser>,
    address: TextEdit,
    keyboard: TextEdit,
    projects: Value,
    runtimes: Value,
    project_path: TextEdit,
    host: TextEdit,
    join: Option<ssh::Join>,
    export_key: Option<Uuid>,
    export: Value,
    tasks: Vec<Value>,
    archived_tasks: Option<Vec<Value>>,
    selection: Option<Value>,
    prompt: TextEdit,
}

fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}
fn string(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn stack() -> El {
    col().grow(1.).min_h(0.).min_w(0.).gap(6.)
}
fn scroll() -> El {
    stack().scroll(ScrollSpec::default())
}
fn controls() -> El {
    row().w_full().center_y().flex_wrap().gap(5.)
}
fn field(
    s: &State,
    p: &Palette,
    key: &'static str,
    hint: &'static str,
    read: fn(&CodeWorkspace) -> &TextEdit,
    write: fn(&mut CodeWorkspace) -> &mut TextEdit,
) -> El {
    text_input(read(&s.code_workspace), design::font(13., 400.))
        .key(key)
        .label(tr(hint))
        .placeholder(tr(hint), p.muted)
        .grow(1.)
        .min_w(80.)
        .h(32.)
        .px(8.)
        .fill(p.sunken)
        .radius(6.)
        .color(p.ink)
        .on_edit_opt(move |s: &mut State| Some(write(&mut s.code_workspace)))
}

fn project_tasks(rows: &[Value]) -> Vec<Value> {
    rows.iter()
        .filter(|r| r["workspace"]["projectId"].is_string() && r["readOnly"] != true)
        .cloned()
        .collect()
}

impl State {
    fn show_archived_tasks(&mut self) {
        let team = self.team.clone();
        let lifetime = Arc::downgrade(&self.code_workspace.lifetime);
        self.run(move |api, _| {
            let tasks = project_tasks(&api.archived_code_tasks(&team)?);
            Ok(Box::new(move |s| {
                if lifetime.upgrade().is_some() && s.team == team {
                    s.code_workspace.archived_tasks = Some(tasks);
                }
            }))
        });
    }

    pub(crate) fn leave_code_workspace(&mut self) {
        self.terminal = None;
        self.code_workspace = Default::default();
    }

    pub(crate) fn open_code_workspace(&mut self) {
        self.stop_code_streams();
        let team = self.team.clone();
        let lifetime = Arc::downgrade(&self.code_workspace.lifetime);
        let preferred = if self.code_workspace.pending.is_some() {
            self.chat["sessionId"].as_str().map(String::from)
        } else {
            self.code_workspace
                .project
                .as_ref()
                .map(|t| t.sid.clone())
                .or_else(|| self.chat["sessionId"].as_str().map(String::from))
        };
        self.run(move |api, _| {
            let rows = api.chats(&team)?;
            let projects = api.get(&format!("/agent/projects?teamId={team}"))?;
            let runtimes = api.get(&format!("/teams/{team}/agent-runtimes"))?;
            let tasks = project_tasks(&rows);
            let selected = tasks
                .iter()
                .find(|r| r["sessionId"].as_str() == preferred.as_deref())
                .or_else(|| tasks.iter().find(|r| Project::from_chat(&team, r).is_ok()))
                .and_then(|r| r["sessionId"].as_str())
                .map(str::to_owned);
            Ok(Box::new(move |s| {
                if lifetime.upgrade().is_none() || s.team != team {
                    return;
                }
                if selected != preferred {
                    s.code_workspace.pending = None;
                }
                s.rows = rows;
                s.code_workspace.tasks = tasks;
                s.code_workspace.archived_tasks = None;
                s.code_workspace.projects = projects;
                s.code_workspace.runtimes = runtimes;
                if let Some(sid) = selected {
                    s.choose_task(sid);
                } else {
                    s.code_workspace.project = None;
                    s.code_workspace.panel = Panel::Tasks;
                    s.code_workspace.browser = None;
                    s.terminal = None;
                }
            }))
        });
    }

    fn choose_task(&mut self, sid: String) {
        let c = &self.code_workspace;
        if c.project.as_ref().is_some_and(|t| t.sid != sid) && c.dirty() {
            self.notice = "Save or discard your edits before changing tasks.".into();
            self.code_workspace.panel = Panel::Files;
            return;
        }
        let team = self.team.clone();
        let lifetime = Arc::downgrade(&c.lifetime);
        self.run(move |api, _| {
            let chat = api.thread(&team, &sid)?;
            let project = Project::from_chat(&team, &chat)?;
            let archived = chat["archivedAt"].is_string();
            let listing = if archived {
                Ok(Value::Null)
            } else {
                project.get(&api, "files", &[("path", "")])
            };
            if let Err(e) = &listing
                && client::session_expired(e)
            {
                return Err(listing.unwrap_err());
            }
            let history = archived
                || (listing.is_err()
                    && project
                        .get(&api, "retention", &[])
                        .is_ok_and(|r| r["managed"] == true && r["state"] != "ready"));
            Ok(Box::new(move |s| {
                if lifetime.upgrade().is_none() || s.team != team {
                    return;
                }
                let c = &mut s.code_workspace;
                if c.project.as_ref() != Some(&project) {
                    if c.dirty() {
                        c.panel = Panel::Files;
                        s.notice =
                            "Checkout changed. Copy or discard your draft before reopening.".into();
                        s.terminal = None;
                        c.browser = None;
                        return;
                    }
                    let tasks = std::mem::take(&mut c.tasks);
                    let projects = c.projects.take();
                    let runtimes = c.runtimes.take();
                    s.terminal = None;
                    *c = CodeWorkspace {
                        pending: c.pending,
                        project: Some(project),
                        tasks,
                        projects,
                        runtimes,
                        ..Default::default()
                    };
                }
                c.attachments = transfers::choices(&chat);
                if history {
                    s.show_history();
                    return;
                }
                c.folder.clear();
                c.searching = false;
                c.listing = match listing {
                    Ok(data) => data,
                    Err(e) => {
                        s.notice = e.to_string();
                        Value::Null
                    }
                };
                c.panel = Panel::Files;
                if let Some(command) = c.pending.take() {
                    s.execute_code(command);
                }
            }))
        })
    }

    fn project_job(
        &mut self,
        job: impl FnOnce(Workspace, Project) -> Result<Update> + Send + 'static,
    ) {
        let Some(project) = self
            .code_workspace
            .project
            .clone()
            .filter(|p| p.team == self.team)
        else {
            return;
        };
        let lifetime = Arc::downgrade(&self.code_workspace.lifetime);
        self.run(move |api, _| {
            let apply = job(api, project)?;
            Ok(Box::new(move |s| {
                if lifetime.upgrade().is_some() {
                    apply(s)
                }
            }))
        });
    }

    fn fork_code_task(&mut self) {
        self.project_job(move |api, t| {
            let request = json!({
                "kind":"fork",
                "forkSessionId":Uuid::new_v4().to_string(),
                "selection":{"mode":"worktree"}
            });
            let fork = t.post(&api, "fork", request)?;
            let sid = id(&fork["sessionId"])?.to_owned();
            let rows = api.chats(&t.team)?;
            Ok(Box::new(move |s| {
                s.rows = rows;
                s.open(sid);
            }))
        })
    }
}

impl CodeWorkspace {
    fn dirty(&self) -> bool {
        self.file.as_ref().is_some_and(files::File::dirty)
    }
}

fn tasks(s: &State, p: &Palette) -> El {
    let c = &s.code_workspace;
    let mut body = scroll().child(label(tr("Project tasks"), 15., 600., p.ink));
    if let Some(archived) = &c.archived_tasks {
        body = body.child(p.button("Active tasks", |s| s.code_workspace.archived_tasks = None));
        if archived.is_empty() {
            body = body.child(label(tr("No archived tasks"), 13., 400., p.muted));
        }
    } else {
        body = body.child(p.button("Archived tasks", State::show_archived_tasks));
    }
    let mut tasks = c
        .archived_tasks
        .as_ref()
        .unwrap_or(&c.tasks)
        .iter()
        .collect::<Vec<_>>();
    let separate = s.nav.tasks.separate
        && c.archived_tasks.is_none()
        && tasks.iter().any(|t| t["activeRun"].is_object());
    if separate {
        tasks.sort_by_key(|task| task["activeRun"].is_null());
        body = body.child(label(tr("Working"), 13., 600., p.secondary));
    }
    let mut active = false;
    for t in tasks {
        if separate && !active && t["activeRun"].is_null() {
            active = true;
            body = body.child(label(tr("Active"), 13., 600., p.secondary));
        }
        let sid = string(&t["sessionId"]).to_owned();
        let name = string(&t["title"]);
        let path = string(&t["workspace"]["path"]);
        let state = if t["archivedAt"].is_string() {
            "Archived"
        } else if !t["activeRun"].is_null() {
            "Running"
        } else {
            string(&t["workspace"]["state"])
        };
        let mut line = controls()
            .child(
                p.button_raw(if name.is_empty() { path } else { name }, move |s| {
                    s.choose_task(sid.clone())
                }),
            )
            .child(label(state, 12., 400., p.muted));
        let sid = string(&t["sessionId"]).to_owned();
        line = line
            .child(spacer())
            .child(p.button("Conversation", move |s| s.open(sid.clone())));
        body = body
            .child(line)
            .child(label(path, 12., 400., p.muted).wrap());
    }
    if c.project.is_some() {
        body = body.child(p.primary(
            "Fork into a new worktree",
            !s.busy && !c.dirty(),
            State::fork_code_task,
        ));
    }
    body = body.child(label(tr("New task"), 15., 600., p.ink));
    for project in list(&c.projects)
        .iter()
        .filter(|v| v["archivedAt"].is_null() && v["unregisteredAt"].is_null())
    {
        let selected = project.clone();
        let active = c.selection.as_ref() == Some(project);
        let mut btn = p.button_raw(string(&project["name"]), move |s| {
            s.code_workspace.selection = Some(selected.clone())
        });
        if active {
            btn = btn.fill(p.selected)
        }
        body = body.child(controls().child(btn).child(label(
            string(&project["rootPath"]),
            12.,
            400.,
            p.muted,
        )));
    }
    if c.projects.as_array().is_some_and(Vec::is_empty) {
        body = body.child(label(
            tr("Register a project on a connected computer to start a task."),
            13.,
            400.,
            p.muted,
        ));
    }
    if let Some(project) = &c.selection {
        body = body.child(new_task(s, p, project));
    }
    body.child(register(s, p))
        .child(ssh::tools(s, p))
        .child(transfers::tools(s, p))
}

pub(crate) fn render(s: &State, p: &Palette, _w: f32, _h: f32) -> El {
    let c = &s.code_workspace;
    if c.file.as_ref().is_some_and(files::File::conflicted) {
        return stack().padding(12.).child(files::render(s, p));
    }
    let mut bar = controls();
    if let Some(t) = &c.project {
        // Switching tools replaces the panel. Interpolating the old controls
        // into unrelated rows also moves click targets under the pointer.
        let tab = |name: &'static str, panel: Option<Panel>, action: fn(&mut State)| {
            let active = if s.terminal.is_some() {
                panel.is_none()
            } else {
                panel == Some(c.panel)
            };
            let item = p
                .button_base(tr(name))
                .role("tab")
                .a11y_selected(active)
                .on_press(move |s: &mut State, tx: &mut rune::Tx| {
                    tx.instant();
                    action(s);
                });
            if active { item.fill(p.selected) } else { item }
        };
        bar = bar
            .role("tablist")
            .child(tab("Tools", Some(Panel::Launcher), |s| {
                s.execute_code(Command::Launcher)
            }))
            .child(tab("Tasks", Some(Panel::Tasks), |s| {
                s.stop_code_streams();
                s.code_workspace.panel = Panel::Tasks
            }))
            .child(tab("Files", Some(Panel::Files), |s| {
                s.stop_code_streams();
                if s.code_workspace.listing.is_null() {
                    s.browse_code(String::new());
                } else {
                    s.code_workspace.panel = Panel::Files;
                }
            }))
            .child(tab("Git", Some(Panel::Git), |s| {
                s.stop_code_streams();
                s.open_git()
            }))
            .child(tab("History", Some(Panel::History), |s| {
                s.stop_code_streams();
                s.show_history()
            }))
            .child(tab("Terminal", None, |s| {
                if s.terminal.is_none() {
                    s.stop_code_streams();
                    s.start_terminal(s.code_workspace.project.clone())
                }
            }))
            .child(tab("Browser", Some(Panel::Browser), |s| {
                if s.code_workspace.browser.is_none() {
                    s.stop_code_streams()
                }
                s.code_workspace.panel = Panel::Browser
            }));
        let sid = t.sid.clone();
        bar = bar.child(p.button("Conversation", move |s| s.open(sid.clone())));
    }
    let mut surface = stack().padding(12.).child(bar);
    if let Some(project) = &c.project {
        surface =
            surface.child(label(string(&project.binding["path"]), 12., 500., p.muted).max_lines(1));
    }
    if let Some(t) = &s.terminal {
        return surface
            .child(
                controls()
                    .child(label(&t.heading(), 13., 500., p.ink))
                    .child(p.button("Reconnect", |s| {
                        if let Some(t) = &mut s.terminal {
                            t.reconnect()
                        }
                    }))
                    .child(p.button("Close terminal", |s| s.terminal = None)),
            )
            .child(t.view());
    }
    surface.child(match c.panel {
        _ if c.project.is_none() => tasks(s, p),
        Panel::Tasks => tasks(s, p),
        Panel::Launcher => commands::launcher(s, p),
        Panel::Tool(id) => tools::render(s, p, id),
        Panel::Files => files::render(s, p),
        Panel::Attachments => transfers::attachments(s, p),
        Panel::Git | Panel::History => review::render(s, p),
        Panel::Browser => browser::render(s, p, _w, _h),
    })
}

#[cfg(test)]
pub(crate) fn probe(api: &Workspace, team: &str, sid: &str) -> Result<()> {
    ensure!(api.fixture, "Use a disposable project");
    let t = Project::from_chat(team, &api.thread(team, sid)?)?;
    let files = t.get(api, "files", &[("path", "")])?;
    ensure!(
        list(&files["entries"])
            .iter()
            .any(|e| e["name"] == "notes.txt"),
        "No fixture file"
    );
    let found = t.get(api, "search", &[("query", "notes.txt")])?;
    ensure!(
        list(&found["entries"])
            .iter()
            .any(|e| e["path"] == "notes.txt"),
        "Search missed fixture file"
    );
    let file = t.read(api, "notes.txt")?;
    ensure!(file["editable"] == true, "Checkout is not editable");
    ensure!(
        t.get(api, "git", &[])?["available"] == true,
        "Git unavailable"
    );
    t.get(api, "retention", &[])?;
    t.get(api, "runs", &[])?;
    let mut stale = t.clone();
    stale.binding["workspaceId"] = Uuid::new_v4().to_string().into();
    ensure!(
        stale.read(api, "notes.txt").is_err(),
        "A foreign checkout was readable"
    );
    ensure!(
        t.save(api, "notes.txt", "collision", None).is_err(),
        "An upload replaced a file"
    );
    ensure!(
        t.read(api, "notes.txt")?["revision"] == file["revision"],
        "Denied transfer changed revision"
    );
    eprintln!(
        "Verified Code listing, search, Git, history, retention, stale binding and denied overwrite"
    );
    fixture::second_checkout(api, &t, &file["revision"])
}

fn eligible_runtime(r: &Value) -> bool {
    r["status"] == "active"
        && r["notReady"] != true
        && r["chat"]["blocked"].is_null()
        && r["local"]["online"] != false
        && r["local"]["deviceId"].is_string()
        && matches!(
            r["provider"].as_str(),
            Some("codex" | "claude-code" | "opencode" | "pi" | "muse-code")
        )
}

fn new_task(s: &State, p: &Palette, project: &Value) -> El {
    let c = &s.code_workspace;
    let mut body = col().w_full().gap(6.).child(field(
        s,
        p,
        "code-prompt",
        "Task instructions",
        |c| &c.prompt,
        |c| &mut c.prompt,
    ));
    let mut count = 0;
    for runtime in list(&c.runtimes["runtimes"]).iter().filter(|r| {
        eligible_runtime(r)
            && r["local"]["ownerUserId"] == project["computer"]["ownerId"]
            && r["local"]["deviceId"] == project["computer"]["deviceId"]
    }) {
        let mut buttons = controls().child(label(string(&runtime["label"]), 13., 500., p.ink));
        for (name, mode) in [
            ("Start in worktree", "worktree"),
            ("Start in folder", "root"),
        ] {
            if mode == "worktree" && project["repositoryRoot"].is_null() {
                continue;
            }
            let project = project.clone();
            let runtime = runtime.clone();
            buttons = buttons.child(p.primary(
                name,
                !s.busy && !c.prompt.text.trim().is_empty(),
                move |s| {
                    let team = s.team.clone();
                    let sid = Uuid::new_v4().to_string();
                    let prompt = s.code_workspace.prompt.text.clone();
                    let body = json!({
                        "teamId": team,
                        "id": sid,
                        "streamId": Uuid::new_v4().to_string(),
                        "messages": [message(prompt.trim())],
                        "runtimeId": runtime["id"],
                        "agentRuntime": runtime["provider"],
                        "workspace": {
                            "kind": "folder",
                            "projectId": project["id"],
                            "path": project["rootPath"],
                            "selection": {"mode":mode}
                        }
                    });
                    s.run(move |api, _| {
                        let queued = api.admit(&body)?;
                        let stream = (!queued).then(|| string(&body["streamId"]).to_owned());
                        let rows = api.chats(&team)?;
                        Ok(Box::new(move |s| {
                            s.rows = rows;
                            if s.code_workspace.prompt.text == prompt {
                                s.code_workspace.prompt = TextEdit::default()
                            }
                            if s.rows.iter().any(|v| v["sessionId"] == sid) {
                                s.open_after_admission(sid, stream)
                            } else {
                                s.open_code_workspace()
                            }
                        }))
                    })
                },
            ));
        }
        count += 1;
        body = body.child(buttons);
    }
    if count == 0 {
        body = body.child(label(
            tr("No available runtime on this computer."),
            13.,
            500.,
            p.muted,
        ))
    }
    body
}

fn register(s: &State, p: &Palette) -> El {
    let mut body = col()
        .w_full()
        .gap(6.)
        .child(label(tr("Register project folder"), 14., 600., p.ink))
        .child(field(
            s,
            p,
            "project-folder",
            "Absolute path on the selected computer",
            |c| &c.project_path,
            |c| &mut c.project_path,
        ));
    let mut seen = std::collections::HashSet::new();
    for r in list(&s.code_workspace.runtimes["runtimes"])
        .iter()
        .filter(|r| eligible_runtime(r) && r["local"]["ownerUserId"] == s.user)
    {
        let device = string(&r["local"]["deviceId"]).to_owned();
        if !seen.insert(device.clone()) {
            continue;
        }
        body = body.child(p.button_raw(
            &format!("Register on {}", string(&r["local"]["deviceLabel"])),
            move |s| {
                let team = s.team.clone();
                let input =
                    json!({"deviceId":device,"rootPath":s.code_workspace.project_path.text.trim()});
                if string(&input["rootPath"]).is_empty() {
                    s.notice = "Enter the project path first.".into();
                    return;
                }
                s.run(move |api, _| {
                    api.post(&format!("/agent/projects?teamId={team}"), input)?;
                    Ok(Box::new(|s| s.open_code_workspace()))
                })
            },
        ));
    }
    body
}
