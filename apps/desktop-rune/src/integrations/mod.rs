use crate::{
    State,
    client::{
        self, id,
        integrations::{self as api, Catalog, Journal, Query},
    },
    design::{self, Palette, label},
    i18n::tr,
};
use reqwest::Method;
use rune::{El, ScrollSpec, SecretInput, TextEdit, col, row, secret_input, spacer, text_input};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use uuid::Uuid;

mod access;
mod catalog;
mod cloud;
mod reports;
mod templates;

#[derive(Default)]
struct Form {
    name: TextEdit,
    url: TextEdit,
    key: SecretInput,
    with_key: bool,
    shared: bool,
    instabox: bool,
}

#[derive(Default)]
pub(crate) struct Integrations {
    source: Option<Query>,
    navigation: Uuid,
    data: Value,
    request: Option<Uuid>,
    last_read: Option<Instant>,
    error: Option<&'static str>,
    filter: TextEdit,
    detail: Option<String>,
    categories: bool,
    form: Option<Form>,
    template: templates::Editor,
    confirm: Option<String>,
    pending: Option<String>,
    unanswered: Option<(cloud::Action, Uuid)>,
    history: Vec<String>,
    local_page: usize,
}

fn list<'a>(data: &'a Value, key: &str) -> &'a [Value] {
    data[key].as_array().map(Vec::as_slice).unwrap_or_default()
}
fn string(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn admin(s: &State) -> bool {
    s.teams
        .iter()
        .any(|t| t["id"] == s.team && t["role"] == "ADMINISTRATOR")
}
fn description(name: &str, subtitle: &str, p: &Palette) -> El {
    let mut block = col()
        .grow(1.)
        .min_w(0.)
        .gap(3.)
        .child(label(name, 14., 550., p.ink).max_lines(2));
    if !subtitle.is_empty() {
        block = block.child(label(subtitle, 13., 400., p.muted).wrap().max_lines(3));
    }
    block
}
fn card(p: &Palette) -> El {
    col()
        .w_full()
        .gap(10.)
        .padding(14.)
        .radius(12.)
        .fill(p.raised)
        .border(1., p.line)
}
fn hint(p: &Palette, value: &'static str) -> El {
    label(tr(value), 13., 400., p.muted).wrap()
}
fn tab(p: &Palette, name: &'static str, active: bool, action: impl Fn(&mut State) + 'static) -> El {
    let button = p.button(name, action);
    if active {
        button.fill(p.selected)
    } else {
        button
    }
}

impl Integrations {
    fn start(&mut self, query: Query) {
        *self = Self {
            source: Some(query),
            navigation: Uuid::new_v4(),
            ..Default::default()
        };
    }

    fn accept(&mut self, result: anyhow::Result<Value>) {
        self.request = None;
        // An interrupted inventory read is not fresh when focus returns from sign-in.
        self.last_read = result.as_ref().ok().map(|_| Instant::now());
        self.local_page = 0;
        self.confirm = None;
        match result {
            Ok(data) => {
                if matches!(self.source, Some(Query::Connections)) {
                    let pending = list(&data, "connections")
                        .iter()
                        .filter(|r| r["status"] == "pending" && r["canManage"] == true)
                        .filter_map(|r| id(&r["id"]).ok());
                    if !pending
                        .clone()
                        .any(|id| Some(id) == self.pending.as_deref())
                    {
                        self.pending = pending.into_iter().next().map(str::to_owned);
                    }
                    if data["canConnect"] != true
                        || self
                            .form
                            .as_ref()
                            .is_some_and(|f| f.shared && data["canManageTeam"] != true)
                    {
                        self.form = None;
                    }
                }
                self.data = data;
                self.error = None;
            }
            Err(e) => {
                self.data = Value::Null;
                self.form = None;
                self.detail = None;
                // Keep only the non-secret connection ID across transient failures.
                // A denied inventory must also invalidate the queued browser action.
                if !matches!(self.source, Some(Query::Connections)) || access_denied(&e) {
                    self.pending = None;
                }
                self.error = Some(error_message(&e));
            }
        }
    }
}

fn access_denied(error: &anyhow::Error) -> bool {
    let msg = error.to_string();
    client::session_expired(error)
        || msg.starts_with("Workspace 403")
        || msg.starts_with("Workspace 404")
}

fn error_message(error: &anyhow::Error) -> &'static str {
    let msg = error.to_string();
    if access_denied(error) {
        "This item is unavailable or you no longer have access."
    } else if msg.starts_with("Workspace 400") {
        "Check your entries and try again."
    } else if msg.starts_with("Workspace 409") {
        "The connection is still in use."
    } else {
        "Could not reach the service. Refresh to check the current status."
    }
}

