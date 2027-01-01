//! Each native window has its own retained tree, navigation and cancellable reads.
//! Only the primary owns the application lifetime, sign-in, tray and startup layout.
use super::*;
use crate::{Draft, Workspace};
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, VecDeque},
    rc::Rc,
};
use uuid::Uuid;

#[derive(Default)]
struct Group {
    primary: Option<AppHandle<State>>,
    focused: Option<Uuid>,
    children: HashMap<Uuid, Child>,
    drafts: VecDeque<(String, String, Uuid, Draft)>,
    receipts: VecDeque<(String, String, String)>,
}

struct Child {
    handle: AppHandle<State>,
    scope: Option<Workspace>,
}

#[derive(Default)]
pub(super) struct Member {
    id: Option<Uuid>,
    group: Rc<RefCell<Group>>,
    draft_version: Cell<Option<Uuid>>,
}

impl State {
    pub(crate) fn secondary_window(&self) -> bool {
        self.platform.member.id.is_some()
    }

    pub(crate) fn peers(&self) -> Vec<AppHandle<Self>> {
        let member = &self.platform.member;
        let group = member.group.borrow();
        let mut peers = group
            .children
            .iter()
            .filter(|(id, _)| Some(**id) != member.id)
            .map(|(_, c)| c.handle.clone())
            .collect::<Vec<_>>();
        if member.id.is_some() {
            peers.extend(group.primary.iter().cloned());
        }
        peers
    }

    pub(crate) fn on_primary(&self, action: impl FnOnce(&mut Self) + Send + 'static) -> bool {
        if !self.secondary_window() {
            return false;
        }
        if let Some(primary) = self.platform.member.group.borrow().primary.as_ref() {
            let root = self.root.clone();
            let user = self.user.clone();
            primary.open();
            primary.update(move |s, _| {
                if !s.platform.suspended() && s.user == user && s.root == root && !user.is_empty() {
                    action(s)
                }
            });
        }
        true
    }

    pub(crate) fn window_scope_changed(&mut self) {
        let member = &self.platform.member;
        if let Some(id) = member.id
            && let Some(child) = member.group.borrow_mut().children.get_mut(&id)
        {
            child.scope = self.api.clone();
        }
        member.draft_version.set(None);
    }

    // Run before a cookie replacement. Retire child reads synchronously, including
    // sockets held by workers. No later child callback can act under the next account.
    pub(crate) fn reset_windows(&mut self) {
        let member = &mut self.platform.member;
        if let Some(id) = member.id {
            member.group.borrow_mut().children.remove(&id);
            if let Some(handle) = &self.handle {
                handle.close();
            }
            if let Some(primary) = &member.group.borrow().primary {
                primary.update(|s, _| s.check_session());
            }
            self.api = None;
            return;
        }
        let mut group = member.group.borrow_mut();
        for (_, mut child) in group.children.drain() {
            if let Some(api) = &mut child.scope {
                api.clear_scope();
            }
            child.handle.update(|s, tx| {
                s.leave_turn();
                s.leave_code_workspace();
                s.disconnect_display();
                clear_notifications(s);
                s.user.clear();
                s.api = None;
                s.chat = serde_json::Value::Null;
                s.generation += 1;
                tx.close_window();
            });
        }
        *group = Group::default();
        member.draft_version.set(None);
    }

    pub(crate) fn window_draft(&self, sid: &str) -> Option<Draft> {
        let member = &self.platform.member;
        let group = member.group.borrow();
        let latest = group
            .drafts
            .iter()
            .find(|(team, key, ..)| team == &self.team && key == sid);
        member.draft_version.set(latest.map(|v| v.2));
        latest.map(|v| v.3.clone())
    }

    // A focus-in may arrive before the other window's blur. Share committed
    // edits and selection moves immediately, independently of the disk timer.
    pub(crate) fn share_edit(&self) {
        if !self.platform.member.group.borrow().children.is_empty()
            && let Some(sid) = self.chat["sessionId"].as_str()
        {
            self.publish_draft(sid, &self.current_draft());
        }
    }

    pub(crate) fn publish_draft(&self, sid: &str, draft: &Draft) -> bool {
        let member = &self.platform.member;
        let mut group = member.group.borrow_mut();
        if group.primary.is_none() {
            return true;
        }
        if let Some(i) = group
            .drafts
            .iter()
            .position(|(team, key, ..)| team == &self.team && key == sid)
        {
            let (_, _, version, latest) = &group.drafts[i];
            if draft == latest {
                member.draft_version.set(Some(*version));
                return true;
            }
            if member.draft_version.get() != Some(*version) {
                return false;
            }
            group.drafts.remove(i);
        }
        let version = Uuid::new_v4();
        member.draft_version.set(Some(version));
        group
            .drafts
            .push_front((self.team.clone(), sid.into(), version, draft.clone()));
        group.drafts.truncate(32);
        true
    }

