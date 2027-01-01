//! The live tail and one read-only page share a single public projection.
//! Requests for old pages and files never block a reply or the composer.
use crate::{
    State,
    client::transcript::Page,
    design::{self, Palette, chat_avatar, icon, label, profile_avatar},
    i18n::tr,
    view::title,
    workspace::find,
};
use rune::{El, MaintainVisibleContentPosition, ScrollSpec, Tx, col, el, row, spacer};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::sync::{Arc, Weak};

mod cards;
mod files;
mod reading;
pub(crate) fn poll(s: &mut State, tx: &mut Tx) -> bool {
    files::poll(s, tx) | reading::poll(s, tx)
}
#[cfg(test)]
mod tests;

#[derive(Default)]
pub(crate) struct Transcript {
    lifetime: Arc<()>,
    speech: Option<reading::Speech>,
    cursors: Vec<u64>,
    earlier: Option<Page>,
    loading: bool,
    failed: bool,
    far: bool,
    expanded: Option<String>,
    files: files::Panel,
    images: files::Images,
}

impl Transcript {
    pub fn cursor(&self) -> Option<u64> {
        self.cursors.last().copied()
    }
    fn before(&self, s: &State) -> u64 {
        self.earlier
            .as_ref()
            .map(|p| p.first)
            .unwrap_or_else(|| s.chat["messagesFirstIndex"].as_u64().unwrap_or_default())
    }
}

// A fresh Arc on each thread, account, team or page change rejects stale work
// even when a user returns to the same conversation before a request finishes.
struct Scope {
    owner: Weak<()>,
    team: String,
    user: String,
    sid: String,
}

impl Scope {
    fn new(s: &State) -> Self {
        Self {
            owner: Arc::downgrade(&s.transcript.lifetime),
            team: s.team.clone(),
            user: s.user.clone(),
            sid: s.chat["sessionId"].as_str().unwrap_or_default().to_owned(),
        }
    }
    fn active(&self, s: &State) -> bool {
        self.owner.ptr_eq(&Arc::downgrade(&s.transcript.lifetime))
            && !s.platform.suspended()
            && self.team == s.team
            && self.user == s.user
            && self.sid == s.chat["sessionId"]
    }
}

fn page(s: &mut State, older: bool) {
    let before = s.transcript.before(s);
    let mut cursors = s.transcript.cursors.clone();
    if older {
        if before == 0 {
            return;
        }
        cursors.push(before);
    } else {
        cursors.pop();
    }
    let Some(&cursor) = cursors.last() else {
        latest(s);
        return;
    };
    let (Some(api), Some(handle)) = (s.api.clone(), s.handle.clone()) else {
        return;
    };
    if s.transcript.loading || s.platform.suspended() {
        return;
    }
    s.transcript.loading = true;
    s.transcript.failed = false;
    let scope = Scope::new(s);
    std::thread::spawn(move || {
        let result = api.earlier_messages(&scope.team, &scope.sid, cursor);
        handle.update(move |s, _| {
            if !scope.active(s) {
                return;
            }
            match result {
                Ok(earlier) => {
                    s.transcript = Transcript {
                        earlier: Some(earlier),
                        cursors,
                        ..Default::default()
                    }
                }
                Err(_) => {
                    s.transcript.loading = false;
                    s.transcript.failed = true;
                }
            }
        });
    });
}

fn latest(s: &mut State) {
    s.transcript = Default::default();
    if let Some(handle) = &s.handle {
        handle.update(|s, tx| tx.scroll_to_bottom_instant(find::history_key(s)));
    }
}

fn page_controls(s: &State, p: &Palette) -> Option<El> {
    let history = &s.transcript;
    let prior = history.cursor().is_some();
    if !prior && history.before(s) == 0 {
        return None;
    }
    let mut controls = row().key("history-pages").center().gap(4.);
    if prior {
        controls = controls.child(p.button("Back to latest", latest));
    }
    if history.loading {
        return Some(controls.child(label(tr("Loading earlier messages…"), 12., 400., p.muted)));
    }
    if history.failed {
        controls = controls.child(
            label(
                tr("Couldn't load messages. Try again."),
                12.,
                400.,
                p.danger,
            )
            .wrap(),
        );
    }
    if history.before(s) > 0 {
        controls = controls.child(
            p.button(
                if prior {
                    "Older"
                } else {
                    "Browse earlier messages"
                },
                |s| page(s, true),
            )
            .key("history-older"),
        );
    }
    if history.cursors.len() > 1 {
        controls = controls.child(p.button("Newer", |s| page(s, false)).key("history-newer"));
    }
    Some(controls)
}

