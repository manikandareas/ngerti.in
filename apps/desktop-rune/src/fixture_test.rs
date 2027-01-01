use super::*;
use std::{env, path::PathBuf, thread, time::Instant};

fn wait<T>(mut read: impl FnMut() -> Result<Option<T>>) -> Result<T> {
    let deadline = Instant::now() + Duration::from_secs(25);
    loop {
        if let Some(v) = read()? {
            return Ok(v);
        }
        ensure!(
            Instant::now() < deadline,
            "Timed out waiting for the fixture"
        );
        thread::sleep(Duration::from_millis(150))
    }
}

fn sign_in() -> Result<(PathBuf, Workspace, Value, String)> {
    let root = PathBuf::from(
        env::var_os("NGERTIIN_RUNE_FIXTURE").context("Start scripts/fixture.ts first")?,
    );
    let api = Workspace::open(&root)?;
    let email = "rune@example.test";
    api.post("/auth/email/request-code", json!({"email":email}))?;
    eprintln!("Waiting for the disposable inbox");
    let mut code = String::new();
    std::io::stdin().read_line(&mut code)?;
    let owner = api.login(email, code.trim())?;
    assert_eq!(api.get("/auth/me")?["id"], owner["id"]);
    let teams = api.get("/teams")?;
    let team = id(&teams["teams"]
        .as_array()
        .context("Teams")?
        .iter()
        .find(|v| v["name"] == "Orbit Lab")
        .context("Sign in to Orbit Lab in the reference app")?["id"])?;
    Ok((root, api, owner, team.to_owned()))
}

fn opencode(api: &Workspace, team: &str) -> Result<String> {
    let runtimes = api.get(&format!("/teams/{team}/agent-runtimes"))?;
    let runtime = id(&runtimes["runtimes"]
        .as_array()
        .context("Runtimes")?
        .iter()
        .find(|v| {
            v["online"] != false && v["id"].as_str().is_some_and(|s| s.ends_with("_opencode"))
        })
        .context("Start the offline runtime")?["id"])?;
    Ok(runtime.to_owned())
}

