//! The abort endpoint acknowledges intent. Only the server can confirm
//! whether the run is still active.
use super::*;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Sending,
    Requested,
    Checking,
    Unknown,
    Active,
}

pub(super) struct Intent {
    stream: String,
    phase: Phase,
}

impl Intent {
    pub(super) fn sending(stream: String) -> Self {
        Self {
            stream,
            phase: Phase::Sending,
        }
    }

    pub(super) fn pending(&self) -> bool {
        !matches!(self.phase, Phase::Active | Phase::Unknown)
    }

    pub(super) fn label(&self) -> &'static str {
        match self.phase {
            Phase::Sending => "Requesting stop…",
            Phase::Requested => "Stop requested",
            Phase::Checking => "Checking run…",
            Phase::Unknown => "Check status",
            Phase::Active => "Retry stop",
        }
    }

    pub(super) fn ended(&self, chat: &Value) -> bool {
        ended(chat, &self.stream)
    }
}

fn ended(chat: &Value, stream: &str) -> bool {
    match chat.get("activeRun") {
        Some(Value::Null) => true,
        Some(active) => id(&active["streamId"]).is_ok_and(|current| current != stream),
        None => false,
    }
}

pub(super) fn request(api: &Workspace, stream: &str) -> Result<bool> {
    match api.post(&format!("/agent/chat/{stream}/abort"), json!({})) {
        Ok(r) => Ok(matches!(r["status"].as_str(), Some("local" | "forwarded"))),
        Err(e) if client::session_expired(&e) => Err(e),
        // An absent run or a lost acknowledgement still requires a read.
        Err(_) => Ok(false),
    }
}

pub(super) fn confirm(
    api: &Workspace,
    team: &str,
    sid: &str,
    stream: &str,
    once: bool,
) -> Result<Option<Value>> {
    // Match the reference client's heartbeat and abandoned-run grace periods.
    let delays: &[u64] = if once { &[0] } else { &[1, 5, 15] };
    for seconds in delays {
        api.delay(Duration::from_secs(*seconds))?;
        let chat = api.thread(team, sid)?;
        if ended(&chat, stream) {
            return Ok(Some(chat));
        }
        ensure!(
            chat["activeRun"]["streamId"] == stream,
            "Missing run status"
        );
    }
    Ok(None)
}

impl State {
    // The server may have accepted a queued turn or kept a run active
    // after its local reader disconnected.
    pub(super) fn stop_target(&self) -> Option<&str> {
        if self.chat["readOnly"] == true || self.chat["canRespondToRun"] == false {
            return None;
        }
        if !self.stream.is_empty() {
            return Some(&self.stream);
        }
        if self.busy || self.chat["kind"] == "channel" {
            return None;
        }
        id(&self.chat["activeRun"]["streamId"]).ok()
    }

    pub(super) fn stop(&mut self) {
        let (Some(api), Some(handle), Some(sid)) = (
            self.api.clone(),
            self.handle.clone(),
            self.chat["sessionId"].as_str(),
        ) else {
            return;
        };
        let Some(target) = self.stop_target() else {
            return;
        };
        let (stream, check_only) = match &self.turn.stop_intent {
            Some(intent) if intent.phase == Phase::Unknown => (intent.stream.clone(), true),
            Some(intent) if intent.phase == Phase::Active => (intent.stream.clone(), false),
            None => (target.to_owned(), false),
            _ => return,
        };
        if stream != target {
            return;
        }
        self.turn.stop_intent = Some(if check_only {
            Intent {
                stream: stream.clone(),
                phase: Phase::Checking,
            }
        } else {
            Intent::sending(stream.clone())
        });
        let sid = sid.to_owned();
        let team = self.team.clone();
        std::thread::spawn(move || {
            let result = (|| {
                if !check_only {
                    let accepted = request(&api, &stream)?;
                    let target = stream.clone();
                    let scope = api.clone();
                    handle.update(move |s, _| {
                        if s.api.as_ref().is_some_and(|a| a.same_scope(&scope))
                            && let Some(intent) = &mut s.turn.stop_intent
                            && intent.stream == target
                        {
                            intent.phase = if accepted {
                                Phase::Requested
                            } else {
                                Phase::Checking
                            };
                        }
                    });
                }
                confirm(&api, &team, &sid, &stream, check_only)
            })();
            handle.update(move |s, _| {
                let Some(intent) = &mut s.turn.stop_intent else {
                    return;
                };
                if intent.stream != stream
                    || s.chat["sessionId"] != sid
                    || !s.api.as_ref().is_some_and(|a| a.same_scope(&api))
                {
                    return;
                }
                match result {
                    Ok(Some(chat)) => {
                        s.settle(chat);
                        s.restore_turn();
                    }
                    Ok(None) => {
                        intent.phase = Phase::Active;
                        s.notice = "The run is still active.".into();
                    }
                    Err(error) if client::session_expired(&error) => s.expire_session(),
                    Err(_) => {
                        intent.phase = Phase::Unknown;
                        s.notice = "Stop unconfirmed. Check the run before retrying.".into();
                    }
                }
            });
        });
    }
}

#[test]
fn only_a_settled_or_replaced_active_run_confirms_its_end() {
    assert!(!ended(&json!({}), "a"));
    assert!(!ended(&json!({"activeRun":{"streamId":""}}), "a"));
    assert!(!ended(&json!({"activeRun":{"streamId":"a"}}), "a"));
    assert!(!ended(&json!({"activeRun":{"status":"cancelling"}}), "a"));
    assert!(ended(&json!({"activeRun":null}), "a"));
    assert!(ended(&json!({"activeRun":{"streamId":"b"}}), "a"));
}

#[test]
fn a_restored_task_can_stop_only_its_permitted_active_run() {
    let mut state = State {
        chat: json!({"sessionId":"task","activeRun":{"streamId":"resumed"}}),
        ..Default::default()
    };
    assert_eq!(state.stop_target(), Some("resumed"));
    state.chat["canRespondToRun"] = json!(false);
    assert_eq!(state.stop_target(), None);
    state.chat["canRespondToRun"] = json!(true);
    state.chat["readOnly"] = json!(true);
    assert_eq!(state.stop_target(), None);
    state.chat["readOnly"] = json!(false);
    state.chat["kind"] = json!("channel");
    assert_eq!(state.stop_target(), None);
}
