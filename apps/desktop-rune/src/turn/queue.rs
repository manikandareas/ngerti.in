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

    pub(super) fn enqueue(&mut self, body: Value) {
        let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) else {
            return;
        };
        let token = self.turn.scope.clone();
        self.queue_busy = true;
        std::thread::spawn(move || {
            // Another run may finish between Send and admission. Attach to an admitted turn by ID.
            let result = api.admit(&body);
            dispatch(&handle, &token, move |s| {
                s.queue_busy = false;
                match result {
                    Ok(queued) => {
                        s.accepted(&body["messages"][0]);
                        if queued {
                            s.notice = "Queued".into();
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
