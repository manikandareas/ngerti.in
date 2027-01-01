//! Subscribe independently of the selected chat. Change events are only
//! invalidations. Announcements use fresh, authorized, persisted snapshots.
use super::*;
use crate::{Workspace, client};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use tokio_util::sync::CancellationToken;

#[derive(Default)]
struct Seen {
    activity: u64,
    questions: HashSet<String>,
    watched: Option<String>,
}

fn seq(row: &Value, key: &str) -> u64 {
    row[key].as_u64().unwrap_or_default()
}

impl Seen {
    fn new(row: &Value) -> Self {
        Self {
            activity: seq(row, "activitySeq"),
            questions: row["inputRequests"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|item| item["id"].as_str().map(str::to_owned))
                .collect(),
            watched: row["linkedResources"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|item| &item["watch"])
                .filter(|watch| watch["mode"] != "off" && watch["digest"] != watch["lastSeen"])
                .filter_map(|watch| watch["changedAt"].as_str())
                .max()
                .map(str::to_owned),
        }
    }
}

fn watched(row: &Value) -> bool {
    if !row["archivedAt"].is_null() {
        return false;
    }
    if !row["workspace"]["projectId"].is_string() {
        return true;
    }
    row["watching"]
        .as_bool()
        .or_else(|| row["isOwner"].as_bool())
        .unwrap_or(false)
}

pub(super) fn replies_allowed(row: &Value) -> bool {
    if !watched(row) {
        return false;
    }
    let org = &row["projectOrganization"];
    let date = |v: &Value| {
        time::OffsetDateTime::parse(v.as_str()?, &time::format_description::well_known::Rfc3339)
            .ok()
    };
    let Some(last) = date(&row["lastActiveAt"]) else {
        return true;
    };
    !date(&org["settledAt"]).is_some_and(|at| last <= at)
        && !(date(&org["snoozedUntil"]).is_some_and(|end| end > time::OffsetDateTime::now_utc())
            && date(&org["snoozedAt"]).is_none_or(|at| last <= at))
}

