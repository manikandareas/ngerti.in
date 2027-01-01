//! Runs only after the fixture has prepared its first disposable worktree.
//! All writes target a second managed checkout. Never edit the seed or first task.
use super::*;
use std::time::Instant;

fn wait<T>(mut read: impl FnMut() -> Result<Option<T>>) -> Result<T> {
    let start = Instant::now();
    loop {
        if let Some(value) = read()? {
            return Ok(value);
        }
        ensure!(
            start.elapsed() < Duration::from_secs(25),
            "Project fixture did not settle"
        );
        std::thread::sleep(Duration::from_millis(250));
    }
}

pub(super) fn second_checkout(
    api: &Workspace,
    first: &Project,
    first_revision: &Value,
) -> Result<()> {
    ensure!(api.fixture, "Expected a disposable project");
    let team = &first.team;
    let source = api.thread(team, &first.sid)?;
    let project_id = id(&source["workspace"]["projectId"])?;
    let project = api.get(&format!("/agent/projects/{project_id}?teamId={team}"))?;
    let runtime = id(&source["runtimeId"])?;
    ensure!(
        project["name"] == "Disposable project"
            && project["id"] == project_id
            && project["rootPath"]
                .as_str()
                .is_some_and(|v| v.ends_with("/Project"))
            && project["rootPath"] != first.binding["path"]
            && first.get(api, "retention", &[])?["managed"] == true
            && runtime
                == format!(
                    "local_{}_{}_opencode",
                    id(&first.binding["computer"]["ownerId"])?,
                    id(&first.binding["computer"]["deviceId"])?
                ),
        "Expected the offline managed checkout"
    );
    let session = Uuid::new_v4().to_string();
    let stream = Uuid::new_v4().to_string();
    let mut request = message("desktop-test-normal");
    let content = "Attachment import · 雪\n";
    let mut samples = vec![("tile.jpg", include_bytes!("../computer/red.jpg").to_vec())];
    let root = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_RUNE_FIXTURE").context("Missing fixture")?,
    );
    ensure!(
        project["rootPath"] == json!(root.join("Project")),
        "Unexpected fixture root"
    );
    for name in ["review.pdf", "tone.wav", "motion.mp4"] {
        let path = root.join(name);
        if let Ok(metadata) = path.symlink_metadata()
            && metadata.is_file()
            && metadata.len() <= 512 * 1024
        {
            samples.push((name, std::fs::read(path)?));
        }
    }
    let mut batch = vec![(
        "rune-import.txt".to_owned(),
        content.len(),
        content.as_bytes().to_vec().into(),
    )];
    for (name, bytes) in &samples {
        batch.push((name.to_string(), bytes.len(), bytes.clone().into()));
    }
    let upload = api.upload_batch(team, batch)?;
    request["parts"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type":"data-attachment","data":upload}));
    let body = json!({
        "teamId":team,"id":session,"streamId":stream,"messages":[request],
        "agentRuntime":"opencode","runtimeId":runtime,
        "workspace":{"kind":"folder","projectId":project_id,"path":project["rootPath"],
            "selection":{"mode":"worktree"}}
    });
    api.stream(&body, |_| {})
        .context("Start the second project task")?;
    let chat = wait(|| {
        let chat = api.thread(team, &session)?;
        Ok((chat["activeRun"].is_null() && chat["workspace"]["state"] == "ready").then_some(chat))
    })?;
    let t = Project::from_chat(team, &chat)?;
    ensure!(
        chat["workspace"]["projectId"] == project_id
            && chat["runtimeId"] == runtime
            && first.binding["computer"] == t.binding["computer"]
            && first.sid != t.sid
            && first.binding["workspaceId"] != t.binding["workspaceId"]
            && t.binding["path"] != first.binding["path"]
            && t.binding["path"] != project["rootPath"]
            && t.get(api, "retention", &[])?["managed"] == true,
        "Second task reused another checkout"
    );
    let initial = std::thread::scope(|scope| -> Result<Value> {
        let other = scope.spawn(|| first.read(api, "notes.txt"));
        let file = t.read(api, "notes.txt")?;
        let primary = other.join().expect("Read first fixture checkout")?;
        ensure!(
            primary["revision"] == *first_revision && file["text"] == NOTES,
            "Task files crossed"
        );
        Ok(file)
    })?;
    let mut stale = t.clone();
    stale.binding = first.binding.clone();
    let err = stale
        .read(api, "notes.txt")
        .expect_err("Cross-task binding accepted");
    ensure!(
        err.to_string().contains("project_workspace_changed"),
        "Unexpected binding failure: {err}"
    );
    eprintln!(
        "Verified concurrent reads of distinct managed tasks and rejected a cross-task binding"
    );
    let run = wait(|| {
        let runs = t.get(api, "runs", &[])?;
        let Some(run) = list(&runs).iter().find(|r| r["streamId"] == stream) else {
            return Ok(None);
        };
        ensure!(
            !matches!(run["state"].as_str(), Some("failed" | "unavailable")),
            "No usable project checkpoint: {}",
            run["reason"]
        );
        Ok((run["state"] == "ready").then(|| run.clone()))
    })?;
    ensure!(
        run["workspaceId"] == t.binding["workspaceId"] && run["baselineKind"] == "before_prompt",
        "No pre-prompt snapshot for this worktree"
    );
    let change = "Second checkout · after task\n";
    let edited = t.save(api, "notes.txt", change, Some(string(&initial["revision"])))?;
    let patch = t.get(api, "diff", &[("mode", "working"), ("path", "notes.txt")])?;
    ensure!(
        string(&patch["patch"]).contains("Second checkout"),
        "Working diff missed the edit"
    );
    let restore = checked_restore(
        api,
        &t,
        json!({"source":"run","runId":run["id"],"stage":"start"}),
    )
    .context("Restore the second checkout to its run baseline")?;
    ensure!(
        t.read(api, "notes.txt")?["revision"] == initial["revision"],
        "Restore did not return to the baseline"
    );
    checked_restore(api, &t, json!({"source":"backup","restoreId":restore}))
        .context("Undo the second checkout restore")?;
    let recovered = t.read(api, "notes.txt")?;
    ensure!(
        recovered["revision"] == edited && recovered["text"] == change,
        "Undo did not recover the original edit"
    );
    t.save(api, "notes.txt", NOTES, Some(&edited))?;
    ensure!(
        t.read(api, "notes.txt")?["revision"] == initial["revision"],
        "Could not reset second checkout"
    );
    eprintln!("Verified Git patch, run restore, backup undo and the recovered revision");
    retention(api, &t, &project, &initial["revision"])
        .context("Check the disposable worktree lifecycle")?;
    import(api, &t, first, &chat, &upload, content, &samples)?;
    export(api, team).context("Download the fixture account’s private conversation ZIP")?;
    ensure!(
        first.read(api, "notes.txt")?["revision"] == *first_revision,
        "First checkout changed"
    );
    Ok(())
}

