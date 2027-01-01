mod control;
mod questions;
mod queue;
#[cfg(test)]
mod tests;

use super::*;
use crate::design::{Palette, label};
use control::control_decision;
use questions::question_panel;
use rune::{El, ScrollSpec, col, row, text_input};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

type Cancel = Arc<AtomicBool>;

// Remember only the public message and the selected recipient. Public partial
// text stays ephemeral and only the saved transcript can confirm the reply.
#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub(crate) struct Reply {
    message: String,
    bot: String,
}

#[derive(Default)]
pub(crate) struct Turn {
    scope: Cancel,
    reader: Cancel,
    pub(crate) responder: Option<String>,
    pub(crate) waiting: Option<Reply>,
    pub(crate) stop_intent: Option<stop::Intent>,
    phase: &'static str,
    interrupted: bool,
    admitted: bool,
    answered_control: Option<String>,
    queue: Value,
    queue_revision: u64,
    editing: Option<queue::QueueEdit>,
    question: Value,
    answers: [Answer; 4],
    index: usize,
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.scope.store(true, Ordering::Release);
        self.reader.store(true, Ordering::Release);
    }
}

impl Turn {
    pub(crate) fn can_queue(&self, s: &State) -> bool {
        self.admitted
            && !s.stream.is_empty()
            && self.stop_intent.is_none()
            && !self.interrupted
            && !s.queue_busy
            && s.approval.is_none()
            && s.chat["readOnly"] != true
    }
}

fn dispatch(
    handle: &AppHandle<State>,
    token: &Cancel,
    apply: impl FnOnce(&mut State) + Send + 'static,
) {
    let token = token.clone();
    handle.update(move |s, _| {
        if !token.load(Ordering::Acquire) {
            apply(s)
        }
    });
}

fn connection(handle: &AppHandle<State>, token: &Cancel, online: bool) {
    dispatch(handle, token, move |s| {
        s.turn.phase = if !online {
            "Reconnecting…"
        } else if s.chat["kind"] == "channel" {
            "Waiting for reply…"
        } else {
            "Working…"
        };
        if !online {
            s.approval = None
        }
    });
}

impl State {
    pub(crate) fn leave_turn(&mut self) {
        self.turn = Turn::default();
        self.unconfirmed = None;
        self.stream.clear();
        self.partial.clear();
        self.approval = None;
        self.pending = None;
        self.queue_busy = false;
        self.transcript = Default::default();
        self.reset_composer();
    }

    pub(crate) fn turn_active(&self) -> bool {
        self.pending.is_some() || !self.stream.is_empty() || self.queue_busy
    }

    pub(crate) fn restore_turn(&mut self) {
        self.restore_admitted_turn(None)
    }

    pub(crate) fn restore_admitted_turn(&mut self, admitted: Option<&str>) {
        self.sync_question();
        if self.chat.is_null() || self.turn_active() {
            return;
        }
        if self.chat["kind"] == "channel" {
            self.resume_reply();
            return;
        }
        self.refresh_queue();
        // A new Code task can be visible before activeRun is projected.
        // Attach by its acknowledged stream ID, without submitting it again.
        let unfinished = self.chat["messages"]
            .as_array()
            .is_some_and(|rows| rows.last().is_none_or(|row| row["role"] == "user"));
        if let Some(stream) = id(&self.chat["activeRun"]["streamId"])
            .ok()
            .or(admitted.filter(|_| unfinished))
        {
            let body = json!({"teamId":self.team, "id":self.chat["sessionId"],"streamId":stream,"messages":[],"resume":true,"resumeFrom":0});
            self.start_stream(body)
        }
    }

    pub(crate) fn submit(&mut self) {
        self.send_follow_up(!self.nav.tasks.queue)
    }

