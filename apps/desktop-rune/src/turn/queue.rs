use super::*;

fn has_waiting(queue: &Value) -> bool {
    queue["control"]["held"] != true
        && queue["messages"]
            .as_array()
            .is_some_and(|items| items.iter().any(|m| m["mine"] == true))
}

impl State {
    pub(super) fn refresh_queue(&mut self) {
        let (Some(api), Some(handle), Ok(sid)) = (
            self.api.clone(),
            self.handle.clone(),
            id(&self.chat["sessionId"]),
        ) else {
            return;
        };
        let path = format!("/agent/conversations/{sid}/queue?teamId={}", self.team);
        let token = self.turn.scope.clone();
        self.turn.queue_revision += 1;
        let revision = self.turn.queue_revision;
        let idle = !self.turn_active();
        let previously_waiting = has_waiting(&self.turn.queue) || self.notice == "Queued";
        std::thread::spawn(move || {
            let mut waiting = previously_waiting;
            for delay in [0, 350, 800, 1600, 3200] {
                std::thread::sleep(Duration::from_millis(delay));
                if token.load(Ordering::Acquire) {
                    return;
                }
                let result = api.get(&path);
                let pending = result.as_ref().is_ok_and(has_waiting);
                let drained = idle
                    && waiting
                    && !pending
                    && result.as_ref().is_ok_and(|q| q["control"]["held"] != true);
                dispatch(&handle, &token, move |s| {
                    if revision != s.turn.queue_revision {
                        return;
                    }
                    match result {
                        Ok(queue) => {
                            s.turn.queue = queue;
                            if drained && !s.turn_active() {
                                s.reconcile();
                            }
                        }
                        Err(e) if client::session_expired(&e) => s.expire_session(),
                        Err(_) => s.notice = "Could not refresh the queue.".into(),
                    }
                });
                if !idle || !pending {
                    break;
                }
                waiting = true;
            }
        });
    }

    pub(super) fn enqueue(&mut self, body: Value, steer: bool) {
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let token = self.turn.scope.clone();
        self.queue_busy = true;
        let steer = steer
            && self.chat["workspace"]["projectId"].is_string()
            && self.upload.is_none()
            && self.turn.question.is_null()
            && self.turn.queue["control"]["held"] != true;
        let stream = self.stream.clone();
        std::thread::spawn(move || {
            // Another run may finish between Send and admission. Attach to an admitted turn by ID.
            let result = api.admit(&body);
            // First secure an admission. A steering refusal leaves that same message in
            // the server queue. Never repeat the send after a lost steering response.
            let status = if matches!(result, Ok(true)) && steer && !token.load(Ordering::Acquire) {
                steer_queued(&api, &body, &stream)
            } else {
                Ok(false)
            };
            dispatch(&handle, &token, move |s| {
                s.queue_busy = false;
                match result {
                    Ok(queued) => {
                        s.accepted(&body["messages"][0]);
                        if queued {
                            s.notice = match status {
                                Ok(true) => "Sent to the running task",
                                Ok(false) => "Queued",
                                Err(e) if client::session_expired(&e) => {
                                    s.expire_session();
                                    return;
                                }
                                Err(_) => "Check delivery in the queue before trying again.",
                            }
                            .into();
                            s.refresh_queue();
                            if s.stream.is_empty() {
                                s.reconcile();
                            }
                        } else {
                            let resume = json!({"teamId":body["teamId"],"id":body["id"],"streamId":body["streamId"],"messages":[],"resume":true,"resumeFrom":0});
                            s.start_stream(resume)
                        }
                    }
                    Err(e) if client::session_expired(&e) => s.expire_session(),
                    Err(_) => {
                        s.notice = "Delivery uncertain. Check the queue before resending.".into();
                        s.refresh_queue();
                    }
                }
            });
        });
    }

    pub(super) fn withdraw(&mut self, key: &str) {
        if self.queue_busy
            || self.chat["readOnly"] == true
            || !self.turn.queue["messages"].as_array().is_some_and(|q| {
                q.iter()
                    .any(|m| m["mine"] == true && id(&m["id"]).ok() == Some(key))
            })
        {
            return;
        }
        let (Some(api), Some(handle), Ok(sid)) = (
            self.api.clone(),
            self.handle.clone(),
            id(&self.chat["sessionId"]),
        ) else {
            return;
        };
        let path = format!(
            "/agent/conversations/{sid}/queue/{key}?teamId={}",
            self.team
        );
        self.queue_busy = true;
        let token = self.turn.scope.clone();
        std::thread::spawn(move || {
            let result = api.change(reqwest::Method::DELETE, &path, None);
            dispatch(&handle, &token, move |s| {
                s.queue_busy = false;
                match result {
                    Ok(_) => s.notice = "Withdrawn".into(),
                    Err(e) if client::session_expired(&e) => {
                        s.expire_session();
                        return;
                    }
                    Err(_) => s.notice = "Withdrawal unconfirmed. Checking the queue…".into(),
                }
                s.refresh_queue();
            })
        });
    }
}