fn checked_restore(api: &Workspace, t: &Project, source: Value) -> Result<String> {
    let preview = t.post(api, "restore-preview", source)?;
    let files = list(&preview["files"]);
    ensure!(
        preview["truncated"] == false
            && preview["stagingChanges"] == false
            && files.len() == 1
            && files[0]["path"] == "notes.txt"
            && files[0]["oldPath"].is_null(),
        "Only an unstaged notes.txt edit may be restored"
    );
    let restore = id(&preview["restoreId"])?;
    let applied = t.post(api, "restore", json!({"restoreId":restore}))?;
    ensure!(
        applied["ok"] == true && applied["restoreId"] == restore,
        "Unconfirmed restore"
    );
    Ok(restore.to_owned())
}

fn import(
    api: &Workspace,
    t: &Project,
    first: &Project,
    chat: &Value,
    upload: &Value,
    content: &str,
    samples: &[(&str, Vec<u8>)],
) -> Result<()> {
    let group = id(&upload["groupId"])?;
    let msg = list(&chat["messages"])
        .iter()
        .find(|m| {
            m["role"] == "user"
                && list(&m["parts"])
                    .iter()
                    .any(|part| part["groupId"] == group || part["data"]["groupId"] == group)
        })
        .context("Missing task upload")?;
    let message = id(&msg["id"])?;
    let meta = t.get(
        api,
        "attachment",
        &[("messageId", message), ("groupId", group)],
    )?;
    let file = list(&meta["files"])
        .iter()
        .find(|f| f["fileName"] == "rune-import.txt")
        .context("Missing task attachment")?;
    ensure!(
        meta["groupId"] == group
            && file["fileName"] == "rune-import.txt"
            && file["status"] == "ready",
        "Upload is not available in its original task"
    );
    let path = "rune-import.txt";
    let attempt = json!({"operationId":Uuid::new_v4().to_string(),"messageId":message,"groupId":group,
        "fileId":id(&file["id"])?,"path":path});
    let mut wrong = t.clone();
    wrong.binding = first.binding.clone();
    let denied = wrong
        .post(api, "attachment", attempt.clone())
        .expect_err("Mismatched checkout accepted the upload");
    ensure!(
        denied.to_string().contains("project_workspace_changed"),
        "Unexpected transfer denial: {denied}"
    );
    ensure!(t.read(api, path).is_err(), "Denied transfer created a file");
    eprintln!("Verified cross-checkout transfer rejection before dispatch");
    let imported = wait(|| {
        let result = t.post(api, "attachment", attempt.clone())?;
        Ok((result["pending"] != true).then_some(result))
    })
    .context("Import the task's uploaded attachment")?;
    let repeated = t.post(api, "attachment", attempt)?;
    ensure!(
        repeated["revision"] == imported["revision"],
        "Repeated import changed its result"
    );
    let actual = t.read(api, path)?;
    ensure!(
        actual["text"] == content && actual["revision"] == imported["revision"],
        "Imported file differs from upload"
    );
    let bytes = files::download(t, api, path, string(&actual["revision"]))?;
    ensure!(
        &*bytes == content.as_bytes(),
        "Downloaded bytes do not match"
    );
    ensure!(
        files::download(t, api, path, "old").is_err(),
        "A stale download was allowed"
    );
    for (name, bytes) in samples {
        let file = list(&meta["files"])
            .iter()
            .find(|f| f["status"] == "ready" && f["fileName"] == *name)
            .context("Missing preview attachment")?;
        let attempt = json!({"operationId":Uuid::new_v4().to_string(),"messageId":message,"groupId":group,
            "fileId":id(&file["id"])?,"path":name});
        let result = wait(|| {
            let result = t.post(api, "attachment", attempt.clone())?;
            Ok((result["pending"] != true).then_some(result))
        })?;
        let data = t.read(api, name)?;
        ensure!(
            data["revision"] == result["revision"],
            "Preview revision changed"
        );
        let downloaded = files::download(t, api, name, string(&data["revision"]))?;
        ensure!(&*downloaded == bytes, "Downloaded preview bytes changed");
        files::verify_preview(name, data, bytes)?;
        eprintln!("Verified project preview and exact download for {name}");
    }
    let editors = t.editor(api, None, None)?;
    ensure!(
        editors["available"].is_array(),
        "No editor inventory returned"
    );
    eprintln!(
        "Verified attachment upload, approved checkout import, idempotent retry, file bytes and editor discovery"
    );
    Ok(())
}