    pub(crate) fn send_follow_up(&mut self, steer: bool) {
        if self.unconfirmed.is_some()
            || !self.ready_to_send()
            || self.busy
            || self.queue_busy
            || self.edit.is_composing()
            || self.approval.is_some()
            || self.chat["readOnly"] == true
            || id(&self.chat["sessionId"]).is_err()
        {
            return;
        }
        let queued = self.turn_active();
        if queued && !self.turn.can_queue(self) {
            return;
        }
        let mut msg = message(&self.edit.text);
        if let Some(data) = &self.upload {
            msg["parts"]
                .as_array_mut()
                .unwrap()
                .push(json!({"type":"data-attachment","data":data}));
        }
        let bot = if self.chat["kind"] == "channel" {
            match self.addressed_bot() {
                Ok(bot) => bot,
                Err(e) => {
                    self.notice = e.to_string();
                    return;
                }
            }
        } else {
            None
        };
        let Some(handle) = self.handle.clone() else {
            return;
        };
        self.notice.clear();
        self.turn.waiting = bot.as_ref().map(|bot| Reply {
            message: msg["id"].as_str().unwrap().to_owned(),
            bot: bot.clone(),
        });
        let saved = self.track(&msg);
        self.queue_busy = true;
        let token = self.turn.scope.clone();
        std::thread::spawn(move || {
            let result = saved.before_send();
            dispatch(&handle, &token, move |s| {
                s.queue_busy = false;
                match result {
                    Ok(()) => s.submit_saved(msg, bot, queued, steer),
                    Err(error) => s.submission_failed(error),
                }
            });
        });
    }

    fn submit_saved(&mut self, msg: Value, bot: Option<String>, queued: bool, steer: bool) {
        if self.chat["kind"] == "channel" {
            let mut payload = self.addressed_payload(&msg["id"], bot.as_deref());
            if let Some(upload) = &self.upload {
                payload["upload"] = upload["groupId"].clone()
            }
            self.turn.responder = bot;
            self.pending = Some(msg);
            self.follow_channel(Some(payload));
        } else {
            let body = self.turn_body(msg.clone());
            if queued {
                self.enqueue(body, steer);
            } else {
                self.pending = Some(msg);
                self.start_stream(body);
            }
        }
    }

    pub(crate) fn awaiting_admission(&self) -> bool {
        self.unconfirmed.is_some()
            || self.queue_busy
            || (self.pending.is_some() && !self.turn.admitted)
    }

    fn accepted(&mut self, msg: &Value) {
        if self
            .unconfirmed
            .as_deref()
            .is_some_and(|id| msg["id"] != id)
        {
            return;
        }
        self.unconfirmed = None;
        let parts = &msg["parts"];
        if parts[0]["text"] == self.edit.text
            && &parts[1]["data"] == self.upload.as_ref().unwrap_or(&Value::Null)
        {
            self.edit.replace_text("");
            self.reset_composer();
        }
        self.save();
    }

    fn replace_reader(&mut self) -> Cancel {
        self.turn.reader.store(true, Ordering::Release);
        self.turn.reader = Default::default();
        self.turn.interrupted = false;
        self.turn.reader.clone()
    }

    pub(crate) fn settle(&mut self, chat: Value) {
        let completed = !self.stream.is_empty() && chat["activeRun"].is_null();
        let latest = |source: &Value| {
            source["messages"]
                .as_array()
                .and_then(|items| items.last())
                .and_then(|m| m["id"].as_str())
                .map(str::to_owned)
        };
        let notify = latest(&chat).is_some_and(|id| latest(&self.chat).as_ref() != Some(&id));
        if let Some(row) = self
            .rows
            .iter_mut()
            .find(|r| r["sessionId"] == chat["sessionId"])
        {
            if let Some(reply) = crate::transcript::reply_text(&chat) {
                row["lastMessage"] = json!({"text":reply.chars().take(180).collect::<String>()});
            }
            row["messageCount"] = chat["messageCount"].clone();
            row["activeRun"] = chat["activeRun"].clone();
        }
        self.chat = chat;
        self.turn.reader.store(true, Ordering::Release);
        self.turn.responder = None;
        self.turn.phase = "";
        self.turn.interrupted = false;
        self.turn.admitted = false;
        self.turn.answered_control = None;
        self.pending = None;
        self.partial.clear();
        self.stream.clear();
        self.approval = None;
        if self.turn.waiting.take().is_some() {
            self.save_draft();
        }
        if self
            .turn
            .stop_intent
            .as_ref()
            .is_some_and(|i| i.ended(&self.chat))
        {
            self.turn.stop_intent = None;
            self.notice = "Run ended".into();
        }
        self.sync_question();
        if notify {
            platform::notify(self);
        }
        if completed {
            self.follow_project();
        }
    }

