use super::*;

#[test]
fn accepting_a_send_keeps_input_focus_and_discards_the_sent_history() {
    let mut s = State::default();
    crate::scene(&mut s);
    let mut rt = rune::Runtime::new(s, crate::view::render, (920., 650.), rune::Env::default());
    rt.frame(0.);
    rt.ime(rune::Ime::Commit("Sent".into()));
    rt.frame(0.1);
    rt.update(|s, _| s.accepted(&message("Sent")));
    rt.frame(0.2);
    assert!(rt.state.edit.text.is_empty());
    assert!(!rt.state.edit.has_history());
    rt.ime(rune::Ime::Commit("Next 雪".into()));
    rt.frame(0.3);
    assert_eq!(rt.state.edit.text, "Next 雪");
}

#[test]
fn a_question_is_versioned_and_secure_cards_never_become_text_fields() {
    let mut s = State {
        chat: json!({"sessionId":"one","inputRequests":[
            {"id":"a","status":"open","category":"credential","question":"Password"},
            {"id":"b","status":"open","category":"preference","askedAt":"2026-12-31T12:00:00.000Z","questions":[
                {"question":"Choose","options":["One","Two"],"multiSelect":true},{"question":"When?"}
            ]}
        ]}),
        ..Default::default()
    };
    s.sync_question();
    assert_eq!(s.turn.question["id"], "b");
    s.turn.answers[0].choices = vec!["Two".into(), "One".into()];
    assert!(s.turn.response().is_err());
    s.turn.answers[1].text = TextEdit::new("Today");
    assert_eq!(
        s.turn.response().unwrap(),
        json!({"questions":[{"choices":["Two","One"]},{"text":"Today"}],
            "expected":{"version":"2026-12-31T12:00:00.000Z","category":"preference"}})
    );
    s.chat["inputRequests"][1]["updatedAt"] = json!("2027-01-01T12:00:00.000Z");
    s.sync_question();
    assert!(s.turn.response().is_err());
    s.chat["inputRequests"][1]["id"] = json!("website-one");
    s.sync_question();
    assert!(s.turn.question.is_null());
}

#[test]
fn reader_lifetime_draft_and_queue_are_independent() {
    let mut s = State::default();
    let scope = s.turn.scope.clone();
    let old = s.replace_reader();
    let active = s.replace_reader();
    assert!(old.load(Ordering::Acquire));
    assert!(!active.load(Ordering::Acquire) && !scope.load(Ordering::Acquire));
    s.edit = TextEdit::new("A newer draft");
    s.pending = Some(message("Sent"));
    s.stream = "stream".into();
    s.frame(json!({"type":"tool-input-start"}), None);
    assert!(s.turn.can_queue(&s));
    assert_eq!(s.edit.text, "A newer draft");
    s.frame(json!({"type":"reasoning-delta","delta":"private"}), None);
    assert!(s.partial.is_empty());
    s.turn.stop_intent = Some(stop::Intent::sending("stream".into()));
    assert!(!s.turn.can_queue(&s));
    s.leave_turn();
    assert!(active.load(Ordering::Acquire) && scope.load(Ordering::Acquire));
    assert!(!s.turn_active() && s.turn.stop_intent.is_none());
}

#[test]
fn approval_and_reply_are_bound_to_the_requested_identity() {
    let request =
        json!({"toolCallId":"a","approvalId":"decision","signature":"signature","source":"openab"});
    let mut tool = json!({"toolName":"read_file","toolCallId":"a","input":{"path":"notes.txt"}});
    assert_eq!(
        approval_message(&tool, &request, true).unwrap()["parts"][0]["approval"],
        json!({"id":"decision","approved":true,"source":"openab","signature":"signature"})
    );
    tool["input"]["command"] = json!("private");
    assert!(effect(&tool).is_none() && approval_message(&tool, &request, true).is_err());
    assert!(approval_message(&tool, &request, false).is_ok());
    tool["toolCallId"] = json!("b");
    assert!(approval_message(&tool, &request, false).is_err());
    let chat = json!({"messages":[{"id":"old","metadata":{"sender":{"type":"agent","id":"a"}}},{"id":"sent"},{"id":"after","metadata":{"sender":{"type":"agent","id":"b"}}}]});
    let after = replies_after(&chat, &json!("sent")).unwrap();
    assert!(!after.iter().any(|m| from_bot(m, "a")));
    assert!(after.iter().any(|m| from_bot(m, "b")));
}