fn steer_queued(api: &Workspace, body: &Value, original: &str) -> Result<bool> {
    let team = id(&body["teamId"])?;
    let sid = id(&body["id"])?;
    let msg = &body["messages"][0];
    let queued = id(&msg["id"])?;
    let text = msg["parts"][0]["text"]
        .as_str()
        .context("Expected a text message")?;
    let chat = api.thread(team, sid)?;
    let runtime = &chat["runtimeState"];
    if chat["activeRun"]["streamId"] != original
        || runtime["schemaVersion"] != 2
        || runtime["actions"]["steer"] != true
        || runtime["actions"]["reply"] == true
    {
        return Ok(false);
    }
    let receipt = api.post(
        &format!("/agent/conversations/{sid}/steer?teamId={team}"),
        json!({"text":text,"queuedId":queued,"requestId":queued}),
    )?;
    ensure!(
        receipt["ok"] == true && receipt["messageId"].is_string(),
        "Missing steering receipt"
    );
    Ok(true)
}

pub(super) struct QueueEdit {
    key: String,
    revision: u64,
    text: TextEdit,
}
pub(super) fn editable(turn: &Turn, msg: &Value) -> bool {
    msg["mine"] == true
        && id(&msg["id"]).is_ok()
        && msg["streamId"].is_string()
        && msg["text"].is_string()
        && msg["metadata"]["mentions"].is_null()
        && turn.queue["control"]["revision"].is_u64()
        && turn.queue["control"]["held"] != true
        && turn.editing.is_none()
}

impl State {
    pub(crate) fn edit_queue(&mut self, key: Option<&str>) -> bool {
        if self.busy
            || self.queue_busy
            || self.chat["readOnly"] == true
            || !self.chat["workspace"]["projectId"].is_string()
        {
            return false;
        }
        let Some(message) = self.turn.queue["messages"].as_array().and_then(|items| {
            items
                .iter()
                .rev()
                .find(|m| editable(&self.turn, m) && key.is_none_or(|key| m["id"] == key))
        }) else {
            return false;
        };
        self.turn.editing = Some(QueueEdit {
            key: message["id"].as_str().unwrap().into(),
            revision: self.turn.queue["control"]["revision"].as_u64().unwrap(),
            text: TextEdit::new(message["text"].as_str().unwrap()),
        });
        true
    }

    pub(crate) fn cancel_queue_edit(&mut self) -> bool {
        if self.turn.editing.take().is_none() {
            return false;
        }
        if let Some(handle) = &self.handle {
            handle.update(|_, tx| tx.focus("composer", false));
        }
        true
    }

    fn revise_queue(&mut self) {
        let Some(edit) = &self.turn.editing else {
            return;
        };
        let (Some(api), Some(handle), Ok(sid)) = (
            self.api.clone(),
            self.handle.clone(),
            id(&self.chat["sessionId"]),
        ) else {
            return;
        };
        if self.queue_busy
            || self.busy
            || self.chat["readOnly"] == true
            || edit.text.is_composing()
            || edit.text.text.trim().is_empty()
            || edit.text.text.encode_utf16().count() > 16000
        {
            return;
        }
        if self.turn.queue["control"]["revision"] != edit.revision {
            self.notice = "The queue changed. Copy your edits and reopen the message.".into();
            return;
        }
        let path = format!(
            "/agent/conversations/{sid}/queue/control?teamId={}",
            self.team
        );
        let data =
            json!({"action":"edit","id":edit.key,"revision":edit.revision,"text":edit.text.text});
        self.queue_busy = true;
        let token = self.turn.scope.clone();
        std::thread::spawn(move || {
            let result = api.post(&path, data);
            dispatch(&handle, &token, move |s| {
                s.queue_busy = false;
                match result {
                    Ok(v) if v["ok"] == true => {
                        s.cancel_queue_edit();
                        s.notice = "Queued message updated".into();
                    }
                    Err(e) if client::session_expired(&e) => {
                        s.expire_session();
                        return;
                    }
                    _ => {
                        s.notice = "Update unconfirmed. Check the queue and keep your edits.".into()
                    }
                }
                s.refresh_queue();
            });
        });
    }
}

pub(super) fn editor(s: &State, p: &Palette) -> Option<El> {
    let edit = s.turn.editing.as_ref()?;
    let changed = s.turn.queue["control"]["revision"] != edit.revision;
    let locked = s.queue_busy || s.busy || s.chat["readOnly"] == true;
    Some(
        col()
            .w_full()
            .gap(4.)
            .child(
                label(
                    if changed {
                        "The queue changed. Copy your edits and reopen the message."
                    } else {
                        "Edit queued message"
                    },
                    12.,
                    500.,
                    p.muted,
                )
                .wrap(),
            )
            .child(
                row()
                    .w_full()
                    .gap(5.)
                    .center_y()
                    .child(
                        rune::auto_grow(
                            text_input(&edit.text, design::font(14., 400.))
                                .key("queued-edit")
                                .label("Edit queued message")
                                .color(p.ink)
                                .fill(p.sunken)
                                .radius(6.)
                                .px(8.)
                                .on_edit_opt(|s: &mut State| {
                                    (!s.queue_busy)
                                        .then_some(&mut s.turn.editing)
                                        .and_then(|edit| edit.as_mut().map(|v| &mut v.text))
                                })
                                .on_mount_any(|tx| tx.focus("queued-edit", false)),
                            1,
                            3,
                        )
                        .grow(1.)
                        .min_w(0.),
                    )
                    .child(
                        p.button("Cancel", |s| {
                            s.cancel_queue_edit();
                        })
                        .disabled(locked),
                    )
                    .child(p.primary(
                        "Save",
                        !locked
                            && !changed
                            && !edit.text.text.trim().is_empty()
                            && edit.text.text.encode_utf16().count() <= 16000,
                        State::revise_queue,
                    )),
            ),
    )
}