    fn interrupted(&mut self, err: anyhow::Error) {
        if client::session_expired(&err) {
            self.expire_session();
            return;
        }
        self.turn.interrupted = true;
        self.turn.phase = "";
        self.approval = None;
        self.notice = "Connection interrupted. Check delivery before sending again.".into();
    }

    pub(crate) fn resume_reply(&mut self) {
        if self.unconfirmed.is_some() || self.chat["kind"] != "channel" || self.turn_active() {
            return;
        }
        let Some(waiting) = self.turn.waiting.as_ref() else {
            return;
        };
        let message = self.chat["messages"].as_array().and_then(|rows| {
            let (pos, msg) = rows
                .iter()
                .enumerate()
                .find(|(_, v)| v["id"] == waiting.message)?;
            let sender = &msg["metadata"]["sender"];
            (sender["type"] == "user"
                && sender["id"] == self.user
                && self.chat["agentSessionIds"]
                    .as_array()?
                    .iter()
                    .any(|bot| bot == &waiting.bot)
                && !rows[pos + 1..].iter().any(|m| from_bot(m, &waiting.bot)))
            .then_some(msg.clone())
        });
        if let Some(message) = message {
            self.pending = Some(message);
            self.turn.admitted = true;
            self.turn.responder = Some(waiting.bot.clone());
            self.follow_channel(None);
        } else {
            self.turn.waiting = None;
            self.save_draft();
        }
    }

    fn follow_channel(&mut self, payload: Option<Value>) {
        let (Some(api), Some(handle), Some(msg)) =
            (self.api.clone(), self.handle.clone(), self.pending.clone())
        else {
            return;
        };
        let token = self.replace_reader();
        let team = self.team.clone();
        let sid = self.chat["sessionId"].as_str().unwrap().to_owned();
        let bot = self.turn.responder.clone();
        let admitted = self.turn.admitted;
        self.turn.phase = if admitted {
            "Waiting for reply…"
        } else {
            "Sending…"
        };
        std::thread::spawn(move || {
            let result = (|| -> Result<Value> {
                let preview = bot
                    .as_ref()
                    .and_then(|b| api.previews(&team, &sid, b.clone()).ok());
                if token.load(Ordering::Acquire) {
                    anyhow::bail!("Detached");
                }
                let mut sent = admitted;
                if let Some(payload) = payload {
                    match api.post(
                        &format!("/agent/conversations/{sid}/channel-messages?teamId={team}"),
                        payload,
                    ) {
                        Ok(_) => {
                            sent = true;
                            let ack = msg.clone();
                            dispatch(&handle, &token, move |s| {
                                s.turn.admitted = true;
                                s.accepted(&ack);
                                s.turn.phase = "Waiting for reply…";
                            });
                        }
                        Err(e) if client::transport_failure(&e) => {
                            connection(&handle, &token, false)
                        }
                        Err(e) => return Err(e),
                    }
                }
                api.invalidate_reads();
                let mut reviewing = false;
                for attempt in 0..150 {
                    // A native operation can wait up to two minutes for its
                    // owner before the local confirmation even opens.
                    if attempt >= 60 && !reviewing {
                        break;
                    }
                    if token.load(Ordering::Acquire) {
                        anyhow::bail!("Detached");
                    }
                    let chat = api.read_with_reconnect(
                        &token,
                        || api.thread(&team, &sid),
                        |online| connection(&handle, &token, online),
                    )?;
                    if let Some(after) = replies_after(&chat, &msg["id"]) {
                        if !sent {
                            sent = true;
                            let ack = msg.clone();
                            dispatch(&handle, &token, move |s| {
                                s.turn.admitted = true;
                                s.accepted(&ack);
                                s.turn.phase = "Waiting for reply…";
                            });
                        }
                        if bot
                            .as_ref()
                            .is_none_or(|bot| after.iter().any(|m| from_bot(m, bot)))
                        {
                            return Ok(chat);
                        }
                    }
                    if !sent && attempt >= 3 {
                        anyhow::bail!("Message admission is still unconfirmed.")
                    }
                    if sent
                        && attempt >= 2
                        && let Some(bot) = bot.as_deref()
                    {
                        let card = control::channel_card(&api, &team, &sid, bot);
                        if card.is_some() || reviewing {
                            reviewing = true;
                            dispatch(&handle, &token, move |s| s.channel_control(card));
                        }
                    }
                    for _ in 0..(attempt + 1).min(8) {
                        std::thread::sleep(Duration::from_millis(200));
                        if token.load(Ordering::Acquire) {
                            anyhow::bail!("Detached");
                        }
                        if sent
                            && let Some(value) = preview.as_ref().and_then(client::Previews::take)
                        {
                            match value {
                                client::Preview::Posted => break,
                                client::Preview::Text(text) => {
                                    dispatch(&handle, &token, move |s| s.partial = text)
                                }
                            }
                        }
                    }
                }
                anyhow::bail!("Reply pending")
            })();
            dispatch(&handle, &token, move |s| match result {
                Ok(chat) => {
                    let delivered = replies_after(&chat, &msg["id"]).is_some();
                    s.settle(chat);
                    s.notice = if delivered {
                        String::new()
                    } else {
                        "No saved message found. Check the draft before retrying.".into()
                    };
                }
                Err(e) => s.interrupted(e),
            });
        });
    }