#[test]
#[ignore = "Requires the disposable API and installed offline runtime"]
fn workspace_flow() -> Result<()> {
    let (root, mut api, owner, team) = sign_in()?;
    let team = team.as_str();
    // Verify the server denial independently, before the selected team blocks dispatch.
    let unrelated = "/teams/000000000000000000000000/composio-connectors";
    let denied = api.send(Method::GET, unrelated, None)?;
    ensure!(
        matches!(denied.status().as_u16(), 403 | 404),
        "Unexpected access to unrelated connections"
    );
    api.select_scope(id(&owner["id"])?, team);
    assert_eq!(
        api.send(Method::GET, unrelated, None)
            .unwrap_err()
            .to_string(),
        "Workspace changed"
    );
    eprintln!("Verified unrelated connections are denied by both the server and scoped client");
    if env::var("NGERTIIN_TEST_AUDIO").as_deref() == Ok("1") {
        let wav = std::fs::read(root.join("tone.wav"))?;
        let text = api.transcribe(team, wav)?;
        ensure!(text.starts_with("Desktop sample ") && text.ends_with(" accepted"));
        eprintln!("Verified generated WAV through the voice route and synthetic upstream");
    }
    let runtime = opencode(&api, team)?;
    let runtime = runtime.as_str();
    let chats = api.chats(team)?;
    if root.join("pi-answer.txt").exists() {
        let expected = std::fs::read_to_string(root.join("pi-answer.txt"))?;
        pi_stream(&api, team, &chats, &expected)?;
    }
    let dm = chats
        .iter()
        .find(|c| c["kind"] == "channel" && c["title"] == "Dara" && c["group"] != true)
        .context("Run seed before check")?;
    {
        let channel = id(&dm["sessionId"])?;
        let thread = api.thread(team, channel)?;
        let bot = id(&thread["agentSessionIds"][0])?;
        ensure!(
            thread["faces"][0]["id"] == bot && thread["faces"][0]["agent"].is_object(),
            "Wrong DM identity"
        );
        let preview = api.previews(team, channel, bot.to_owned())?;
        let msg_id = Uuid::new_v4().to_string();
        let mut edit = rune::TextEdit::default();
        edit.insert_pill(bot, "@Dara");
        edit.paste(&format!(
            " desktop-test-preview desktop-test-direct-{channel}"
        ));
        api.post(
            &format!("/agent/conversations/{channel}/channel-messages?teamId={team}"),
            crate::channel_payload(&edit, &json!(msg_id)),
        )?;
        wait(|| {
            let c = api.thread(team, channel)?;
            let messages = c["messages"].as_array().context("DM history")?;
            let mut matching = messages
                .iter()
                .enumerate()
                .filter(|(_, v)| v["id"] == msg_id);
            let Some((i, m)) = matching.next() else {
                return Ok(None);
            };
            ensure!(
                matching.next().is_none() && m["parts"][0]["text"] == edit.text,
                "Unexpected DM admission"
            );
            Ok(messages[i + 1..]
                .iter()
                .any(|v| {
                    v["metadata"]["sender"]["id"] == bot
                        && v["parts"][0]["text"] == "Installed private reply."
                })
                .then_some(()))
        })?;
        // Public DM deltas are Pi-only. OpenCode tool inputs must stay private.
        ensure!(
            preview.take().is_none(),
            "Private OpenCode tool input leaked into the DM"
        );
        eprintln!("Verified single DM admission, Bot identity, final reply and private tool input");
    }
    {
        let viewer = id(&owner["id"])?;
        let mut choices = api.recipients(team, viewer, None)?;
        if !choices.iter().any(|c| c.bot && c.name == "Lina") {
            api.post(
                &format!("/agent/bots?teamId={team}"),
                json!({"title":"Lina","agentRuntime":"opencode","runtimeId":runtime}),
            )?;
            choices = api.recipients(team, viewer, None)?;
        }
        let members: Vec<_> = ["Dara", "Lina"]
            .into_iter()
            .filter_map(|name| choices.iter().find(|c| c.bot && c.name == name).cloned())
            .collect();
        ensure!(members.len() == 2, "Missing team Bot");
        let group = api.open_or_create_channel(team, true, "Orbit review", &members)?;
        let chat = api.thread(team, &group)?;
        let mut state = crate::State {
            api: Some(api.clone()),
            team: team.into(),
            chat,
            ..Default::default()
        };
        ensure!(state.addressed_bot().is_err(), "Ambiguous group send");
        state.insert_recipient(members[1].clone());
        state.edit.paste(&format!(" desktop-test-group-{group}"));
        let selected = state.addressed_bot()?.context("Missing selected Bot")?;
        ensure!(selected == members[1].id);
        let msg = json!(Uuid::new_v4().to_string());
        let data = state.addressed_payload(&msg, Some(&selected));
        let path = format!("/agent/conversations/{group}/channel-messages?teamId={team}");
        let mut wrong = data.clone();
        wrong["expectedReplyAgentId"] = json!(members[0].id);
        ensure!(
            api.send(Method::POST, &path, Some(&wrong))?.status() == 409,
            "Stale selection accepted"
        );
        api.post(&path, data)?;
        wait(|| {
            let chat = api.thread(team, &group)?;
            let rows = chat["messages"].as_array().context("No group timeline")?;
            let Some(pos) = rows.iter().position(|m| m["id"] == msg) else {
                return Ok(None);
            };
            ensure!(
                rows.iter().filter(|m| m["id"] == msg).count() == 1,
                "Duplicate group admission"
            );
            let answers: Vec<_> = rows[pos + 1..]
                .iter()
                .filter(|m| m["metadata"]["sender"]["type"] == "agent")
                .collect();
            ensure!(
                answers
                    .iter()
                    .all(|a| a["metadata"]["sender"]["id"] == selected),
                "Unexpected Bot answered"
            );
            Ok((answers.len() == 1
                && answers[0]["parts"][0]["text"] == "Installed fixture completed.")
                .then_some(()))
        })?;
        ensure!(
            api.chats(team)?
                .iter()
                .all(|c| !members.iter().any(|bot| bot.id == c["sessionId"])),
            "Private Bot thread listed"
        );
        api.archive_chat(team, &group, true)?;
        ensure!(!api.chats(team)?.iter().any(|c| c["sessionId"] == group));
        api.archive_chat(team, &group, false)?;
        ensure!(api.chats(team)?.iter().any(|c| c["sessionId"] == group));
        eprintln!(
            "Verified group selection, stale recipient rejection, private threads, archive and restore"
        );
    }
    let sid = Uuid::new_v4().to_string();
    let body = |msg: Value| json!({"streamId":Uuid::new_v4().to_string(),"teamId":team,"id":sid,"messages":[msg],"agentRuntime":"opencode","runtimeId":runtime,"clientCapabilities":{"serverQueue":true}});
    let saved = |expected: &str| {
        wait(|| {
            let c = api.thread(team, &sid)?;
            let last = c["messages"].as_array().context("Transcript")?.last();
            Ok((c["activeRun"].is_null()
                && last.is_some_and(|m| {
                    m["role"] == "assistant"
                        && m["parts"]
                            .as_array()
                            .is_some_and(|parts| parts.iter().any(|p| p["text"] == expected))
                }))
            .then_some(c))
        })
    };
    let turn = body(message("desktop-test-normal"));
    let mut offset = 0;
    let mut text = String::new();
    {
        let mut reader = api.read_body(api.request("/agent/chat", Some(&turn))?);
        while let Some(frame) = read_frame(&mut reader)? {
            offset += 1;
            if frame["type"] == "text-delta" {
                text.push_str(frame["delta"].as_str().unwrap_or_default());
                break;
            }
            ensure!(frame["type"] != "error", "Stream failed");
        }
    }
    ensure!(text == "Installed fixture ", "Missing first delta");
    let resume = json!({"streamId":turn["streamId"],"id":sid,"teamId":team,"messages":[],"resume":true,"resumeFrom":offset});
    if env::var("NGERTIIN_TEST_DISCONNECT").as_deref() == Ok("1") {
        // Only this reader loses its route. The private listener never completes TLS.
        let stalled = std::net::TcpListener::bind("127.0.0.1:0")?;
        let mut offline = api.clone();
        offline.base = format!("https://{}/_workspace", stalled.local_addr()?);
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(45) {
            let error = offline.request("/agent/chat", Some(&resume)).unwrap_err();
            ensure!(
                error
                    .downcast_ref::<reqwest::Error>()
                    .is_some_and(reqwest::Error::is_timeout),
                "Expected a transport timeout"
            );
        }
        eprintln!(
            "Verified resume timeouts for {} seconds",
            start.elapsed().as_secs()
        );
    }
    api.stream(&resume, |f| {
        if f["type"] == "text-delta" {
            text.push_str(f["delta"].as_str().unwrap_or_default())
        }
    })?;
    assert_eq!(text, "Installed fixture completed.");
    let history = saved(&text)?;
    assert_eq!(
        history["messages"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|m| m["id"] == turn["messages"][0]["id"])
            .count(),
        1
    );
    eprintln!("Verified partial reply, reconnect, single admission and saved transcript");
    let start = |body: &Value| -> Result<Frames> {
        let r = api.request("/agent/chat", Some(body))?;
        if r.status() != 202 {
            return Ok(api.read_body(r));
        }
        wait(|| {
            Ok(
                (api.thread(team, &sid)?["activeRun"]["streamId"] == body["streamId"])
                    .then_some(()),
            )
        })?;
        let resume = json!({"streamId":body["streamId"],"id":sid,"teamId":team,"messages":[],"resume":true,"resumeFrom":0});
        Ok(api.read_body(api.request("/agent/chat", Some(&resume))?))
    };
    let held = body(message("desktop-test-pause"));
    let mut reader = start(&held)?;
    let mut partial = String::new();
    while let Some(f) = read_frame(&mut reader)? {
        partial.push_str(f["delta"].as_str().unwrap_or_default());
        if partial.ends_with("waiting for stop.") {
            break;
        }
    }
    ensure!(partial.ends_with("waiting for stop."), "Missing held reply");
    let queued = body(message("desktop-test-normal"));
    let mut admitted = false;
    api.stream(&queued, |f| admitted = f["type"] == "queued")?;
    assert!(admitted);
    let path = format!("/agent/conversations/{sid}/queue");
    let queue = api.get(&format!("{path}?teamId={team}"))?;
    assert_eq!(queue["messages"].as_array().unwrap().len(), 1);
    let queued_id = id(&queue["messages"][0]["id"])?;
    assert!(
        api.delivery(team, &sid, id(&queued["messages"][0]["id"])?)?
            .1
    );
    api.change(
        Method::DELETE,
        &format!("{path}/{queued_id}?teamId={team}"),
        None,
    )?;
    assert_eq!(
        api.get(&format!("{path}?teamId={team}"))?["messages"],
        json!([])
    );
    let stream = id(&held["streamId"])?;
    assert!(crate::stop::request(&api, stream)?);
    let ended =
        crate::stop::confirm(&api, team, &sid, stream, false)?.context("Run is still active")?;
    assert!(ended["activeRun"].is_null());
    assert!(api.delivery(team, &sid, id(&held["messages"][0]["id"])?)?.1);
    assert!(!api.delivery(team, &sid, queued_id)?.1);
    eprintln!(
        "Verified queue and history reconciliation, withdrawal, abort intent and confirmed end"
    );
    for approved in [false, true] {
        let bypass = api.change(
            Method::PUT,
            "/agent/auto-mode/bypass",
            Some(json!({"sessionId":sid,"bypass":false})),
        )?;
        assert_eq!(bypass["bypass"], false);
        let request = body(message("desktop-test-permission"));
        let mut reader = start(&request)?;
        let mut tool = Value::Null;
        let approval = loop {
            let f = read_frame(&mut reader)?.context("No permission request")?;
            if f["type"] == "tool-input-available" {
                tool = f;
                continue;
            }
            if f["type"] == "tool-approval-request" {
                break f;
            }
        };
        assert_eq!(tool["toolName"], "Read the fixture");
        ensure!(
            tool["toolCallId"] == approval["toolCallId"] && tool["input"]["path"] == "fixture.txt",
            "Unexpected approval scope"
        );
        let mut decision = body(crate::approval_message(&tool, &approval, approved)?);
        decision["resumeReason"] = json!("approval-decision");
        decision["continueAfterInterruption"] = json!(true);
        api.stream(&decision, |_| {})?;
        saved(if approved {
            "Action allowed."
        } else {
            "Action denied."
        })?;
    }
    eprintln!("Verified deny and allow");
    api.stream(&body(message("desktop-test-artifact")), |_| {})?;
    wait(|| {
        let chat = api.thread(team, &sid)?;
        let Some(parts) = chat["messages"]
            .as_array()
            .and_then(|messages| messages.last())
            .and_then(|message| message["parts"].as_array())
        else {
            return Ok(None);
        };
        let cards = parts
            .iter()
            .filter(|p| p["type"] == "tool" && p["toolName"] == "render_artifact")
            .collect::<Vec<_>>();
        Ok((chat["activeRun"].is_null()
            && cards.len() == 1
            && cards[0]["state"] == "output-available"
            && cards[0]["input"]["kind"] == "html"
            && cards[0]["input"]["content"]
                .as_str()
                .is_some_and(|s| s.contains("Review · 雪")))
        .then_some(()))
    })?;
    eprintln!("Verified one saved HTML artifact from the ACP tool call");
    let samples = root.join("Samples");
    let (name, data) = crate::attachment::pack(&root, &samples.join("Sample 雪.txt"))?;
    // End the PUT body early. Retry from a new transfer only after an explicit failure.
    let partial = reqwest::Body::wrap_stream(futures_util::stream::iter([
        Ok(data[..2].to_vec()),
        Err(std::io::Error::from(std::io::ErrorKind::UnexpectedEof)),
    ]));
    let failure = api
        .upload_body(team, &name, data.len(), partial)
        .unwrap_err();
    ensure!(
        failure.to_string().starts_with("Upload failed."),
        "Unexpected upload error"
    );
    let upload = api.upload(team, &name, data)?;
    let mut attachment = message("desktop-test-file");
    attachment["parts"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"data-attachment","data":upload}));
    api.stream(&body(attachment), |_| {})?;
    saved("Installed fixture verified attachment.")?;
    let (name, bytes) = crate::attachment::pack(&root, &samples)?;
    api.upload(team, &name, bytes)?;
    eprintln!("Verified interrupted upload, explicit retry, attachment delivery and folder upload");
    let mut batch = vec![];
    for name in ["review.pdf", "tone.wav", "motion.mp4"] {
        if root.join(name).is_file() {
            let bytes = std::fs::read(root.join(name))?;
            batch.push((name.to_owned(), bytes.len(), bytes.into()));
        }
    }
    let total = batch.len();
    let upload = api.upload_batch(team, batch)?;
    let group = id(&upload["groupId"])?;
    let mut media = message("desktop-test-normal");
    media["parts"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"data-attachment","data":upload}));
    api.stream(&body(media), |_| {})?;
    saved("Installed fixture completed.")?;
    let transfer = transcript::Files::new(team, &sid, false, group)?;
    let files = transfer.files(&api)?;
    ensure!(files.len() == total);
    for file in files {
        let name = file["fileName"].as_str().context("Missing sample")?;
        ensure!(matches!(name, "review.pdf" | "tone.wav" | "motion.mp4"));
        let bytes = transfer.bytes(&api, id(&file["id"])?, 4 * 1024 * 1024)?;
        ensure!(
            bytes == std::fs::read(root.join(name))?,
            "Downloaded media changed"
        );
    }
    eprintln!("Verified {total} media and document transfers through the scoped download route");
    let question_id = Uuid::new_v4().to_string();
    let mut ask = body(message("desktop-test-question"));
    ask["id"] = json!(question_id);
    api.stream(&ask, |_| {})?;
    let question = wait(|| {
        let thread = api.thread(team, &question_id)?;
        if !thread["activeRun"].is_null() {
            return Ok(None);
        }
        let open = &thread["inputRequests"][0];
        ensure!(
            open["question"] == "Which folder should hold the review?",
            "No fixture question was saved"
        );
        Ok(Some(open.clone()))
    })?;
    let key = id(&question["id"])?;
    let path = format!("/agent/conversations/{question_id}/decisions/{key}/answer?teamId={team}");
    let answer = crate::turn::test_choice(question, "Use the blue folder")?;
    let mut stale = answer.clone();
    stale["expected"]["version"] = json!("2020-01-01T00:00:00.000Z");
    ensure!(
        api.send(Method::POST, &path, Some(&stale))?.status() == 409,
        "Stale answer accepted"
    );
    ensure!(api.post(&path, answer)?["ok"] == true);
    wait(|| {
        Ok(api.thread(team, &question_id)?["inputRequests"][0]
            .is_null()
            .then_some(()))
    })?;
    eprintln!("Verified open question, stale answer rejection and versioned choice");
    let channel = api.thread(team, id(&dm["sessionId"])?)?;
    let bot = id(&channel["agentSessionIds"][0])?;
    let checks = [
        ("Productivity", crate::productivity::probe(&api, team, bot)),
        (
            "Integrations",
            crate::client::integrations::probe(&api, team),
        ),
        (
            "Code",
            project(&api, &root, team, id(&owner["id"])?, runtime),
        ),
    ];
    for (name, result) in &checks {
        if let Err(e) = result {
            eprintln!("{name} failed: {e:#}");
        }
    }
    ensure!(
        checks.iter().all(|(_, r)| r.is_ok()),
        "Workspace feature probe failed"
    );
    api.sign_out()?;
    Ok(())
}