    pub(super) fn claim_notice(&self, sid: &str, event: &str) -> bool {
        let mut group = self.platform.member.group.borrow_mut();
        let key = (self.team.clone(), sid.to_string(), event.to_string());
        if group.receipts.contains(&key) {
            return false;
        }
        group.receipts.push_front(key);
        group.receipts.truncate(256);
        group.focused.is_none()
    }
}

pub(super) fn focus(s: &mut State, focused: bool, _tx: &mut Tx) {
    {
        let member = &s.platform.member;
        let mut group = member.group.borrow_mut();
        if focused {
            group.focused = Some(member.id.unwrap_or_default());
        } else if group.focused == Some(member.id.unwrap_or_default()) {
            group.focused = None;
        }
    }
    let was_focused = std::mem::replace(&mut s.platform.focused, focused);
    if !focused {
        if was_focused && !s.platform.member.group.borrow().children.is_empty() {
            s.save_draft();
        }
        clear_private_state(s);
        return;
    }
    if s.platform.suspended() || s.user.is_empty() {
        return;
    }
    if !s.queue_busy
        && s.pending.is_none()
        && s.attachment.is_none()
        && let Some(sid) = s.chat["sessionId"].as_str()
        && let Some(mut draft) = s.window_draft(sid)
    {
        let changed = s.unconfirmed != draft.unconfirmed || s.turn.waiting != draft.waiting;
        s.unconfirmed = draft.unconfirmed.take();
        s.turn.waiting = draft.waiting.take();
        draft.restore_into(&mut s.edit);
        if changed {
            s.resume_reply();
        }
    }
    notifications::check_permission(s);
    s.check_session();
}

fn close_child(s: &mut State) {
    clear_notifications(s);
    s.save_draft();
    if let Some(api) = &mut s.api {
        api.clear_scope();
    }
    let member = &s.platform.member;
    if let Some(id) = member.id {
        let mut group = member.group.borrow_mut();
        group.children.remove(&id);
        if group.focused == Some(id) {
            group.focused = None;
        }
        // Retain the last edit until the primary receives its focus event.
    }
    s.leave_turn();
    s.disconnect_display();
    s.leave_code_workspace();
    s.close_code();
}

pub(crate) fn new_window(s: &mut State) {
    let (Some(handle), Some(api)) = (&s.handle, &s.api) else {
        return;
    };
    if s.platform.suspended() || s.user.is_empty() || s.team.is_empty() || s.account.onboarding() {
        return;
    }
    let id = Uuid::new_v4();
    let app = App::new(crate::app_spec());
    let child = app.handle();
    let group = s.platform.member.group.clone();
    {
        let mut shared = group.borrow_mut();
        if !s.secondary_window() {
            shared.primary = Some(handle.clone());
        }
        shared.children.insert(
            id,
            Child {
                handle: child.clone(),
                scope: None,
            },
        );
    }
    s.save_draft();
    let team = s.team.clone();
    let sid = s.chat["sessionId"].as_str().map(str::to_owned);
    let mut state = State {
        handle: Some(child.clone()),
        root: s.root.clone(),
        connection: crate::client::server::Connection {
            home: s.connection.home.clone(),
            ..Default::default()
        },
        user: s.user.clone(),
        teams: s.teams.clone(),
        sample_team: s.sample_team.clone(),
        dark: s.dark,
        platform: Platform {
            prefs: s.platform.prefs.clone(),
            member: Member {
                id: Some(id),
                group,
                ..Default::default()
            },
            ..Default::default()
        },
        api: Some(api.for_window()),
        ..Default::default()
    };
    state.account.set_profile(s.account.profile.clone());
    state.nav.tasks = s.nav.tasks.clone();
    state.nav.previews = s.nav.previews;
    state.nav.mod_send = s.nav.mod_send;
    state.nav.system = s.nav.system;
    state.nav.collapsed = s.nav.collapsed;
    state.nav.start_at = sid;
    let app = configure(app.init(move || state))
        .on_ready(move |_| {
            let team = team.clone();
            child.update(move |s, _| {
                if s.platform.member.group.borrow().children.contains_key(&id) {
                    s.select_team(team);
                }
            });
        })
        .on_close(|s, _| close_child(s))
        .on_quit(|s, _| {
            close_child(s);
            crate::flush_writes();
        });
    let _ = rune::open_window(rune::WindowSpec::from_app(format!("workspace-{id}"), app));
}