    fn turn_body(&self, msg: Value) -> Value {
        let mut body = json!({"teamId":self.team,"id":self.chat["sessionId"],"streamId":Uuid::new_v4().to_string(),"messages":[msg],"clientCapabilities":{"serverQueue":true}});
        for key in ["agentRuntime", "runtimeId"] {
            if self.chat[key].is_string() {
                body[key] = self.chat[key].clone()
            }
        }
        body
    }

    fn start_stream(&mut self, body: Value) {
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let token = self.replace_reader();
        let previous_stream = std::mem::replace(
            &mut self.stream,
            body["streamId"].as_str().unwrap().to_owned(),
        );
        self.partial.clear();
        self.approval = None;
        self.turn.admitted = body["resume"] == true;
        self.turn.phase = if self.turn.admitted {
            "Reconnecting…"
        } else {
            "Sending…"
        };
        std::thread::spawn(move || {
            let mut tools = std::collections::HashMap::new();
            let mut queued = false;
            let result = api.stream_with_reconnect(&body, &token, |frame| {
                let kind = frame["type"].as_str().unwrap_or_default();
                queued |= kind == "queued";
                if kind == "tool-input-available"
                    && let Some(call) = frame["toolCallId"].as_str()
                {
                    if tools.len() >= 32 {
                        tools.clear();
                    }
                    tools.insert(call.to_owned(), frame.clone());
                }
                if matches!(kind, "tool-output-available" | "tool-output-error")
                    && let Some(call) = frame["toolCallId"].as_str()
                {
                    tools.remove(call);
                }
                let tool = frame["toolCallId"]
                    .as_str()
                    .filter(|_| kind == "tool-approval-request")
                    .and_then(|call| tools.remove(call));
                if !matches!(
                    kind,
                    "queued"
                        | "accepted"
                        | "resumed"
                        | "reconnecting"
                        | "text-delta"
                        | "tool-input-available"
                        | "tool-input-start"
                        | "tool-approval-request"
                        | "tool-output-available"
                        | "tool-output-error"
                        | "atlas-turn-start"
                        | "atlas-turn-complete"
                        | "atlas-turn-paused"
                ) {
                    return;
                }
                dispatch(&handle, &token, move |s| s.frame(frame, tool));
            });
            if token.load(Ordering::Acquire) {
                return;
            }
            if let Err(e) = &result
                && client::session_expired(e)
            {
                dispatch(&handle, &token, State::expire_session);
                return;
            }
            // A decision may finish on the original stream before its replacement is visible.
            // Reconcile against the saved conversation before reporting a transport failure.
            api.invalidate_reads();
            let current = &body["streamId"];
            let read = || {
                api.read_with_reconnect(
                    &token,
                    || {
                        api.thread(
                            body["teamId"].as_str().unwrap(),
                            body["id"].as_str().unwrap(),
                        )
                    },
                    |online| connection(&handle, &token, online),
                )
            };
            let mut chat = read();
            for delay in [100, 250, 500, 750] {
                let Ok(snapshot) = &chat else { break };
                let active = &snapshot["activeRun"]["streamId"];
                if active != current && active != &previous_stream {
                    break;
                }
                std::thread::sleep(Duration::from_millis(delay));
                if token.load(Ordering::Acquire) {
                    return;
                }
                chat = read();
            }
            dispatch(&handle, &token, move |s| match chat {
                Err(e) => s.interrupted(e),
                Ok(chat) => {
                    let active = &chat["activeRun"]["streamId"];
                    let next = active.is_string() && active != &s.stream;
                    if s.turn.stop_intent.as_ref().is_some_and(|i| !i.ended(&chat)) {
                        s.notice = "Stop requested. Checking status…".into();
                        return;
                    }
                    if let Err(e) = result {
                        let saved = match &s.pending {
                            Some(msg) => replies_after(&chat, &msg["id"]).is_some_and(|after| {
                                after.iter().any(|m| m["role"] == "assistant")
                            }),
                            None => chat["messages"]
                                .as_array()
                                .and_then(|m| m.last())
                                .is_some_and(|m| {
                                    m["role"] == "assistant"
                                        && s.chat["messages"].as_array().and_then(|a| a.last())
                                            != Some(m)
                                }),
                        };
                        if !saved || active == &s.stream {
                            s.interrupted(e);
                            return;
                        }
                        if let Some(msg) = s.pending.clone() {
                            s.accepted(&msg);
                        }
                    }
                    s.settle(chat);
                    if queued {
                        s.notice = "Queued".into();
                    } else if s.notice == "Queued" {
                        s.notice.clear();
                    }
                    if next {
                        s.restore_turn()
                    } else {
                        s.refresh_queue()
                    }
                }
            });
        });
    }

