use super::*;
use crate::{Workspace, client::productivity::Knowledge};
use anyhow::{Context, Result};

pub(crate) fn probe(api: &Workspace, team: &str, sid: &str) -> Result<()> {
    ensure!(
        api.fixture,
        "Only run the productivity probe against a disposable server"
    );
    let boards = "/agent/boards";
    let created = api.post(
        &format!("{boards}?teamId={team}"),
        json!({"name":"Rune check","visibility":"private","template":"simple"}),
    )?;
    let key = id(&created["board"]["id"])?;
    let board = Page::Board(key.into()).read(api, team)?;
    ensure!(board["board"]["visibility"] == "private");
    let columns = items(&board["columns"]);
    ensure!(columns.len() >= 2, "Expected two board columns");
    let cards = format!("{boards}/{key}/cards");
    let ticket = api.post(
        &format!("{cards}?teamId={team}"),
        json!({"column_id":columns[0]["id"],"title":"Check locale · 雪"}),
    )?;
    let card = id(&ticket["id"])?;
    let path = format!("{cards}/{card}");
    let body = json!({"expected_revision":ticket["revision"],"column_id":columns[1]["id"]});
    let moved = api.post(&format!("{path}/move?teamId={team}"), body.clone())?;
    ensure!(moved["column_id"] == columns[1]["id"]);
    crate::client::productivity::expect_rejection(
        api,
        &format!("{path}/move?teamId={team}"),
        body,
        409,
        "board_card_changed",
    )?;
    api.post(
        &format!("{path}/comments?teamId={team}"),
        json!({"body":"Review"}),
    )?;
    let detail = Page::Ticket(key.into(), card.into()).read(api, team)?;
    ensure!(
        items(&detail["comments"])
            .iter()
            .any(|v| v["body"] == "Review")
    );
    api.change(
        Method::PATCH,
        &format!("{boards}/{key}?teamId={team}"),
        Some(json!({"archived":true,"expected_revision":board["board"]["revision"]})),
    )?;
    ensure!(
        !items(&Page::Boards.read(api, team)?["boards"])
            .iter()
            .any(|b| b["id"] == key)
    );
    println!(
        "Verified private Board, ticket, column move, stale revision rejection, comment and archive"
    );
    let triggers = "/agent/triggers";
    let body = json!({"teamId":team,"targetSessionId":sid,"triggerType":"cron","cronExpression":"0 9 * * 1-5","timeZone":"Asia/Makassar","enabled":false,"name":"Rune schedule","messageTemplate":"Check sample data"});
    let created = api.post(triggers, body).context("Create paused Routine")?;
    let next = items(&created["nextRuns"]);
    ensure!(
        next.len() == 3
            && next
                .iter()
                .all(|at| txt(at).get(11..16) == Some("01:00") && txt(at).ends_with('Z')),
        "Expected 09:00 in Makassar to preview at 01:00 UTC"
    );
    let key = id(&created["id"])?;
    let path = format!("{triggers}/{key}?teamId={team}");
    let calendar = Page::Calendar
        .read(api, team)
        .context("List Routines + scheduler status")?;
    let t = items(&calendar["triggers"])
        .iter()
        .find(|t| t["id"] == key)
        .context("Missing created Routine")?;
    ensure!(t["enabled"] == false && t["timeZone"] == "Asia/Makassar" && t["canManage"] == true);
    ensure!(
        !super::schedule::upcoming(&calendar)
            .iter()
            .any(|r| r["id"] == key)
    );
    let changed = api
        .change(
            Method::PATCH,
            &path,
            Some(json!({"cronExpression":"0 7 * * 1-5","timeZone":"Asia/Jakarta"})),
        )
        .context("Update paused Routine")?;
    ensure!(changed["timeZone"] == "Asia/Jakarta" && changed["enabled"] == false);
    api.change(Method::DELETE, &path, None)
        .context("Delete paused Routine")?;
    ensure!(
        !items(
            &Page::Routines
                .read(api, team)
                .context("Check Routine removal")?["triggers"]
        )
        .iter()
        .any(|r| r["id"] == key)
    );
    ensure!(Page::Goals.read(api, team).context("Read Goals")?["goals"].is_array());
    let runtimes = Page::Import
        .read(api, team)
        .context("Read import runtimes")?;
    ensure!(runtimes["runtimes"].is_array());
    println!(
        "Verified paused Routine, UTC agenda exclusion, time zone change, removal, Goal and runtime reads"
    );
    for personal in [true, false] {
        ensure!(
            Page::Skills(personal)
                .read(api, team)
                .context("Read skills")?["skills"]
                .is_array()
        );
    }
    println!("Verified personal and team skill manifests");
    preview_import(api, team, &runtimes).context("Import preview")?;
    knowledge(api, team).context("Team Knowledge")?;
    let sid = memories(api, team, &runtimes).context("Populated Memory")?;
    scheduled_delivery(api, team, &sid).context("Scheduled Routine delivery")?;
    if calendar["scheduler"]["cronEnabled"] == true {
        cron_delivery(api, team, &sid).context("Cron delivery after a time zone change")?;
    } else {
        println!(
            "Cron worker unavailable. Scheduled Loop delivery and time zone previews are verified separately."
        );
    }
    personal_skill(api, team).context("Personal skill lifecycle")?;
    goal_lifecycle(api, team, &runtimes).context("Goal lifecycle")?;
    Ok(())
}

