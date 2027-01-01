use super::*;
use crate::{
    client::{BrowserLogin, Login},
    design::{self, Palette, label},
    i18n::tr,
};
use reqwest::Method;
use rune::{El, ScrollSpec, col, row, spacer, text_input};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

mod first_bot;
mod migration;
mod picture;
mod search;
mod sections;
#[cfg(test)]
pub(crate) use sections::probe::verify_sections;
mod security;
mod settings;
pub use settings::settings;
mod login;
pub use login::login;

#[derive(Default, Clone, Copy, PartialEq, Eq)]
enum Page {
    #[default]
    Profile,
    Devices,
    Credentials,
    Teams,
    General,
    Members,
    Preferences,
    Instructions,
    Memories,
    Computers,
    Usage,
    Providers,
    Archived,
}

#[derive(Default)]
pub struct Account {
    pub(crate) profile: Value,
    accounts: Vec<Value>,
    providers: Vec<(&'static str, String)>,
    challenge: Option<String>,
    recovery: bool,
    cancel: Option<Arc<AtomicBool>>,
    adding: bool,
    onboarding: bool,
    naming: bool,
    bot: first_bot::FirstBot,
    selected: Vec<String>,
    filter: TextEdit,
    page: Page,
    name: TextEdit,
    username: TextEdit,
    new_team: TextEdit,
    team_name: TextEdit,
    invite: TextEdit,
    role: Option<&'static str>,
    sessions: Vec<Value>,
    security: security::Security,
    sections: sections::Sections,
    invitations: Vec<Value>,
    discoverable: Vec<Value>,
    members: Vec<Value>,
    sent: Vec<Value>,
    confirm: Option<settings::Confirmation>,
    picture: Option<picture::Crop>,
    migration: Option<migration::Dialog>,
    dialog_epoch: u64,
    pub(crate) foreground: u64,
}
impl Account {
    pub(crate) fn leave_settings(&mut self) {
        self.filter = TextEdit::default();
        self.clear_dialogs();
    }

    pub(crate) fn clear_dialogs(&mut self) {
        self.dialog_epoch = self.dialog_epoch.wrapping_add(1);
        self.confirm = None;
        self.picture = None;
        self.migration = None;
    }

    pub(crate) fn dismiss_dialog(&mut self) -> bool {
        let open = self.confirm.is_some() || self.picture.is_some() || self.migration.is_some();
        if open {
            self.clear_dialogs();
        }
        open
    }

    pub fn onboarding(&self) -> bool {
        self.onboarding
    }

    fn first_name(&self) -> &str {
        let name = if self.name.text.trim().is_empty() {
            &self.username.text
        } else {
            &self.name.text
        };
        name.split_whitespace()
            .next()
            .unwrap_or_default()
            .split('@')
            .next()
            .unwrap_or_default()
    }