struct Update {
    row: Value,
    notice: Option<(String, &'static str)>,
    reply: Option<Value>,
}

fn collect(
    api: &Workspace,
    team: &str,
    known: &mut HashMap<String, Seen>,
) -> anyhow::Result<Vec<Update>> {
    let mut changes = Vec::new();
    let rows = api.chats(team)?;
    let mut next = HashMap::with_capacity(rows.len());
    for row in rows {
        let sid = row["sessionId"].as_str().unwrap();
        let now = Seen::new(&row);
        let old = known.get(sid);
        let mut notice = None;
        let mut reply = None;
        if let Some(old) = old
            && watched(&row)
        {
            if let Some(id) = now.questions.difference(&old.questions).next() {
                notice = Some((format!("input-{id}"), "A Bot needs your input."));
            } else if let Some(stamp) = &now.watched
                && now.watched != old.watched
            {
                notice = Some((format!("watch-{stamp}"), "A linked resource has changed."));
            } else if now.activity > old.activity
                && now.activity > seq(&row, "readSeq")
                && replies_allowed(&row)
            {
                reply = Some(api.thread(team, sid)?);
            }
        }
        next.insert(sid.to_owned(), now);
        changes.push(Update { row, notice, reply });
    }
    *known = next;
    Ok(changes)
}

fn deliver(s: &mut State, changes: Vec<Update>, mentions: Vec<Value>) {
    let mut indices = s
        .rows
        .iter()
        .enumerate()
        .filter_map(|(i, row)| Some((row["sessionId"].as_str()?.to_owned(), i)))
        .collect::<HashMap<_, _>>();
    for Update { row, notice, reply } in changes {
        let sid = row["sessionId"].as_str().unwrap().to_owned();
        if let Some(&i) = indices.get(&sid) {
            let old = &s.rows[i];
            if seq(&row, "activitySeq") < seq(old, "activitySeq")
                || seq(&row, "readSeq") < seq(old, "readSeq")
                || seq(&row, "messageCount") < seq(old, "messageCount")
            {
                continue;
            }
            s.rows[i] = row;
        } else if !s.busy {
            indices.insert(sid.clone(), s.rows.len());
            s.rows.push(row);
        } else {
            continue;
        }
        if let Some((id, body)) = notice {
            post(s, &sid, &id, tr(body), None);
        } else if let Some(chat) = reply {
            if let Some((key, body, detail)) = super::notice(s, &chat, None) {
                post(s, &sid, &key, body, detail);
            }
            if !s.turn_active()
                && !s.busy
                && s.chat["sessionId"] == sid
                && chat["activeRun"].is_null()
                && seq(&s.chat, "activitySeq") < seq(&chat, "activitySeq")
            {
                s.chat = chat;
                s.sync_question();
            }
        }
    }
    s.platform.tray_state = None;
    for mention in mentions {
        let (Some(sid), Some(id)) = (mention["channelId"].as_str(), mention["messageId"].as_str())
        else {
            continue;
        };
        if indices.contains_key(sid) {
            let body = if mention["invited"] == true {
                "You were invited to a conversation."
            } else {
                "Someone mentioned you."
            };
            post(s, sid, id, tr(body), None);
        }
    }
}

pub(super) fn listen(s: &mut State) {
    if s.platform.alerts.watch.is_some()
        || !s.platform.notifications_enabled()
        || s.platform.suspended()
        || s.busy
        || s.team.is_empty()
        || s.user.is_empty()
    {
        return;
    }
    let (Some(api), Some(handle)) = (s.api.clone(), s.handle.clone()) else {
        return;
    };
    let team = s.team.clone();
    let (stop, signals) = api.listing_changes(team.clone());
    s.platform.alerts.watch = Some(stop.clone().drop_guard());
    let mut known = s
        .rows
        .iter()
        .filter_map(|row| Some((row["sessionId"].as_str()?.to_owned(), Seen::new(row))))
        .collect();
    std::thread::spawn(move || {
        let mut mentioned = VecDeque::<String>::new();
        let mut baseline = false;
        while signals.recv().is_ok() {
            std::thread::sleep(Duration::from_millis(350));
            let _ = signals.try_recv();
            if stop.is_cancelled() {
                return;
            }
            let mut changes = collect(&api, &team, &mut known);
            if let Err(error) = &changes
                && !client::session_expired(error)
                && !stop.is_cancelled()
            {
                // Retry an invalidation, never a write, if the link failed during the snapshot.
                std::thread::sleep(Duration::from_secs(1));
                if stop.is_cancelled() {
                    return;
                }
                changes = collect(&api, &team, &mut known);
            }
            let mut mentions = Vec::new();
            if changes.is_ok()
                && let Ok(data) = api.get(&format!("/agent/channels/mentions?teamId={team}"))
                && let Some(items) = data["mentions"].as_array()
            {
                for item in items {
                    if let Some(id) = item["messageId"].as_str()
                        && !mentioned.iter().any(|m| m == id)
                    {
                        if baseline {
                            mentions.push(item.clone())
                        }
                        mentioned.push_back(id.to_string());
                    }
                }
                mentioned.drain(..mentioned.len().saturating_sub(500 + items.len()));
                baseline = true;
            }
            let active = stop.clone();
            handle.update(move |s, _| {
                if active.is_cancelled()
                    || s.platform.suspended()
                    || !s.platform.notifications_enabled()
                {
                    return;
                }
                match changes {
                    Ok(updates) => deliver(s, updates, mentions),
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    _ => (),
                }
            });
        }
    });
}

// A sidebar revision alone cannot prove that this window has displayed a reply.
pub(super) fn read_visible(s: &mut State) {
    if !s.platform.foreground()
        || !s.composing_here()
        || s.nav.has_overlay()
        || s.preview.is_some()
        || s.busy
        || s.chat["unread"] != true
        || s.turn_active()
        || s.transcript.cursor().is_some()
        || s.platform.alerts.read.is_some()
    {
        return;
    }
    let (Some(api), Some(handle), Some(sid)) = (
        s.api.clone(),
        s.handle.clone(),
        s.chat["sessionId"].as_str(),
    ) else {
        return;
    };
    let sid = sid.to_owned();
    let team = s.team.clone();
    let seq = seq(&s.chat, "activitySeq");
    let stop = CancellationToken::new();
    s.platform.alerts.read = Some(stop.clone().drop_guard());
    std::thread::spawn(move || {
        let result = api.post(
            &format!("/agent/conversations/{sid}/read"),
            json!({"seq":seq, "teamId":team}),
        );
        if result.is_err() {
            std::thread::sleep(Duration::from_secs(5));
        }
        handle.update(move |s, _| {
            if stop.is_cancelled() {
                return;
            }
            s.platform.alerts.read = None;
            if let Ok(data) = result
                && let Some(read) = data["readSeq"].as_u64()
            {
                for row in std::iter::once(&mut s.chat)
                    .chain(s.rows.iter_mut())
                    .filter(|row| row["sessionId"] == sid)
                {
                    let read = read.max(row["readSeq"].as_u64().unwrap_or_default());
                    row["readSeq"] = read.into();
                    row["unread"] = (row["activitySeq"].as_u64().unwrap_or_default() > read).into();
                }
                s.platform.tray_state = None;
            }
        })
    });
}

#[test]
fn snoozed_settled_and_unwatched_tasks_are_quiet_until_active() {
    let mut row = json!({"workspace":{"projectId":"p"}, "watching":false,"lastActiveAt":"2027-01-01T00:00:00Z"});
    assert!(!replies_allowed(&row));
    row["watching"] = true.into();
    assert!(replies_allowed(&row));
    row["projectOrganization"] =
        json!({"snoozedAt":"2027-01-01T00:00:01Z","snoozedUntil":"2999-01-01T00:00:00Z"});
    assert!(!replies_allowed(&row));
    row["lastActiveAt"] = "2027-01-02T00:00:00Z".into();
    assert!(replies_allowed(&row));
    row["projectOrganization"]["settledAt"] = row["lastActiveAt"].clone();
    assert!(!replies_allowed(&row));
    row["archivedAt"] = "2027-02-01T00:00:00Z".into();
    assert!(!watched(&row));
}
