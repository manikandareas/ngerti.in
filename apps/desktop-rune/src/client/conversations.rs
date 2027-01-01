use super::*;
use crate::conversations::Recipient;
use std::collections::HashSet;

impl Workspace {
    fn changes(
        &self,
        team: String,
        mut initial: Option<Response>,
        mut event: impl FnMut(Option<Value>) + Send + 'static,
    ) -> CancellationToken {
        let token = self.stop_token().child_token();
        let stop = token.clone();
        let api = self.clone();
        std::thread::spawn(move || {
            let mut pause = 1;
            while !stop.is_cancelled() {
                let result = initial.take().map_or_else(
                    || api.request(&format!("/teams/{team}/agent-changes"), None),
                    Ok,
                );
                if let Ok(response) = result {
                    let mut reader = api.reader(response, stop.clone());
                    // Recover activity missed between subscriptions.
                    event(None);
                    while let Ok(Some(change)) = read_frame(&mut reader) {
                        if stop.is_cancelled() {
                            return;
                        }
                        pause = 1;
                        event(Some(change));
                    }
                } else if result.as_ref().is_err_and(session_expired) {
                    event(None);
                    return;
                }
                api.runtime.block_on(async {
                    tokio::select! {
                        _ = stop.cancelled() => (),
                        _ = tokio::time::sleep(Duration::from_secs(pause)) => (),
                    }
                });
                pause = (pause * 2).min(20);
            }
        });
        token
    }

    /// Deliver bounded invalidations only. Neither draft text nor raw change
    /// events leave the reader. The caller fetches a new authorized snapshot.
    pub(crate) fn listing_changes(
        &self,
        team: String,
    ) -> (CancellationToken, std::sync::mpsc::Receiver<()>) {
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        let token = self.changes(team, None, move |event| {
            if event.is_none_or(|event| {
                event["sessionId"].is_string()
                    && event["replyPreview"].is_null()
                    && event["workOnly"] != true
                    && (event["listingChanged"] == true || event["listingOnly"] == true)
            }) {
                let _ = send.try_send(());
            }
        });
        (token, receive)
    }

    pub fn previews(&self, team: &str, sid: &str, bot: String) -> Result<Previews> {
        self.check_team(team)?;
        // Subscribe before admission. A preview is a complete, replaceable
        // string. A slow client only needs the newest authorized snapshot.
        let response = self.request(&format!("/teams/{team}/agent-changes"), None)?;
        let latest = Arc::new(std::sync::Mutex::new(None));
        let output = latest.clone();
        let sid = sid.to_owned();
        let stop = self.changes(team.to_owned(), Some(response), move |event| {
            if let Some(event) = event
                && let Some(value) = preview_change(&event, &sid, &bot)
                && let Ok(mut slot) = output.lock()
            {
                *slot = Some(value);
            }
        });
        Ok(Previews { latest, stop })
    }

    pub fn conversation_origin(&self) -> &str {
        self.base
            .strip_suffix("/_workspace")
            .expect("workspace base")
    }

    // Each cursor belongs to one ordered scope. Keep Bot sessions out of public threads.
    fn conversation_pages(
        &self,
        team: &str,
        options: &str,
        initial: Option<Value>,
    ) -> Result<Vec<Value>> {
        let mut rows = vec![];
        let mut seen = HashSet::new();
        let base = format!("/agent/conversations?teamId={team}&limit=100&sort=activity&{options}");
        let mut data = match initial {
            Some(page) => page,
            None => self.get(&base)?,
        };
        loop {
            for row in data["conversations"]
                .as_array_mut()
                .context("No conversations list")?
                .drain(..)
            {
                id(&row["sessionId"])?;
                ensure!(
                    row["teamId"].is_null() || row["teamId"] == team,
                    "Team changed"
                );
                rows.push(row);
            }
            let Some(cursor) = data["nextCursor"].as_str().filter(|s| !s.is_empty()) else {
                break;
            };
            ensure!(
                seen.insert(cursor.to_owned()),
                "Conversation list changed. Refresh and try again."
            );
            let mut url = reqwest::Url::parse(&self.base)?;
            url.query_pairs_mut().append_pair("cursor", cursor);
            data = self.get(&format!("{base}&{}", url.query().unwrap()))?;
        }
        Ok(rows)
    }

