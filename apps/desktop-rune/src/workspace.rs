//! Window lifetime, account boundaries and the current conversation.
use super::*;
use desktop_core::profile;
use std::path::Path;

/// Guard incremental UI events with the same generation as task completion.
#[derive(Clone)]
pub(super) struct Updates {
    handle: AppHandle<State>,
    generation: u64,
}

impl Updates {
    pub fn update(&self, apply: impl FnOnce(&mut State, &mut rune::Tx) + Send + 'static) {
        let generation = self.generation;
        self.handle.update(move |state, tx| {
            if state.generation == generation {
                apply(state, tx);
            }
        })
    }
}

enum Change {
    Logout,
    Expired,
    Profile,
}

fn teams(api: &Workspace) -> Result<Vec<Value>> {
    let teams = api.get("/teams")?["teams"]
        .as_array()
        .context("Missing teams")?
        .clone();
    for team in &teams {
        id(&team["id"])?;
    }
    Ok(teams)
}

fn selection(home: &Path) -> Option<(String, String)> {
    profile::private_json(&home.join("selection.json")).ok()
}

impl State {
    pub(super) fn run(
        &mut self,
        job: impl FnOnce(Workspace, Updates) -> Result<Update> + Send + 'static,
    ) {
        if self.busy || self.queue_busy {
            return;
        }
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        self.busy = true;
        self.generation += 1;
        let updates = Updates {
            handle,
            generation: self.generation,
        };
        self.notice.clear();
        std::thread::spawn(move || {
            let result = job(api, updates.clone());
            updates.update(move |s, _| {
                s.busy = false;
                s.approval = None;
                s.stream.clear();
                s.partial.clear();
                match result {
                    Ok(apply) => apply(s),
                    Err(error) => {
                        s.pending = None;
                        s.failed(error);
                    }
                }
                if s.refresh_pending && !s.busy && !s.queue_busy {
                    s.refresh_pending = false;
                    s.foreground(false);
                }
            })
        });
    }

    pub(super) fn failed(&mut self, error: anyhow::Error) {
        if error.is::<storage::NotSent>() {
            self.unconfirmed = None;
        }
        if error.is::<client::Rejected>() && !self.user.is_empty() {
            self.restart(Change::Expired);
        } else {
            self.notice = error.to_string();
        }
    }

    pub(super) fn start(&mut self) {
        self.connect(None);
    }

    fn connect(&mut self, change: Option<(Change, Workspace)>) {
        let (Some(root), Some(handle)) = (self.root.clone(), self.handle.clone()) else {
            return;
        };
        self.busy = true;
        self.generation += 1;
        let updates = Updates {
            handle,
            generation: self.generation,
        };
        let saved = self.storage.flush();
        std::thread::spawn(move || {
            let restore = matches!(change, None | Some((Change::Profile, _)));
            let cleanup = match change {
                Some((Change::Logout, api)) => api.sign_out(),
                Some((Change::Expired, api)) => api.forget(),
                _ => Ok(()),
            };
            let _ = saved.wait();
            let result = if restore {
                Workspace::open(&root)
            } else {
                Workspace::anonymous(&root)
            };
            updates.update(move |s, _| {
                s.busy = false;
                match result {
                    Ok(api) => {
                        api.set_visible(s.visible);
                        s.api = Some(api);
                        if restore {
                            s.run(move |api, _| {
                                let user = match api.get("/auth/me") {
                                    Ok(v) => v,
                                    Err(e) if e.is::<client::Rejected>() => {
                                        return Ok(Box::new(|s| s.restart(Change::Expired)));
                                    }
                                    Err(e) => return Err(e),
                                };
                                Self::enter(api, &root, user)
                            });
                        } else if let Err(e) = cleanup {
                            s.notice = e.to_string();
                        }
                    }
                    Err(e) => s.notice = e.to_string(),
                }
            })
        });
    }

