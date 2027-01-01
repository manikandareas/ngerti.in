use super::*;
use rune::{Env, Runtime};

fn state() -> State {
    let mut s = State::default();
    crate::scene(&mut s);
    s
}

pub(super) fn runtime(s: State) -> Runtime<State> {
    let mut rt = Runtime::new(
        s,
        |s, _| {
            let p = Palette::new(s.dark);
            let kit = Kit::neutral(s.dark);
            let surface = col().w_full().h_full().fill(p.sheet);
            render(s, &p, 570., &kit, surface).child(
                el().key("composer")
                    .w_full()
                    .h(if s.edit.text.is_empty() { 54. } else { 136. }),
            )
        },
        (620., 530.),
        Env::default(),
    );
    rt.frame(0.);
    rt.frame(0.1);
    rt
}

fn post(i: usize) -> Value {
    json!({"role":"user","parts":[{"type":"text","text":format!("Visible message {i}")}],"id":format!("p{i}")})
}

#[test]
fn follow_bottom_and_keep_the_reader_still_during_stream_and_composer_growth() {
    let mut s = state();
    s.chat["messages"] = Value::Array((0..60).map(post).collect());
    let key = find::history_key(&s);
    let mut rt = runtime(s);
    assert_eq!(rt.scroll_at_bottom(&key), Some(true));
    let end = rt.scroll_offset_f64(&key).unwrap().1;
    assert!(end > 800.);
    rt.update(|s, _| {
        s.edit = rune::TextEdit::new("Growing composer");
        s.partial = "## One\n\nMore **text**".into();
    });
    rt.frame(0.016);
    assert_eq!(rt.scroll_at_bottom(&key), Some(true));
    assert!(rt.scroll_offset_f64(&key).unwrap().1 > end + 80.);
    rt.update(|_, tx| {
        tx.release_stick_bottom(&key);
        tx.scroll_to_y(&key, 950.);
    });
    rt.frame(0.1);
    rt.frame(0.2);
    let (x, y) = rt.find("message-p20").unwrap();
    rt.wheel(x, y, 36.);
    for _ in 0..24 {
        rt.frame(0.04);
    }
    let offset = rt.scroll_offset_f64(&key).unwrap().1;
    assert!(
        (offset - 950.).abs() > 1.,
        "the wheel should move the reading position"
    );
    assert!(offset > 0. && offset < end - 100.);
    let (_, anchor) = rt.find("message-p20").unwrap();

    rt.update(|s, _| {
        s.partial.push_str("\n\n```rust\nlet answer = 42;");
        s.edit = rune::TextEdit::default();
    });
    rt.frame(0.016);
    for _ in 0..18 {
        rt.frame(0.04);
    }
    assert!(
        (rt.find("message-p20").unwrap().1 - anchor).abs() < 1.,
        "anchor {anchor} -> {}, scroll {offset} -> {:?}, max {:?}",
        rt.find("message-p20").unwrap().1,
        rt.scroll_offset_f64(&key),
        rt.scroll_max_f64(&key)
    );
    assert!(rt.find("history-latest").is_some());
    let (x, y) = rt.find("history-latest").unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.1);
    assert_eq!(rt.scroll_at_bottom(&key), Some(true));
}

#[test]
fn older_page_owns_its_cursor_and_never_replaces_live_rows_or_leaks_between_sessions() {
    let mut s = state();
    s.chat["messagesFirstIndex"] = json!(940);
    s.chat["messages"] = Value::Array((940..1000).map(post).collect());
    let scope = Scope::new(&s);
    s.transcript = Transcript {
        cursors: vec![940, 910],
        earlier: Some(Page {
            first: 880,
            rows: (880..910).map(post).collect(),
        }),
        ..Default::default()
    };
    assert!(!scope.active(&s));
    let scope = Scope::new(&s);
    assert!(scope.active(&s));
    s.partial = "A current reply".into();
    let mut rt = runtime(s);
    assert!(rt.find("message-p880").is_some());
    assert!(rt.find("message-p990").is_none());
    assert!(rt.find("live-message").is_none());
    assert!(rt.find("history-newer").is_some());
    assert_eq!(rt.state.transcript.before(&rt.state), 880);
    assert_eq!(
        rt.scroll_offset_f64(&find::history_key(&rt.state))
            .unwrap()
            .1,
        0.
    );
    rt.update(|s, _| latest(s));
    rt.frame(0.1);
    assert!(!scope.active(&rt.state));
    assert!(rt.find("live-message").is_some());
    assert_eq!(rt.state.chat["messages"][0]["id"], "p940");
    assert_eq!(
        rt.scroll_at_bottom(&find::history_key(&rt.state)),
        Some(true)
    );
}

#[test]
fn only_attributed_posts_enter_a_channel_and_copy_excludes_runtime_parts() {
    let mut s = state();
    s.chat["kind"] = json!("channel");
    s.chat["group"] = json!(true);
    let mut msg = json!({"role":"user","id":"reply","metadata":{"version":1,"source":"agent.thread","sentAt":"2027-01-01T01:02:03Z","sender":{"id":"helper","displayName":"Bily","type":"agent"}},
        "parts":[{"type":"text","text":"**Hello**!"},
            {"type":"reasoning","text":"secret"},
            {"type":"tool","toolName":"shell","input":{"command":"secret"},"output":"secret"}]});
    assert_eq!(author(&s, &msg, false), Some(Author::Bot("helper", "Bily")));
    let generated = json!({"role":"user","parts":[{"type":"text","text":"The user selected this local file path in the Ngertiin UI:\n<local_file_path>secret</local_file_path>\nWhen the user asks about the file, use local_exec to inspect it directly."}]});
    assert!(message_content(&generated).is_empty());
    let mut hidden = post(3);
    hidden["metadata"] = json!({"version":1,"source":"agent.resource","sentAt":"x","sender":{"id":"internal","displayName":"Runtime","type":"system"}});
    s.chat["messages"] = json!([hidden, msg]);
    msg["metadata"] = Value::Null;
    assert_eq!(author(&s, &msg, false), None);
    let mut rt = runtime(s);
    assert!(rt.find("message-p3").is_none());
    let (x, y) = rt.find("message-reply-copy").unwrap();
    rt.pointer_move(x, y);
    rt.frame(0.);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.016);
    assert_eq!(rt.take_copy_request().as_deref(), Some("**Hello**!"));
}