    fn frame(&mut self, frame: Value, tool: Option<Value>) {
        let kind = frame["type"].as_str().unwrap_or_default();
        if kind == "reconnecting" {
            // Resume starts after the last received frame. The matching output
            // or a fresh snapshot retires the card, not a transport retry.

            self.turn.phase = "Reconnecting…";
            return;
        }
        if !self.turn.admitted && kind != "resumed" {
            self.turn.admitted = true;
            if let Some(msg) = self.pending.clone() {
                self.accepted(&msg);
            }
            if let Some(api) = &self.api {
                api.invalidate_reads();
            }
        }
        match kind {
            "resumed" => {
                self.turn.phase = "Working…";
                self.notice = "Stream resumed".into();
            }
            "text-delta" => {
                self.turn.phase = "";
                self.partial.push_str(
                    frame["delta"]
                        .as_str()
                        .or(frame["textDelta"].as_str())
                        .unwrap_or_default(),
                );
            }
            "tool-input-available" | "tool-input-start" => self.turn.phase = "Using a tool…",
            "tool-approval-request" => {
                if let Some(tool) = tool.filter(|t| verify_approval(t, &frame, false).is_ok()) {
                    self.approval = Some(json!({"tool":tool,"request":frame}));
                    self.turn.phase = "";
                    platform::notify(self);
                } else {
                    self.turn.phase =
                        "Cannot verify this request. Stop the run or review it in the workspace.";
                }
            }
            "queued" => self.turn.phase = "Queued",
            _ => {
                if self
                    .approval
                    .as_ref()
                    .is_some_and(|a| a["tool"]["toolCallId"] == frame["toolCallId"])
                {
                    self.approval = None;
                }
                self.turn.phase = "Working…";
            }
        }
    }

