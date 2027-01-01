use super::*;
use rune::{SecretInput, secret_input};
use settings::{confirm, heading, item, panel};

mod knowledge;
mod machines;
mod providers;
mod usage;

impl Page {
    pub(super) fn is_section(self) -> bool {
        matches!(
            self,
            Self::Instructions
                | Self::Memories
                | Self::Computers
                | Self::Usage
                | Self::Providers
                | Self::Archived
        )
    }

    pub(super) fn visible(self, team: Option<&Value>) -> bool {
        match self {
            Self::Profile | Self::Devices | Self::Teams | Self::Preferences => true,
            Self::Providers => team.is_some_and(|t| t["role"] == "ADMINISTRATOR"),
            _ => team.is_some(),
        }
    }

    pub(super) fn keywords(self) -> &'static [&'static str] {
        match self {
            Self::Profile => &["Profile picture", "Name", "Username", "Email", "Log out"],
            Self::Preferences => &[
                "Appearance",
                "Theme",
                "Language",
                "App icon",
                "Notifications",
                "Tasks and messages",
                "System notifications",
                "Message previews",
                "While working",
                "Text suggestions",
                "Prompt link previews",
                "Confirm before discarding a draft",
                "Open automatically",
                "Changes after a turn",
                "Newly linked pull requests",
                "New subagents",
                "Send message",
                "Automatic task titles",
                "Code shortcuts",
                "Read selection aloud",
                "Working tasks",
                "Activity",
                "Voice input",
                "Edit last queued message",
                "Keyboard shortcuts",
            ],
            Self::Devices => &[
                "Sign-in",
                "Signed-in devices",
                "Two-factor authentication",
                "Passkeys",
            ],
            Self::Credentials => &[
                "Website logins",
                "Add credential",
                "My credential activity",
                "Revoke",
            ],
            Self::Instructions => &["Personal instructions", "Team instructions"],
            Self::Computers => &[
                "Personal computers",
                "This computer",
                "Install updates automatically",
                "Manage access",
            ],
            Self::Usage => &["Cost", "Tokens", "Limits", "Token usage"],
            Self::Providers => &["API keys"],
            Self::General => &[
                "Name",
                "Workspace icon",
                "Team ID",
                "Share new connections with everyone in the team",
                "Data migration",
                "Import ZIP into a new team",
                "Export ZIP",
                "Delete workspace",
                "Audit log",
                "Allowed email domains",
                "New connections",
                "Leave workspace",
            ],
            Self::Teams => &["Invitations", "Create workspace"],
            _ => &[],
        }
    }
}

#[derive(Default, Clone, Copy)]
struct Query {
    workspace: bool,
    removed: bool,
    usage: usage::Usage,
}
impl Query {
    fn scope(self) -> &'static str {
        if self.workspace { "team" } else { "personal" }
    }
}

#[derive(Default)]
struct Editor {
    // None is a closed editor, an empty identifier is a new record.
    target: Option<String>,
    title: TextEdit,
    content: TextEdit,
    base: TextEdit,
    key: SecretInput,
    provider: usize,
}

#[derive(Default)]
pub(super) struct Sections {
    page: Option<Page>,
    query: Query,
    data: Value,
    filter: TextEdit,
    edit: Editor,
    access: Option<machines::Access>,
    detail: Option<Value>,
}

impl Sections {
    pub(super) fn instruction_scope(&mut self, workspace: bool) {
        self.navigate(Page::Instructions);
        self.query.workspace = workspace;
        self.filter = TextEdit::default();
    }
    pub(super) fn navigate(&mut self, page: Page) {
        if self.page != Some(page) {
            *self = Self {
                page: Some(page),
                ..Default::default()
            };
        } else {
            self.edit = Default::default();
            self.detail = None;
            self.access = None;
        }
    }

    fn matches(&self, values: &[&str]) -> bool {
        let needle = self.filter.text.trim().to_lowercase();
        needle.is_empty() || values.iter().any(|v| v.to_lowercase().contains(&needle))
    }
}

fn list<'a>(data: &'a Value, key: &str) -> &'a [Value] {
    data[key].as_array().map(Vec::as_slice).unwrap_or_default()
}

fn page_path(base: String, cursor: Option<&str>) -> Result<String> {
    let Some(cursor) = cursor else {
        return Ok(base);
    };
    let mut url = reqwest::Url::parse("https://workspace.invalid/")?;
    url.query_pairs_mut().append_pair("cursor", cursor);
    Ok(format!("{base}&{}", url.query().context("Missing cursor")?))
}

