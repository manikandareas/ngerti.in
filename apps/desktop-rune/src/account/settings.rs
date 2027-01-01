use super::*;

pub(super) struct Confirmation {
    action: &'static str,
    title: String,
    method: Method,
    path: String,
    body: Option<Value>,
}

impl State {
    pub(super) fn revalidate_team_settings(&mut self, teams: Vec<Value>) {
        let role = |rows: &[Value]| {
            rows.iter()
                .find(|t| t["id"] == self.team)
                .map(|t| t["role"].clone())
        };
        let changed = role(&self.teams) != role(&teams);
        self.teams = teams;
        if !changed {
            return;
        }
        if let Some(api) = &self.api {
            api.invalidate_reads();
        }
        self.integrations = Default::default();
        self.productivity = Default::default();
        self.computer = Default::default();
        self.leave_code_workspace();
        if self.viewing_integrations() {
            self.open_integrations();
        } else if self.on_surface(&workspace::Surface::Board) {
            self.open_productivity();
        } else if self.on_surface(&workspace::Surface::Computer) {
            self.open_computer();
        } else if self.on_surface(&workspace::Surface::Code) {
            self.open_code_workspace();
        }
        let a = &mut self.account;
        a.sections = Default::default();
        a.members.clear();
        a.sent.clear();
        a.role = None;
        if a.page.is_section()
            || matches!(a.page, Page::General | Page::Members | Page::Credentials)
        {
            a.clear_dialogs();
            if !a
                .page
                .visible(self.teams.iter().find(|t| t["id"] == self.team))
            {
                a.page = Page::Profile;
            }
            if self.nav.settings {
                self.open_account();
            }
        }
    }

    pub fn clear_team_settings(&mut self) {
        let a = &mut self.account;
        a.clear_dialogs();
        a.security = Default::default();
        a.sections = Default::default();
        if matches!(a.page, Page::Providers | Page::Credentials) {
            a.page = Page::Profile;
        }
        a.onboarding = false;
        a.bot = first_bot::FirstBot::default();
        a.selected.clear();
        a.naming = false;
        a.filter = TextEdit::default();
        a.members.clear();
        a.sent.clear();
        a.team_name = TextEdit::default();
        a.invite = TextEdit::default();
        a.role = None;
    }

    pub fn open_preferences(&mut self) {
        self.account.page = Page::Preferences;
        self.open_settings();
    }

    pub fn open_memories(&mut self) {
        self.account.page = Page::Memories;
        self.open_settings();
    }
    pub fn open_instructions(&mut self) {
        self.account.page = Page::Instructions;
        self.open_settings();
    }

    pub fn open_computers(&mut self) {
        if !self.team.is_empty() && !self.busy && !self.queue_busy {
            self.account.page = Page::Computers;
            self.open_settings();
        }
    }

    pub fn open_members(&mut self) {
        self.account.page = Page::Members;
        self.open_settings();
    }

    pub fn open_team_settings(&mut self) {
        if !self.team.is_empty() {
            self.account.page = Page::General;
            self.open_settings();
        }
    }

    pub fn open_account(&mut self) {
        self.settings_page(if self.account.onboarding {
            Page::Teams
        } else {
            self.account.page
        });
    }

    pub(super) fn settings_page(&mut self, page: Page) {
        self.settings_target(page, None);
    }