    pub fn visible_chats(&self, team: &str) -> Result<Vec<Value>> {
        let mut first = self.get(&format!("/agent/conversations?teamId={team}&sidebar=true"))?;
        let pages = first["pages"]
            .as_array_mut()
            .context("No conversations list")?;
        ensure!(pages.len() == 4, "Incomplete conversations list");
        let mut rows = vec![];
        let mut seen = HashSet::new();
        for (page, options) in pages.drain(..).zip([
            "scope=mine",
            "scope=shared",
            "scope=mine&kind=channel",
            "scope=shared&kind=channel",
        ]) {
            for row in
                self.conversation_pages(team, &format!("{options}&archived=exclude"), Some(page))?
            {
                let key = id(&row["sessionId"])?;
                if (row["kind"] == "channel" || row["avatar"].as_str().is_none_or(str::is_empty))
                    && row["archivedAt"].is_null()
                    && seen.insert(key.to_owned())
                {
                    rows.push(row);
                }
            }
        }
        rows.sort_by(|a, b| b["lastActiveAt"].as_str().cmp(&a["lastActiveAt"].as_str()));
        Ok(rows)
    }

    pub fn recipients(
        &self,
        team: &str,
        viewer: &str,
        channel: Option<&str>,
    ) -> Result<Vec<Recipient>> {
        let mut choices = vec![];
        if let Some(sid) = channel {
            let base = format!("/agent/conversations/{sid}");
            let people = self.get(&format!("{base}/participants?teamId={team}"))?;
            let bots = self.get(&format!("{base}/agents?teamId={team}"))?;
            for member in people["participants"]
                .as_array()
                .context("No participant list")?
            {
                if member["id"] != viewer
                    && let Some(choice) = Recipient::person(member)
                {
                    choices.push(choice);
                }
            }
            for bot in bots["agents"].as_array().context("No Bot list")? {
                if let Some(choice) = Recipient::bot(bot) {
                    choices.push(choice)
                }
            }
        } else {
            let people = self.get(&format!("/teams/{team}/members?includeRemoved=false"))?;
            for member in people["members"].as_array().context("No team members")? {
                if member["id"] != viewer
                    && member["removedAt"].is_null()
                    && let Some(choice) = Recipient::person(member)
                {
                    choices.push(choice)
                }
            }
            for bot in
                self.conversation_pages(team, "scope=mine&bots=true&archived=exclude", None)?
            {
                if (bot["owner"]["id"] == viewer || bot["isOwner"] == true)
                    && bot["kind"] != "channel"
                    && bot["avatar"].is_string()
                    && let Some(choice) = Recipient::bot(&bot)
                {
                    choices.push(choice)
                }
            }
        }
        choices.sort_by_key(|p| (!p.bot, p.name.to_lowercase()));
        Ok(choices)
    }

    pub fn archive_chat(&self, team: &str, sid: &str, archived: bool) -> Result<()> {
        self.change(
            Method::PATCH,
            &format!("/agent/conversations/{sid}/archive?teamId={team}"),
            Some(json!({"archived":archived})),
        )?;
        Ok(())
    }

    pub fn open_or_create_channel(
        &self,
        team: &str,
        group: bool,
        title: &str,
        people: &[Recipient],
    ) -> Result<String> {
        ensure!(
            !people.is_empty() && (group || people.len() == 1),
            "Choose who to message"
        );
        if !group {
            let peer = &people[0];
            let mut archived = None;
            for scope in ["mine", "shared"] {
                let rows =
                    self.conversation_pages(team, &format!("scope={scope}&kind=channel"), None)?;
                for row in rows.iter().filter(|row| peer.is_dm(row)) {
                    let key = id(&row["sessionId"])?.to_owned();
                    if row["archivedAt"].is_null() {
                        return Ok(key);
                    }
                    archived.get_or_insert(key);
                }
            }
            if let Some(key) = archived {
                self.archive_chat(team, &key, false)?;
                return Ok(key);
            }
        }
        let created = self.post(
            &format!("/agent/channels?teamId={team}"),
            json!({"group":group,"title":title}),
        )?;
        let key = id(&created["sessionId"])?.to_owned();
        let base = format!("/agent/conversations/{key}");
        let add = || -> Result<()> {
            for bot in people.iter().filter(|p| p.bot) {
                self.post(
                    &format!("{base}/agents?teamId={team}"),
                    json!({"sessionId":bot.id}),
                )?;
            }
            let ids: Vec<_> = people.iter().filter(|p| !p.bot).map(|p| &p.id).collect();
            if !ids.is_empty() {
                self.post(
                    &format!("{base}/participants?teamId={team}"),
                    json!({"userIds":ids,"grantComputerUse":false}),
                )?;
            }
            Ok(())
        };
        if let Err(error) = add() {
            // Never open a half-configured channel as a DM or send into it.
            let _ = self.archive_chat(team, &key, true);
            return Err(error);
        }
        Ok(key)
    }