fn project(api: &Workspace, root: &Path, team: &str, owner: &str, runtime: &str) -> Result<()> {
    let devices = api.get("/agent/devices")?;
    let device = id(&devices["devices"][0]["deviceId"])?;
    ensure!(
        runtime == format!("local_{owner}_{device}_opencode"),
        "Wrong execution host"
    );
    let folder = root.join("Project");
    let before = std::fs::read_to_string(folder.join("notes.txt"))?;
    let project = api.post(
        &format!("/agent/projects?teamId={team}"),
        json!({"deviceId":device,"rootPath":folder,"name":"Disposable project"}),
    )?;
    let sid = Uuid::new_v4().to_string();
    let body = json!({"streamId":Uuid::new_v4().to_string(),"teamId":team,"id":sid,"messages":[message("desktop-test-normal")],"agentRuntime":"opencode","runtimeId":runtime,"workspace":{"kind":"folder","projectId":project["id"],"path":folder,"selection":{"mode":"worktree"}}});
    api.stream(&body, |_| {})?;
    let ws = wait(|| {
        let c = api.thread(team, &sid)?;
        Ok(
            (c["workspace"]["state"] == "ready" && c["activeRun"].is_null())
                .then(|| c["workspace"].clone()),
        )
    })?;
    ensure!(
        ws["projectId"] == project["id"] && ws["path"] != json!(folder),
        "Checkout mismatch"
    );
    let binding = json!({"workspaceId":ws["workspaceId"],"path":ws["path"],"computer":{"deviceId":device,"ownerId":owner}});
    let base = format!("/agent/conversations/{sid}/project-workspace");
    let read = || api.get(&format!("{base}/file?path=notes.txt&teamId={team}"));
    let original = read()?;
    assert_eq!(original["text"], crate::NOTES);
    let write = || {
        api.post(&format!("{base}/file?teamId={team}"),json!({"operationId":Uuid::new_v4().to_string(),"path":"notes.txt","expectedWorkspace":binding,"expectedRevision":original["revision"],"text":"Paper · Ink · 雪景 ☃\n"}))
    };
    write()?;
    assert!(write().unwrap_err().to_string().contains("409"));
    assert_eq!(read()?["text"], "Paper · Ink · 雪景 ☃\n");
    assert_eq!(std::fs::read_to_string(folder.join("notes.txt"))?, before);
    eprintln!("Verified checkout, Unicode save and stale write rejection");
    crate::code::probe(api, team, &sid)?;
    terminal(api, team, &sid, &binding)?;
    std::fs::write(root.join(format!("checkout-{team}")), &sid)?;
    Ok(())
}