    pub(crate) fn reconcile(&mut self) {
        if let Some(message) = self.unconfirmed.clone() {
            let Ok(sid) = id(&self.chat["sessionId"]).map(str::to_owned) else {
                return;
            };
            let team = self.team.clone();
            self.run(move |api, _| {
                let (chat, delivered) = api.delivery(&team, &sid, &message)?;
                Ok(Box::new(move |s| {
                    if s.unconfirmed.as_ref() != Some(&message) || s.chat["sessionId"] != sid {
                        return;
                    }
                    s.unconfirmed = None;
                    let waiting = s.turn.waiting.take();
                    if delivered {
                        s.edit.replace_text("");
                        s.reset_composer();
                        s.notice = "Message already received.".into();
                    } else {
                        s.notice =
                            "Message absent from history and queue. Review before sending again."
                                .into();
                    }
                    if s.turn.interrupted || !s.turn_active() {
                        s.settle(chat);
                        if delivered {
                            s.turn.waiting = waiting;
                        }
                        s.restore_turn();
                    } else {
                        s.refresh_queue();
                    }
                    s.save();
                }))
            });
            return;
        }
        if self.chat["kind"] == "channel" && self.pending.is_some() {
            self.follow_channel(None);
            return;
        }
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let token = self.replace_reader();
        let team = self.team.clone();
        let sid = self.chat["sessionId"].as_str().unwrap().to_owned();
        self.notice = "Checking delivery…".into();
        std::thread::spawn(move || {
            api.invalidate_reads();
            let result = api.thread(&team, &sid);
            dispatch(&handle, &token, move |s| match result {
                Ok(chat) => {
                    let delivered = s.pending.as_ref().is_none_or(|msg| {
                        replies_after(&chat, &msg["id"]).is_some()
                            || chat["activeRun"]["streamId"] == s.stream
                    });
                    if delivered && let Some(msg) = s.pending.clone() {
                        s.accepted(&msg);
                    }
                    s.notice = if delivered {
                        String::new()
                    } else {
                        "No saved message found. Check the queue and draft before retrying.".into()
                    };
                    s.settle(chat);
                    s.restore_turn();
                }
                Err(e) => s.interrupted(e),
            });
        });
    }

    pub(crate) fn can_respond(&self) -> bool {
        self.chat["readOnly"] != true
            && self.chat["canRespondToRun"] != false
            && self.turn.stop_intent.is_none()
    }

    pub(crate) fn answer(&mut self, approved: bool) {
        if !self.can_respond() {
            return;
        }
        let Some(a) = &self.approval else { return };
        if a["request"]["liveControl"] == true {
            if self.chat["kind"] == "channel" {
                if !self.turn.admitted || self.turn.responder.as_deref() != a["bot"].as_str() {
                    return;
                }
            } else if self.stream.is_empty() {
                return;
            }
            let Ok((path, data)) = control_decision(&self.chat, &self.team, a, approved) else {
                self.notice = "This action cannot be verified. Refresh the request.".into();
                return;
            };
            let Some((api, handle)) = self.api.clone().zip(self.handle.clone()) else {
                return;
            };
            let token = self.turn.reader.clone();
            self.turn.answered_control = a["request"]["approvalId"].as_str().map(str::to_owned);
            self.approval = None;
            self.turn.phase = "Waiting for the computer…";
            // Keep the original reader and lease. A lost response never
            // triggers a second decision or a replacement turn.
            std::thread::spawn(move || {
                if token.load(Ordering::Acquire) {
                    return;
                }
                let result = api.post(&path, data);
                dispatch(&handle, &token, move |s| match result {
                    Ok(v) if v["ok"] == true => (),
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    _ => {
                        s.notice =
                            "Decision not confirmed. Check the computer and reopen the chat.".into()
                    }
                })
            });
            return;
        }
        if self.stream.is_empty() {
            return;
        }
        match approval_message(&a["tool"], &a["request"], approved) {
            Ok(msg) => {
                let mut body = self.turn_body(msg);
                body["resumeReason"] = json!("approval-decision");
                body["continueAfterInterruption"] = json!(true);
                self.pending = None;
                self.start_stream(body);
            }
            Err(_) => self.notice = "This action cannot be verified. Refresh the request.".into(),
        }
    }
}