#[test]
fn a_restored_dm_resumes_only_the_selected_recipient_and_preserves_the_next_draft() {
    let waiting = Reply {
        message: "sent".into(),
        bot: "pia".into(),
    };
    for (owner, bot, resumes) in [
        ("owner", "other", true),
        ("other", "other", false),
        ("owner", "pia", false),
    ] {
        let mut s = State {
            edit: TextEdit::new("Next · 雪"),
            user: "owner".into(),
            chat: json!({"sessionId":"dm", "kind":"channel","agentSessionIds":["pia","other"], "messages":[
                {"id":"sent","metadata":{"sender":{"type":"user","id":owner}}},
                {"id":"reply","metadata":{"sender":{"type":"agent","id":bot}}}
            ]}),
            ..State::default()
        };
        s.turn.waiting = Some(waiting.clone());
        s.resume_reply();
        assert_eq!(s.pending.is_some(), resumes);
        assert_eq!(s.turn.admitted, resumes);
        assert_eq!(s.edit.text, "Next · 雪");
    }
}

#[test]
fn a_reconnect_attempt_does_not_acknowledge_delivery_or_drop_the_composer() {
    let mut s = State {
        edit: TextEdit::new("Keep me"),
        pending: Some(message("Keep me")),
        unconfirmed: Some("pending".into()),
        ..Default::default()
    };
    s.frame(json!({"type":"reconnecting"}), None);
    assert!(s.awaiting_admission());
    assert!(!s.turn.admitted);
    assert_eq!(s.edit.text, "Keep me");
}

#[test]
fn native_control_approval_requires_a_bound_public_operation() {
    let id = format!("ngertiin-{}", Uuid::new_v4());
    let request = json!({"toolCallId":id,"approvalId":id});
    let mut tool = json!({"toolName":"local_cua","toolCallId":id,"input":{
        "title":"type · Editor.exe","app":{"app":"Editor.exe","action":"type"}
    }});
    assert!(
        effect(&tool)
            .unwrap()
            .contains("replace the focused text in Editor.exe")
    );
    assert!(approval_message(&tool, &request, true).is_ok());
    assert!(approval_message(&tool, &json!({"toolCallId":id,"approvalId":"old"}), true).is_err());
    tool["input"]["app"]["text"] = "private".into();
    assert!(effect(&tool).is_none());
    assert!(approval_message(&tool, &request, false).is_ok());
    for (action, app) in [
        ("type", "../Editor"),
        ("run", "Editor"),
        ("read", "ngertiin-desktop"),
    ] {
        tool["input"] =
            json!({"title":format!("{action} · {app}"),"app":{"app":app,"action":action}});
        assert!(approval_message(&tool, &request, true).is_err());
    }
}

#[test]
fn live_control_does_not_reopen_the_turn_or_resubmit_the_operation() {
    let key = format!("ngertiin-{}", Uuid::new_v4());
    let chat = json!({"sessionId":"chat", "isOwner":true,"teamId":"one"});
    let card = json!({"request":{"toolCallId":key,"approvalId":key,"liveControl":true},
    "tool":{"toolName":"local_cua","toolCallId":key,"input":{
        "title":"type · Editor","app":{"app":"Editor","action":"type"}
    }}});
    let (path, answer) = control_decision(&chat, "one", &card, true).unwrap();
    assert_eq!(
        path,
        format!("/agent/conversations/chat/permissions/{key}?teamId=one")
    );
    assert_eq!(answer, json!({"decision":"approved","liveControl":true}));
    assert!(approval_message(&card["tool"], &card["request"], true).is_err());
    assert!(control_decision(&chat, "team2", &card, true).is_err());
    let mut channel = json!({
        "sessionId":"dm", "teamId":"one", "kind":"channel", "agentSessionIds":["pia","dara"]
    });
    let mut scoped = card.clone();
    scoped["bot"] = json!("dara");
    scoped["channel"] = json!("dm");
    assert_eq!(
        control_decision(&channel, "one", &scoped, false).unwrap().0,
        format!("/agent/conversations/dm/agents/dara/permissions/{key}?teamId=one")
    );
    let mut state = State {
        chat: channel.clone(),
        ..Default::default()
    };
    state.turn.admitted = true;
    state.turn.responder = Some("pia".into());
    state.channel_control(Some(scoped.clone()));
    assert!(state.approval.is_none());
    state.turn.responder = Some("dara".into());
    state.turn.answered_control = Some(key.clone());
    state.channel_control(Some(scoped.clone()));
    assert!(state.approval.is_none());
    channel["agentSessionIds"] = json!(["pia"]);
    assert!(control_decision(&channel, "one", &scoped, true).is_err());
    assert!(control_decision(&chat, "one", &scoped, true).is_err());
    let mut s = State {
        approval: Some(card),
        stream: "original".into(),
        ..Default::default()
    };
    s.frame(json!({"type":"reconnecting"}), None);
    assert!(s.approval.is_some());
    s.frame(
        json!({"type":"tool-output-available","toolCallId":key}),
        None,
    );
    assert!(s.approval.is_none());
}