fn parts(msg: &Value) -> impl Iterator<Item = &Value> {
    msg["parts"].as_array().into_iter().flatten()
}

fn transfers(msg: &Value) -> impl Iterator<Item = &Value> {
    parts(msg).filter_map(|part| {
        let item = if part["type"] == "data-attachment" {
            &part["data"]
        } else {
            part
        };
        matches!(
            item["type"].as_str(),
            Some("transfer-upload" | "transfer-download")
        )
        .then_some(item)
    })
}

// Notification text uses the same public sender rules as the transcript.
pub(crate) fn reply_text(chat: &Value) -> Option<String> {
    let message = chat["messages"].as_array()?.last()?;
    let meta = &message["metadata"];
    if chat["kind"] == "channel" {
        let sender = &meta["sender"];
        if meta["version"] != 1
            || !meta["sentAt"].is_string()
            || sender["type"] != "agent"
            || !sender["id"].is_string()
            || !(meta["source"] == "agent.thread"
                || meta["source"] == "ngertiin" && sender["onBehalfOf"]["id"].is_string())
        {
            return None;
        }
    } else if message["role"] != "assistant"
        || meta["source"] == "agent.resource"
        || message["turnKind"] == "plan-approval"
    {
        return None;
    }
    Some(words(message))
}

fn words(msg: &Value) -> String {
    parts(msg)
        .filter(|part| part["type"] == "text")
        .filter_map(|part| part["text"].as_str())
        .filter(|text| {
            !(msg["role"] == "user"
                && text.starts_with(
                    "The user selected this local file path in the Ngertiin UI:\n<local_file_path>",
                )
                && text.contains(
                    "</local_file_path>\nWhen the user asks about the file, use local_exec",
                ))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn file_name(file: &Value) -> Option<String> {
    let name = file["fileName"].as_str()?.trim();
    if name.is_empty() {
        return None;
    }
    let Some(bytes) = file["size"].as_u64() else {
        return Some(name.into());
    };
    let size = match bytes {
        0..1024 => format!("{bytes} B"),
        1024..1048576 => format!("{:.1} KB", bytes as f64 / 1024.),
        _ => format!("{:.1} MB", bytes as f64 / 1048576.),
    };
    Some(format!("{name} {size}"))
}

// Only the exact bare permalinks acknowledged by the service become chips.
// Keep explicit Markdown links, URL query extensions and foreign origins intact.
fn project_mentions(s: &State, origin: &str, msg: &Value, text: String) -> String {
    let meta = &msg["metadata"];
    if s.chat["kind"] != "channel"
        || s.chat["group"] != true
        || meta["source"] != "ngertiin"
        || meta["version"] != 1
        || !text.contains("?mention=bot")
    {
        return text;
    }
    let Some(refs) = meta["references"].as_array() else {
        return text;
    };
    let Some(members) = s.chat["agentSessionIds"].as_array() else {
        return text;
    };
    let prefix = format!("{origin}/teams/{}/agent/", s.team);
    let mut visible = String::with_capacity(text.len());
    for token in text.split_inclusive(char::is_whitespace) {
        let link = token
            .trim_end_matches(char::is_whitespace)
            .trim_end_matches(['.', ',', '!', ':', ';', '?']);
        let name = link
            .strip_prefix(&prefix)
            .and_then(|v| v.strip_suffix("?mention=bot"))
            .filter(|id| {
                !id.is_empty()
                    && id.len() <= 128
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            })
            .filter(|id| {
                members.iter().any(|v| v.as_str() == Some(*id))
                    && refs
                        .iter()
                        .any(|r| r["id"] == *id && r["kind"] == "bot" && r["addressed"] == true)
            })
            .and_then(|id| {
                agent(s, id).or_else(|| {
                    s.rows
                        .iter()
                        .filter(|row| row["teamId"].is_null() || row["teamId"] == s.team)
                        .flat_map(|row| row["faces"].as_array().into_iter().flatten())
                        .find(|face| face["agent"].is_object() && face["id"] == id)
                })
            })
            .and_then(|face| face["name"].as_str())
            .map(str::trim)
            .filter(|name| !name.is_empty() && !name.contains(char::is_control));
        if let Some(name) = name {
            visible.push('@');
            visible.push_str(name);
            visible.push_str(&token[link.len()..]);
        } else {
            visible.push_str(token);
        }
    }
    visible
}

#[cfg(test)]
pub(crate) fn message_content(msg: &Value) -> String {
    with_attachments(msg, words(msg))
}

fn with_attachments(msg: &Value, mut text: String) -> String {
    for transfer in transfers(msg) {
        for name in transfer["files"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(file_name)
        {
            if !text.is_empty() {
                text.push('\n');
            }
            text.push_str("📎 ");
            text.push_str(&name);
        }
    }
    text
}

fn copy(p: &Palette, name: &'static str, text: String) -> El {
    row()
        .size(24., 24.)
        .center()
        .radius(6.)
        .role("button")
        .label(tr(name))
        .focusable(true)
        .focus_ring(2., 1., p.focus)
        .cursor(rune::Cursor::Pointer)
        .hover(p.hover)
        .press(p.selected)
        .child(icon("copy", 14., p.secondary))
        .on_press(move |_: &mut State, tx: &mut Tx| tx.copy(text.clone()))
}

#[derive(PartialEq, Debug)]
enum Author<'a> {
    Me,
    Person(&'a Value),
    Bot(&'a str, &'a str),
    Record,
}

fn author<'a>(s: &'a State, msg: &'a Value, pending: bool) -> Option<Author<'a>> {
    let user = match msg["role"].as_str()? {
        "user" => true,
        "assistant" => false,
        _ => return None,
    };
    if pending {
        return Some(Author::Me);
    }
    let meta = &msg["metadata"];
    let sender = &meta["sender"];
    let channel = s.chat["kind"] == "channel";
    if !channel {
        if meta["source"] == "agent.resource"
            || msg["turnKind"] == "plan-approval"
            || msg["turnOrigin"] == "autonomous" && user
        {
            return None;
        }
        return Some(if user {
            Author::Me
        } else {
            Author::Bot("", title(&s.chat))
        });
    }
    if meta.is_null() && words(msg).starts_with("[Imported conversation history — ") {
        return Some(Author::Record);
    }
    if meta["version"] != 1 || !meta["sentAt"].is_string() {
        return None;
    }
    let id = sender["id"].as_str().filter(|v| !v.is_empty())?;
    let name = sender["displayName"].as_str()?;
    let source = meta["source"].as_str()?;
    match (source, sender["type"].as_str()?) {
        ("agent.resource", "system") if matches!(id, "ngertiin:decision" | "ngertiin:chat") => {
            Some(Author::Record)
        }
        ("ngertiin" | "slack" | "discord" | "lark", "user") => Some(if id == s.user {
            Author::Me
        } else {
            Author::Person(sender)
        }),
        (source, "agent")
            if source == "agent.thread"
                || (source == "ngertiin" && sender["onBehalfOf"]["id"].is_string()) =>
        {
            Some(Author::Bot(
                meta["sourceSessionId"].as_str().unwrap_or(id),
                name,
            ))
        }
        _ => None,
    }
}

pub(crate) fn agent<'a>(s: &'a State, id: &str) -> Option<&'a Value> {
    s.chat["faces"]
        .as_array()?
        .iter()
        .find(|face| face["id"] == id && face["agent"].is_object())
}

fn bot_avatar(s: &State, id: &str, p: &Palette) -> El {
    if id.is_empty() && s.chat["kind"] != "channel" {
        return chat_avatar(s, &s.chat, 26., p.dark);
    }
    if let Some(face) = agent(s, id) {
        return chat_avatar(s, &json!({"faces":[face]}), 26., p.dark);
    }
    if id.is_empty() {
        return el()
            .size(26., 26.)
            .center()
            .child(icon("bot", 17., p.muted));
    }
    chat_avatar(s, &json!({"sessionId":id}), 26., p.dark)
}

fn message(
    s: &State,
    p: &Palette,
    width: f32,
    find: &mut find::Transcript<'_>,
    msg: &Value,
    index: usize,
    pending: bool,
) -> Option<El> {
    let who = author(s, msg, pending)?;
    let key = msg["id"]
        .as_str()
        .map_or_else(|| format!("row-{index}"), |id| format!("message-{id}"));
    let mut text = words(msg);
    if let Some(api) = &s.api
        && matches!(who, Author::Me | Author::Person(_))
    {
        text = project_mentions(s, api.conversation_origin(), msg, text);
    }
    if who == Author::Record {
        return (!text.is_empty()).then(|| {
            find.plain(
                &text,
                label(&text, 12., 400., p.muted).wrap().selectable(true),
            )
            .key(key)
        });
    }
    let mine = who == Author::Me;
    let max = if mine { width * 0.80 } else { width - 62. };
    let inner = (max - 26.).max(60.);
    let mut line = row().key(key.clone()).w_full().gap(6.).hover_group();
    let mut bubble = col()
        .max_w(max)
        .min_w(0.)
        .gap(5.)
        .px(13.)
        .py(10.)
        .radius(16.)
        .fill(if mine { p.bubble } else { p.assistant });
    let mut body = false;
    match who {
        Author::Bot(id, name) => {
            line = line.child(bot_avatar(s, id, p));
            bubble = bubble.child(label(name, 13., 600., p.ink).max_lines(1));
        }
        Author::Person(sender) => {
            line = line.child(profile_avatar(s, sender, 26.));
            bubble = bubble.child(
                label(
                    sender["displayName"].as_str().unwrap_or_default(),
                    13.,
                    600.,
                    p.ink,
                )
                .max_lines(1),
            );
        }
        Author::Me => line = line.child(spacer()),
        Author::Record => unreachable!(),
    }
    if let Some(quote) = msg["metadata"]["replyTo"]["text"]
        .as_str()
        .filter(|t| !t.is_empty())
    {
        let name = msg["metadata"]["replyTo"]["authorName"]
            .as_str()
            .unwrap_or_default();
        bubble = bubble.child(
            col()
                .gap(3.)
                .radius(8.)
                .padding(6.)
                .fill(p.hover)
                .child(label(name, 12., 600., p.secondary).max_lines(1))
                .child(label(quote, 12., 400., p.secondary).wrap().max_lines(3)),
        );
    }
    if !text.is_empty() {
        body = true;
        bubble = bubble.child(if matches!(who, Author::Bot(..)) {
            find.markdown(&text)
        } else {
            find.plain(
                &text,
                label(&text, 14., 400., p.ink).wrap().selectable(true),
            )
        });
    }
    for (i, part) in parts(msg).enumerate() {
        if let Some(image) = files::inline(s, p, part, inner) {
            body = true;
            bubble = bubble.child(image);
        }
        if matches!(who, Author::Bot(..))
            && let Some(card) = cards::card(s, p, part, &format!("{key}-card-{i}"), inner, find)
        {
            body = true;
            bubble = bubble.child(card);
        }
    }
    for transfer in transfers(msg) {
        if let Some(card) = files::card(s, p, transfer, inner, find) {
            body = true;
            bubble = bubble.child(card);
        }
    }
    if matches!(who, Author::Bot(..)) && s.chat["workspace"]["projectId"].is_string() {
        // Expose only aggregate states. Tool inputs, results and diagnostics stay private.
        let mut done = 0;
        let mut failed = 0;
        for part in parts(msg).filter(|v| {
            v["type"] == "dynamic-tool"
                || v["type"].as_str().is_some_and(|k| k.starts_with("tool-"))
        }) {
            match part["state"].as_str() {
                Some("output-available") => done += 1,
                Some("output-error" | "output-denied") => failed += 1,
                _ => {}
            }
        }
        use crate::workspace::Activity;
        if done > 0 && matches!(s.nav.tasks.activity, Activity::Normal | Activity::Compact) {
            let status = if s.nav.tasks.activity == Activity::Compact {
                format!("✓ {done}")
            } else {
                format!("{} · {done}", tr("Completed steps"))
            };
            bubble = bubble.child(label(&status, 12., 400., p.muted).wrap());
            body = true;
        }
        if failed > 0 {
            bubble = bubble.child(
                label(
                    &format!("{} · {failed}", tr("Failed or denied steps")),
                    12.,
                    500.,
                    p.ink,
                )
                .wrap(),
            );
            body = true;
        }
    }
    if !body {
        return None;
    }
    let stamp = msg["createdAt"]
        .as_str()
        .or(msg["metadata"]["sentAt"].as_str())
        .unwrap_or_default();
    let stamp = if stamp.ends_with('Z')
        && stamp.as_bytes().get(10) == Some(&b'T')
        && let Some(time) = stamp.get(11..16)
    {
        Some(format!("{time} UTC"))
    } else if pending {
        // Reserve the same line as the server timestamp. A late receipt
        // should not shift the reply under a reader who has scrolled up.
        Some(
            tr(if s.awaiting_admission() {
                "Sending…"
            } else {
                "Sent"
            })
            .to_owned(),
        )
    } else {
        None
    };
    if let Some(stamp) = stamp {
        bubble = bubble.child(
            row()
                .w_full()
                .child(spacer())
                .child(label(&stamp, 10., 400., p.muted)),
        );
    }
    let content = with_attachments(msg, text);
    if !content.is_empty() {
        let button = copy(p, "Copy message", content)
            .key(format!("{key}-copy"))
            .group_opacity(0.12, 1.);
        line = if mine {
            line.child(button).child(bubble)
        } else {
            line.child(bubble).child(button)
        };
    } else {
        line = line.child(bubble);
    }
    Some(if pending {
        design::SEND.apply(line)
    } else {
        line
    })
}

pub(crate) fn render(s: &State, p: &Palette, width: f32, kit: &Kit, mut surface: El) -> El {
    let mut history = reading::menu(col().w(width).gap(16.).py(20.));
    if s.transcript.speech.is_some() {
        surface = surface.child(p.button("Stop reading", |s| s.transcript.speech = None));
    }
    let mut find = find::Transcript::new(s, kit);
    let earlier = s.transcript.earlier.as_ref();
    if let Some(controls) = page_controls(s, p) {
        if earlier.is_some() {
            surface = surface.child(controls);
        } else {
            history = history.child(controls);
        }
    }
    let rows = earlier
        .map(|page| page.rows.as_slice())
        .or_else(|| s.chat["messages"].as_array().map(Vec::as_slice))
        .unwrap_or_default();
    for (i, msg) in rows.iter().enumerate() {
        if let Some(line) = message(s, p, width, &mut find, msg, i, false) {
            history = history.child(line);
        }
    }
    if earlier.is_none() {
        if let Some(msg) = &s.pending
            && !rows
                .iter()
                .any(|m| m["id"].is_string() && m["id"] == msg["id"])
            && let Some(line) = message(s, p, width, &mut find, msg, rows.len(), true)
        {
            history = history.child(line);
        }
        if (s.pending.is_some() && !s.awaiting_admission()) || !s.partial.is_empty() {
            let id = s
                .turn
                .responder
                .as_deref()
                .or_else(|| s.chat["faces"].as_array().filter(|v| v.len() == 1)?[0]["id"].as_str())
                .unwrap_or_default();
            let name = agent(s, id)
                .and_then(|v| v["name"].as_str())
                .unwrap_or_else(|| {
                    if s.chat["group"] == true {
                        tr("Bot")
                    } else {
                        title(&s.chat)
                    }
                });
            let response = if s.partial.is_empty() {
                label(
                    &tr("{name} is thinking…").replace("{name}", name),
                    13.,
                    400.,
                    p.muted,
                )
            } else {
                col()
                    .max_w(width - 62.)
                    .min_w(0.)
                    .gap(5.)
                    .radius(16.)
                    .px(13.)
                    .py(10.)
                    .fill(p.assistant)
                    .child(label(name, 13., 600., p.ink))
                    .child(find.streaming(&s.partial))
            };
            history = history.child(
                row()
                    .key("live-message")
                    .w_full()
                    .gap(6.)
                    .child(bot_avatar(s, id, p))
                    .child(response),
            );
        }
    }
    if let Some(bar) = find.bar(s, p, width) {
        surface = surface.child(bar.key("history-find"));
    }
    let key = find::history_key(s);
    let top = earlier.is_some();
    // A sticky viewport preserves distance from the *end* during height
    // changes. Once the reader scrolls away, anchor the visible row instead.
    let follow = !top && !s.transcript.far;
    let mut view = col()
        .key(key.clone())
        .w_full()
        .grow(1.)
        .min_h(0.)
        .center_y()
        .scroll(ScrollSpec {
            stick_bottom: follow,
        })
        .maintain_visible_content_position(if follow {
            MaintainVisibleContentPosition::follow_bottom(12.)
        } else {
            MaintainVisibleContentPosition::new()
        });
    if !top {
        view = view.on_scroll_tail_gap_if(12., |s: &mut State, far| {
            let changed = s.transcript.far != far;
            s.transcript.far = far;
            changed
        });
    }
    let mut wrap = col()
        .key("history-panel")
        .w_full()
        .grow(1.)
        .min_h(0.)
        .child(p.scrollbar(view.child(history)));
    if s.transcript.far && !top {
        wrap = wrap.child(
            row()
                .pin(None, None, Some(18.), Some(10.))
                .radius(15.)
                .padding(3.)
                .fill(p.raised)
                .child(
                    p.control(tr("Back to latest"))
                        .size(24., 24.)
                        .radius(6.)
                        .child(icon("arrow-down", 16., p.secondary).group_color(p.ink))
                        .key("history-latest")
                        .on_press(move |_: &mut State, tx: &mut Tx| {
                            tx.scroll_to_bottom_instant(key.clone())
                        }),
                ),
        );
    }
    surface.child(wrap)
}