impl State {
    pub(crate) fn open_team_audit(&mut self) {
        if self.busy || self.queue_busy || !admin(self) {
            return;
        }
        self.close_settings();
        self.integrations.start(Query::Journal(Journal {
            team_wide: true,
            ..Default::default()
        }));
        self.page(crate::workspace::Surface::Marketplace);
    }

    pub(crate) fn clear_integration_key(&mut self) {
        if let Some(form) = self.integrations.form.as_mut() {
            form.key.clear_and_hide();
        }
    }

    pub(crate) fn open_integrations(&mut self) {
        if self.integrations.source.is_none() {
            self.integrations.start(Query::Discover(Catalog::default()));
        }
        self.refresh_integrations();
    }

    pub(crate) fn refresh_integrations_if_stale(&mut self) {
        let a = &self.integrations;
        if a.pending.is_some()
            || (a.request.is_none()
                && a.last_read
                    .is_none_or(|t| t.elapsed() >= Duration::from_secs(30)))
        {
            self.refresh_integrations();
        }
    }

    fn browse(&mut self, source: Query) {
        self.integrations.start(source);
        self.refresh_integrations();
    }

    pub(crate) fn refresh_integrations(&mut self) {
        if !self.viewing_integrations() || self.team.is_empty() {
            return;
        }
        if matches!(self.integrations.source, Some(Query::Templates)) {
            self.integrations.accept(api::templates());
            return;
        }
        let (Some(api), Some(handle), Some(query)) = (
            self.api.clone(),
            self.handle.clone(),
            self.integrations.source.clone(),
        ) else {
            return;
        };
        let token = Uuid::new_v4();
        let team = self.team.clone();
        let owner = self.user.clone();
        self.integrations.request = Some(token);
        self.integrations.error = None;
        std::thread::spawn(move || {
            let result = api::load(&api, &team, &query);
            handle.update(move |s, _| {
                if s.integrations.request != Some(token) || s.team != team || s.user != owner {
                    return;
                }
                if result.as_ref().is_err_and(client::session_expired) {
                    s.expire_session();
                    return;
                }
                s.integrations.accept(result);
            })
        });
    }

    fn change_integration(
        &mut self,
        method: Method,
        path: String,
        body: Option<Value>,
        instabox: bool,
    ) {
        if self.busy
            || self.queue_busy
            || self.integrations.request.is_some()
            || !self.viewing_integrations()
        {
            return;
        }
        let owner = self.user.clone();
        let team = self.team.clone();
        let navigation = self.integrations.navigation;
        let target = if instabox {
            Query::Team
        } else {
            Query::Connections
        };
        self.integrations.confirm = None;
        self.integrations.form = None;
        self.integrations.error = None;
        self.run(move |api, handle| {
            let response = match api.change(method, &path, body) {
                Err(e) if client::session_expired(&e) => return Err(e),
                other => other,
            };
            Ok(Box::new(move |s| {
                if owner != s.user
                    || team != s.team
                    || !s.viewing_integrations()
                    || navigation != s.integrations.navigation
                {
                    return;
                }
                match response {
                    Ok(reply) => {
                        s.browse(target);
                        match api::authorization(&reply) {
                            Ok(Some(url)) => {
                                let id = string(&reply["connection"]["id"]).to_owned();
                                s.integrations.pending = Some(id.clone());
                                handle.update(move |s, tx| {
                                    if !s.viewing_integrations()
                                        || s.user != owner
                                        || s.team != team
                                        || s.integrations.pending.as_ref() != Some(&id)
                                    {
                                        return;
                                    }
                                    let _ = tx.open_url_redacted_then(
                                        &url,
                                        move |s: &mut State, result, _| {
                                            if result.is_err()
                                                && s.integrations.pending.as_ref() == Some(&id)
                                            {
                                                s.notice = tr("Could not open the browser").into();
                                            }
                                        },
                                    );
                                });
                            }
                            Ok(None) => (),
                            Err(_) => s.notice = tr("Invalid connection link").into(),
                        }
                    }
                    Err(e) => {
                        // The server might have applied an unanswered write. Reconcile without replay.
                        s.browse(target);
                        s.notice = tr(error_message(&e)).into();
                    }
                }
            }))
        });
    }
}

