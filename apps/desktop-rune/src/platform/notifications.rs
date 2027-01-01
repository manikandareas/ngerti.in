use super::*;
use rune_notify::{Identity, Notification, Permission};
use std::collections::VecDeque;
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Alerts {
    user: String,
    team: String,
    permission_request: Option<Uuid>,
    permission: Option<Permission>,
    // Keep routing data local. Native click events carry only a one-use opaque ID.
    live: VecDeque<(String, String)>,
}

impl Platform {
    pub fn notification_status(&self) -> &'static str {
        match self.alerts.permission {
            Some(p) if p.is_allowed() => "Notification permission is allowed.",
            Some(Permission::Denied) => "Notification permission was denied.",
            Some(Permission::NotDetermined) => {
                "Allow notifications when an agent finishes or someone mentions you."
            }
            Some(_) => "System notifications are not available in this client.",
            None => "Checking…",
        }
    }

    pub fn notifications_enabled(&self) -> bool {
        self.prefs.notifications.contains(&self.alerts.user)
    }
}

pub(super) fn check_permission(s: &State) {
    if let Some(handle) = s.handle.clone() {
        rune_notify::permission(move |status| {
            handle.update(move |s, _| {
                if s.platform.alerts.permission_request.is_none() {
                    s.platform.alerts.permission = Some(status);
                }
            })
        });
    }
}

fn owner(s: &State) -> String {
    if s.user.is_empty() {
        return String::new();
    }
    if s.connection.home.is_some()
        && let Some(profile) = s.root.as_deref().and_then(|dir| dir.file_name())
    {
        return format!("{}/{}", profile.to_string_lossy(), s.user);
    }
    s.user.clone()
}

pub(super) fn sync(s: &mut State) {
    let user = owner(s);
    if user != s.platform.alerts.user || s.team != s.platform.alerts.team {
        clear_notifications(s);
        s.platform.alerts.user = user;
        s.platform.alerts.team.clone_from(&s.team);
    }
}

pub fn clear_notifications(s: &mut State) {
    let alerts = &mut s.platform.alerts;
    alerts.permission_request = None;
    if !alerts.live.is_empty() {
        rune_notify::remove(
            &alerts
                .live
                .iter()
                .map(|(id, _)| id.as_str())
                .collect::<Vec<_>>(),
        );
        alerts.live.clear();
    }
}

pub fn disable_notifications(s: &mut State) {
    clear_notifications(s);
    if s.platform.prefs.notifications.remove(&owner(s)) {
        s.platform.changed();
    }
}

pub fn enable_notifications(s: &mut State) {
    let Some(handle) = s.handle.clone() else {
        return;
    };
    if s.user.is_empty() || s.platform.suspended() {
        return;
    }
    sync(s);
    let request = Uuid::new_v4();
    s.platform.alerts.permission_request = Some(request);
    rune_notify::request_permission(move |status| {
        handle.update(move |s, _| {
            sync(s);
            if s.platform.alerts.permission_request != Some(request) {
                return;
            }
            s.platform.alerts.permission_request = None;
            s.platform.alerts.permission = Some(status);
            if status.is_allowed() {
                s.platform
                    .prefs
                    .notifications
                    .insert(s.platform.alerts.user.clone());
                s.platform.changed();
            } else {
                s.notice = match status {
                    Permission::Denied => tr("Notifications are disabled in system settings."),
                    _ => tr("Notifications are unavailable. Open the installed app and try again."),
                }
                .into();
            }
        })
    });
}

fn preview(s: &State) -> Option<(String, String)> {
    if !s.nav.previews || s.approval.is_some() || s.platform.suspended() {
        return None;
    }
    let message = s.chat["messages"].as_array()?.last()?;
    if message["role"] != "assistant" {
        return None;
    }
    let text: String = message["parts"]
        .as_array()?
        .iter()
        .filter(|p| p["type"] == "text")
        .filter_map(|p| p["text"].as_str())
        .flat_map(str::chars)
        .filter(|c| !c.is_control())
        .take(160)
        .collect();
    (!text.trim().is_empty()).then(|| {
        (
            crate::view::title(&s.chat)
                .chars()
                .filter(|c| !c.is_control())
                .take(64)
                .collect(),
            text,
        )
    })
}