    pub(super) fn settings_target(&mut self, page: Page, row: Option<&'static str>) {
        if self.busy || self.queue_busy {
            return;
        }
        if self.account.page == Page::Credentials || page == Page::Credentials {
            self.clear_website_access();
        }
        self.account.security = Default::default();
        self.account.sessions.clear();
        self.account.sections.navigate(page);
        self.account.page = page;
        self.nav.recording = None;
        self.account.clear_dialogs();
        self.notice.clear();
        if page == Page::Credentials {
            if row == Some("My credential activity") {
                self.open_login_history()
            } else {
                self.refresh_logins(None);
            }
            return;
        }
        if page == Page::Preferences {
            self.nav.automatic_titles = None;
            self.task_titles(None);
            return;
        }
        if page.is_section() {
            self.load_section(false);
            return;
        }
        let team = self.team.clone();
        let owner = self.user.clone();
        self.run(move |api, _| match page {
            Page::Profile => {
                let profile = api.get("/auth/me")?;
                ensure!(profile["id"] == owner, "Account changed");
                let accounts = rows(&api, "/auth/accounts", "")?;
                Ok(Box::new(move |s| {
                    s.account.set_profile(profile);
                    s.account.accounts = accounts;
                }))
            }
            Page::Devices => {
                let mut sessions = rows(&api, "/auth/sessions", "sessions")?;
                sessions.sort_by(|lhs, rhs| {
                    (rhs["current"] == true, string(&rhs["lastUsedAt"]))
                        .cmp(&(lhs["current"] == true, string(&lhs["lastUsedAt"])))
                });
                let status = security::load(&api)?;
                Ok(Box::new(move |s| {
                    s.account.sessions = sessions;
                    s.account.security = status;
                }))
            }
            Page::Teams => {
                let teams = rows(&api, "/teams", "teams")?;
                let mut invitations = rows(&api, "/invitations", "invitations")?;
                invitations
                    .retain(|v| pending_invitation(v) && !string(&v["team"]["name"]).is_empty());
                let discoverable = rows(&api, "/teams/discoverable", "teams")?;
                Ok(Box::new(move |s| {
                    s.teams = teams;
                    s.account.selected.clear();
                    s.account.invitations = invitations;
                    s.account.discoverable = discoverable;
                    if !team.is_empty() && !s.teams.iter().any(|t| t["id"] == team) {
                        s.reset_account();
                        s.restore();
                    }
                }))
            }
            Page::General | Page::Members => {
                let teams = rows(&api, "/teams", "teams")?;
                let Some(active) = teams.iter().find(|t| t["id"] == team) else {
                    return Ok(Box::new(|s| {
                        s.reset_account();
                        s.restore();
                    }));
                };
                let name = string(&active["name"]).to_owned();
                let (members, sent) = if page == Page::Members {
                    let members = rows(&api, &format!("/teams/{team}/members"), "members")?;
                    let sent = rows(&api, &format!("/teams/{team}/invitations"), "invitations")?;
                    (members, sent)
                } else {
                    (vec![], vec![])
                };
                Ok(Box::new(move |s| {
                    s.teams = teams;
                    s.account.team_name = TextEdit::new(name);
                    s.account.members = members;
                    s.account.sent = sent;
                }))
            }
            _ => unreachable!(),
        })
    }

    pub(super) fn update_settings(&mut self, method: Method, path: String, body: Option<Value>) {
        if self.busy || self.queue_busy {
            return;
        }
        self.account.confirm = None;
        let leaving = path == "/auth/accounts"
            || path.ends_with("/leave")
            || (method == Method::DELETE && path == format!("/teams/{}", self.team));
        self.run(move |api, _| {
            let reply = api.change(method, &path, body)?;
            Ok(Box::new(move |s| {
                if leaving {
                    s.reset_account();
                    s.restore();
                    return;
                }
                if path.ends_with("/invitations") {
                    s.account.invite = TextEdit::default();
                    s.account.role = None;
                }
                s.open_account();
                if reply["emailSent"] == false {
                    s.notice = tr("Invited, but no email went out").into()
                }
            }))
        });
    }

    fn save_profile(&mut self) {
        let a = &self.account;
        let data = json!({"name":a.name.text.trim(),"username":a.username.text.trim(),"avatarURL":string(&a.profile["avatarURL"])});
        self.update_settings(Method::PATCH, "/auth/me".into(), Some(data))
    }

    fn join_workspace(&mut self, path: String, data: Value) {
        self.join_workspaces(vec![path], data)
    }

    fn join_workspaces(&mut self, paths: Vec<String>, data: Value) {
        if paths.is_empty() || self.busy || self.queue_busy {
            return;
        }
        self.account.selected.clear();
        let created = paths[0] == "/teams";
        self.run(move |api, _| {
            let mut first = None;
            for path in paths {
                let reply = match api.post(&path, data.clone()) {
                    Ok(reply) => reply,
                    Err(e) if client::session_expired(&e) => return Err(e),
                    Err(e) => {
                        // Some joins may have succeeded. Refresh before another explicit selection.
                        return Ok(Box::new(move |s| {
                            s.open_account();
                            s.notice = e.to_string();
                        }));
                    }
                };
                let team_id = if path.ends_with("/accept") {
                    &reply["invitation"]["teamId"]
                } else {
                    &reply["team"]["id"]
                };
                first.get_or_insert(id(team_id)?.to_owned());
            }
            let team = first.context("Missing workspace")?;
            let teams = rows(&api, "/teams", "teams")?;
            ensure!(
                teams.iter().any(|t| t["id"] == team),
                "Workspace not available. Refresh your teams."
            );
            Ok(Box::new(move |s| {
                s.account.new_team = TextEdit::default();
                s.account.invitations.clear();
                s.account.discoverable.clear();
                s.teams = teams;
                s.close_settings();
                s.finish_join(team, created);
            }))
        })
    }

