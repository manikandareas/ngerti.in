use super::*;

pub(super) struct Review {
    pub diff: DiffState,
    repositories: Value,
    repo: String,
    status: Value,
    history: Value,
    turns: Vec<Value>,
    restores: Value,
    runs: Value,
    archived: bool,
    retention: Value,
    preview: Option<(&'static str, Value)>,
    patch: Option<Arc<[u8]>>,
    commit: TextEdit,
}

impl Default for Review {
    fn default() -> Self {
        Self {
            diff: DiffState::new(vec![]),
            repositories: Value::Null,
            repo: String::new(),
            status: Value::Null,
            history: Value::Null,
            turns: vec![],
            restores: Value::Null,
            runs: Value::Null,
            archived: false,
            retention: Value::Null,
            preview: None,
            patch: None,
            commit: TextEdit::default(),
        }
    }
}

impl Review {
    fn update_git(&mut self, repo: String, repositories: Value, status: Value) {
        // Keep the patch, mode and scroll position only for the same verified
        // checkout revision. Each CodeWorkspace is bound to a single task.
        if self.repo != repo {
            *self = Self::default();
        } else if !status["revision"].is_string() || self.status["revision"] != status["revision"] {
            self.diff = DiffState::new(vec![]);
            self.patch = None;
        }
        self.repo = repo;
        self.repositories = repositories;
        self.status = status;
    }
}

fn add_repo(body: &mut Value, repo: &str) {
    if !repo.is_empty() {
        body["repository"] = json!(repo);
    }
}

impl State {
    pub(super) fn open_git(&mut self) {
        let c = &mut self.code_workspace;
        if c.review.status.is_object() {
            c.panel = Panel::Git;
        }
        let repo = c.review.repo.clone();
        self.show_git(repo)
    }

    fn show_git(&mut self, mut repo: String) {
        let panel = self.code_workspace.panel;
        self.project_job(move |api, t| {
            t.verify(&api)?;
            let repositories = t.get(&api, "repositories", &[])?;
            if repo.is_empty() {
                repo = string(&repositories["repositories"][0]["relativePath"]).to_owned();
            }
            let mut args = vec![];
            if !repo.is_empty() {
                args.push(("repository", repo.as_str()))
            }
            let status = t.get(&api, "git", &args)?;
            Ok(Box::new(move |s| {
                let c = &mut s.code_workspace;
                c.review.update_git(repo, repositories, status);
                // A late refresh must not pull the user back from Files.
                if c.panel == panel {
                    c.panel = Panel::Git;
                }
            }))
        })
    }

    fn patch(&mut self, path: String, mode: &'static str) {
        let repo = self.code_workspace.review.repo.clone();
        self.project_job(move |api, t| {
            t.verify(&api)?;
            let mut args = vec![("path", path.as_str()), ("mode", mode)];
            if !repo.is_empty() {
                args.push(("repository", repo.as_str()))
            }
            let result = t.get(&api, "diff", &args)?;
            let patch = result["patch"].as_str().context("No patch available")?;
            ensure!(patch.len() <= 4 * 1024 * 1024, "Patch too large");
            let parsed = rune_kit::diff::parse(patch);
            let patch = Arc::<[u8]>::from(patch.as_bytes());
            Ok(Box::new(move |s| {
                let r = &mut s.code_workspace.review;
                r.diff = DiffState::new(parsed);
                r.diff.set_mode(DiffMode::Split);
                r.patch = Some(patch);
                if result["truncated"] == true {
                    s.notice = "Patch truncated by the computer".into()
                }
            }))
        })
    }

    fn git_change(&mut self, mut action: Value) {
        let r = &self.code_workspace.review;
        let repo = r.repo.clone();
        let commit = action["message"].as_str().map(str::to_owned);
        add_repo(&mut action, &repo);
        action["expectedRevision"] = r.status["revision"].clone();
        self.project_job(move |api, t| {
            ensure!(action["expectedRevision"].is_string(), "Refresh Git first");
            t.post(&api, "git", action)?;
            Ok(Box::new(move |s| {
                let r = &mut s.code_workspace.review;
                if r.repo == repo && commit.as_deref() == Some(r.commit.text.trim()) {
                    r.commit = TextEdit::default();
                }
                s.show_git(repo)
            }))
        })
    }