    pub fn transcribe(&self, team: &str, wav: Vec<u8>) -> Result<String> {
        use reqwest::multipart::{Form, Part};
        ensure!(
            (45..=25 * 1024 * 1024).contains(&wav.len()) && wav.starts_with(b"RIFF"),
            "Invalid voice recording"
        );
        ensure!(
            self.scope.as_ref().is_none_or(|s| s.current()),
            "Workspace changed"
        );
        let file = Part::bytes(wav)
            .file_name("dictation.wav")
            .mime_str("audio/wav")?;
        let reply = self
            .execute(
                self.client
                    .post(format!("{}/teams/{team}/voice-transcriptions", self.base))
                    .header("x-ngertiin-client", "workspace")
                    .timeout(Duration::from_secs(90))
                    .multipart(Form::new().part("file", file)),
            )
            .context("Could not send this recording")?;
        match reply.status().as_u16() {
            402 => bail!("Voice input is included with a Ngertiin subscription."),
            413 => bail!("The recording is too long to transcribe."),
            503 => bail!("Voice input is unavailable. Try again or discard the recording."),
            _ => {}
        }
        let reply: Value = self.json(self.checked(reply)?)?;
        Ok(reply["text"]
            .as_str()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .context("No speech was detected")?
            .to_owned())
    }
}

fn file_type(name: &str) -> Option<&'static str> {
    match Path::new(name)
        .extension()?
        .to_str()?
        .to_ascii_lowercase()
        .as_str()
    {
        "zip" => Some("application/zip"),
        "txt" => Some("text/plain"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "pdf" => Some("application/pdf"),
        "csv" => Some("text/csv"),
        "mp4" => Some("video/mp4"),
        "wav" => Some("audio/wav"),
        _ => None,
    }
}

impl Workspace {
    pub(crate) fn upload_batch(
        &self,
        team: &str,
        batch: Vec<(String, usize, reqwest::Body)>,
    ) -> Result<Value> {
        ensure!(
            (1..=20).contains(&batch.len())
                && batch
                    .iter()
                    .all(|(_, size, _)| (1..=100 * 1024 * 1024).contains(size))
                && batch.iter().map(|(_, size, _)| *size).sum::<usize>() <= 500 * 1024 * 1024,
            "Too many or oversized attachments"
        );
        let path = format!("/teams/{team}/file-transfers");
        let files:Vec<_>=batch.iter().map(|(name,size,_)|json!({"fileName":name,"size":size,"contentType":file_type(name)})).collect();
        let group = self.post(&path, json!({"direction":"upload","files":files}))?;
        let group_id = id(&group["groupId"])?;
        let destinations = group["files"]
            .as_array()
            .context("No attachment destinations")?;
        ensure!(
            destinations.len() == files.len()
                && destinations
                    .iter()
                    .zip(&files)
                    .all(|(v, requested)| v["fileName"] == requested["fileName"]
                        && v["uploadUrl"]
                            .as_str()
                            .is_some_and(|url| desktop_core::safe_upload_url(url, self.fixture))),
            "Unexpected attachment destination"
        );
        // Keep workspace credentials and redirects out of the storage request.
        let storage = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .retry(reqwest::retry::never())
            .timeout(Duration::from_secs(120))
            .build()?;
        for ((name, size, data), dest) in batch.into_iter().zip(destinations) {
            ensure!(
                self.scope.as_ref().is_none_or(|s| s.current()),
                "Workspace changed"
            );
            let mut req = storage.put(dest["uploadUrl"].as_str().unwrap());
            if let Some(mime) = file_type(&name) {
                req = req.header("Content-Type", mime);
            }
            ensure!(
                self.execute(req.header("Content-Length", size).body(data))
                    .is_ok_and(|r| r.status().is_success()),
                "Upload failed. Retry the attachment."
            );
        }
        let group_path = format!("{path}/{group_id}");
        let result = match self.post(&format!("{group_path}/finalize"), json!({})) {
            Ok(result) => result,
            Err(e) if session_expired(&e) => return Err(e),
            // A lost reply must not replay the upload or finalization.
            Err(_) => self
                .get(&group_path)
                .context("Could not confirm attachment status")?,
        };
        let confirmed = result["files"]
            .as_array()
            .context("No upload confirmation")?;
        ensure!(
            result["status"] == "ready"
                && result["groupId"] == group_id
                && confirmed.len() == files.len(),
            "File not ready"
        );
        let mut clean = vec![];
        for (file, expected) in confirmed.iter().zip(files) {
            ensure!(
                file["fileName"] == expected["fileName"] && file["size"] == expected["size"],
                "File not ready"
            );
            clean.push(
                json!({"fileName":file["fileName"],"status":file["status"],"size":file["size"]}),
            );
        }
        Ok(json!({"type":"transfer-upload","groupId":group_id,"status":"ready","files":clean}))
    }
}