fn preview_import(api: &Workspace, team: &str, runtimes: &Value) -> Result<()> {
    use crate::client::productivity::{expect_rejection, import_path};
    use std::io::Write;
    let runtime = items(&runtimes["runtimes"])
        .iter()
        .find(|r| r["provider"] == "opencode" && super::import::eligible(r))
        .context("No eligible fixture runtime for import")?;
    let target = json!({"runtimeId":runtime["id"],"agentRuntime":runtime["provider"]});
    let manifest = json!({"format":"ngertiin-bot-bundle","version":1,
        "source":{"application":"grok-bot","exportedAt":"2026-11-11T00:00:00Z"},
        "bots":[{"key":"archive-check","name":"Archive check","schedules":[{
            "key":"review","name":"Review","prompt":"Check example records","requestedEnabled":true,
            "timeZone":"Asia/Makassar","schedule":{"kind":"cron","expression":"0 8 * * *"}}]}]});
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    zip.start_file(
        "manifest.json",
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored),
    )?;
    zip.write_all(&serde_json::to_vec(&manifest)?)?;
    let path = std::env::temp_dir().join(format!("rune-{}.zip", uuid::Uuid::new_v4()));
    std::fs::write(&path, zip.finish()?.into_inner())?;
    let result = api.preview_bots(team, &target, &path);
    std::fs::remove_file(path)?;
    let preview = result.context("Stage ZIP archive")?;
    let batch = id(&preview["id"])?;
    let data = api
        .get(&import_path(team, &target, batch)?)
        .context("Read staged ZIP")?;
    ensure!(
        data["id"] == batch
            && data["manifest"]["bots"][0]["schedules"][0]["timeZone"] == "Asia/Makassar"
    );
    let apply = import_path(team, &target, &format!("{batch}/apply"))?;
    let mut selection = json!({"botKeys":["archive-check"],"chatKeys":[],"enableSchedules":true,"scheduleActivationConfirmed":false});
    expect_rejection(
        api,
        &apply,
        selection.clone(),
        400,
        "schedule_confirmation_required",
    )?;
    selection["enableSchedules"] = json!(false);
    let applied = api
        .post(&apply, selection)
        .context("Import with schedules disabled")?;
    ensure!(
        applied["id"] == batch
            && applied["target"] == target
            && applied["selection"]["enableSchedules"] == false
            && applied["items"][0]["state"] == "applied",
        "Expected the selected Bot to be imported with schedules disabled"
    );
    api.change(
        Method::DELETE,
        &import_path(team, &target, &format!("{batch}/stage"))?,
        None,
    )?;
    let receipt = api.get(&import_path(team, &target, batch)?)?;
    ensure!(receipt["items"] == applied["items"] && receipt["running"] == false);
    println!(
        "Verified ZIP preview, activation guard, import with schedules disabled and retained receipt after discard"
    );
    Ok(())
}