fn terminal(api: &Workspace, team: &str, sid: &str, binding: &Value) -> Result<()> {
    use super::Socket;
    use base64::{Engine, engine::general_purpose::STANDARD};
    let terminal = Uuid::new_v4().to_string();
    let connect = |attach| api.terminal(team, sid, binding, &terminal, attach);
    let send = |socket: &mut Socket, v: Value| socket.send(v.to_string().into());
    let until = |socket: &mut Socket, key: &str| -> Result<()> {
        let mut output = vec![];
        // Replay can split each line into many frames. Bound elapsed time and bytes instead.
        let deadline = Instant::now() + Duration::from_secs(15);
        let mut ready = key != "first_DONE";
        while Instant::now() < deadline && output.len() < 1024 * 1024 {
            let event = socket
                .read()
                .with_context(|| format!("Terminal closed before {key}"))?;
            if event.is_close() {
                bail!("Closed before {key}")
            }
            if !event.is_text() {
                continue;
            }
            let f: Value = serde_json::from_str(event.to_text()?)?;
            match f["type"].as_str() {
                Some("ready") if key == "ready" => return Ok(()),
                Some("ready") => ready = true,
                Some("exit") if key == "exit" && f["code"] == 7 => return Ok(()),
                Some("data") => {
                    output.extend(
                        STANDARD.decode(f["data"].as_str().context("Missing terminal data")?)?,
                    );
                    send(socket, json!({"type":"ack","sequence":f["sequence"]}))?;
                }
                Some("expired" | "busy" | "error" | "exit") => bail!("Terminal failed at {key}"),
                _ => (),
            }
            let text = String::from_utf8_lossy(&output);
            if ready
                && text.contains(key)
                && (key != "first_DONE" || text.contains("\x1b[<0;44;12M"))
            {
                return Ok(());
            }
        }
        bail!("Terminal timeout at {key}")
    };
    let input = |socket: &mut Socket, data: &str| send(socket, json!({"type":"input","data":data}));
    let mut socket = connect(false)?;
    until(&mut socket, "ready")?;
    input(
        &mut socket,
        "printf 'Hello 世界' > terminal.txt; printf '\\033[32mfirst%s\\033[0m\\n' _DONE\r",
    )?;
    until(&mut socket, "\x1b[32mfirst_DONE\x1b[0m")?;
    send(&mut socket, json!({"type":"resize","cols":101,"rows":37}))?;
    thread::sleep(Duration::from_millis(350));
    input(&mut socket, "stty size\r")?;
    until(&mut socket, "37 101")?;
    input(
        &mut socket,
        "i=0; while [ $i -lt 65 ]; do echo line_$i; i=$((i+1)); done\r",
    )?;
    until(&mut socket, "line_64")?;
    // Exercise SGR pointer bytes through the PTY, without controlling the host mouse.
    input(
        &mut socket,
        "stty -echo; printf 'mouse%s\\n' _READY; IFS= read -r m; stty echo; printf '%s\\n' \"$m\"\r",
    )?;
    until(&mut socket, "mouse_READY")?;
    input(&mut socket, "\x1b[<0;44;12M\r")?;
    until(&mut socket, "\x1b[<0;44;12M")?;
    send(&mut socket, json!({"type":"detach"}))?;
    socket.close(None)?;
    thread::sleep(Duration::from_millis(500));
    let mut socket = connect(true)?;
    until(&mut socket, "first_DONE")?;
    input(&mut socket, "printf 'started%s\\n' _WAIT; sleep 45\r")?;
    until(&mut socket, "started_WAIT")?;
    thread::sleep(Duration::from_millis(300));
    input(&mut socket, "\x03")?;
    thread::sleep(Duration::from_millis(500));
    input(&mut socket, "printf 'interrupted%s\\n' _OK\r")?;
    until(&mut socket, "interrupted_OK")?;
    input(&mut socket, "exit 7\r")?;
    until(&mut socket, "exit")?;
    ensure!(
        api.get(&format!(
            "/agent/conversations/{sid}/project-workspace/file?path=terminal.txt&teamId={team}"
        ))?["text"]
            == "Hello 世界",
        "Terminal output did not preserve Unicode in the checkout"
    );
    eprintln!("Verified project PTY, color, resize, replay, Ctrl+C and exit");
    Ok(())
}

