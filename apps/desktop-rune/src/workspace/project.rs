//! Only passive, freshly authorized project projections can be restored in a dock.
//! The saved layout has no file contents, observed run IDs, credentials or live sessions.
use super::*;
use crate::client::code::Project;
use navigation::History;
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

impl Page {
    pub(super) fn project(self) -> bool {
        matches!(self, Self::Changes | Self::Links | Self::Subagents)
    }
}

fn recent(date: &Value, since: Option<OffsetDateTime>) -> bool {
    since.is_none_or(|threshold| {
        date.as_str()
            .and_then(|value| OffsetDateTime::parse(value, &Rfc3339).ok())
            .is_some_and(|date| date > threshold)
    })
}

fn read(
    api: &Workspace,
    project: &Project,
    page: Page,
    since: Option<OffsetDateTime>,
) -> Result<Vec<Value>> {
    let current = since.is_some();
    project.verify(api)?;
    match page {
        Page::Subagents => Ok(api
            .chats(&project.team)?
            .into_iter()
            .filter(|row| {
                row["parentSessionId"] == project.sid
                    && row["projectFork"].is_null()
                    && row["archivedAt"].is_null()
                    && recent(&row["createdAt"], since)
            })
            .map(|row| json!({"sessionId":row["sessionId"],"title":title(&row)}))
            .collect()),
        Page::Links => Ok(project.get(api, "links", &[])?["resources"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|row| {
                !current
                    || (row["provider"] == "github"
                        && row["kind"].is_null()
                        && row["number"].is_number()
                        && recent(&row["linkedAt"], since))
            })
            .map(|row| json!({"number":row["number"],"title":row["title"]}))
            .collect()),
        Page::Changes => {
            if !current {
                let status = project.get(api, "git", &[])?;
                return Ok(status["files"].as_array().cloned().unwrap_or_default());
            }
            let runs = project.get(api, "runs", &[])?;
            let Some(run) = runs.as_array().into_iter().flatten().find(|r| {
                r["workspaceId"] == project.binding["workspaceId"]
                    && r["path"] == project.binding["path"]
                    && r["endKind"] != "recovered_observed"
                    && recent(&r["createdAt"], since)
            }) else {
                return Ok(vec![]);
            };
            if !matches!(run["state"].as_str(), Some("ready" | "partial")) {
                return Ok(vec![]);
            }
            let mut query = vec![("mode", "run"), ("runId", id(&run["id"])?)];
            if let Some(repo) = run["repositories"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|r| r["state"] == "ready")
                .and_then(|r| r["relativePath"].as_str())
            {
                query.push(("repository", repo));
            }
            let data = project.get(api, "diff", &query)?;
            Ok(data["files"].as_array().cloned().unwrap_or_default())
        }
        _ => Ok(vec![]),
    }
}

impl State {
    fn may_follow(&self) -> bool {
        self.composing_here()
            && self.platform.foreground()
            && !self.nav.has_overlay()
            && !self.nav.dock_open()
            && !self.nav.secondary
            && self.preview.is_none()
            && self.terminal.is_none()
            && !self.turn_active()
            && !self.busy
            && self.approval.is_none()
            && self.chat["activeRun"].is_null()
            && self.chat["inputRequests"]
                .as_array()
                .is_none_or(Vec::is_empty)
    }

    pub(crate) fn follow_project(&mut self) {
        use Page::*;
        let options = &self.nav.tasks;
        let pages = [
            (options.auto_child, Subagents),
            (options.auto_pull, Links),
            (options.auto_diff, Changes),
        ];
        if !pages.iter().any(|v| v.0) || !self.may_follow() {
            return;
        }
        let (Some(api), Some(handle), Ok(project)) = (
            self.api.clone(),
            self.handle.clone(),
            Project::from_chat(&self.team, &self.chat),
        ) else {
            return;
        };
        let token = Uuid::new_v4();
        self.nav.follow = Some(token);
        let since = self.nav.since;
        let foreground = self.account.foreground;
        self.nav.since = OffsetDateTime::now_utc();
        std::thread::spawn(move || {
            for (enabled, page) in pages {
                if !enabled {
                    continue;
                }
                match read(&api, &project, page, Some(since)) {
                    Ok(rows) if !rows.is_empty() => {
                        handle.update(move |s, _| {
                            if s.nav.follow != Some(token)
                                || s.account.foreground != foreground
                                || !s.may_follow()
                                || Project::from_chat(&s.team, &s.chat).ok().as_ref()
                                    != Some(&project)
                            {
                                return;
                            }
                            s.insert_tab(History::new(page));
                            s.nav.dock_request = None;
                            s.nav.dock_listing = Some((page, Value::Array(rows)));
                        });
                        break;
                    }
                    Err(e) if client::session_expired(&e) => {
                        handle.update(move |s, _| {
                            if s.nav.follow == Some(token) {
                                s.expire_session()
                            }
                        });
                        break;
                    }
                    _ => {}
                }
            }
        });
    }

    pub(super) fn load_project_tab(&mut self, page: Page) {
        if !matches!(self.nav.surface.current(), Surface::Chat(_)) {
            return;
        }
        let (Some(api), Some(handle), Ok(project)) = (
            self.api.clone(),
            self.handle.clone(),
            Project::from_chat(&self.team, &self.chat),
        ) else {
            return;
        };
        let token = Uuid::new_v4();
        self.nav.dock_request = Some(token);
        std::thread::spawn(move || {
            let result = read(&api, &project, page, None);
            handle.update(move |s, _| {
                if s.nav.dock_request != Some(token) {
                    return;
                }
                s.nav.dock_request = None;
                if Project::from_chat(&s.team, &s.chat).ok().as_ref() != Some(&project) {
                    return;
                }
                match result {
                    Ok(rows) => s.nav.dock_listing = Some((page, Value::Array(rows))),
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    Err(e) => s.notice = e.to_string(),
                }
            });
        });
    }
}

pub(super) fn content(s: &State, p: &Palette, page: Page, mut body: El, data: &Value) -> El {
    use crate::code::Command;
    let command = match page {
        Page::Changes => Command::Diff,
        Page::Links => Command::Links,
        Page::Subagents => Command::Subagents,
        _ => return body,
    };
    body = body.child(label(page.name(), 16., 600., p.ink).wrap());
    if let Some(items) = data.as_array() {
        for item in items {
            if let Some(sid) = item["sessionId"].as_str().map(String::from)
                && s.rows.iter().any(|r| r["sessionId"] == sid)
            {
                body = body.child(p.button_raw(title(item), move |s| s.open(sid.clone())));
            } else {
                let text = item["path"]
                    .as_str()
                    .or(item["title"].as_str())
                    .unwrap_or_default();
                let prefix = item["number"]
                    .as_u64()
                    .map(|n| format!("#{n} · "))
                    .unwrap_or_default();
                body = body.child(
                    label(&format!("{prefix}{text}"), 13., 400., p.ink)
                        .wrap()
                        .selectable(true),
                );
            }
        }
        if items.is_empty() {
            body = body.child(label(tr("No items yet"), 13., 400., p.muted));
        }
    } else {
        body = body.child(
            label(
                tr(if s.nav.dock_request.is_some() {
                    "Loading…"
                } else {
                    "This checkout is unavailable."
                }),
                13.,
                400.,
                p.muted,
            )
            .wrap(),
        );
    }
    body.child(p.button("Open in Code", move |s| s.open_project_tool(command)))
        .child(p.button("Refresh", State::load_dock))
}