#[test]
fn public_chart_and_artifact_cards_render_while_raw_tool_data_stays_hidden() {
    let mut s = state();
    s.chat["messages"] = json!([
        {"role":"assistant","id":"result","parts":[
          {"type":"tool","toolName":"render_chart","state":"output-available","toolCallId":"c","output":{"type":"bar","title":"Growth","xKey":"week","series":[{"key":"count"}],"data":[{"week":"One","count":12}]}},
          {"type":"tool","toolName":"render_artifact","state":"output-available","toolCallId":"a","input":{"artifactId":"notes","kind":"markdown","title":"Notes","content":"# Release"}},
          {"type":"tool","toolName":"render_artifact","state":"output-error","toolCallId":"f","input":{"artifactId":"failed","kind":"html","title":"Failed","content":"private"}},
          {"type":"tool","toolName":"run_command","state":"output-available","toolCallId":"x","output":"private"}
        ]}
    ]);
    let rt = runtime(s);
    for (i, shown) in [true, true, false, false].into_iter().enumerate() {
        assert_eq!(
            rt.find(&format!("message-result-card-{i}")).is_some(),
            shown
        );
    }
}

#[test]
fn only_a_completed_public_html_card_can_open_a_preview() {
    let mut s = state();
    let mut part = json!({"type":"tool","toolName":"render_artifact","state":"input-available",
        "toolCallId":"review","input":{"artifactId":"review","kind":"html","title":"Review","content":"<button>Run</button>"}});
    s.chat["messages"] = json!([{"role":"assistant","id":"a","parts":[part]}]);
    let mut rt = runtime(s);
    let button = "message-a-card-0-preview";
    assert!(rt.find(button).is_none());
    part["state"] = json!("output-available");
    rt.update(move |s, _| s.chat["messages"][0]["parts"][0] = part);
    rt.frame(0.016);
    assert!(rt.state.preview.is_none());
    let (x, y) = rt.find(button).unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.016);
    assert!(rt.state.preview.is_some());
}

#[test]
fn addressed_group_bot_is_projected_for_display_find_and_copy_only() {
    let mut s = state();
    s.api = Some(crate::client::transcript::test_workspace());
    let link = "https://example.test/teams/fixture/agent/dara?mention=bot";
    let text = format!("{link}, check this");
    let origin = s.api.as_ref().unwrap().conversation_origin().to_owned();
    let mut msg = json!({"role":"user","id":"sent",
        "metadata":{"version":1,"source":"ngertiin","sentAt":"2027-01-01T01:02:03Z",
            "sender":{"type":"user","id":"local","displayName":"Me"},
            "references":[{"kind":"bot","id":"dara","addressed":true}]},
        "parts":[{"type":"text","text":text}]});
    s.chat = json!({"sessionId":"one","kind":"channel","group":true,
        "agentSessionIds":["dara","other"],"faces":[{"id":"dara","name":"Dara","agent":{}}],
        "messages":[msg]});
    assert_eq!(
        project_mentions(&s, &origin, &msg, text.clone()),
        "@Dara, check this"
    );
    for untouched in [
        link.replace("example.test", "example.test.invalid"),
        link.replace("/fixture/", "/other/"),
        link.replace("/dara?", "/other?"),
        format!("{link}&source=elsewhere"),
        format!("[Dara]({link})"),
        format!("prefix{link}"),
    ] {
        assert_eq!(
            project_mentions(&s, &origin, &msg, untouched.clone()),
            untouched
        );
    }
    s.chat["agentSessionIds"] = json!(["other"]);
    assert_eq!(project_mentions(&s, &origin, &msg, text.clone()), text);
    s.chat["agentSessionIds"] = json!(["dara", "other"]);
    msg["metadata"]["references"][0]["addressed"] = json!(false);
    assert_eq!(project_mentions(&s, &origin, &msg, text.clone()), text);
    msg["metadata"]["references"] = Value::Null;
    assert_eq!(project_mentions(&s, &origin, &msg, text.clone()), text);
    let mut rt = runtime(s);
    let (x, y) = rt.find("message-sent-copy").unwrap();
    rt.pointer_move(x, y);
    rt.frame(0.);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.016);
    assert_eq!(rt.take_copy_request().as_deref(), Some("@Dara, check this"));
    rt.update(|s, _| s.find_in_conversation());
    rt.frame(0.);
    rt.update(|_, tx| tx.focus("conversation-find", false));
    rt.frame(0.);
    rt.ime(rune::Ime::Commit("@Dara".into()));
    rt.frame(0.);
    rt.frame(0.1);
    assert!(
        rt.elements()
            .iter()
            .any(|e| e.key.as_deref() == Some("find-count") && e.label.as_deref() == Some("1/1"))
    );
    assert_eq!(rt.state.chat["messages"][0]["parts"][0]["text"], text);
}