#[test]
fn queue_edit_uses_latest_owned_revision_without_touching_the_draft() {
    let mut s = State {
        chat: json!({"workspace":{"projectId":"project"}}),
        edit: TextEdit::new("Original · 雪"),
        ..Default::default()
    };
    s.turn.queue = json!({"control":{"revision":8},"messages":[
        {"mine":true,"id":"first","text":"One","streamId":"a"},
        {"mine":true,"id":"last","text":"Two","streamId":"b"},
        {"mine":false,"id":"other","text":"Three","streamId":"c"}
    ]});
    assert!(s.edit_queue(None));
    let edit = s.turn.editing.as_ref().unwrap();
    assert_eq!(
        (edit.key.as_str(), edit.revision, edit.text.text.as_str()),
        ("last", 8, "Two")
    );
    assert_eq!(s.edit.text, "Original · 雪");
    s.cancel_queue_edit();
    s.turn.queue["control"]["held"] = true.into();
    assert!(!s.edit_queue(None));
}

fn queue_action(queue: &Value) -> Option<(&'static str, u64)> {
    let control = &queue["control"];
    if control["held"] != true || control["canResume"] != true || control["settling"] == true {
        return None;
    }
    let action = if control["reason"] == "delivery_unknown" {
        if !control["uncertain"]
            .as_array()
            .is_some_and(|a| !a.is_empty())
        {
            return None;
        }
        "review"
    } else {
        "resume"
    };
    Some((action, control["revision"].as_u64()?))
}

pub(super) fn paused(s: &State, p: &Palette) -> El {
    let action = queue_action(&s.turn.queue);
    let review = s.turn.queue["control"]["reason"] == "delivery_unknown";
    let message = if review {
        "Delivery is uncertain. Check history and set aside unconfirmed messages without resending."
    } else {
        "Queue paused. Review delivery before resuming."
    };
    let mut bar = row()
        .w_full()
        .center_y()
        .gap(5.)
        .child(label(message, 13., 500., p.muted).wrap().grow(1.).min_w(0.));
    if let Some((action, revision)) = action {
        bar = bar.child(
            p.button(
                if review {
                    "Review and set aside"
                } else {
                    "Resume queue"
                },
                move |s| {
                    if s.turn_active()
                        || s.busy
                        || s.chat["readOnly"] == true
                        || queue_action(&s.turn.queue) != Some((action, revision))
                    {
                        return;
                    }
                    let Ok(sid) = id(&s.chat["sessionId"]) else {
                        return;
                    };
                    let path =
                        format!("/agent/conversations/{sid}/queue/control?teamId={}", s.team);
                    let token = s.turn.scope.clone();
                    s.run(move |api, _| {
                        let result = api.post(&path, json!({"action":action,"revision":revision}));
                        Ok(Box::new(move |s| {
                            if token.load(Ordering::Acquire) {
                                return;
                            }
                            match result {
                                Ok(v) if v["ok"] == true => {
                                    s.notice = if review {
                                        "Delivery reviewed"
                                    } else {
                                        "Queue resumed"
                                    }
                                    .into();
                                    s.refresh_queue();
                                    s.reconcile();
                                }
                                Err(e) if client::session_expired(&e) => s.expire_session(),
                                _ => {
                                    s.notice =
                                        "Queue update unconfirmed. Review the latest state.".into();
                                    s.refresh_queue();
                                }
                            }
                        }))
                    });
                },
            )
            .disabled(s.turn_active() || s.busy || s.chat["readOnly"] == true),
        );
    }
    bar.child(
        p.button("Refresh", State::refresh_queue)
            .disabled(s.queue_busy),
    )
}

#[test]
fn an_uncertain_queue_must_be_reviewed_before_it_can_resume() {
    let mut q = json!({"control":{"reason":"delivery_unknown","revision":9,"held":true,"settling":false,"canResume":true,"uncertain":[{"id":"pending"}]}});
    assert_eq!(queue_action(&q), Some(("review", 9)));
    q["control"]["settling"] = true.into();
    assert_eq!(queue_action(&q), None);
    q["control"]["settling"] = false.into();
    q["control"]["reason"] = "stopped".into();
    assert_eq!(queue_action(&q), Some(("resume", 9)));
    q["control"]["canResume"] = false.into();
    assert_eq!(queue_action(&q), None);
}