fn draw(s: &State, cx: &mut rune::Cx<State>) -> El {
    let (w, h) = cx.window_size();
    render(s, &Palette::new(s.dark), w, h)
}
#[test]
fn productivity_pages_fit_both_palettes_and_hide_private_runtime_fields() {
    let sample = [
        (
            Page::Boards,
            json!({"boards":[{"id":"one","name":"Office","visibility":"team"}]}),
            "Office",
        ),
        (
            Page::Board("one".into()),
            json!({"board":{"name":"Office"},"columns":[{"id":"todo","name":"Planning"}],"cards":[{"id":"c","column_id":"todo","title":"Review"}]}),
            "Planning",
        ),
        (
            Page::Ticket("one".into(), "c".into()),
            json!({"board":{"name":"Office"},"card":{"title":"Review","run_status":"cancel_requested","revision":7}}),
            "Stop requested. Waiting for confirmation.",
        ),
        (
            Page::Routines,
            json!({"triggers":[{"id":"one","name":"Afternoon","canManage":false,"messageTemplate":"hidden-instruction","webhookSecret":"hidden-secret"}]}),
            "Afternoon",
        ),
        (
            Page::Goals,
            json!({"goals":[{"sessionId":"sid","id":"goal","state":"active","title":"Overview","revision":5}]}),
            "Overview",
        ),
        (
            Page::Calendar,
            json!({"triggers":[{"name":"Review","nextRunAt":"2027-02-28T16:00:27.000Z","enabled":true}]}),
            "2027-02-28",
        ),
        (Page::Knowledge, json!({}), "Search knowledge"),
        (
            Page::Skills(false),
            json!({"skills":[{"name":"example","hasSkillMd":true}]}),
            "example",
        ),
        (
            Page::Import,
            json!({"runtimes":[{"id":"r","provider":"opencode","status":"active","label":"Local"}]}),
            "Local · opencode",
        ),
    ];
    for (width, dark) in [(332., true), (1080., false)] {
        for (page, data, title) in &sample {
            let state = State {
                dark,
                team: "t".into(),
                teams: vec![json!({"id":"t","role":"VIEWER"})],
                productivity: Productivity {
                    page: page.clone(),
                    loaded: Some(Instant::now()),
                    data: data.clone(),
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut rt = rune::Runtime::new(state, draw, (width, 640.), rune::Env::default());
            rt.frame(0.);
            rt.frame(0.5);
            let els = rt.elements();
            assert!(
                els.iter().any(|e| e.text.as_deref() == Some(tr(title))),
                "missing {title} on {page:?}"
            );
            for el in &els {
                if let Some(text) = &el.text {
                    assert!(!text.contains("hidden-"));
                    if page == &Page::Skills(false) {
                        assert!(text != tr("New skill") && text != tr("Delete skill"))
                    }
                    if page == &Page::Routines {
                        assert!(text != tr("Edit") && text != tr("Delete routine"))
                    }
                }
                if el.role == "button" && !el.exiting {
                    let [x, _, w, h] = el.rect;
                    assert!(
                        x >= -0.5 && x + w <= width + 0.5 && w > 0. && h > 0.,
                        "{page:?} {:?} {:?} in {width}",
                        el.label,
                        el.rect
                    )
                }
            }
        }
    }
}

// Runs only against installed-storage.ts's random, in-memory S3 buckets.
fn personal_skill(api: &Workspace, team: &str) -> Result<()> {
    let name = format!("rune-{}", uuid::Uuid::new_v4());
    let contents = format!(
        "---\nname: {name}\ndescription: Review the sample records.\n---\n\nList the example totals.\n"
    );
    api.create_skill(team, true, &name, contents.clone())
        .context("Create personal skill")?;
    let visible = |personal: bool| -> Result<bool> {
        let listing = Page::Skills(personal).read(api, team)?;
        Ok(items(&listing["skills"])
            .iter()
            .any(|skill| skill["name"] == name))
    };
    ensure!(
        visible(true)? && !visible(false)?,
        "Personal skill scope mismatch"
    );
    let key = crate::client::productivity::skill_key(&name)?;
    let object = api
        .get(&format!("{}&key={key}", skill_path(team, true, "object")))
        .context("Read personal skill")?;
    ensure!(object["key"] == key && object["text"] == contents);
    let history = api
        .get(&format!(
            "{}&name={name}",
            skill_path(team, true, "history")
        ))
        .context("Read skill history")?;
    ensure!(
        history["name"] == name && !items(&history["events"]).is_empty(),
        "Missing skill history"
    );
    api.change(
        Method::DELETE,
        &format!("{}&name={name}", skill_path(team, true, "skill")),
        None,
    )
    .context("Delete personal skill")?;
    ensure!(!visible(true)?, "Personal skill still visible");
    println!(
        "Verified personal skill creation, isolation from team skills, text, history and removal"
    );
    Ok(())
}

fn until(mut read: impl FnMut() -> Result<bool>) -> Result<()> {
    let deadline = Instant::now() + Duration::from_secs(25);
    while !read()? {
        ensure!(
            Instant::now() < deadline,
            "Timed out waiting for the disposable runtime"
        );
        std::thread::sleep(Duration::from_millis(150));
    }
    Ok(())
}
fn goal_lifecycle(api: &Workspace, team: &str, runtimes: &Value) -> Result<()> {
    let runtime = items(&runtimes["runtimes"])
        .iter()
        .find(|r| r["provider"] == "opencode" && super::import::eligible(r))
        .context("No offline OpenCode runtime")?;
    let sid = uuid::Uuid::new_v4().to_string();
    let turn = |text: &str| {
        json!({"streamId":uuid::Uuid::new_v4().to_string(),"teamId":team,"id":sid,
        "messages":[crate::client::message(text)],"agentRuntime":"opencode","runtimeId":runtime["id"],"clientCapabilities":{"serverQueue":true}})
    };
    api.stream(
        &turn("Track this review until I respond. desktop-test-goal"),
        |_| {},
    )
    .context("Capture a Goal through offline ACP")?;
    let list = format!("/agent/conversations/{sid}/goals");
    let read = || api.get(&format!("{list}?teamId={team}"));
    until(|| {
        let chat = api.thread(team, &sid)?;
        Ok(chat["activeRun"].is_null()
            && items(&chat["messages"]).iter().any(|m| {
                m["role"] == "assistant"
                    && items(&m["parts"])
                        .iter()
                        .any(|v| v["text"] == "Installed fixture tracked.")
            }))
    })
    .context("Wait for Goal capture to settle")?;
    let listing = read()?;
    let goal = items(&listing["goals"])
        .iter()
        .find(|v| v["title"] == "Track the installed review")
        .context("Missing captured Goal")?;
    let key = id(&goal["id"])?;
    ensure!(listing["canManage"] == true && goal["state"] == "active");
    ensure!(
        items(&Page::Goals.read(api, team)?["goals"])
            .iter()
            .any(|v| v["sessionId"] == sid && v["id"] == key)
    );
    let path = format!("{list}/{key}?teamId={team}");
    let control = |state: &str, goal: &Value| {
        api.change(
            Method::PATCH,
            &path,
            Some(json!({"state":state,"expected_revision":goal["revision"]})),
        )
    };
    let paused = control("paused", goal).context("Pause Goal")?;
    ensure!(
        paused["state"] == "paused"
            && paused["revision"] != goal["revision"]
            && paused["nextRunAt"].is_null()
    );
    let stale = control("stopped", goal).expect_err("Stale Goal change accepted");
    ensure!(
        stale.to_string().contains("goal_changed"),
        "Unexpected stale Goal rejection"
    );
    let held = turn("desktop-test-pause");
    api.admit(&held).context("Admit a distinct manual run")?;
    until(|| Ok(api.thread(team, &sid)?["activeRun"]["streamId"] == held["streamId"]))
        .context("Await held manual run")?;
    let ack = api.post(
        &format!("/agent/chat/{}/abort", id(&held["streamId"])?),
        json!({}),
    )?;
    ensure!(matches!(txt(&ack["status"]), "forwarded" | "local"));
    until(|| Ok(api.thread(team, &sid)?["activeRun"].is_null()))
        .context("Confirm manual run stop")?;
    let after = read()?;
    ensure!(
        items(&after["goals"]).iter().any(|g| g["id"] == key
            && g["state"] == "paused"
            && g["revision"] == paused["revision"]),
        "Stopping the manual run changed the Goal"
    );
    let resumed = control("active", &paused).context("Resume Goal")?;
    ensure!(resumed["state"] == "active" && resumed["nextRunAt"].is_string());
    let stopped = control("stopped", &resumed).context("End Goal continuation")?;
    ensure!(stopped["state"] == "stopped" && stopped["nextRunAt"].is_null());
    ensure!(
        items(&read()?["goals"])
            .iter()
            .any(|g| g["id"] == key && g["state"] == "stopped" && g["nextRunAt"].is_null())
    );
    println!(
        "Verified offline Goal capture, pause, stale revision, independent manual stop, resume and permanent stop"
    );
    Ok(())
}

#[test]
#[ignore = "Uses a disposable workspace configured for MongoDB Vector Search and OpenAI embeddings"]
fn live_team_knowledge() -> Result<()> {
    ensure!(
        std::env::var("NGERTIIN_RUNE_KNOWLEDGE_PROBE").as_deref() == Ok("1"),
        "Enable the live Knowledge probe explicitly"
    );
    let root = std::env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing disposable fixture")?;
    let mut api = Workspace::open(std::path::Path::new(&root))?;
    ensure!(api.fixture, "Expected a disposable workspace");
    let email = "knowledge@example.test";
    api.post("/auth/email/request-code", json!({"email":email}))?;
    eprintln!("Waiting for the disposable inbox");
    let mut code = String::new();
    std::io::stdin().read_line(&mut code)?;
    let owner = api.login(email, code.trim())?;
    let created = api.post("/teams", json!({"name":"Knowledge lab"}))?;
    let team = id(&created["team"]["id"])?;
    api.select_scope(id(&owner["id"])?, team);
    knowledge(&api, team)
}

fn knowledge(api: &Workspace, team: &str) -> Result<()> {
    if std::env::var("NGERTIIN_RUNE_KNOWLEDGE_PROBE").as_deref() != Ok("1") {
        crate::client::productivity::expect_rejection(
            api,
            &format!("/teams/{team}/knowledge/search"),
            json!({"query":"Fixture","top_k":1}),
            503,
            "knowledge_unavailable",
        )
        .context("Unconfigured knowledge service")?;
        println!("Verified unavailable knowledge service");
        return Ok(());
    }
    // The configured branch is deliberately opt-in. Submit only synthetic text
    // and never file an issue against a document that this probe did not create.
    let marker = uuid::Uuid::new_v4().simple().to_string();
    let title = format!("Sample review {marker}");
    let content = format!("The sample review {marker} starts at nine in the morning in Makassar.");
    api.knowledge(
        team,
        Knowledge::Contribute {
            title: title.clone(),
            content: content.clone(),
            tags: vec!["review".into()],
        },
    )
    .context("Contribute synthetic document")?;
    let mut chunk = None;
    for delay in [0, 1, 2, 4, 8] {
        std::thread::sleep(Duration::from_secs(delay));
        let data = api
            .knowledge(team, Knowledge::Search(content.clone()))
            .context("Search synthetic document")?;
        if let Some(record) = items(&data["results"])
            .iter()
            .find(|r| r["title"] == title && txt(&r["content"]).contains(&marker))
        {
            chunk = Some(txt(&record["chunk_id"]).to_owned());
            break;
        }
    }
    api.knowledge(
        team,
        Knowledge::Report {
            chunk: chunk.context("Synthetic document did not appear in the search index")?,
            category: "outdated".into(),
            detail: "Sample review time changed.".into(),
        },
    )
    .context("Report synthetic result")?;
    println!("Verified synthetic Knowledge contribution, indexed search and issue report");
    Ok(())
}

fn replies(chat: &Value, expected: &str) -> usize {
    items(&chat["messages"])
        .iter()
        .filter(|m| {
            m["role"] == "assistant"
                && items(&m["parts"])
                    .iter()
                    .any(|v| txt(&v["text"]).contains(expected))
        })
        .count()
}

fn memories(api: &Workspace, team: &str, runtimes: &Value) -> Result<String> {
    let runtime = items(&runtimes["runtimes"])
        .iter()
        .find(|r| r["provider"] == "opencode" && super::import::eligible(r))
        .context("Missing offline runtime")?;
    let mut sid = String::new();
    for (scope, other) in [("personal", "team"), ("team", "personal")] {
        sid = uuid::Uuid::new_v4().to_string();
        let token = uuid::Uuid::new_v4().simple().to_string();
        let marker = &token[..12];
        let message = format!(
            "Save the sample review time zone as a {scope} memory. desktop-test-memory-{scope}-{marker}"
        );
        let turn = json!({"streamId":uuid::Uuid::new_v4().to_string(),"teamId":team,"id":sid,"messages":[crate::client::message(&message)],"agentRuntime":"opencode","runtimeId":runtime["id"],"clientCapabilities":{"serverQueue":true}});
        api.stream(&turn, |_| {})
            .with_context(|| format!("Ask the offline runtime to save {scope} Memory"))?;
        until(|| {
            let chat = api.thread(team, &sid)?;
            ensure!(
                replies(&chat, "could not save the sample.") == 0,
                "Fixture could not save {scope} Memory"
            );
            Ok(chat["activeRun"].is_null() && replies(&chat, "saved the sample.") == 1)
        })
        .with_context(|| format!("Wait for {scope} Memory"))?;
        let list = format!("/agent/memories?teamId={team}&scope={scope}&limit=100");
        let find = |removed: bool| -> Result<Option<Value>> {
            let path = if removed {
                format!("{list}&state=removed")
            } else {
                list.clone()
            };
            Ok(items(&api.get(&path)?["memories"])
                .iter()
                .find(|v| txt(&v["text"]).contains(marker))
                .cloned())
        };
        let row = find(false)?.with_context(|| format!("Missing saved {scope} Memory"))?;
        let key = id(&row["id"])?;
        let base = format!("/agent/memories/{key}");
        let params = format!("?teamId={team}&scope={scope}");
        let path = format!("{base}{params}");
        let detail = api.get(&path).context("Read memory details")?;
        ensure!(
            detail["id"] == key && txt(&detail["text"]).contains(marker),
            "Memory detail mismatch"
        );
        let rejected = api
            .get(&format!("{base}?teamId={team}&scope={other}"))
            .expect_err("Memory escaped its scope");
        ensure!(
            rejected.to_string().contains("not_found"),
            "Unexpected cross-scope Memory response"
        );
        let reason = "Review calendar changed";
        api.change(Method::DELETE, &path, Some(json!({"reason":reason})))
            .context("Remove Memory")?;
        ensure!(
            find(false)?.is_none()
                && find(true)?.is_some_and(|v| v["disabledReason"] == reason && v["id"] == key),
            "Missing {scope} removal reason"
        );
        api.change(Method::POST, &format!("{base}/restore{params}"), None)
            .context("Restore Memory")?;
        ensure!(
            find(false)?.is_some_and(|v| v["id"] == key) && find(true)?.is_none(),
            "Missing restored {scope} Memory"
        );
        println!("Verified {scope} Memory save, isolated detail, removal reason and restore");
    }
    Ok(sid)
}

fn scheduled_delivery(api: &Workspace, team: &str, sid: &str) -> Result<()> {
    let form = Form {
        choice: sid.to_owned(),
        flag: true,
        ..Form::start(
            "loop",
            &[
                "Scheduled review",
                "Complete the scheduled review. desktop-test-routine",
                "60",
                "1",
            ],
        )
    };
    let mut body = super::schedule::trigger_body(&form);
    body["teamId"] = json!(team);
    let created = api
        .post("/agent/triggers", body)
        .context("Create enabled single-run Loop")?;
    let key = id(&created["id"])?;
    let path = format!("/agent/triggers/{key}?teamId={team}");
    until(|| {
        let current = api.get(&path)?;
        ensure!(
            current["heartbeatOutcome"] != "failed",
            "Scheduled Loop reported failure"
        );
        Ok(current["enabled"] == false
            && current["loopProgress"]["runs"] == 1
            && current["loopProgress"]["reason"] == "run_limit"
            && current["lastRunAt"].is_string()
            && current["heartbeatOutcome"] == "reported")
    })
    .context("Wait for scheduled Loop to deliver and stop at its limit")?;
    until(|| {
        let chat = api.thread(team, sid)?;
        Ok(chat["activeRun"].is_null() && replies(&chat, "scheduled review delivered.") == 1)
    })
    .context("Verify scheduled assistant update in the target conversation")?;
    let calendar = Page::Calendar.read(api, team)?;
    ensure!(
        !super::schedule::upcoming(&calendar)
            .iter()
            .any(|r| r["id"] == key),
        "Stopped Loop still scheduled"
    );
    api.change(Method::DELETE, &path, None)
        .context("Delete completed Loop")?;
    println!(
        "Verified automatic Loop delivery to the intended conversation, run limit and agenda removal"
    );
    Ok(())
}

#[test]
fn knowledge_renders_excerpts_and_binds_issue_to_selected_team_and_chunk() {
    for dark in [true, false] {
        let chunk = "faec91ca-c79b-4903-9533-1d4b29974142";
        let content = format!("{}End of entry", "雪".repeat(705));
        let preview = json!({"team":"west","query":"sample","results":[
            {"chunk_id":"aa5f320f-c882-4f17-a482-cbf41310c502","content":"First entry","title":"First"},
            {"chunk_id":chunk,"document_id":"private-id","embedding":[123456],"content":content,"tags":["hours","review"],"title":"Review at nine"}
        ]});
        let state = State {
            dark,
            team: "west".into(),
            teams: vec![json!({"id":"west","name":"West team"})],
            productivity: Productivity {
                page: Page::Knowledge,
                loaded: Some(Instant::now()),
                form: Form::start("", &["sample"]),
                preview,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut rt = rune::Runtime::new(state, draw, (840., 1180.), rune::Env::default());
        rt.frame(0.);
        rt.frame(0.5);
        let visible = |rt: &rune::Runtime<State>| {
            rt.elements()
                .iter()
                .filter_map(|el| el.text.clone())
                .collect::<Vec<_>>()
                .join("\n")
        };
        let text = visible(&rt);
        assert!(
            text.contains("Review at nine")
                && text.contains("hours · review")
                && text.contains("雪…")
        );
        assert!(
            !text.contains("End of entry")
                && !text.contains("private-id")
                && !text.contains("123456")
                && !text.contains(chunk)
        );
        rt.click("expand-knowledge-1");
        rt.frame(0.7);
        assert!(visible(&rt).contains("End of entry"));
        rt.click("report-knowledge-1");
        rt.frame(1.);
        assert_eq!(rt.state.productivity.form.kind, "issue");
        assert_eq!(
            rt.state.productivity.form.original,
            json!({"chunk_id":chunk,"team":"west","title":"Review at nine"})
        );
        assert_eq!(rt.state.productivity.form.value(0), "");
        rt.update(|s, _| s.team = "east".into());
        rt.frame(1.4);
        rt.frame(2.);
        assert!(!visible(&rt).contains("Review at nine"));
    }
}

#[test]
fn calendar_preserves_server_utc_offsets_on_both_sides_of_daylight_saving() {
    let dates = [
        "2026-03-28T08:00:17.000Z",
        "2026-03-29T07:00:17.000Z",
        "2026-10-24T07:00:17.000Z",
        "2026-10-25T08:00:17.000Z",
    ];
    let triggers = dates
        .iter()
        .rev()
        .enumerate()
        .map(|(i, date)| {
            json!({
                "name":format!("Review {i}"),"nextRunAt":date,"enabled":true,
                "timeZone":"Europe/Warsaw","scheduleDescription":"Every day at 09:00 Europe/Warsaw"
            })
        })
        .collect::<Vec<_>>();
    let data = json!({"scheduler":{"cronEnabled":true},"triggers":triggers});
    let sorted = super::schedule::upcoming(&data);
    for (row, date) in sorted.iter().zip(dates) {
        assert_eq!(row["nextRunAt"], date);
    }
    let state = State {
        team: "west".into(),
        productivity: Productivity {
            page: Page::Calendar,
            loaded: Some(Instant::now()),
            data,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut rt = rune::Runtime::new(state, draw, (840., 1180.), rune::Env::default());
    rt.frame(0.);
    let els = rt.elements();
    for (i, date) in dates.iter().rev().enumerate() {
        let text = format!("{} UTC  ·  Review {i}", &date[11..16]);
        assert!(
            els.iter()
                .any(|el| el.text.as_deref() == Some(text.as_str()))
        );
    }
    assert_eq!(
        els.iter()
            .filter(|el| el.text.as_deref() == Some("Every day at 09:00 Europe/Warsaw"))
            .count(),
        4
    );
}

// Only the isolated server with its own cron queue reaches this branch. The server
// chooses a deterministic second in the minute, so compare the UTC minute, not :00.
fn cron_delivery(api: &Workspace, team: &str, sid: &str) -> Result<()> {
    use time::{OffsetDateTime, format_description::well_known::Rfc3339};
    let due = OffsetDateTime::now_utc() + time::Duration::seconds(78);
    let expression = format!("{} {} * * *", due.minute(), (due.hour() + 8) % 24);
    let form = Form {
        choice: sid.to_owned(),
        ..Form::start(
            "cron",
            &[
                "Zone change review",
                "Complete the scheduled review. desktop-test-routine",
                &expression,
                "Asia/Jakarta",
            ],
        )
    };
    let mut body = super::schedule::trigger_body(&form);
    body["teamId"] = json!(team);
    let created = api.post("/agent/triggers", body)?;
    let key = id(&created["id"])?;
    let path = format!("/agent/triggers/{key}?teamId={team}");
    let check = (|| -> Result<()> {
        let initial = OffsetDateTime::parse(txt(&created["nextRuns"][0]), &Rfc3339)?;
        ensure!(
            initial.unix_timestamp() / 60 == due.unix_timestamp() / 60 + 60,
            "Unexpected Jakarta preview"
        );
        let count = replies(&api.thread(team, sid)?, "scheduled review delivered.");
        api.change(
            Method::PATCH,
            &path,
            Some(json!({"timeZone":"Asia/Makassar","enabled":true})),
        )?;
        let calendar = Page::Calendar.read(api, team)?;
        let planned = super::schedule::upcoming(&calendar)
            .into_iter()
            .find(|r| r["id"] == key)
            .context("Missing active cron entry")?;
        let fire = OffsetDateTime::parse(txt(&planned["nextRunAt"]), &Rfc3339)?;
        ensure!(
            fire.unix_timestamp() / 60 == due.unix_timestamp() / 60
                && planned["timeZone"] == "Asia/Makassar",
            "Unexpected Makassar schedule"
        );
        let delay = (fire - OffsetDateTime::now_utc()).whole_seconds().max(0) as u64;
        std::thread::sleep(Duration::from_secs(delay));
        until(|| {
            let current = api.get(&path)?;
            let chat = api.thread(team, sid)?;
            Ok(current["lastFiredAt"].is_string()
                && chat["activeRun"].is_null()
                && replies(&chat, "scheduled review delivered.") == count + 1)
        })?;
        println!("Verified a real scheduled cron delivery after changing Jakarta to Makassar");
        Ok(())
    })();
    let cleanup = api.change(Method::DELETE, &path, None);
    check?;
    cleanup?;
    Ok(())
}

#[test]
fn a_completed_loop_shows_delivery_and_no_rejected_restart_actions() {
    let current = json!({"triggers":[{"id":"loop","name":"Review","triggerType":"loop","canManage":true,"canDelete":true,"enabled":false,
        "heartbeatOutcome":"reported","lastRunAt":"2026-10-25T08:00:17.000Z","loopProgress":{"runs":1,"reason":"run_limit"}}],
        "scheduler":{"cronEnabled":false}});
    let state = State {
        team: "west".into(),
        productivity: Productivity {
            page: Page::Routines,
            loaded: Some(Instant::now()),
            data: current,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut rt = rune::Runtime::new(state, draw, (730., 820.), rune::Env::default());
    rt.frame(0.);
    let text = rt
        .elements()
        .iter()
        .filter_map(|el| el.text.clone())
        .collect::<Vec<_>>()
        .join("\n");
    for expected in [
        "Run limit reached",
        "Last update delivered",
        "2026-10-25T08:00:17.000Z",
    ] {
        assert!(text.contains(tr(expected)));
    }
    for forbidden in ["Enable schedule", "Run now"] {
        assert!(rt.find_by_role("button", tr(forbidden)).is_err());
    }
    assert!(rt.find_by_role("button", tr("Delete routine")).is_ok());
}