    fn create_team(&mut self) {
        let name = self.account.new_team.text.trim();
        if valid_team_name(name) && self.account.profile["canCreateTeam"] != false {
            self.join_workspace("/teams".into(), json!({"name":name}))
        }
    }

    fn rename_team(&mut self) {
        let name = self.account.team_name.text.trim();
        if valid_team_name(name) {
            self.update_settings(
                Method::PATCH,
                format!("/teams/{}", self.team),
                Some(json!({"name":name})),
            );
        }
    }

    fn invite_member(&mut self) {
        let email = self.account.invite.text.trim().to_ascii_lowercase();
        if let Err(err) = self.validate_email(&email) {
            self.notice = err.to_string();
            return;
        }
        let role = self.account.role.unwrap_or("EDITOR");
        self.update_settings(
            Method::POST,
            format!("/teams/{}/invitations", self.team),
            Some(json!({"inviteeEmail":email,"role":role})),
        )
    }
}

fn valid_team_name(name: &str) -> bool {
    // The workspace API's length limit is in UTF-16 code units.
    (1..=80).contains(&name.trim().encode_utf16().count())
}

fn pending_invitation(invite: &Value) -> bool {
    invite["acceptedAt"].is_null() && invite["rejectedAt"].is_null()
}

pub(super) fn panel() -> El {
    col().w_full().min_w(0.).gap(12.)
}

pub(super) fn heading(name: &'static str, p: &Palette) -> El {
    label(tr(name), 16., 600., p.ink).wrap()
}

pub(super) fn item(title: &str, subtitle: &str, p: &Palette) -> El {
    row().w_full().center_y().gap(6.).py(6.).child(
        col()
            .grow(1.)
            .min_w(0.)
            .gap(3.)
            .child(label(title, 14., 500., p.ink).wrap())
            .child(label(subtitle, 12., 400., p.muted).wrap()),
    )
}

pub(super) fn confirm(
    p: &Palette,
    action: &'static str,
    title: String,
    method: Method,
    path: String,
    body: Option<Value>,
) -> El {
    p.button(action, move |s| {
        if !s.busy {
            s.account.confirm = Some(Confirmation {
                action,
                title: title.clone(),
                method: method.clone(),
                path: path.clone(),
                body: body.clone(),
            });
        }
    })
}

fn profile(s: &State, p: &Palette) -> El {
    let a = &s.account;
    let dirty = a.name.text.trim() != string(&a.profile["name"])
        || a.username.text.trim() != string(&a.profile["username"]);
    let pane = panel()
        .child(picture::picker(s, p, None))
        .child(item(tr("Email"), string(&a.profile["email"]), p))
        .child(label(tr("Display name"), 13., 500., p.secondary))
        .child(
            field(p, &a.name, "display-name", "Display name", |s| {
                &mut s.account.name
            })
            .on_submit(|s: &mut State, _| s.save_profile()),
        )
        .child(label(tr("Username"), 13., 500., p.secondary))
        .child(
            field(p, &a.username, "username", "Username", |s| {
                &mut s.account.username
            })
            .on_submit(|s: &mut State, _| s.save_profile()),
        )
        .child(p.primary(
            "Save changes",
            !s.busy
                && dirty
                && !a.name.text.trim().is_empty()
                && !a.username.text.trim().is_empty(),
            State::save_profile,
        ))
        .child(heading("Signed in on this computer", p).key("account-heading"));
    let mut pane = account_choices(pane, s, p).child(
        p.button("Add an account", State::add_account)
            .key("add-account"),
    );
    if a.accounts.len() > 1 {
        pane = pane.child(
            confirm(
                p,
                "Log out of all accounts",
                tr("Log out of all accounts").into(),
                Method::DELETE,
                "/auth/accounts".into(),
                None,
            )
            .key("logout-all"),
        );
    }
    pane
}

// As in the web client, never echo the raw app name or user agent in security prompts.
fn session_device(session: &Value) -> &'static str {
    match string(&session["client"])
        .split('/')
        .next()
        .unwrap_or_default()
    {
        "ngertiin-desktop" => "Ngertiin Desktop",
        "ngertiin-ios" => tr("Ngertiin for iOS"),
        "ngertiin-android" => tr("Ngertiin for Android"),
        "ngertiin-cli" => "Ngertiin CLI",
        "Ngertiin workspace" => "Ngertiin",
        _ => {
            let agent = string(&session["userAgent"]);
            for (marker, name) in [
                ("Edg/", "Edge"),
                ("Firefox/", "Firefox"),
                ("Chrome/", "Chrome"),
                ("Safari/", "Safari"),
            ] {
                if agent.contains(marker) {
                    return name;
                }
            }
            tr("Unknown device")
        }
    }
}