fn pi_stream(api: &Workspace, team: &str, chats: &[Value], expected: &str) -> Result<()> {
    let dm = chats
        .iter()
        .find(|c| c["kind"] == "channel" && c["title"] == "Pia" && c["group"] != true)
        .context("Run seed-pi before check")?;
    let channel = id(&dm["sessionId"])?;
    let before = api.thread(team, channel)?;
    let bot = id(&before["agentSessionIds"][0])?;
    let preview = api.previews(team, channel, bot.to_owned())?;
    let message_id = Uuid::new_v4().to_string();
    api.post(
        &format!("/agent/conversations/{channel}/channel-messages?teamId={team}"),
        json!({"id":message_id,"text":"Review this project in a public reply."}),
    )?;
    let mut last = String::new();
    let mut partials = 0;
    wait(|| {
        if let Some(Preview::Text(text)) = preview.take()
            && !text.is_empty()
        {
            ensure!(
                expected.starts_with(&text) && text.starts_with(&last),
                "Unexpected public Pi preview"
            );
            if last != text && text != expected {
                partials += 1;
            }
            last = text;
        }
        let chat = api.thread(team, channel)?;
        let rows = chat["messages"].as_array().context("Missing Pi history")?;
        let Some(start) = rows.iter().position(|m| m["id"] == message_id) else {
            return Ok(None);
        };
        let tail = &rows[start..];
        if tail.len() == 1 {
            return Ok(None);
        }
        ensure!(
            tail.len() == 2
                && tail[1]["metadata"]["sender"]["id"] == bot
                && tail[1]["parts"][0]["text"] == expected
                && !serde_json::to_string(tail)?.contains("Private fixture marker"),
            "Unexpected Pi delivery"
        );
        Ok(Some(()))
    })?;
    ensure!(partials >= 3, "Expected a growing public reply");
    eprintln!("Verified {partials} public Pi snapshots, one send and the exact saved reply");
    Ok(())
}