fn replies_after<'a>(chat: &'a Value, sent: &Value) -> Option<&'a [Value]> {
    let messages = chat["messages"].as_array()?;
    let position = messages.iter().position(|m| m["id"] == *sent)?;
    Some(&messages[position + 1..])
}

fn from_bot(message: &Value, bot: &str) -> bool {
    let sender = &message["metadata"]["sender"];
    sender["type"] == "agent" && sender["id"] == bot
}

fn effect(tool: &Value) -> Option<String> {
    let input = &tool["input"];
    if tool["toolName"] == "local_cua" {
        // Only the application and operation are public. The matching host
        // must still show the owner the window and exact local operation.
        let operation = &input["app"];
        let app = operation["app"].as_str()?;
        let action = operation["action"].as_str()?;
        if input.as_object()?.len() != 2
            || operation.as_object()?.len() != 2
            || input["title"] != format!("{action} · {app}")
            || app.chars().count() > 100
            || !app.starts_with(|c: char| c.is_alphanumeric() || c == '_')
            || !app
                .chars()
                .all(|c| c.is_alphanumeric() || " ._+-".contains(c))
            || app.to_ascii_lowercase().starts_with("ngertiin-desktop")
        {
            return None;
        }
        let purpose = match action {
            "inspect" => "inspect visible controls",
            "read" => "read the focused text field",
            "type" => "replace the focused text",
            "click" => "activate a button",
            _ => return None,
        };
        return Some(format!(
            "Allow the Bot to {purpose} in {app}? Confirm on the computer before it runs."
        ));
    }
    let path = input["path"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 240 && !s.chars().any(char::is_control))?;
    if input.as_object()?.len() != 1 {
        return None;
    }
    let action = match tool["toolName"].as_str()? {
        "Read the fixture" if path == "fixture.txt" => "Read",
        "Read" | "read" | "read_file" => "Read",
        "Write" | "write_file" => "Write to",
        "list_directory" => "List",
        _ => return None,
    };
    Some(format!("{action} {path}?"))
}

fn verify_approval(tool: &Value, request: &Value, approved: bool) -> Result<()> {
    ensure!(
        tool["toolCallId"] == request["toolCallId"]
            && tool["toolName"].as_str().is_some_and(|s| !s.is_empty())
            && (!approved || effect(tool).is_some()),
        "Unverified action"
    );
    if approved && tool["toolName"] == "local_cua" {
        ensure!(
            request["approvalId"] == tool["toolCallId"]
                && request["approvalId"]
                    .as_str()
                    .and_then(|s| s.strip_prefix("ngertiin-"))
                    .is_some_and(|id| Uuid::parse_str(id).is_ok()),
            "Unverified Computer Use approval"
        );
    }
    for key in ["toolCallId", "approvalId"] {
        ensure!(
            request[key]
                .as_str()
                .is_some_and(|v| !v.is_empty() && v.len() <= 512),
            "Missing approval identifier"
        );
    }
    Ok(())
}

pub(crate) fn approval_message(tool: &Value, request: &Value, approved: bool) -> Result<Value> {
    ensure!(
        request["liveControl"] != true,
        "Computer Use requires the original stream"
    );
    verify_approval(tool, request, approved)?;
    let mut approval = json!({"id":request["approvalId"],"approved":approved});
    if request["source"] == "openab" {
        approval["source"] = json!("openab");
    }
    if request["signature"].is_string() {
        approval["signature"] = request["signature"].clone();
    }
    Ok(
        json!({"id":Uuid::new_v4().to_string(),"role":"assistant","parts":[{
            "type":"dynamic-tool","toolName":tool["toolName"],"state":"approval-responded","input":tool["input"],
            "toolCallId":request["toolCallId"],"approval":approval
        }]}),
    )
}

#[derive(Default)]
struct Answer {
    text: TextEdit,
    choices: Vec<String>,
}