#[test]
fn payload_keeps_human_ids_and_selects_only_the_last_bot_chip() -> Result<()> {
    let mut s = crate::State {
        api: Some(Workspace::connect(
            "https://example.test",
            None,
            "test",
            false,
        )?),
        team: "team".into(),
        chat: json!({"sessionId":"chat","kind":"channel","group":true,"agentSessionIds":["a","b"]}),
        ..Default::default()
    };
    s.edit.insert("Hey ");
    for (id, bot, name) in [
        ("user-one", false, "River"),
        ("a", true, "Tori"),
        ("b", true, "Tori"),
    ] {
        s.insert_recipient(Recipient {
            id: id.into(),
            bot,
            name: name.into(),
            detail: String::new(),
        });
    }
    s.edit = crate::Draft::capture(&s.edit).restore();
    s.edit.set_caret(s.edit.text.len());
    s.edit.paste("雪");
    let body = s.addressed_payload(&json!("message"), s.addressed_bot()?.as_deref());
    assert_eq!(body["mentions"], json!(["user-one"]));
    assert_eq!(body["expectedReplyAgentId"], "b");
    let text = body["text"].as_str().unwrap();
    assert_eq!(
        text,
        "Hey @River https://example.test/teams/team/agent/b?mention=bot 雪"
    );
    assert!(!text.contains("@Tori") && !text.contains("/agent/a"));
    Ok(())
}

fn preview_change(event: &Value, sid: &str, bot: &str) -> Option<Preview> {
    let preview = &event["replyPreview"];
    if event["sessionId"] != sid || preview["botId"] != bot || id(&preview["id"]).is_err() {
        return None;
    }
    if preview["posted"] == true {
        // Switch directly from the last public text to the saved message.
        // A blank placeholder here would collapse a manually scrolled viewport.
        return Some(Preview::Posted);
    }
    let text = preview["text"].as_str()?;
    (text.encode_utf16().count() <= 2000).then(|| Preview::Text(text.to_owned()))
}

#[test]
fn public_dm_previews_are_scoped_and_a_receipt_does_not_erase_the_tail() {
    let mut event =
        json!({"sessionId":"dm","replyPreview":{"botId":"pia","id":"call","text":"雪"}});
    assert!(preview_change(&event, "elsewhere", "pia").is_none());
    assert!(preview_change(&event, "dm", "other").is_none());
    assert!(matches!(preview_change(&event,"dm","pia"),Some(Preview::Text(t)) if t=="雪"));
    event["replyPreview"]["text"] = "".into();
    assert!(matches!(preview_change(&event,"dm","pia"),Some(Preview::Text(t)) if t.is_empty()));
    event["replyPreview"]["posted"] = true.into();
    assert!(matches!(
        preview_change(&event, "dm", "pia"),
        Some(Preview::Posted)
    ));
}