    pub(super) fn show_history(&mut self) {
        self.project_job(move |api, t| {
            let chat = api.thread(&t.team, &t.sid)?;
            ensure!(
                Project::from_chat(&t.team, &chat)? == t,
                "The checkout changed. Reopen the task."
            );
            let turns = list(&chat["messages"])
                .iter()
                .filter(|msg| {
                    msg["role"] == "user"
                        && msg["id"].is_string()
                        && msg["excludedFromContext"] != true
                })
                .map(|msg| {
                    let text = list(&msg["parts"])
                        .iter()
                        .find(|part| part["type"] == "text")
                        .and_then(|v| v["text"].as_str())
                        .filter(|value| {
                            !value.starts_with(
                                "The user selected this local file path in the Ngertiin UI:",
                            )
                        })
                        .unwrap_or("Message")
                        .chars()
                        .take(120)
                        .collect::<String>();
                    json!({"id":msg["id"],"text":text})
                })
                .collect();
            let archived = chat["archivedAt"].is_string();
            let retention = t.get(&api, "retention", &[])?;
            let (history, restores, runs) = if archived || retention["state"] != "ready" {
                (Value::Null, Value::Null, Value::Null)
            } else {
                (
                    t.get(&api, "history", &[])?,
                    t.get(&api, "restores", &[])?,
                    t.get(&api, "runs", &[])?,
                )
            };
            Ok(Box::new(move |s| {
                let c = &mut s.code_workspace;
                c.review = Review {
                    history,
                    turns,
                    restores,
                    runs,
                    archived,
                    retention,
                    ..Default::default()
                };
                c.panel = Panel::History;
            }))
        })
    }

    fn archive_checkout(&mut self, archived: bool) {
        if self.code_workspace.dirty() {
            self.notice = "Save or discard your changes first.".into();
            return;
        }
        self.project_job(move |api, t| {
            t.verify(&api)?;
            api.archive_chat(&t.team, &t.sid, archived)?;
            let rows = api.chats(&t.team)?;
            Ok(Box::new(move |s| {
                let c = &mut s.code_workspace;
                c.tasks = project_tasks(&rows);
                c.archived_tasks = None;
                c.file = None;
                c.listing = Value::Null;
                s.rows = rows;
                if archived {
                    s.show_history()
                } else {
                    s.choose_task(t.sid)
                }
            }))
        })
    }

    fn preview_change(&mut self, endpoint: &'static str, body: Value) {
        self.project_job(move |api, t| {
            let preview = if endpoint == "retention-preview" {
                t.verify(&api)?;
                t.get(&api, endpoint, &[])?
            } else {
                t.post(&api, endpoint, body)?
            };
            Ok(Box::new(move |s| {
                s.code_workspace.review.preview = Some((endpoint, preview))
            }))
        })
    }