    pub(super) fn login(&mut self) {
        let Some(root) = self.root.clone() else {
            return;
        };
        let email = self.email.text.trim().to_owned();
        if !email.ends_with("@example.test") {
            self.notice = "Use a disposable @example.test account.".into();
            return;
        }
        let code = self.code.text.trim().to_owned();
        let verify = self.requested;
        self.run(move |api, _| {
            if !verify {
                api.post("/auth/email/request-code", json!({"email":email}))?;
                return Ok(Box::new(|s| s.requested = true));
            }
            let user = api.login(&email, &code)?;
            Self::enter(api, &root, user)
        });
    }

    fn enter(api: Workspace, root: &Path, user: Value) -> Result<Update> {
        let owner = id(&user["id"])?.to_owned();
        let teams = teams(&api)?;
        let home = api.account_home(root, &owner);
        profile::prepare_home(&home)?;
        let dark = profile::private_json(&home.join("dark.json")).unwrap_or(true);
        let previous = selection(&home).map(|s| s.0).unwrap_or_default();
        Ok(Box::new(move |s| {
            s.user = owner;
            s.home = Some(home);
            s.dark = dark;
            s.email = TextEdit::default();
            s.code = TextEdit::default();
            s.requested = false;
            s.set_membership(&user, teams);
            s.choose(&previous);
        }))
    }

    fn set_membership(&mut self, user: &Value, teams: Vec<Value>) {
        self.teams = teams;
        self.sample_team = self
            .teams
            .iter()
            .find(|t| user["email"] == "rune@example.test" && t["name"] == "Orbit Lab")
            .and_then(|t| t["id"].as_str())
            .map(str::to_owned);
    }

    fn choose(&mut self, previous: &str) {
        let team = self
            .teams
            .iter()
            .find(|t| t["id"] == previous)
            .or_else(|| self.teams.first())
            .and_then(|t| t["id"].as_str())
            .unwrap_or_default();
        self.select_team(team.to_owned());
    }

    pub(super) fn theme(&mut self) {
        self.dark = !self.dark;
        if let Some(home) = &self.home {
            self.persist(
                home.join("dark.json"),
                self.dark,
                "Theme could not be saved.",
            );
        }
    }

    pub(super) fn sign_out(&mut self) {
        self.restart(Change::Logout);
    }

    fn restart(&mut self, change: Change) {
        let Some(api) = self.api.take() else {
            return;
        };
        api.cancel();
        self.save();
        *self = Self {
            root: self.root.take(),
            storage: std::mem::take(&mut self.storage),
            handle: self.handle.take(),
            visible: self.visible,
            generation: self.generation + 1,
            dark: self.dark,
            ..Default::default()
        };
        self.connect(Some((change, api)));
    }

    pub(super) fn select_team(&mut self, team: String) {
        if !team.is_empty() && !self.teams.iter().any(|t| t["id"] == team) {
            return;
        }
        if !team.is_empty() && team == self.team {
            self.foreground(false);
            return;
        }
        let Some(api) = &self.api else {
            return;
        };
        let api = match api.select(&self.user, &team) {
            Ok(api) => api,
            Err(e) => return self.failed(e),
        };
        self.save();
        *self = Self {
            api: Some(api),
            storage: std::mem::take(&mut self.storage),
            root: self.root.take(),
            home: self.home.take(),
            handle: self.handle.take(),
            dark: self.dark,
            visible: self.visible,
            user: std::mem::take(&mut self.user),
            teams: std::mem::take(&mut self.teams),
            sample_team: self.sample_team.take(),
            team: team.clone(),
            generation: self.generation + 1,
            ..Default::default()
        };
        if team.is_empty() {
            self.notice = "Create a workspace in the reference client first.".into();
            return;
        }
        let Some(home) = self.home.clone() else {
            return;
        };
        let saved = self.storage.flush();
        self.run(move |api, _| {
            saved.wait()?;
            let rows = api.chats(&team)?;
            let previous = selection(&home)
                .filter(|item| item.0 == team)
                .map(|item| item.1);
            Ok(Box::new(move |s| {
                s.rows = rows;
                s.open_selected(previous.as_deref());
            }))
        });
    }

