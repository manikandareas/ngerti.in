use super::*;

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