impl Member {
    pub(super) fn broadcast(&self, prefs: &Preferences) {
        let group = self.group.borrow();
        let peers = group
            .children
            .iter()
            .filter(|(id, _)| Some(**id) != self.id)
            .map(|(_, c)| &c.handle)
            .chain(group.primary.iter().filter(|_| self.id.is_some()));
        for handle in peers {
            let prefs = prefs.clone();
            handle.update(move |s, _| {
                let enabled = s.platform.notifications_enabled();
                s.platform.prefs.notifications = prefs.notifications;
                s.platform.prefs.icon = prefs.icon;
                s.platform.prefs.zoom = prefs.zoom;
                if enabled && !s.platform.notifications_enabled() {
                    clear_notifications(s);
                }
                s.platform.dirty();
            });
        }
    }
}

#[test]
fn receipts_are_shared_and_scoped_and_do_not_replay_on_blur() {
    let mut primary = State {
        team: "one".into(),
        ..Default::default()
    };
    let mut other = State {
        team: "one".into(),
        ..Default::default()
    };
    other.platform.member.group = primary.platform.member.group.clone();
    assert!(primary.claim_notice("chat", "reply"));
    assert!(!other.claim_notice("chat", "reply"));
    other.platform.member.group.borrow_mut().focused = Some(Uuid::new_v4());
    assert!(!primary.claim_notice("chat", "visible"));
    other.platform.member.group.borrow_mut().focused = None;
    assert!(!primary.claim_notice("chat", "visible"));
    primary.team = "two".into();
    assert!(primary.claim_notice("chat", "reply"));
}

#[test]
fn returning_to_a_shared_draft_keeps_the_composer_ready_for_input() {
    let mut s = State::default();
    crate::scene(&mut s);
    let mut rt = rune::Runtime::new(s, crate::view::render, (920., 650.), rune::Env::default());
    rt.frame(0.);
    rt.update(|s, tx| {
        assert_eq!(tx.focused(), Some("composer"));
        focus(s, false, tx);
        let mut edit = rune::TextEdit::new("See 雪🙂 next");
        edit.set_selection(11, 7);
        s.platform.member.group.borrow_mut().drafts.push_front((
            s.team.clone(),
            "one".into(),
            Uuid::new_v4(),
            Draft::capture(&edit),
        ));
    });
    rt.frame(0.1);
    rt.update(|s, tx| focus(s, true, tx));
    rt.frame(0.2);
    assert_eq!((rt.state.edit.anchor, rt.state.edit.focus), (11, 7));
    rt.ime(rune::Ime::Commit("한글".into()));
    rt.frame(0.3);
    assert_eq!(rt.state.edit.text, "See 雪한글 next");
}

#[test]
fn shared_input_precedes_blur_and_an_older_window_cannot_overwrite_it() {
    let mut primary = State::default();
    let mut secondary = State::default();
    crate::scene(&mut primary);
    crate::scene(&mut secondary);
    let group = primary.platform.member.group.clone();
    let id = Uuid::new_v4();
    secondary.platform.member.group = group.clone();
    secondary.platform.member.id = Some(id);
    let main = App::new(crate::app_spec());
    let other = App::new(crate::app_spec());
    group.borrow_mut().primary = Some(main.handle());
    group.borrow_mut().children.insert(
        id,
        Child {
            handle: other.handle(),
            scope: None,
        },
    );
    let mut rt = rune::Runtime::new(
        primary,
        crate::view::render,
        (920., 650.),
        rune::Env::default(),
    );
    rt.frame(0.);
    rt.ime(rune::Ime::Commit("See 雪🙂".into()));
    rt.frame(0.01);
    let fresh = secondary.window_draft("one").unwrap();
    assert_eq!(fresh.text, "See 雪🙂");
    fresh.restore_into(&mut secondary.edit);
    secondary.edit.insert(" next");
    secondary.share_edit();
    assert!(!rt.state.publish_draft("one", &rt.state.current_draft()));
    rt.update(|s, tx| focus(s, true, tx));
    rt.frame(0.02);
    rt.ime(rune::Ime::Commit("!".into()));
    rt.frame(0.03);
    assert_eq!(
        secondary.window_draft("one").unwrap().text,
        "See 雪🙂 next!"
    );
}

#[test]
fn a_same_name_mention_follows_the_selected_bot_across_windows() {
    let mut edit = rune::TextEdit::default();
    edit.insert_pill("bot:1", "@Dara");
    let mut draft = Draft::capture(&edit);
    draft.mentions[0].2 = "bot:2".into();
    draft.restore_into(&mut edit);
    assert_eq!(edit.pills().next().unwrap().1, "bot:2");
    assert!(!edit.has_history());
}