// The operator controls the network in a disposable guest. This test cannot
// change a route or interface on the computer that runs it.
#[test]
#[ignore = "Run inside an isolated machine with a controlled link to scripts/fixture.ts"]
fn network_interruption() -> Result<()> {
    let (_, mut api, user, team) = sign_in()?;
    api.select_scope(id(&user["id"])?, &team);
    let runtime = opencode(&api, &team)?;
    let sid = Uuid::new_v4().to_string();
    let stream = Uuid::new_v4().to_string();
    let msg = message("desktop-test-scroll");
    let request = json!({
        "teamId":team, "streamId":stream, "id":sid, "messages":[msg],
        "agentRuntime":"opencode", "runtimeId":runtime,
        "clientCapabilities":{"serverQueue":true}
    });
    let mut text = String::new();
    let mut outage = None;
    let mut recovered = None;
    let mut accepted = false;
    api.stream(&request, |frame| match frame["type"].as_str() {
        Some("accepted") => accepted = true,
        _ => observe_interruption(&frame, &mut text, &mut outage, &mut recovered),
    })?;
    if accepted {
        wait(|| Ok((api.thread(&team, &sid)?["activeRun"]["streamId"] == stream).then_some(())))?;
        let resume = json!({
            "teamId":team, "streamId":stream, "id":sid,
            "messages":[], "resume":true, "resumeFrom":0
        });
        api.stream(&resume, |frame| {
            observe_interruption(&frame, &mut text, &mut outage, &mut recovered)
        })?;
    }
    let elapsed = recovered.context("No stream recovery observed")?;
    ensure!(elapsed >= Duration::from_secs(40), "Interruption too short");
    let mut expected = String::from("Installed fixture ");
    for line in 1..=180 {
        expected.push_str(&format!(
            "\n\nReview line {line} · Project notes and decisions."
        ));
    }
    expected.push_str("\n\nReview complete.");
    ensure!(
        text == expected,
        "Incorrect resumed text ({} bytes, expected {})",
        text.len(),
        expected.len()
    );
    wait(|| {
        let chat = api.thread(&team, &sid)?;
        if !chat["activeRun"].is_null() {
            return Ok(None);
        }
        let saved = chat["messages"].as_array().context("Missing history")?;
        ensure!(
            saved.len() == 2
                && saved[0]["id"] == msg["id"]
                && saved[1]["role"] == "assistant"
                && saved[1]["parts"]
                    .as_array()
                    .is_some_and(|v| v.iter().any(|p| p["text"] == expected)),
            "Expected exactly one send and one complete reply"
        );
        Ok(Some(()))
    })?;
    api.sign_out()?;
    eprintln!(
        "Verified stream recovery after {} s, 180 lines and single admission",
        elapsed.as_secs()
    );
    Ok(())
}

fn observe_interruption(
    frame: &Value,
    text: &mut String,
    outage: &mut Option<Instant>,
    recovered: &mut Option<Duration>,
) {
    match frame["type"].as_str() {
        Some("text-delta") => {
            if text.is_empty() {
                eprintln!("First public delta. Interrupt the fixture network now.");
            }
            text.push_str(frame["delta"].as_str().unwrap_or_default());
        }
        Some("reconnecting") => {
            eprintln!("Waiting for the fixture network");
            *outage = Some(Instant::now());
        }
        Some("resumed") => *recovered = outage.map(|t| t.elapsed()),
        _ => (),
    }
}