fn devices(s: &State, p: &Palette) -> El {
    let mut pane = panel()
        .child(security::panel(s, p))
        .child(heading("Signed-in devices", p));
    for session in &s.account.sessions {
        let name = session_device(session);
        let date = string(&session["lastUsedAt"])
            .get(..16)
            .unwrap_or_default()
            .replace('T', " ");
        let info = [
            string(&session["city"]),
            string(&session["country"]),
            &date,
            "UTC",
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
        let device = item(name, &info, p).child(if session["current"] == true {
            label(tr("This device"), 13., 500., p.muted)
        } else {
            confirm(
                p,
                "Sign out",
                tr("Sign out {device}").replace("{device}", name),
                Method::DELETE,
                format!("/auth/sessions/{}", string(&session["id"])),
                None,
            )
        });
        pane = pane.child(device);
    }
    if s.account.sessions.iter().any(|d| d["current"] == false) {
        pane = pane.child(confirm(
            p,
            "Sign out all other devices",
            tr("Sign out all other devices").into(),
            Method::DELETE,
            "/auth/sessions".into(),
            None,
        ));
    }
    pane
}

fn role_label(value: &Value) -> &'static str {
    match value.as_str() {
        Some("ADMINISTRATOR") => tr("Admin"),
        Some("EDITOR") => tr("Editor"),
        Some("VIEWER") => tr("Viewer"),
        _ => "",
    }
}

fn teams(s: &State, p: &Palette) -> El {
    let a = &s.account;
    let mut pane = panel();
    for team in &s.teams {
        let key = string(&team["id"]).to_owned();
        let mut line = item(&s.team_label(team), role_label(&team["role"]), p);
        if key == s.team {
            line = line.child(label(tr("Selected"), 13., 500., p.muted));
        } else {
            line = line.child(p.button("Open", move |s| {
                if !s.busy && !s.queue_busy {
                    s.close_settings();
                    s.select_team(key.clone())
                }
            }));
        }
        pane = pane.child(line);
    }
    pane = pane.child(heading("Invitations", p));
    if a.invitations.is_empty() && !s.busy {
        pane = pane.child(label(tr("No pending invitations."), 13., 400., p.muted));
    }
    for invite in &a.invitations {
        let key = string(&invite["id"]).to_owned();
        let name = string(&invite["team"]["name"]);
        let path = format!("/invitations/{key}/accept");
        pane = pane.child(
            item(name, role_label(&invite["role"]), p)
                .child(confirm(
                    p,
                    "Reject",
                    format!("{} · {name}", tr("Reject")),
                    Method::POST,
                    format!("/invitations/{key}/reject"),
                    Some(json!({})),
                ))
                .child(
                    p.button("Accept", move |s| s.join_workspace(path.clone(), json!({})))
                        .fill(p.selected),
                ),
        );
    }
    for team in &a.discoverable {
        let path = format!("/teams/discoverable/{}/join", string(&team["id"]));
        pane = pane.child(
            item(string(&team["name"]), tr("Join a team"), p).child(
                p.button("Join", move |s| s.join_workspace(path.clone(), json!({})))
                    .fill(p.selected),
            ),
        );
    }
    if a.profile["canCreateTeam"] != false {
        pane = pane
            .child(heading("Create a team", p))
            .child(
                field(p, &a.new_team, "new-team", "Workspace name", |s| {
                    &mut s.account.new_team
                })
                .on_submit(|s: &mut State, _| s.create_team()),
            )
            .child(p.primary(
                "Create workspace",
                !s.busy && valid_team_name(&a.new_team.text),
                State::create_team,
            ));
    }
    pane
}