    pub(crate) fn set_profile(&mut self, profile: Value) {
        self.name = TextEdit::new(string(&profile["name"]));
        self.username = TextEdit::new(string(&profile["username"]));
        self.profile = profile;
    }
}

fn string(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn rows(api: &Workspace, path: &str, key: &str) -> Result<Vec<Value>> {
    let mut reply = api.get(path)?;
    let data = if key.is_empty() {
        &mut reply
    } else {
        reply.get_mut(key).context("Invalid workspace response")?
    };
    let items = data.as_array_mut().context("Invalid workspace response")?;
    for item in items.iter() {
        id(if key.is_empty() {
            &item["userInfo"]["id"]
        } else {
            &item["id"]
        })?;
    }
    Ok(std::mem::take(items))
}

fn fixture_email(email: &str) -> bool {
    email.strip_suffix("@example.test").is_some_and(|name| {
        !name.is_empty()
            && name.len() <= 64
            && name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.' | b'+'))
    })
}

impl State {
    pub(crate) fn validate_email(&self, email: &str) -> Result<()> {
        let api = self.api.as_ref().context("Connect to a server first")?;
        if api.fixture {
            ensure!(
                fixture_email(email),
                "Use a disposable @example.test account."
            );
        } else {
            ensure!(
                email.len() <= 254
                    && !email.chars().any(|c| c.is_control() || c.is_whitespace())
                    && email
                        .split_once('@')
                        .is_some_and(|(name, host)| !name.is_empty()
                            && !host.is_empty()
                            && !host.contains('@')),
                "Enter a valid email address."
            );
        }
        Ok(())
    }

    pub(crate) fn reset_account(&mut self) {
        self.save();
        self.leave_turn();
        if let Some(api) = self.api.as_mut() {
            api.clear_scope();
        }
        self.reset_windows();
        self.leave_code_workspace();
        self.close_code();
        platform::clear_notifications(self);
        *self = Self {
            root: self.root.take(),
            connection: std::mem::take(&mut self.connection),
            handle: self.handle.take(),
            api: self.api.take(),
            platform: std::mem::take(&mut self.platform),
            generation: self.generation + 1,
            dark: self.dark,
            ..Default::default()
        };
    }

    pub fn expire_session(&mut self) {
        self.reset_account();
        self.restore();
        self.notice = tr("Sign in again").into();
    }

    pub fn check_session(&mut self) {
        if self.user.is_empty() || self.account.adding {
            return;
        }
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let owner = self.user.clone();
        let root = self.root.clone();
        let generation = self.generation;
        self.account.foreground = self.account.foreground.wrapping_add(1);
        let foreground = self.account.foreground;
        std::thread::spawn(move || {
            if api.fixture
                && !root
                    .as_deref()
                    .is_some_and(|path| matches!(api.same_profile(path), Ok(true)))
            {
                handle.update(move |s, _| {
                    if s.generation == generation
                        && s.account.foreground == foreground
                        && s.user == owner
                    {
                        s.reset_account();
                        s.api = None;
                        s.start();
                    }
                });
                return;
            }
            let result = api.get("/auth/me").and_then(|profile| {
                let same = profile["id"] == owner;
                let teams = rows(&api, "/teams", "teams")?;
                Ok((same, teams))
            });
            handle.update(move |s, _| {
                if s.generation != generation
                    || s.user != owner
                    || s.account.foreground != foreground
                {
                    return;
                }
                match result {
                    Ok((true, teams))
                        if s.team.is_empty() || teams.iter().any(|t| t["id"] == s.team) =>
                    {
                        s.revalidate_team_settings(teams);
                        s.refresh_visible_workspace();
                    }
                    Ok(_) => {
                        s.reset_account();
                        s.restore();
                    }
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    Err(_) => s.notice = tr("Check your internet connection and try again.").into(),
                }
            })
        });
    }

    pub fn restore(&mut self) {
        self.run(|api, _| {
            let restored = match api.get("/auth/me") {
                Ok(profile) => Self::enter(&api, profile),
                Err(e) if client::session_expired(&e) => api
                    .forget_expired()
                    .and_then(|_| Self::sign_in_options(&api, false)),
                Err(e) => Err(e),
            };
            Ok(Box::new(move |s| match restored {
                Ok(apply) => {
                    s.connection.retry = None;
                    apply(s)
                }
                Err(e) => {
                    if !s.user.is_empty()
                        || !s.connection.retry_after(&e, std::time::Instant::now())
                    {
                        s.notice = e.to_string();
                    }
                }
            }))
        });
    }

    fn sign_in_options(api: &Workspace, adding: bool) -> Result<Update> {
        let accounts = rows(api, "/auth/accounts", "")?;
        let providers = api.providers().unwrap_or_default();
        Ok(Box::new(move |s| {
            s.account.accounts = accounts;
            s.account.providers = providers;
            s.account.adding = adding;
            s.focus_account_field("email");
        }))
    }

    fn focus_account_field(&self, field: &'static str) {
        if let Some(handle) = &self.handle {
            handle.update(move |_, tx| tx.focus_when_shown(field, false));
        }
    }

    fn enter(api: &Workspace, profile: Value) -> Result<Update> {
        let fixture = api.fixture;
        let owner = id(&profile["id"])?.to_owned();
        let teams = rows(api, "/teams", "teams")?;
        Ok(Box::new(move |s| {
            s.reset_account();
            s.user = owner;
            if fixture && profile["email"] == "rune@example.test" {
                s.sample_team = teams
                    .iter()
                    .find(|t| t["name"] == "Orbit Lab")
                    .map(|t| string(&t["id"]).to_owned());
            }
            s.account.set_profile(profile);
            s.teams = teams;
            if s.teams.is_empty() {
                s.account.onboarding = true;
                let first = s.account.first_name();
                s.account.new_team = TextEdit::new(if first.is_empty() {
                    tr("My Workspace").to_owned()
                } else {
                    tr("{name}'s Workspace").replace("{name}", first)
                });
                s.open_account();
            } else {
                s.restore_workspace();
            }
        }))
    }

    fn switch_account(&mut self, account_id: String) {
        if self.busy
            || self.queue_busy
            || !self
                .account
                .accounts
                .iter()
                .any(|a| a["userInfo"]["id"] == account_id)
        {
            return;
        }
        let key = account_id.clone();
        if self.on_primary(move |s| s.activate_account(key)) {
            return;
        }
        self.activate_account(account_id);
    }
    fn activate_account(&mut self, account_id: String) {
        if self.busy || self.queue_busy {
            return;
        }
        // Hide private data before a switch can change the active workspace cookie.
        self.reset_account();
        self.run(move |api, _| {
            if api.post(&format!("/auth/accounts/{account_id}"), json!({}))? != "switched" {
                let options = Self::sign_in_options(&api, false)?;
                return Ok(Box::new(move |s| {
                    options(s);
                    s.notice = tr("Sign in again").into()
                }));
            }
            let profile = api.get("/auth/me")?;
            ensure!(profile["id"] == account_id, "Unexpected account");
            Self::enter(&api, profile)
        })
    }

    pub(crate) fn add_account(&mut self) {
        if self.on_primary(State::add_account) || self.busy || self.queue_busy {
            return;
        }
        self.reset_account();
        self.run(|api, _| State::sign_in_options(&api, true));
    }

    pub fn sign_out(&mut self) {
        if self.on_primary(State::sign_out) || self.busy || self.queue_busy {
            return;
        }
        self.reset_account();
        self.run(|api, _| {
            api.sign_out()?;
            Ok(Box::new(|s| {
                s.reset_account();
                s.restore();
            }))
        })
    }
}

fn field(
    p: &Palette,
    edit: &TextEdit,
    key: &'static str,
    name: &'static str,
    access: fn(&mut State) -> &mut TextEdit,
) -> El {
    p.field(
        text_input(edit, design::font(14., 400.))
            .single_line()
            .key(key)
            .label(tr(name))
            .placeholder(tr(name), p.muted)
            .w_full()
            .h(38.)
            .py(9.)
            .px(12.)
            .color(p.ink)
            .fill(p.raised)
            .on_edit_opt(move |s: &mut State| if s.busy { None } else { Some(access(s)) }),
        false,
    )
}

fn account_choices(mut pane: El, s: &State, p: &Palette) -> El {
    for account in &s.account.accounts {
        let user = &account["userInfo"];
        let key = string(&user["id"]).to_owned();
        let name = string(&user["email"]);
        if key == s.user || account["active"] == true && s.account.adding {
            continue;
        }
        let row_key = format!("saved-account-{key}");
        pane = pane.child(
            p.button_raw(name, move |s| s.switch_account(key.clone()))
                .key(row_key)
                .w_full()
                .h(40.)
                .border(1., p.line),
        );
    }
    pane
}

impl State {
    pub(crate) fn viewing_credentials(&self) -> bool {
        self.nav.settings
            && self.account.page == Page::Credentials
            && !self.team.is_empty()
            && !self.account.onboarding
            && !self.user.is_empty()
            && !self.platform.suspended()
    }
}