pub(crate) fn controls(s: &State, p: &Palette, mut surface: El) -> El {
    let turn = &s.turn;
    if turn.interrupted
        || (s.unconfirmed.is_some() && !s.queue_busy && (s.pending.is_none() || turn.admitted))
    {
        surface = surface.child(p.button("Check delivery", State::reconcile));
    } else if let Some(a) = &s.approval {
        let prompt = effect(&a["tool"]);
        let mut description = col().min_w(0.).grow(1.).gap(3.);
        if let Some(bot) = a["bot"].as_str()
            && let Some(face) = transcript::agent(s, bot)
            && let Some(name) = face["name"].as_str()
        {
            description = description.child(label(name, 13., 600., p.ink));
        }
        description = description.child(
            label(
                prompt
                    .as_deref()
                    .unwrap_or("This action needs review in the workspace."),
                14.,
                500.,
                p.ink,
            )
            .wrap(),
        );
        let mut actions = row().center_y().gap(8.).w_full().child(description);
        if s.can_respond() {
            let respond = |decision| {
                let approval = a["request"]["approvalId"].clone();
                move |s: &mut State| {
                    if s.approval
                        .as_ref()
                        .is_some_and(|a| a["request"]["approvalId"] == approval)
                    {
                        s.answer(decision)
                    }
                }
            };
            if prompt.is_some() && verify_approval(&a["tool"], &a["request"], true).is_ok() {
                actions = actions.child(p.button("Allow once", respond(true)));
            }
            actions = actions.child(p.button("Deny", respond(false)));
        }
        surface = surface.child(actions);
    } else if !turn.phase.is_empty()
        && !(s.nav.tasks.activity == workspace::Activity::Zen
            && matches!(turn.phase, "Working…" | "Using a tool…"))
    {
        surface = surface.child(label(turn.phase, 12., 500., p.muted).role("status"));
    }
    if !s.turn_active() && s.can_respond() && !turn.question.is_null() {
        surface = surface.child(
            col()
                .w_full()
                .max_h(190.)
                .scroll(ScrollSpec {
                    stick_bottom: false,
                })
                .child(question_panel(turn, p)),
        );
    } else if turn.question.is_null()
        && s.chat["inputRequests"]
            .as_array()
            .is_some_and(|q| !q.is_empty())
    {
        surface = surface.child(label(
            "Review this request in the secure workspace card.",
            13.,
            500.,
            p.muted,
        ));
    }
    if let Some(edit) = queue::editor(s, p) {
        surface = surface.child(edit);
    }
    if turn.queue["control"]["held"] == true {
        surface = surface.child(queue::paused(s, p));
    }
    if let Some(messages) = turn.queue["messages"].as_array().filter(|a| !a.is_empty()) {
        let mut list = col().gap(4.).w_full();
        for msg in messages {
            let mut entry = row()
                .gap(8.)
                .center_y()
                .w_full()
                .child(label("Queued", 12., 500., p.muted));
            if msg["mine"] == true
                && let Ok(id) = id(&msg["id"])
            {
                let key = id.to_owned();
                entry = entry.child(
                    label(
                        msg["text"].as_str().unwrap_or("Attachment"),
                        13.,
                        400.,
                        p.ink,
                    )
                    .grow(1.)
                    .wrap(),
                );
                if s.chat["readOnly"] != true && !s.queue_busy {
                    if queue::editable(turn, msg) {
                        let id = key.clone();
                        entry = entry.child(p.button("Edit", move |s| {
                            s.edit_queue(Some(&id));
                        }));
                    }
                    entry = entry.child(p.button("Withdraw", move |s| s.withdraw(&key)));
                }
            }
            list = list.child(entry);
        }
        surface = surface.child(
            col()
                .w_full()
                .max_h(92.)
                .scroll(ScrollSpec {
                    stick_bottom: false,
                })
                .child(list),
        );
    }
    surface
}

#[cfg(test)]
pub(crate) fn test_choice(question: Value, choice: &str) -> Result<Value> {
    let mut turn = Turn::default();
    turn.question = question;
    turn.answers[0].choices.push(choice.into());
    turn.response()
}