fn general(s: &State, p: &Palette, team: &Value) -> El {
    let a = &s.account;
    let mut pane = panel()
        .child(picture::picker(s, p, Some(team)))
        .child(item(string(&team["name"]), role_label(&team["role"]), p))
        .child(
            item(tr("Team ID"), &s.team, p).child(p.button_base(tr("Copy")).on_press(
                |s: &mut State, tx: &mut rune::Tx| {
                    tx.copy(s.team.clone());
                },
            )),
        );
    if matches!(team["role"].as_str(), Some("ADMINISTRATOR" | "EDITOR")) {
        pane = pane
            .child(
                field(p, &a.team_name, "team-name", "Workspace name", |s| {
                    &mut s.account.team_name
                })
                .on_submit(|s: &mut State, _| s.rename_team()),
            )
            .child(p.primary(
                "Save changes",
                !s.busy
                    && valid_team_name(&a.team_name.text)
                    && a.team_name.text.trim() != string(&team["name"]),
                State::rename_team,
            ));
    } else {
        pane = pane.child(
            label(
                tr("Only administrators and editors can change the name or icon."),
                13.,
                400.,
                p.muted,
            )
            .wrap(),
        );
    }
    if team["role"] == "ADMINISTRATOR" {
        pane = pane.child(
            row().child(
                p.button("Audit log", State::open_team_audit)
                    .border(1., p.line),
            ),
        );
        let shared = team["bindingShareDefault"] == "team";
        let action = if shared { "Disable" } else { "Enable" };
        pane = pane.child(
            item(
                tr("Share new connections with everyone in the team"),
                tr(if shared { "On" } else { "Off" }),
                p,
            )
            .child(confirm(
                p,
                action,
                format!(
                    "{} · {}",
                    tr(action),
                    tr("Share new connections with everyone in the team")
                ),
                Method::PUT,
                format!("/teams/{}/binding-share-default", s.team),
                Some(json!({"share": if shared { "private" } else { "team" }})),
            )),
        );
        let settings = [
            (
                "Allow personal computers",
                "personal-computers",
                "allowed",
                team["allowPersonalComputers"].as_bool(),
            ),
            (
                "Workspace discovery",
                "allowed-email-domains",
                "enabled",
                team["allowedEmailDomains"]
                    .as_array()
                    .map(|v| !v.is_empty()),
            ),
        ];
        for (name, route, key, active) in settings {
            if let Some(active) = active {
                let action = if active { "Disable" } else { "Enable" };
                let title = format!("{} · {}", tr(action), tr(name));
                pane = pane.child(
                    item(tr(name), tr(if active { "On" } else { "Off" }), p).child(confirm(
                        p,
                        action,
                        title,
                        Method::PUT,
                        format!("/teams/{}/{route}", s.team),
                        Some(json!({(key):!active})),
                    )),
                );
            }
        }
    }
    pane = pane
        .child(migration::controls(p, team))
        .child(heading("Danger zone", p));
    if team["isOwner"] == true {
        let question = tr("Delete {name}? Every member will lose access to the workspace.")
            .replace("{name}", &format!("{} ({})", string(&team["name"]), s.team));
        pane = pane.child(
            item(
                tr("Delete workspace"),
                tr("Deletes this workspace for every member."),
                p,
            )
            .child(
                confirm(
                    p,
                    "Delete workspace",
                    question,
                    Method::DELETE,
                    format!("/teams/{}", s.team),
                    None,
                )
                .border(1., p.danger),
            ),
        );
    } else if team["isOwner"] == false {
        let question = tr("Leave {name}? You'll lose access to this workspace until someone invites you back. Computers you share here stop being shared, so teammates' chats on them stop working, and the computers you added from Ngertiin here go to the team owner.").replace("{name}", string(&team["name"]));
        pane = pane.child(confirm(
            p,
            "Leave workspace",
            question,
            Method::POST,
            format!("/teams/{}/leave", s.team),
            Some(json!({})),
        ));
    }
    pane
}

fn members(s: &State, p: &Palette, team: &Value) -> El {
    const ROLES: [(&str, &str); 3] = [
        ("VIEWER", "Viewer"),
        ("EDITOR", "Editor"),
        ("ADMINISTRATOR", "Admin"),
    ];
    let a = &s.account;
    let mut pane = panel();
    let admin = team["role"] == "ADMINISTRATOR"
        && a.members
            .iter()
            .any(|m| m["id"] == s.user && m["role"] == "ADMINISTRATOR");
    if admin {
        let mut role_buttons = row().w_full().center_y().gap(4.);
        for (role, name) in ROLES {
            let choice = p.button(name, move |s| s.account.role = Some(role));
            role_buttons = role_buttons.child(if a.role.unwrap_or("EDITOR") == role {
                choice.fill(p.selected)
            } else {
                choice
            });
        }
        pane = pane
            .child(heading("Invite member", p))
            .child(
                field(p, &a.invite, "invite-email", "Email", |s| {
                    &mut s.account.invite
                })
                .on_submit(|s: &mut State, _| s.invite_member()),
            )
            .child(role_buttons)
            .child(p.primary(
                "Invite",
                !s.busy && !a.invite.text.trim().is_empty(),
                State::invite_member,
            ));
    }
    for member in &a.members {
        let name = string(&member["name"]);
        pane = pane.child(item(name, string(&member["email"]), p).child(label(
            role_label(&member["role"]),
            13.,
            500.,
            p.muted,
        )));
        if admin && member["id"] != s.user && member["id"] != team["ownerID"] {
            let path = format!("/teams/{}/members/{}", s.team, string(&member["id"]));
            let mut actions = row().w_full().center_y().gap(4.);
            for (role, title) in ROLES {
                if member["role"] == role {
                    continue;
                }
                actions = actions.child(confirm(
                    p,
                    title,
                    format!("{name} → {}", tr(title)),
                    Method::PATCH,
                    path.clone(),
                    Some(json!({"role":role})),
                ));
            }
            pane = pane.child(actions.child(confirm(
                p,
                "Remove",
                format!("{} · {name}", tr("Remove")),
                Method::DELETE,
                path,
                None,
            )));
        }
    }
    for invite in a.sent.iter().filter(|item| pending_invitation(item)) {
        let email = string(&invite["inviteeEmail"]);
        let mut line = item(email, tr("Pending"), p);
        if admin {
            let path = format!("/teams/{}/invitations/{}", s.team, string(&invite["id"]));
            let title = tr("Cancel invitation for {email}?").replace("{email}", email);
            line = line
                .child(confirm(
                    p,
                    "Cancel",
                    title,
                    Method::DELETE,
                    path.clone(),
                    None,
                ))
                .child(p.button("Resend email", move |s| {
                    s.update_settings(Method::POST, format!("{path}/resend"), Some(json!({})))
                }));
        }
        pane = pane.child(line);
    }
    pane
}