    fn apply_change(&mut self, endpoint: &'static str, body: Value) {
        if self.code_workspace.dirty() {
            self.notice = "Save or discard your changes first.".into();
            return;
        }
        self.code_workspace.review.preview = None;
        self.project_job(move |api, t| {
            let result = t.post(&api, endpoint, body)?;
            Ok(Box::new(move |s| {
                s.terminal = None;
                let c = &mut s.code_workspace;
                c.browser = None;
                c.file = None;
                c.listing = Value::Null;
                if result["state"] == "removed" {
                    s.notice = "Worktree removed".into();
                }
                s.show_history();
            }))
        })
    }
}

pub(super) fn diff(s: &State, p: &Palette) -> El {
    DiffView::new(
        |s: &State| &s.code_workspace.review.diff,
        |s: &mut State| &mut s.code_workspace.review.diff,
    )
    .key("project-diff")
    .build(s, &Kit::neutral(p.dark))
    .grow(1.)
    .w_full()
}

fn history(s: &State, p: &Palette, r: &Review) -> El {
    if let Some((kind, preview)) = &r.preview {
        let mut body = scroll().child(label(
            tr("Review changes before applying"),
            15.,
            600.,
            p.ink,
        ));
        if preview["stagingChanges"] == true
            || list(&preview["repositories"])
                .iter()
                .any(|repo| repo["stagingChanges"] == true)
        {
            body = body.child(label(
                tr("Staged changes will also be affected."),
                13.,
                600.,
                p.ink,
            ));
        }
        for file in list(&preview["files"]) {
            body = body.child(label(string(&file["path"]), 13., 400., p.ink).wrap());
        }
        for repo in list(&preview["repositories"]) {
            body = body.child(label(string(&repo["path"]), 13., 600., p.ink).wrap());
            for file in list(&repo["files"]) {
                body = body.child(label(string(file), 13., 400., p.ink).wrap())
            }
        }
        if preview["truncated"] == true {
            body = body.child(label(
                tr("Only some changes are shown."),
                13.,
                500.,
                p.muted,
            ))
        }
        let action = match *kind {
            "restore-preview" if preview["restoreId"].is_string() => Some((
                "Restore files",
                "restore",
                json!({"restoreId":preview["restoreId"]}),
            )),
            "retention-preview" if preview["eligible"] == true => Some((
                "Remove worktree",
                "retention",
                json!({"action":"remove","preview":preview["preview"]}),
            )),
            "history-preview" if preview["operationId"].is_string() => Some((
                "Apply undo",
                "history-apply",
                json!({"operationId":preview["operationId"]}),
            )),
            _ => None,
        };
        if let Some((name, path, body_data)) = action {
            if let Some(turns) = preview["turns"].as_u64() {
                body = body.child(label(
                    &format!("{} · {turns} turns", string(&preview["mode"])),
                    13.,
                    500.,
                    p.ink,
                ))
            }
            body = body.child(
                p.primary(name, !s.busy && !s.code_workspace.dirty(), move |s| {
                    s.apply_change(path, body_data.clone())
                }),
            );
        } else {
            body = body.child(label(string(&preview["reason"]), 13., 400., p.muted).wrap())
        }
        return body.child(p.button("Back", |s| s.code_workspace.review.preview = None));
    }
    let mut body = scroll();
    let retention = &r.retention;
    if retention["managed"] == true || r.archived {
        let mut tools = controls();
        if r.archived {
            tools = tools.child(p.button("Unarchive task", |s| s.archive_checkout(false)));
        } else if retention["canPreview"] != true {
            tools = tools.child(p.button("Archive task", |s| s.archive_checkout(true)));
        }
        if retention["managed"] == true {
            body = body.child(label(tr("Worktree cleanup"), 15., 600., p.ink));
            let status = match retention["state"].as_str() {
                Some("removed") => "Worktree removed",
                Some("partial") => "Cleanup incomplete",
                Some("removing" | "recreating") => "Checking worktree changes",
                _ if retention["cleanupExcluded"] == true => "Excluded from automatic cleanup",
                _ if retention["canPreview"] != true => "Archive this task to preview cleanup.",
                _ => "Preview cleanup before removing this worktree.",
            };
            body = body.child(label(tr(status), 13., 400., p.muted).wrap());
            match retention["state"].as_str() {
                Some("removed" | "partial") => {
                    tools = tools.child(p.button("Recreate worktree", |s| {
                        s.apply_change("retention", json!({"action":"recreate"}))
                    }));
                }
                Some("removing" | "recreating") => {
                    tools = tools.child(p.button("Check worktree status", |s| {
                        s.apply_change("retention", json!({"action":"reconcile"}))
                    }));
                }
                Some("ready") => {
                    if retention["canPreview"] == true {
                        tools = tools.child(p.button("Preview cleanup", |s| {
                            s.preview_change("retention-preview", Value::Null)
                        }));
                    }
                    if retention["cleanupRevision"].is_number()
                        && retention["workspaceId"].is_string()
                    {
                        let keep = retention["cleanupExcluded"] != true;
                        let data = json!({"action":"exclude","excluded":keep,"expectedRevision":retention["cleanupRevision"],"workspaceId":retention["workspaceId"]});
                        tools = tools.child(p.button(
                            if keep {
                                "Exclude from cleanup"
                            } else {
                                "Allow cleanup"
                            },
                            move |s| s.apply_change("retention", data.clone()),
                        ));
                    }
                }
                _ => {}
            }
        }
        body = body.child(tools);
    }
    if r.archived || retention["state"] != "ready" {
        return body;
    }
    body = body.child(label(tr("Undo"), 15., 600., p.ink));
    let pending = &r.history["pending"];
    if pending["operationId"].is_string() {
        let operation = pending.clone();
        body = body.child(p.button("Review pending undo", move |s| {
            s.code_workspace.review.preview = Some(("history-preview", operation.clone()))
        }));
    } else {
        let mut modes = controls();
        for (kind, name) in [("fresh", "Fresh start"), ("restart", "Restart task")] {
            modes = modes.child(p.button(name, move |s| {
                s.preview_change("history-preview", json!({"mode":kind}))
            }));
        }
        body = body.child(modes);
        for turn in r.turns.iter().rev() {
            let mut line =
                controls().child(label(string(&turn["text"]), 12., 400., p.ink).max_lines(2));
            for (mode, name) in [("files", "Files only"), ("conversation", "Conversation")] {
                let data = json!({"mode":mode,"messageId":turn["id"]});
                line = line.child(p.button(name, move |s| {
                    s.preview_change("history-preview", data.clone())
                }));
            }
            body = body.child(line);
        }
    }
    body = body.child(label(tr("Checkpoints"), 15., 600., p.ink));
    for run in list(&r.runs) {
        let mut line = controls().child(label(
            &format!("{} · {}", string(&run["createdAt"]), string(&run["state"])),
            13.,
            400.,
            p.ink,
        ));
        for (stage, key, name) in [("start", "baseline", "Before"), ("end", "end", "After")] {
            if !run[key].is_null() {
                let data = json!({"source":"run","runId":run["id"],"stage":stage});
                line = line.child(p.button(name, move |s| {
                    s.preview_change("restore-preview", data.clone())
                }));
            }
        }
        body = body.child(line);
    }
    for backup in list(&r.restores)
        .iter()
        .filter(|b| b["status"] == "succeeded")
    {
        let mut data = json!({"source":"backup","restoreId":backup["id"]});
        add_repo(&mut data, string(&backup["repository"]));
        body = body.child(
            controls()
                .child(label(string(&backup["createdAt"]), 13., 400., p.ink))
                .child(p.button("Undo restore", move |s| {
                    s.preview_change("restore-preview", data.clone())
                })),
        );
    }

    body
}

pub(super) fn render(s: &State, p: &Palette) -> El {
    let c = &s.code_workspace;
    let r = &c.review;
    if c.panel == Panel::History {
        return history(s, p, r);
    }
    let mut repos = controls().child(p.button("Refresh", State::open_git));
    for repo in list(&r.repositories["repositories"]) {
        let path = string(&repo["relativePath"]).to_owned();
        repos = repos.child(p.button_raw(string(&repo["path"]), move |s| s.show_git(path.clone())));
    }
    let mut root = stack().child(repos);
    if r.status["available"] != true {
        return root.child(label(tr("Git unavailable"), 13., 400., p.muted));
    }
    let mut changes = scroll().child(label(string(&r.status["branch"]), 14., 600., p.ink));
    for file in list(&r.status["files"]) {
        let mut line = controls().child(
            label(
                &format!(
                    "{}{}  {}",
                    string(&file["index"]),
                    string(&file["worktree"]),
                    string(&file["path"])
                ),
                13.,
                400.,
                p.ink,
            )
            .wrap(),
        );
        for (name, mode) in [
            ("Review", "working"),
            ("Staged", "staged"),
            ("Unstaged", "unstaged"),
        ] {
            let path = string(&file["path"]).to_owned();
            line = line.child(p.button(name, move |s| s.patch(path.clone(), mode)));
        }
        for (name, action) in [("Stage", "stage"), ("Unstage", "unstage")] {
            let data = json!({"action":action,"paths":[file["path"]]});
            line = line.child(p.button(name, move |s| s.git_change(data.clone())));
        }
        changes = changes.child(line);
    }
    if list(&r.status["files"]).is_empty() {
        changes = changes.child(label(tr("No changes"), 13., 400., p.muted))
    }
    if r.status["truncated"] == true {
        changes = changes.child(label(
            tr("Only some changes are shown."),
            13.,
            400.,
            p.muted,
        ))
    }
    let message = field(
        s,
        p,
        "commit-message",
        "Commit message",
        |c| &c.review.commit,
        |c| &mut c.review.commit,
    );
    let commit = p.primary(
        "Commit staged",
        !s.busy && !r.commit.text.trim().is_empty(),
        |s| {
            let message = s.code_workspace.review.commit.text.trim();
            s.git_change(json!({"action":"commit","message":message}))
        },
    );
    root = root.child(controls().child(message).child(commit));
    if let Some(bytes) = &r.patch {
        root = root
            .child(changes.max_h(118.))
            .child(
                controls()
                    .child(p.button("Unified", |s| {
                        s.code_workspace.review.diff.set_mode(DiffMode::Unified)
                    }))
                    .child(p.button("Split", |s| {
                        s.code_workspace.review.diff.set_mode(DiffMode::Split)
                    }))
                    .child(transfers::save(
                        s,
                        p,
                        "Export patch",
                        "changes.patch",
                        bytes.clone(),
                    )),
            )
            .child(diff(s, p));
    } else {
        root = root.child(changes)
    }
    root
}

#[test]
fn git_tab_reuses_only_the_same_repository_and_revision() {
    let mut review = Review::default();
    for (repo, revision, keep) in [
        ("", "a", false),
        ("", "a", true),
        ("", "b", false),
        ("sub", "b", false),
        ("sub", "b", true),
    ] {
        review.update_git(repo.into(), Value::Null, json!({"revision":revision}));
        assert_eq!(review.patch.is_some(), keep);
        review.patch = Some(Arc::from(&b"patch"[..]));
    }
    review.update_git("sub".into(), Value::Null, json!({"available":false}));
    assert!(review.patch.is_none());
}
