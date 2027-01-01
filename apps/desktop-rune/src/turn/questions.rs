use super::*;

fn questions(request: &Value) -> &[Value] {
    request["questions"]
        .as_array()
        .filter(|qs| !qs.is_empty())
        .map(Vec::as_slice)
        .unwrap_or_else(|| std::slice::from_ref(request))
}
fn ordinary(request: &Value) -> bool {
    matches!(
        request["category"].as_str(),
        Some("preference" | "risk_tradeoff" | "approval")
    ) && request["status"] == "open"
        && request["skillImport"].is_null()
        && request["secretName"].is_null()
        && request["fields"].is_null()
        && questions(request).len() <= 4
        && id(&request["id"]).is_ok_and(|key| !key.starts_with("website-"))
}

impl Turn {
    pub(super) fn response(&self) -> Result<Value> {
        let request = &self.question;
        ensure!(
            ordinary(request),
            "Use the secure workspace card for this request."
        );
        let mut values = Vec::new();
        for (question, answer) in questions(request).iter().zip(&self.answers) {
            let text = answer.text.text.trim();
            ensure!(
                !answer.text.is_composing() && (!text.is_empty() || !answer.choices.is_empty()),
                "Answer each question first."
            );
            ensure!(
                text.encode_utf16().count() <= 8000
                    && answer.choices.len() <= 10
                    && (question["multiSelect"] == true || answer.choices.len() <= 1),
                "Check the response length and selections."
            );
            let mut value = json!({});
            if !text.is_empty() {
                value["text"] = json!(text);
            }
            if !answer.choices.is_empty() {
                ensure!(
                    answer.choices.iter().all(|choice| question["options"]
                        .as_array()
                        .is_some_and(|items| items.iter().any(|item| item == choice))),
                    "Refresh the available choices."
                );
                value["choices"] = json!(answer.choices);
            }
            values.push(value);
        }
        let mut body = if request["questions"]
            .as_array()
            .is_some_and(|q| !q.is_empty())
        {
            json!({"questions":values})
        } else {
            values.remove(0)
        };
        let version = request["updatedAt"]
            .as_str()
            .or(request["askedAt"].as_str())
            .context("Refresh this question.")?;
        body["expected"] = json!({"category":request["category"],"version":version});
        Ok(body)
    }
}

impl State {
    pub(crate) fn sync_question(&mut self) {
        let next = self.chat["inputRequests"]
            .as_array()
            .and_then(|qs| qs.iter().find(|q| ordinary(q)))
            .unwrap_or(&Value::Null);
        if &self.turn.question != next {
            self.turn.question = next.clone();
            self.turn.index = 0;
            self.turn.answers = Default::default();
        }
    }

    fn send_response(&mut self) {
        if self.busy || self.turn_active() || !self.can_respond() {
            return;
        }
        let (Ok(sid), Ok(key)) = (id(&self.chat["sessionId"]), id(&self.turn.question["id"]))
        else {
            return;
        };
        let path = format!(
            "/agent/conversations/{sid}/decisions/{key}/answer?teamId={}",
            self.team
        );
        let body = match self.turn.response() {
            Ok(v) => v,
            Err(e) => {
                self.notice = e.to_string();
                return;
            }
        };
        let team = self.team.clone();
        let sid = sid.to_owned();
        self.run(move |api, _| {
            let confirmed = match api.post(&path, body) {
                Ok(v) => v["ok"] == true,
                Err(e) if client::session_expired(&e) => return Err(e),
                Err(_) => false,
            };
            let result = api.thread(&team, &sid);
            Ok(Box::new(move |s| match result {
                Ok(chat) => {
                    s.settle(chat);
                    s.restore_turn();
                    if !confirmed {
                        s.notice = "Answer unconfirmed. Check the updated conversation.".into();
                    }
                }
                Err(e) if client::session_expired(&e) => s.expire_session(),
                Err(_) => {
                    s.turn.question = Value::Null;
                    s.turn.interrupted = true;
                    s.notice = "Check delivery before answering again.".into();
                }
            }))
        });
    }
}

pub(super) fn question_panel(turn: &Turn, p: &Palette) -> El {
    let i = turn.index;
    let request = &turn.question;
    let list = questions(request);
    let q = &list[i];
    let mut panel = col()
        .gap(5.)
        .w_full()
        .key("input-request")
        .child(label(q["question"].as_str().unwrap_or_default(), 14., 600., p.ink).wrap());
    if let Some(body) = request["body"].as_str() {
        panel = panel.child(label(body, 13., 400., p.ink).wrap().selectable(true));
    }
    for choice in q["options"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        let selected = turn.answers[i].choices.iter().any(|s| s == choice);
        let text = if selected {
            format!("✓ {choice}")
        } else {
            choice.to_owned()
        };
        let value = choice.to_owned();
        panel = panel.child(p.button_raw(&text, move |s| s.turn.pick_choice(i, &value)));
    }
    let input = text_input(&turn.answers[i].text, design::font(14., 400.))
        .key(format!("answer-{i}"))
        .label("Your answer")
        .placeholder("Your answer", p.muted)
        .single_line()
        .color(p.ink)
        .grow(1.)
        .min_w(0.)
        .h(32.)
        .on_edit(move |s: &mut State| &mut s.turn.answers[i].text);
    let mut controls = row().center_y().gap(6.).child(input);
    if i > 0 {
        controls = controls.child(p.button("Previous", |s| {
            s.turn.index = s.turn.index.saturating_sub(1)
        }));
    }
    if i + 1 < list.len() {
        controls = controls.child(p.button("Next", |s| {
            s.turn.index = (s.turn.index + 1).min(questions(&s.turn.question).len() - 1)
        }));
    } else {
        controls = controls.child(p.button("Send answer", State::send_response));
    }
    panel.child(controls)
}

impl State {
    pub(crate) fn choose_answer(&mut self, index: usize) -> bool {
        if self.busy || self.turn_active() || !self.can_respond() || !ordinary(&self.turn.question)
        {
            return false;
        }
        let i = self.turn.index;
        let Some(choice) = questions(&self.turn.question)
            .get(i)
            .and_then(|q| q["options"][index].as_str())
            .map(str::to_owned)
        else {
            return false;
        };
        self.turn.pick_choice(i, &choice);
        true
    }
}

impl Turn {
    fn pick_choice(&mut self, i: usize, choice: &str) {
        let Some(q) = questions(&self.question).get(i) else {
            return;
        };
        if self.index != i
            || !q["options"]
                .as_array()
                .is_some_and(|list| list.iter().any(|v| v == choice))
        {
            return;
        }
        let choices = &mut self.answers[i].choices;
        if let Some(pos) = choices.iter().position(|key| key == choice) {
            choices.remove(pos);
        } else {
            if q["multiSelect"] != true {
                choices.clear();
            }
            choices.push(choice.to_owned());
        }
    }
}