    fn open_selected(&mut self, previous: Option<&str>) {
        if let Some(sid) = self
            .rows
            .iter()
            .find(|row| row["sessionId"].as_str() == previous)
            .or_else(|| self.rows.first())
            .and_then(|row| row["sessionId"].as_str())
        {
            self.open(sid.to_owned());
        }
    }

    pub(super) fn foreground(&mut self, force: bool) {
        if !self.visible || self.checking {
            return;
        }
        if self.api.is_none() && !self.busy && self.root.is_some() && !self.notice.is_empty() {
            // A partially written or unavailable reference profile can recover.
            self.start();
            return;
        }
        let (Some(api), Some(root), Some(handle)) =
            (self.api.clone(), self.root.clone(), self.handle.clone())
        else {
            return;
        };
        self.checking = true;
        std::thread::spawn(move || {
            let same = api.same_profile(&root);
            handle.update(move |s, _| {
                if !s
                    .api
                    .as_ref()
                    .is_some_and(|current| current.same_scope(&api))
                {
                    return;
                }
                s.checking = false;
                // Even an active stream must retire immediately on server change.
                if !matches!(same, Ok(true)) {
                    return s.restart(Change::Profile);
                }
                if !s.visible || s.user.is_empty() {
                    return;
                }
                if force {
                    api.invalidate();
                }
                if !api.needs_refresh(s.chat["sessionId"].as_str()) {
                    return;
                }
                if s.busy || s.queue_busy {
                    s.refresh_pending = true;
                    return;
                }
                s.refresh();
            })
        });
    }

    fn refresh(&mut self) {
        let owner = self.user.clone();
        let team = self.team.clone();
        let sid = self.chat["sessionId"].as_str().map(str::to_owned);
        self.run(move |api, _| {
            let user = api.get("/auth/me")?;
            if user["id"] != owner {
                return Err(client::Rejected.into());
            }
            let membership = teams(&api)?;
            if !membership.iter().any(|t| t["id"] == team) {
                return Ok(Box::new(move |s| {
                    s.set_membership(&user, membership);
                    s.choose("");
                }));
            }
            let rows = api.chats(&team)?;
            let chat = match sid.filter(|sid| rows.iter().any(|r| r["sessionId"] == *sid)) {
                Some(sid) => Some(api.open_thread(&team, &sid)?),
                None => None,
            };
            Ok(Box::new(move |s| {
                s.set_membership(&user, membership);
                s.rows = rows;
                if let Some(chat) = chat {
                    s.settle(chat);
                } else {
                    s.save();
                    s.stop_intent = None;
                    s.chat = Value::Null;
                    s.edit = TextEdit::default();
                    s.attachment = None;
                    s.upload = None;
                    s.unconfirmed = None;
                    s.open_selected(None);
                }
            }))
        });
    }

    pub(super) fn open(&mut self, sid: String) {
        if self.busy || self.queue_busy {
            return;
        }
        let Some(home) = self.home.clone() else {
            return;
        };
        let saved = self.save();
        let team = self.team.clone();
        self.run(move |api, _| {
            saved.wait()?;
            let chat = api.open_thread(&team, &sid)?;
            let mut draft = storage::load(&home, &team, &sid)?;
            let unconfirmed = draft.unconfirmed.take();
            Ok(Box::new(move |s| {
                if s.chat["sessionId"] != sid {
                    s.stop_intent = None;
                }
                s.chat = chat;
                s.attachment = None;
                s.upload = None;
                s.unconfirmed = unconfirmed;
                s.edit = draft.restore();
                s.persist(
                    home.join("selection.json"),
                    (team, sid),
                    "Could not save the active conversation.",
                );
            }))
        });
    }
}