pub fn notify(s: &mut State) {
    sync(s);
    if !s.platform.notifications_enabled()
        || s.platform.focused
        || s.platform.suspended()
        || s.team.is_empty()
        || s.user.is_empty()
    {
        return;
    }
    let Some(sid) = s.chat["sessionId"].as_str() else {
        return;
    };
    let id = Uuid::new_v4().to_string();
    let body = if s.approval.is_some() {
        tr("A Bot needs your approval.")
    } else {
        tr("A Bot replied.")
    };
    let preview = preview(s);
    let (title, body) = preview.as_ref().map_or(("Ngertiin", body), |(name, text)| {
        (name.as_str(), text.as_str())
    });
    if rune_notify::post(&Notification::new(&id, title).body(body)) {
        let live = &mut s.platform.alerts.live;
        if live.len() >= 32
            && let Some((old, _)) = live.pop_front()
        {
            rune_notify::remove(&[&old]);
        }
        live.push_back((id, sid.into()));
    } else {
        s.notice =
            tr("Notifications are unavailable. Open the installed app and try again.").into();
    }
}

fn target(s: &mut State, id: &str) -> Option<String> {
    let user = owner(s);
    let alerts = &mut s.platform.alerts;
    let pos = alerts.live.iter().position(|(key, _)| key == id)?;
    let (_, sid) = alerts.live.remove(pos)?;
    (alerts.user == user
        && alerts.team == s.team
        && !s.platform.suspended()
        && s.rows.iter().any(|row| row["sessionId"] == sid))
    .then_some(sid)
}

pub(super) fn install(handle: AppHandle<State>) {
    if let Err(error) = rune_notify::register(&Identity::new(APP_ID, "Ngertiin")) {
        eprintln!("Notifications unavailable: {error}");
        return;
    }
    rune_notify::on_click(move |click| {
        handle.update(move |s, _| {
            let Some(sid) = target(s, &click.id) else {
                return;
            };
            if let Some(handle) = &s.handle {
                if let Some(token) = click.activation_token() {
                    handle.activate(token);
                } else {
                    handle.open();
                }
            }
            if s.nav.settings {
                s.close_settings();
            }
            if s.chat["sessionId"] != sid && !s.busy && !s.queue_busy {
                s.open(sid)
            }
        });
    });
}

#[test]
fn a_notification_routes_once_and_only_inside_the_live_scope() {
    let mut s = State {
        user: "owner".into(),
        team: "team".into(),
        rows: vec![serde_json::json!({"sessionId":"one"})],
        ..Default::default()
    };
    sync(&mut s);
    for id in ["match", "team", "account", "deleted"] {
        s.platform.alerts.live.push_back((id.into(), "one".into()));
    }
    assert_eq!(target(&mut s, "match").as_deref(), Some("one"));
    assert!(target(&mut s, "match").is_none());
    s.team = "other".into();
    assert!(target(&mut s, "team").is_none());
    s.team = "team".into();
    s.user = "other".into();
    assert!(target(&mut s, "account").is_none());
    s.user = "owner".into();
    s.connection.home = Some("/app".into());
    s.root = Some("/app/server-one".into());
    sync(&mut s);
    s.platform.prefs.notifications.insert(owner(&s));
    assert!(s.platform.notifications_enabled());
    s.platform
        .alerts
        .live
        .push_back(("changed".into(), "one".into()));
    s.root = Some("/app/server-two".into());
    assert!(target(&mut s, "changed").is_none());
    sync(&mut s);
    assert!(!s.platform.notifications_enabled());
    s.platform
        .alerts
        .live
        .push_back(("deleted".into(), "one".into()));
    s.rows.clear();
    assert!(target(&mut s, "deleted").is_none());
}

#[test]
fn notification_previews_require_opt_in_and_only_show_public_replies() {
    let mut s = State::default();
    s.chat = serde_json::json!({"title":"Dara","messages":[{"role":"assistant","parts":[
        {"type":"reasoning","text":"internal"},{"type":"text","text":"Ready."},{"type":"tool","input":"private"}
    ]}]});
    assert_eq!(preview(&s), None);
    s.nav.previews = true;
    assert_eq!(preview(&s), Some(("Dara".into(), "Ready.".into())));
    s.chat["messages"][0]["role"] = "user".into();
    assert!(preview(&s).is_none());
}