// Only a fresh, managed second checkout can enter this branch. The fixture's
// first task remains available for its terminal and the interactive walkthrough.
fn retention(api: &Workspace, t: &Project, project: &Value, revision: &Value) -> Result<()> {
    let snapshot = t.get(api, "retention", &[])?;
    ensure!(
        snapshot["managed"] == true
            && snapshot["state"] == "ready"
            && snapshot["workspaceId"] == t.binding["workspaceId"]
            && snapshot["cleanupExcluded"] == false
            && snapshot["canPreview"] == false,
        "Unexpected initial retention state"
    );
    let change = |revision: &Value, excluded: bool| {
        json!({
            "action":"exclude", "workspaceId":snapshot["workspaceId"],
            "expectedRevision":revision, "excluded":excluded
        })
    };
    let exclude = change(&snapshot["cleanupRevision"], true);
    t.post(api, "retention", exclude.clone())?;
    let stale = t
        .post(api, "retention", exclude)
        .expect_err("Stale retention update accepted");
    ensure!(
        stale.to_string().contains("project_retention_conflict"),
        "Unexpected cleanup conflict: {stale}"
    );
    let protected = t.get(api, "retention", &[])?;
    ensure!(
        protected["cleanupExcluded"] == true,
        "Cleanup exclusion was not retained"
    );
    t.post(
        api,
        "retention",
        change(&protected["cleanupRevision"], false),
    )?;
    let active = t
        .get(api, "retention-preview", &[])
        .expect_err("Active task was eligible for cleanup");
    ensure!(
        active.to_string().contains("project_retention_active"),
        "Unexpected active task result: {active}"
    );
    eprintln!("Verified cleanup exclusion, stale retention rejection and active task protection");

    api.archive_chat(&t.team, &t.sid, true)?;
    let lifecycle = (|| -> Result<()> {
        let preview = t.get(api, "retention-preview", &[])?;
        let repositories = list(&preview["repositories"]);
        ensure!(
            preview["eligible"] == true
                && repositories.len() == 1
                && repositories[0]["path"] == t.binding["path"]
                && repositories[0]["sourcePath"] == project["rootPath"]
                && string(&t.binding["path"]).contains("/.ngertiin/project-worktrees/")
                && t.binding["path"] != project["rootPath"]
                && preview["preview"].is_string(),
            "Refusing cleanup outside an eligible disposable worktree: {}",
            preview["reason"]
        );
        let result = t.post(
            api,
            "retention",
            json!({"action":"remove","preview":preview["preview"]}),
        )?;
        ensure!(result["state"] == "removed", "Removal was not confirmed");
        let result = t.post(api, "retention", json!({"action":"recreate"}))?;
        ensure!(result["state"] == "ready", "Recreation was not confirmed");
        Ok(())
    })();
    let unarchived = api.archive_chat(&t.team, &t.sid, false);
    lifecycle?;
    unarchived?;
    ensure!(
        t.read(api, "notes.txt")?["revision"] == *revision,
        "Recreated checkout content changed"
    );
    eprintln!(
        "Verified clean archived worktree preview, removal, recreation and original contents"
    );
    Ok(())
}