fn onboarding(s: &State, p: &Palette) -> El {
    if let Some(screen) = first_bot::screen(s, p) {
        return screen;
    }
    let a = &s.account;
    let may_create = a.profile["canCreateTeam"] != false;
    let can_join = !a.invitations.is_empty() || !a.discoverable.is_empty();
    let mut pane = panel().max_w(488.).child(p.login_artwork(false, false));
    if !s.teams.is_empty() {
        pane = pane.child(teams(s, p));
    } else if can_join && !a.naming {
        let title = tr("Hi {name}. Choose your teams.").replace("{name}", a.first_name());
        let subtitle = tr("Select one or more workspaces to join with {email}.")
            .replace("{email}", string(&a.profile["email"]));
        pane = pane
            .child(label(&title, 25., 600., p.ink).wrap())
            .child(label(&subtitle, 14., 400., p.secondary).wrap());
        let invited = a.invitations.iter().map(|v| {
            (
                string(&v["team"]["name"]),
                role_label(&v["role"]),
                format!("/invitations/{}/accept", string(&v["id"])),
            )
        });
        let offered = a
            .discoverable
            .iter()
            .filter(|team| !a.invitations.iter().any(|v| v["teamId"] == team["id"]))
            .map(|v| {
                (
                    string(&v["name"]),
                    tr("Join a team"),
                    format!("/teams/discoverable/{}/join", string(&v["id"])),
                )
            });
        for (name, role, path) in invited.chain(offered) {
            let selected = a.selected.contains(&path);
            pane = pane.child(
                item(name, role, p).child(
                    p.button(if selected { "Selected" } else { "Join" }, move |s| {
                        if s.busy {
                            return;
                        }
                        let choices = &mut s.account.selected;
                        if let Some(i) = choices.iter().position(|v| v == &path) {
                            choices.remove(i);
                        } else {
                            choices.push(path.clone());
                        }
                    })
                    .a11y_selected(selected),
                ),
            );
        }
        pane = pane.child(
            p.primary("Continue", !s.busy && !a.selected.is_empty(), |s| {
                s.join_workspaces(s.account.selected.clone(), json!({}))
            }),
        );
        if may_create {
            pane = pane.child(p.button("Create a new workspace instead", |s| {
                s.account.naming = true
            }));
        }
    } else if may_create && (!s.busy || a.naming) {
        let title = if a.first_name().is_empty() {
            tr("Let’s put your team on the map.").into()
        } else {
            tr("Hi {name}. Let’s put your team on the map.").replace("{name}", a.first_name())
        };
        let hint = tr(
            "Your Bots, Tasks and teammates all show up in one place. Give it a name. You can change it later.",
        );
        pane = pane
            .child(label(&title, 25., 600., p.ink).wrap())
            .child(label(hint, 14., 400., p.secondary).wrap())
            .child(
                field(p, &a.new_team, "new-team", "Workspace name", |s| {
                    &mut s.account.new_team
                })
                .on_submit(|s: &mut State, _| s.create_team()),
            )
            .child(p.primary(
                "Create workspace",
                !s.busy && valid_team_name(&a.new_team.text),
                State::create_team,
            ));
        if can_join {
            pane = pane.child(p.button("Back", |s| s.account.naming = false));
        }
    } else {
        pane = pane.child(heading(
            if s.busy {
                "Loading…"
            } else {
                "No pending invitations."
            },
            p,
        ));
    }
    pane = pane.child(
        row()
            .w_full()
            .child(p.button("Sign out", State::sign_out))
            .child(spacer())
            .child(p.button("Refresh", State::open_account)),
    );
    col()
        .w_full()
        .grow(1.)
        .min_h(0.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .window_drag()
        .child(col().w_full().grow(1.).center().padding(24.).child(pane))
}

fn navigation(
    p: &Palette,
    title: &'static str,
    icon: &'static str,
    active: bool,
    click: impl Fn(&mut State) + 'static,
) -> El {
    row()
        .w_full()
        .h(32.)
        .radius(8.)
        .px(8.)
        .gap(10.)
        .center_y()
        .role("button")
        .label(tr(title))
        .a11y_selected(active)
        .focusable(true)
        .focus_ring(2., -1., p.focus)
        .cursor(rune::Cursor::Pointer)
        .fill(if active {
            p.selected
        } else {
            rune::Color::TRANSPARENT
        })
        .hover_fill(p.hover)
        .press(p.selected)
        .child(design::icon(icon, 16., p.secondary))
        .child(
            label(
                tr(title),
                13.5,
                500.,
                if active { p.ink } else { p.secondary },
            )
            .max_lines(1)
            .min_w(0.),
        )
        .on_press(click)
}

pub fn settings(s: &State, p: &Palette, width: f32) -> El {
    let compact = width < 640.;
    let a = &s.account;
    if a.onboarding {
        return onboarding(s, p);
    }
    let filter = text_input(&a.filter, design::font(13., 400.))
        .single_line()
        .key("settings-search")
        .label(tr("Search settings"))
        .placeholder(tr("Search…"), p.muted)
        .color(p.ink)
        .grow(1.)
        .min_w(0.)
        .h(26.)
        .py(4.)
        .on_edit(|s: &mut State| &mut s.account.filter)
        .on_submit(|s: &mut State, _| search::first(s));
    let mut rail = col()
        .w(254.)
        .max_w_frac(if compact { 0.9 } else { 0.31 })
        .h_full()
        .gap(5.)
        .px(10.)
        .py(4.)
        .child(rune::el().h(30.).w_full().window_drag())
        .child(navigation(
            p,
            "Back to app",
            "chevron-left",
            false,
            State::close_settings,
        ))
        .child(
            row()
                .w_full()
                .h(28.)
                .radius(14.)
                .gap(6.)
                .px(10.)
                .center_y()
                .fill(p.hover)
                .border(1., p.line)
                .focus_within_ring(1., 0., p.focus)
                .child(design::icon("search", 14., p.muted))
                .child(filter)
                .child(if a.filter.text.is_empty() {
                    label("/", 12., 400., p.muted)
                } else {
                    p.icon_button("x", "Clear search", |s| {
                        s.account.filter = TextEdit::default()
                    })
                }),
        );
    let mut title = "Settings";
    let team = s.teams.iter().find(|t| t["id"] == s.team);
    let mut list = col()
        .w_full()
        .grow(1.)
        .min_h(0.)
        .gap(4.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    let mut last = "";
    let query = a.filter.text.trim().to_lowercase();
    for &(section, page, name, glyph) in search::LINKS {
        if !page.visible(team) {
            continue;
        }
        let active = a.page == page;
        if active {
            title = name;
        }
        let Some(matches) = search::matches(page, name, &query, team) else {
            continue;
        };
        if section != last {
            list = list
                .child(rune::el().key(format!("spacing-{section}")).h(14.))
                .child(label(tr(section), 12., 500., p.muted).key(section).px(8.));
            last = section;
        }
        let first = matches.first().copied();
        list = list.child(
            navigation(p, name, glyph, active, move |s| {
                search::select(s, page, first)
            })
            .key(format!("settings-link-{name}")),
        );
        for row in matches {
            list = list.child(search::hit(p, page, row));
        }
    }
    if last.is_empty() {
        list = list.child(label(tr("No matches"), 13., 400., p.muted).padding(8.));
    }
    rail = rail.child(p.scrollbar(list)).child(navigation(
        p,
        "Sign out",
        "log-out",
        false,
        State::sign_out,
    ));
    let body = if let Some(crop) = &a.picture {
        picture::editor(p, crop, s.busy)
    } else if let Some(dialog) = &a.migration {
        migration::review(s, p, dialog)
    } else if let Some(confirm) = &a.confirm {
        panel()
            .child(label(&confirm.title, 16., 600., p.ink).wrap())
            .child(
                row()
                    .gap(10.)
                    .child(p.button("Cancel", |s| s.account.confirm = None))
                    .child(p.primary(confirm.action, !s.busy, |s| {
                        if let Some(c) = s.account.confirm.take() {
                            s.update_settings(c.method, c.path, c.body)
                        }
                    })),
            )
    } else {
        match a.page {
            Page::Profile => profile(s, p),
            Page::Devices => devices(s, p),
            Page::Credentials => crate::computer::credentials(s, p, panel()),
            Page::Teams => teams(s, p),
            Page::General => team.map_or_else(panel, |t| general(s, p, t)),
            Page::Members => team.map_or_else(panel, |t| members(s, p, t)),
            Page::Preferences => {
                workspace::preferences(s, p, width < 480. || (640.0..810.0).contains(&width))
            }
            _ => sections::render(s, p, team),
        }
    };
    let content = panel()
        .max_w(616.)
        .py(24.)
        .child(
            row()
                .w_full()
                .center_y()
                .child(label(tr(title), 23., 600., p.ink).wrap().min_w(0.))
                .child(spacer())
                .child(if a.page == Page::Preferences {
                    rune::el()
                } else if s.busy {
                    label(tr("Loading…"), 13., 400., p.muted)
                } else {
                    p.icon_button("refresh-cw", "Refresh", |s| s.settings_page(s.account.page))
                }),
        )
        .child(body);
    let viewport = col()
        .key(format!("settings-{}", a.page as u8))
        .w_full()
        .grow(1.)
        .min_h(0.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .center_y()
        .px(if compact { 12. } else { 24. })
        .child(content);
    if compact {
        let mut sheet = col()
            .w_full()
            .grow(1.)
            .min_h(0.)
            .padding(6.)
            .child(
                row()
                    .w_full()
                    .center_y()
                    .gap(6.)
                    .h(40.)
                    .window_drag()
                    .child(rune::el().w(68. / s.platform.zoom()))
                    .child(p.icon_button("chevron-left", "Back to app", State::close_settings))
                    .child(
                        p.icon_button("panel-left", "Settings", |s| s.nav.drawer = true)
                            .key("settings-navigation"),
                    )
                    .child(label(tr(title), 14., 500., p.ink).min_w(0.).max_lines(1)),
            )
            .child(p.sheet_style(p.scrollbar(viewport)));
        if s.nav.drawer {
            sheet = sheet.child(
                rune::el()
                    .pin(Some(0.), Some(0.), Some(0.), Some(0.))
                    .fill(rune::Color::BLACK.alpha(0.22))
                    .child(design::panel(
                        rail.fill(p.canvas)
                            .modal(true, |s: &mut State| s.nav.drawer = false),
                    )),
            );
        }
        return sheet;
    }
    row()
        .w_full()
        .grow(1.)
        .min_h(0.)
        .py(8.)
        .child(rail)
        .child(
            p.sheet_style(
                col()
                    .grow(1.)
                    .min_w(0.)
                    .h_full()
                    .child(rune::el().h(20.).w_full().window_drag())
                    .child(p.scrollbar(viewport)),
            ),
        )
        .child(rune::el().w(8.))
}

#[test]
fn account_metadata_is_safe_to_offer() {
    assert!(!valid_team_name("   "));
    assert!(valid_team_name(&"🪴".repeat(40)));
    assert!(!valid_team_name(&"🪴".repeat(41)));
    assert!(pending_invitation(&json!({"role":"EDITOR"})));
    assert!(!pending_invitation(&json!({"acceptedAt":"2027-01-01"})));
    assert!(!pending_invitation(&json!({"rejectedAt":"2027-01-01"})));
    assert_eq!(
        session_device(&json!({"client":"ngertiin-cli/1.2.3"})),
        "Ngertiin CLI"
    );
    assert_eq!(
        session_device(&json!({"client":"Unknown caller: share a code"})),
        tr("Unknown device")
    );
}

#[test]
fn compact_settings_keeps_navigation_and_icons_accessible() {
    let mut s = State::default();
    crate::scene(&mut s);
    s.platform.set_zoom(200);
    s.account.page = Page::Preferences;
    s.nav.settings = true;
    let mut rt = rune::Runtime::new(s, crate::view::render, (720., 500.), rune::Env::default());
    rt.frame(0.);
    rt.frame(0.5);
    let (x, y) = rt.find("settings-navigation").unwrap();
    let icons: Vec<_> = rt
        .elements()
        .into_iter()
        .filter(|e| e.key.as_deref().is_some_and(|k| k.starts_with("app-icon-")))
        .collect();
    assert_eq!(icons.len(), 16);
    for icon in icons {
        let [left, _, width, height] = icon.rect;
        assert!(
            width >= 24. && height >= 24. && left >= 0. && left + width <= rt.viewport().0,
            "{:?}",
            icon.rect
        );
    }
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.1);
    assert!(rt.find("settings-search").is_some());
}