fn load(
    api: &Workspace,
    page: Page,
    team: &str,
    query: Query,
    cursor: Option<&str>,
) -> Result<Value> {
    let (mut data, key, identifier) = match page {
        Page::Instructions => {
            let data = api.get(&format!("/teams/{team}/instructions"))?;
            for scope in ["personal", "team"] {
                for instruction in data[scope].as_array().context("Invalid instruction list")? {
                    id(&instruction["id"])?;
                    ensure!(instruction["scope"] == scope, "Invalid instruction scope");
                }
            }
            return Ok(data);
        }
        Page::Memories => {
            let state = if query.removed { "&state=removed" } else { "" };
            let path = page_path(
                format!(
                    "/agent/memories?teamId={team}&scope={}&limit=50{state}",
                    query.scope()
                ),
                cursor,
            )?;
            (api.get(&path)?, "memories", "id")
        }
        Page::Archived => {
            let path = page_path(
                format!(
                    "/agent/conversations?teamId={team}&scope=mine&sort=archived&archived=only&limit=50"
                ),
                cursor,
            )?;
            (api.get(&path)?, "conversations", "sessionId")
        }
        Page::Computers => {
            let mut data = api.get(&format!("/agent/devices?teamId={team}"))?;
            let runtimes = api.get(&format!("/teams/{team}/agent-runtimes"))?;
            data["runtimes"] = runtimes["runtimes"].clone();
            (data, "devices", "deviceId")
        }
        Page::Usage => return usage::load(api, team, query.usage),
        Page::Providers => (
            api.get(&format!("/teams/{team}/providers"))?,
            "providers",
            "connectionId",
        ),
        _ => anyhow::bail!("Unsupported settings page"),
    };
    let items = data[key]
        .as_array_mut()
        .context("Invalid settings response")?;
    if page == Page::Providers {
        providers::workspace_keys(items, team);
    }
    for entry in items {
        id(&entry[identifier])?;
        ensure!(
            entry["teamId"].is_null() || entry["teamId"] == team,
            "Unexpected team"
        );
    }
    Ok(data)
}

impl State {
    pub fn clear_provider_key(&mut self) {
        self.account.sections.edit.key.clear_and_hide();
    }

    pub(super) fn load_section(&mut self, more: bool) {
        let page = self.account.page;
        let team = self.team.clone();
        let user = self.user.clone();
        let team_info = self.teams.iter().find(|t| t["id"] == team);
        if self.busy || self.queue_busy || !page.visible(team_info) {
            return;
        }
        let a = &mut self.account.sections;
        let query = a.query;
        let cursor = more.then(|| string(&a.data["nextCursor"]).to_owned());
        if !more {
            a.data = Value::Null;
            a.detail = None;
            a.access = None;
            a.edit = Default::default();
        }
        self.run(move |api, _| {
            let mut data = load(&api, page, &team, query, cursor.as_deref())?;
            Ok(Box::new(move |s| {
                if s.user != user
                    || s.team != team
                    || s.account.page != page
                    || !page.visible(s.teams.iter().find(|t| t["id"] == team))
                {
                    return;
                }
                let area = &mut s.account.sections;
                if more {
                    let (key, identifier) = if page == Page::Archived {
                        ("conversations", "sessionId")
                    } else {
                        ("memories", "id")
                    };
                    let mut all = area.data[key].take();
                    if let Some(previous) = all.as_array_mut() {
                        for row in list(&data, key) {
                            if !previous.iter().any(|r| r[identifier] == row[identifier]) {
                                previous.push(row.clone());
                            }
                        }
                        data[key] = all;
                    }
                }
                area.data = data;
            }))
        });
    }
}

fn filter(s: &State, p: &Palette, title: &'static str) -> El {
    field(
        p,
        &s.account.sections.filter,
        "section-filter",
        title,
        |s| &mut s.account.sections.filter,
    )
}

fn hint(p: &Palette, text: &'static str) -> El {
    label(tr(text), 13., 400., p.muted).wrap()
}

fn tab(
    p: &Palette,
    name: &'static str,
    selected: bool,
    action: impl Fn(&mut State) + 'static,
) -> El {
    p.button(name, move |s| {
        if !s.busy && !s.queue_busy && !selected {
            action(s)
        }
    })
    .a11y_selected(selected)
    .fill(if selected {
        p.selected
    } else {
        rune::Color::TRANSPARENT
    })
}

pub(super) fn render(s: &State, p: &Palette, team: Option<&Value>) -> El {
    let area = &s.account.sections;
    let page = s.account.page;
    let Some(team) = team.filter(|t| page.visible(Some(t))) else {
        return hint(p, "You don’t have access to this workspace.");
    };
    if area.data.is_null() || area.page != Some(page) {
        return if s.busy {
            panel()
        } else {
            p.button("Try again", State::open_account)
        };
    }
    let mut body = match page {
        Page::Instructions => knowledge::instructions(s, p),
        Page::Memories => knowledge::memories(s, p, team),
        Page::Archived => knowledge::archived(s, p),
        Page::Providers => providers::render(s, p),
        Page::Computers => machines::render(s, p, team),
        Page::Usage => usage::render(s, p),
        _ => unreachable!(),
    };
    if area.data["hasMore"] == true && !string(&area.data["nextCursor"]).is_empty() {
        body = body.child(
            p.button("Load more", |s| s.load_section(true))
                .disabled(s.busy),
        );
    }
    body
}

#[cfg(test)]
pub(crate) mod probe;