pub(crate) fn render(s: &State, p: &Palette, _w: f32, _h: f32) -> El {
    let a = &s.integrations;
    let mut body = col().w_full().min_h(0.).grow(1.).gap(12.).padding(16.);
    let Some(source) = &a.source else {
        return body.child(hint(p, "Loading…"));
    };
    let mut nav = row().w_full().flex_wrap().gap(4.);
    for (name, query, active) in [
        (
            "Discover",
            Query::Discover(Catalog::default()),
            matches!(source, Query::Discover(_)),
        ),
        (
            "Templates & skills",
            Query::Templates,
            matches!(source, Query::Templates),
        ),
        (
            "Connections",
            Query::Connections,
            matches!(
                source,
                Query::Connections | Query::Bots(_) | Query::Access(_)
            ),
        ),
        (
            "Team tools",
            Query::Team,
            matches!(source, Query::Team | Query::Account(_)),
        ),
        (
            "Audit log",
            Query::Journal(Journal::default()),
            matches!(source, Query::Journal(_)),
        ),
        (
            "Monitoring",
            Query::Monitor("7d"),
            matches!(source, Query::Monitor(_)),
        ),
        (
            "Cloud",
            Query::Cloud,
            matches!(source, Query::Cloud | Query::Activity(..)),
        ),
    ] {
        if matches!(query, Query::Cloud) && s.account.profile["cloudEnabled"] != true {
            continue;
        }
        nav = nav.child(tab(p, name, active, move |s| s.browse(query.clone())));
    }
    body = body.child(nav);
    if let Some(error) = a.error {
        return body
            .child(label(tr(error), 14., 400., p.danger).wrap())
            .child(p.button("Try again", State::refresh_integrations));
    }
    if a.data.is_null() {
        return body.child(hint(p, "Loading…"));
    }
    let mut pane = col()
        .key(format!(
            "integration-{:?}-{:?}-{}-{}",
            std::mem::discriminant(source),
            a.detail,
            a.form.is_some(),
            a.local_page
        ))
        .w_full()
        .min_h(0.)
        .grow(1.)
        .gap(10.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    if a.request.is_some() || s.busy {
        pane = pane.child(hint(p, "Updating…"));
    }
    body.child(p.scrollbar(match source {
        Query::Discover(q) => catalog::discover(pane, s, p, q),
        Query::Templates => templates::render(pane, s, p),
        Query::Connections => catalog::connections(pane, s, p),
        Query::Bots(_) | Query::Access(_) => access::render(pane, s, p, source),
        Query::Team => catalog::team(pane, s, p),
        Query::Account(_) => catalog::account(pane, s, p),
        Query::Journal(q) => reports::journal(pane, s, p, q),
        Query::Monitor(range) => reports::monitor(pane, s, p, range),
        Query::Cloud => reports::cloud(pane, s, p),
        Query::Activity(..) => reports::activity(pane, s, p),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rune::{Env, Runtime};

    fn preview(query: Query, data: Value, dark: bool) -> Runtime<State> {
        let mut s = State {
            team: "west".into(),
            user: "member".into(),
            teams: vec![json!({"id":"west","role":"ADMINISTRATOR"})],
            ..Default::default()
        };
        s.integrations.start(query);
        s.integrations.accept(Ok(data));
        let mut rt = Runtime::new(
            s,
            |s, cx| render(s, &Palette::new(cx.system_dark()), 640., 650.),
            (640., 650.),
            Env::new(dark, 1.),
        );
        rt.frame(0.);
        rt
    }

    #[test]
    fn discover_opens_detail_and_hides_write_controls_for_viewers() {
        for dark in [true, false] {
            let data = json!({"enabled":true,"canConnect":true,"canManageTeam":true,
                "featured":[{"name":"Calendar","slug":"calendar","description":"Manage events"}],"items":[]});
            let mut rt = preview(Query::Discover(Catalog::default()), data, dark);
            rt.click("app-calendar");
            assert_eq!(rt.state.integrations.detail.as_deref(), Some("calendar"));
            assert!(
                rt.find_by_role("button", tr("Connect for workspace"))
                    .is_ok()
            );
            rt.update(|s, _| {
                s.integrations.data["canConnect"] = json!(false);
                s.integrations.data["canManageTeam"] = json!(false);
            });
            rt.frame(0.5);
            assert!(
                rt.find_by_role("button", tr("Connect for workspace"))
                    .is_err()
            );
            assert!(
                rt.find_by_role("button", tr("Connect personal account"))
                    .is_err()
            );
        }
    }

    #[test]
    fn inventory_refresh_drops_pending_authorization_and_denied_secrets() {
        let row = json!({"id":"one","status":"pending","canManage":true,"label":"Calendar","scope":"team"});
        let data = json!({"connections":[row],"canConnect":true,"canManageTeam":true});
        let mut rt = preview(Query::Connections, data, false);
        assert_eq!(rt.state.integrations.pending.as_deref(), Some("one"));
        assert!(rt.find_by_role("button", tr("Disconnect")).is_ok());
        rt.update(|s, _| {
            s.integrations.form = Some(Form {
                shared: true,
                with_key: true,
                key: SecretInput::new("never-render-this"),
                ..Default::default()
            });
        });
        rt.frame(0.3);
        assert!(rt.find("app-secret").is_some());
        assert!(!rt.elements().iter().any(|c| {
            c.text
                .as_deref()
                .is_some_and(|text| text.contains("never-render-this"))
        }));
        rt.update(|s, _| {
            s.clear_integration_key();
            assert!(s.integrations.form.as_ref().unwrap().key.is_empty());
            let mut updated = s.integrations.data.clone();
            updated["connections"][0]["status"] = json!("active");
            updated["connections"][0]["canManage"] = json!(false);
            updated["canManageTeam"] = json!(false);
            s.integrations.accept(Ok(updated));
        });
        rt.frame(0.6);
        assert!(rt.state.integrations.form.is_none() && rt.state.integrations.pending.is_none());
        assert!(rt.find_by_role("button", tr("Disconnect")).is_err());
        rt.update(|s, _| {
            s.integrations
                .accept(Err(anyhow::anyhow!("Workspace 403 Forbidden")))
        });
        rt.frame(0.9);
        assert!(rt.state.integrations.data.is_null());
        assert!(rt.state.integrations.error.is_some());
        assert!(
            !rt.elements()
                .iter()
                .any(|e| e.text.as_deref() == Some("Calendar"))
        );
    }

    #[test]
    fn interrupted_authorization_rechecks_the_inventory_without_replaying_the_connect() {
        let row = json!({"id":"one","status":"pending","canManage":true,"label":"Slack","scope":"personal"});
        let data = json!({"connections":[row],"canConnect":true,"canManageTeam":false});
        let mut rt = preview(Query::Connections, data.clone(), false);
        rt.update(|s, _| {
            s.integrations
                .accept(Err(anyhow::anyhow!("Workspace unavailable")))
        });
        rt.frame(0.2);
        assert!(rt.state.integrations.last_read.is_none());
        assert!(rt.state.integrations.data.is_null());
        assert_eq!(rt.state.integrations.pending.as_deref(), Some("one"));
        assert!(rt.find_by_role("button", tr("Try again")).is_ok());
        rt.update(|s, _| {
            s.integrations.accept(Ok(data));
            s.integrations
                .accept(Err(anyhow::anyhow!("Workspace 403 Forbidden")));
        });
        assert!(rt.state.integrations.pending.is_none());
    }

    #[test]
    fn opening_a_different_surface_discards_the_request_token_and_confirmation() {
        let mut a = Integrations {
            request: Some(Uuid::new_v4()),
            confirm: Some("one".to_owned()),
            ..Default::default()
        };
        a.start(Query::Team);
        assert!(a.request.is_none() && a.confirm.is_none());
    }
}

#[cfg(test)]
mod probe;