fn export(api: &Workspace, team: &str) -> Result<()> {
    let profile = api.get("/auth/me")?;
    ensure!(
        api.fixture
            && matches!(
                profile["email"].as_str(),
                Some("rune@example.test" | "one@example.test")
            ),
        "Expected the disposable account"
    );
    let key = Uuid::new_v4();
    if profile["cloudEnabled"] != true {
        let error = api
            .prepare_private_export(team, key)
            .expect_err("Cloud export enabled on local host");
        ensure!(
            error.to_string().contains("404 Not Found (not_found)"),
            "Unexpected export refusal: {error}"
        );
        eprintln!("Verified Cloud-only export is refused on the local workspace");
        return Ok(());
    }
    let prepared = api.prepare_private_export(team, key)?;
    let export = Uuid::parse_str(string(&prepared["id"]))?;
    ensure!(
        api.prepare_private_export(team, key)?["id"] == prepared["id"],
        "Export was duplicated"
    );
    ensure!(
        api.private_export("other", export).is_err(),
        "Export crossed team scope"
    );
    let bytes = api.private_export(team, export)?;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&bytes))?;
    let about: Value = serde_json::from_reader(zip.by_name("export.json")?)?;
    let conversations = zip
        .file_names()
        .filter(|name| name.starts_with("conversations/") && name.ends_with("/conversation.md"))
        .count();
    ensure!(
        conversations > 0
            && about["files"] == prepared["files"]
            && about["conversations"] == prepared["conversations"]
            && about["conversations"] == conversations,
        "Export does not match the disposable team"
    );
    let destination = std::env::temp_dir().join(format!("rune-check-{export}.zip"));
    transfers::write(&destination, &bytes, || true)?;
    let saved = std::fs::read(&destination);
    std::fs::remove_file(&destination)?;
    ensure!(
        saved? == bytes,
        "Saved private export differs from download"
    );
    eprintln!(
        "Verified idempotent private export, team rejection, ZIP manifest, conversations and saved bytes"
    );
    Ok(())
}

// The installed-fixture backend's cloud:true mode creates a new, isolated
// replica and invites this single test address without trial or billing grants.
#[test]
#[ignore = "Run bun --no-env-file scripts/cloud-export.ts"]
fn private_cloud_export() -> Result<()> {
    let root = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_RUNE_CLOUD_FIXTURE")
            .context("Missing disposable Cloud fixture")?,
    );
    let mut api = Workspace::open(&root)?;
    let email = "one@example.test";
    api.post("/auth/email/request-code", json!({"email":email}))?;
    println!("Waiting for the disposable Cloud inbox");
    let mut code = String::new();
    std::io::stdin().read_line(&mut code)?;
    let profile = api.login(email, code.trim())?;
    ensure!(
        api.get("/auth/me")?["cloudEnabled"] == true,
        "Expected the Cloud fixture"
    );
    let result = api.post("/teams", json!({"name":"Private export check"}))?;
    let team = id(&result["team"]["id"])?;
    api.select_scope(id(&profile["id"])?, team);
    api.post(
        &format!("/agent/bots?teamId={team}"),
        json!({"title":"Private project brief"}),
    )?;
    export(&api, team)?;
    api.sign_out()?;
    Ok(())
}

#[test]
#[ignore = "Run bun --no-env-file scripts/code-editor.ts with an isolated VS Code profile"]
fn isolated_editor_launch() -> Result<()> {
    let root = std::path::PathBuf::from(
        std::env::var_os("NGERTIIN_RUNE_EDITOR_FIXTURE").context("Missing editor fixture")?,
    );
    let mut api = Workspace::open(&root)?;
    api.select_scope("owner", "team");
    let project = Project::from_chat(
        "team",
        &json!({
            "sessionId":"project",
            "workspace":{
                "projectId":"repo","path":root.join("project"),"workspaceId":"isolated",
                "computer":{"deviceId":"loopback","ownerId":"owner"}
            }
        }),
    )?;
    let inventory = project.editor(&api, None, None)?;
    ensure!(inventory["available"] == json!(["Visual Studio Code"]));
    project.editor(&api, Some("Visual Studio Code"), Some("Review 雪.txt"))?;
    eprintln!("Verified Rune editor discovery and launch request for a disposable Unicode path");
    Ok(())
}
