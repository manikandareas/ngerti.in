use super::*;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) enum Page {
    #[default]
    Boards,
    Board(String),
    Ticket(String, String),
    Goals,
    Routines,
    Calendar,
    Knowledge,
    Skills(bool),
    Import,
}

impl Page {
    pub(crate) fn read(&self, api: &Workspace, team: &str) -> Result<Value> {
        id(&json!(team))?;
        let path = match self {
            Self::Boards => format!("/agent/boards?teamId={team}"),
            Self::Board(board) => format!("/agent/boards/{board}?teamId={team}"),
            Self::Ticket(board, card) => {
                format!("/agent/boards/{board}/cards/{card}?teamId={team}")
            }
            Self::Goals => format!("/agent/goals?teamId={team}"),
            Self::Calendar | Self::Routines => {
                let triggers = api.get(&format!("/agent/triggers?teamId={team}"))?;
                ensure!(triggers.is_array(), "Unexpected Routine response");
                let status = api.get("/agent/triggers/scheduler-status")?;
                return Ok(json!({"triggers":triggers,"scheduler":status}));
            }
            Self::Knowledge => return Ok(json!({})),
            Self::Skills(personal) => skill_path(team, *personal, "manifest"),
            Self::Import => format!("/teams/{team}/agent-runtimes"),
        };
        let data = api.get(&path)?;
        match self {
            Self::Board(board) => ensure!(
                data["board"]["id"] == *board && data["board"]["team_id"] == team,
                "Unexpected Board"
            ),
            Self::Ticket(board, card) => ensure!(
                data["board"]["id"] == *board
                    && data["board"]["team_id"] == team
                    && data["card"]["id"] == *card
                    && data["card"]["board_id"] == *board,
                "Unexpected ticket"
            ),
            _ => (),
        }
        Ok(data)
    }
}

pub(crate) fn skill_path(team: &str, personal: bool, endpoint: &str) -> String {
    let scope = if personal { "personal" } else { "team" };
    format!("/teams/{team}/skills/{endpoint}?scope={scope}")
}

pub(crate) fn import_path(team: &str, target: &Value, endpoint: &str) -> Result<String> {
    let runtime = id(&target["runtimeId"])?;
    let provider = id(&target["agentRuntime"])?;
    id(&json!(team))?;
    Ok(format!(
        "/agent/bot-imports/{endpoint}?teamId={team}&runtimeId={runtime}&agentRuntime={provider}"
    ))
}
impl Workspace {
    pub(crate) fn preview_bots(&self, team: &str, target: &Value, file: &Path) -> Result<Value> {
        ensure!(
            file.extension()
                .is_some_and(|v| v.eq_ignore_ascii_case("zip"))
                && file.symlink_metadata()?.is_file(),
            "Choose a ZIP archive"
        );
        let file = std::fs::File::open(file)?;
        let len = file.metadata()?.len();
        self.preview_archive(team, target, tokio::fs::File::from_std(file), len)
    }
    pub(crate) fn preview_archive(
        &self,
        team: &str,
        target: &Value,
        archive: impl tokio::io::AsyncRead + Send + 'static,
        len: u64,
    ) -> Result<Value> {
        const LIMIT: u64 = 100 * 1024 * 1024;
        let path = import_path(team, target, "preview")?;
        ensure!(
            (1..=LIMIT).contains(&len),
            "Choose a ZIP file up to 100 MiB"
        );
        ensure!(
            self.scope.as_ref().is_none_or(|s| s.current()),
            "Workspace changed"
        );
        let result = self
            .execute(
                self.client
                    .post(format!("{}{path}", self.base))
                    .header("x-ngertiin-client", "workspace")
                    .header("Content-Type", "application/zip")
                    .header("Content-Length", len)
                    .body(crate::attachment::stream_body(archive, len))
                    .timeout(Duration::from_secs(120)),
            )
            .context("Could not upload the ZIP archive")?;
        let data: Value = self.json(self.checked(result)?)?;
        ensure!(
            data["target"] == *target && data["manifest"]["bots"].is_array(),
            "Unexpected import destination"
        );
        Ok(data)
    }
}

#[cfg(test)]
pub(crate) fn expect_rejection(
    api: &Workspace,
    path: &str,
    body: Value,
    status: u16,
    code: &str,
) -> Result<()> {
    ensure!(api.fixture, "Expected a disposable server");
    let reply = api.send(Method::POST, path, Some(&body))?;
    ensure!(
        reply.status().as_u16() == status,
        "Unexpected status {}",
        reply.status()
    );
    let error = api.json(reply)?;
    ensure!(
        error["error"]["code"] == code,
        "Unexpected rejection code: {}",
        error["error"]["code"]
    );
    Ok(())
}

pub(crate) fn skill_key(name: &str) -> Result<String> {
    ensure!(
        name.as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
            && name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.')),
        "Enter a valid skill name"
    );
    Ok(format!("skills/{name}/SKILL.md"))
}
impl Workspace {
    pub(crate) fn create_skill(
        &self,
        team: &str,
        personal: bool,
        name: &str,
        text: String,
    ) -> Result<()> {
        use reqwest::multipart::{Form, Part};
        id(&json!(team))?;
        let path = skill_path(team, personal, "object");
        let key = skill_key(name)?;
        ensure!(
            !text.trim().is_empty() && text.len() <= 200_000,
            "Expected a text skill up to 200 KB"
        );
        let data = Form::new().text("key", key).text("createOnly", "1").part(
            "file",
            Part::text(text)
                .file_name("SKILL.md")
                .mime_str("text/markdown")?,
        );
        ensure!(
            self.scope.as_ref().is_none_or(|s| s.current()),
            "Workspace changed"
        );
        self.invalidate_reads();
        let sent = self.execute(
            self.client
                .post(format!("{}{path}", self.base))
                .header("x-ngertiin-client", "workspace")
                .multipart(data),
        );
        self.invalidate_reads();
        self.checked(sent.context("Could not save the skill. Refresh before trying again.")?)?;
        Ok(())
    }
}

/// Only fields entered in Knowledge are allowed on this route. In particular,
/// neither the selected conversation nor memory records are part of a request.
pub(crate) enum Knowledge {
    Search(String),
    Contribute {
        title: String,
        content: String,
        tags: Vec<String>,
    },
    Report {
        chunk: String,
        category: String,
        detail: String,
    },
}
impl Knowledge {
    fn request(&self) -> Result<(&'static str, Value)> {
        Ok(match self {
            Self::Search(query) => {
                ensure!(!query.trim().is_empty(), "Enter a search term");
                ensure!(
                    query.trim().encode_utf16().count() <= 1600,
                    "Shorten the query to 1,600 characters or fewer."
                );
                ("search", json!({"query":query.trim(),"top_k":10}))
            }
            Self::Contribute {
                title,
                content,
                tags,
            } => {
                ensure!(
                    !title.trim().is_empty() && !content.trim().is_empty(),
                    "Enter a title and content"
                );
                ensure!(
                    title.trim().encode_utf16().count() <= 200,
                    "Shorten the title to 200 characters or fewer."
                );
                ensure!(
                    content.trim().encode_utf16().count() <= 32_000,
                    "Shorten the content to 32,000 characters or fewer."
                );
                ensure!(
                    tags.len() <= 24
                        && tags
                            .iter()
                            .all(|t| (1..=64).contains(&t.trim().encode_utf16().count())),
                    "Use up to 24 tags of at most 64 characters each."
                );
                (
                    "contributions",
                    json!({"title":title.trim(),"content":content.trim(),"tags":tags}),
                )
            }
            Self::Report {
                chunk,
                category,
                detail,
            } => {
                ensure!(
                    uuid::Uuid::parse_str(chunk).is_ok()
                        && !detail.trim().is_empty()
                        && matches!(category.as_str(), "incorrect" | "outdated" | "missing"),
                    "Choose a result and describe the issue"
                );
                ensure!(
                    detail.trim().encode_utf16().count() <= 4000,
                    "Shorten the issue to 4,000 characters or fewer."
                );
                (
                    "issues",
                    json!({"chunk_id":chunk,"type":category,"detail":detail.trim()}),
                )
            }
        })
    }
    fn response(&self, value: &Value) -> Result<Value> {
        const UNEXPECTED: &str = "Unexpected knowledge response";
        let required = |v: &Value, field: &str| -> Result<String> {
            Ok(v[field]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .context(UNEXPECTED)?
                .to_owned())
        };
        if let Self::Search(query) = self {
            let mut hits = vec![];
            for row in value["results"]
                .as_array()
                .context(UNEXPECTED)?
                .iter()
                .take(10)
            {
                // Select the public excerpt explicitly. Never display a service envelope,
                // rank, internal document identifier, or stored metadata.
                let tags: Vec<_> = row["tags"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .collect();
                let chunk = required(row, "chunk_id")?;
                ensure!(uuid::Uuid::parse_str(&chunk).is_ok(), UNEXPECTED);
                hits.push(json!({"title":required(row,"title")?, "content":required(row,"content")?, "chunk_id":chunk, "tags":tags}));
            }
            return Ok(json!({"query":query.trim(), "results":hits}));
        }
        required(value, "id")?;
        if matches!(self, Self::Contribute { .. }) {
            ensure!(
                value["chunk_count"].as_u64().is_some_and(|n| n > 0),
                UNEXPECTED
            );
            Ok(json!({"submitted":"contribution"}))
        } else {
            Ok(json!({"submitted":"issue"}))
        }
    }
}
impl Workspace {
    pub(crate) fn knowledge(&self, team: &str, request: Knowledge) -> Result<Value> {
        id(&json!(team))?;
        ensure!(
            self.scope
                .as_ref()
                .is_none_or(|scope| scope.team == team && scope.current()),
            "Workspace changed"
        );
        let (kind, body) = request.request()?;
        let response = self.send(
            Method::POST,
            &format!("/teams/{team}/knowledge/{kind}"),
            Some(&body),
        )?;
        match response.status().as_u16() {
            503 => bail!(
                "The workspace knowledge service is unavailable. You can still use Instructions and Memories."
            ),
            403 => bail!("You do not have access to this team's knowledge action."),
            404 => bail!("This knowledge entry is no longer available. Search again."),
            _ => {}
        }
        let data = self.json(self.checked(response)?)?;
        ensure!(
            self.scope.as_ref().is_none_or(|scope| scope.current()),
            "Workspace changed"
        );
        request.response(&data)
    }
}

#[test]
fn knowledge_contract_selects_only_the_expected_fields() {
    assert!(Knowledge::Search("🚀".repeat(801)).request().is_err());
    let search = Knowledge::Search(" Orbit ".into());
    assert_eq!(
        search.request().unwrap(),
        ("search", json!({"query":"Orbit","top_k":10}))
    );
    let row = json!({"title":"Schedule", "content":"09:00 daily", "chunk_id":"faec91ca-c79b-4903-9533-1d4b29974142", "tags":["hours"]});
    let mut extra = row.clone();
    extra["private"] = json!({"thread":"not visible"});
    extra["score"] = json!(0.94);
    extra["document_id"] = json!("internal");
    assert_eq!(
        search.response(&json!({"results":[extra]})).unwrap(),
        json!({"query":"Orbit","results":[row]})
    );
    assert!(search.response(&json!("{\"results\":[]}")).is_err());
    assert!(
        search
            .response(&json!({"results":[{"internal":"hidden"}]}))
            .is_err()
    );
    let report = Knowledge::Report {
        chunk: "faec91ca-c79b-4903-9533-1d4b29974142".into(),
        category: "outdated".into(),
        detail: "Hours changed".into(),
    };
    assert_eq!(
        report.request().unwrap(),
        (
            "issues",
            json!({"chunk_id":"faec91ca-c79b-4903-9533-1d4b29974142","type":"outdated","detail":"Hours changed"})
        )
    );
    assert!(report.response(&json!({})).is_err());
    assert_eq!(
        report.response(&json!({"id":"receipt"})).unwrap(),
        json!({"submitted":"issue"})
    );
    let add = Knowledge::Contribute {
        title: "Schedule".into(),
        content: "09:00 daily".into(),
        tags: vec!["hours".into()],
    };
    assert!(
        add.response(&json!({"id":"receipt","chunk_count":0}))
            .is_err()
    );
    assert_eq!(
        add.response(&json!({"id":"receipt","chunk_count":2}))
            .unwrap(),
        json!({"submitted":"contribution"})
    );
}

#[test]
fn native_knowledge_transport_binds_team_and_excludes_conversation_state() -> Result<()> {
    use std::{io::Write, net::TcpListener};
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let mut api = super::transcript::test_workspace();
    api.base = format!("http://{}/_workspace", listener.local_addr()?);
    api.client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .build()?;
    api.select_scope("owner", "west");
    ensure!(
        api.knowledge("east", Knowledge::Search("Sample".into()))
            .unwrap_err()
            .to_string()
            == "Workspace changed"
    );
    let chunk = "faec91ca-c79b-4903-9533-1d4b29974142";
    let row = json!({"title":"Sample","content":"Routine 雪","tags":["calendar"]});
    let mut result = row.clone();
    result["chunk_id"] = json!(chunk);
    result["document_id"] = json!("unpublished-id");
    result["score"] = json!(0.98);
    let cases = [
        (
            "contributions",
            row,
            200,
            json!({"id":"unpublished-id","chunk_count":1}),
        ),
        (
            "search",
            json!({"query":"Routine 雪","top_k":10}),
            200,
            json!({"results":[result]}),
        ),
        (
            "issues",
            json!({"chunk_id":chunk,"type":"outdated","detail":"Hours changed"}),
            200,
            json!({"id":"receipt"}),
        ),
        (
            "search",
            json!({"query":"Sample","top_k":10}),
            503,
            json!({"error":{"code":"knowledge_unavailable","message":"hidden details"}}),
        ),
    ];
    let job = std::thread::spawn(move || -> Result<()> {
        let saved = api.knowledge(
            "west",
            Knowledge::Contribute {
                title: "Sample".into(),
                content: "Routine 雪".into(),
                tags: vec!["calendar".into()],
            },
        )?;
        ensure!(saved == json!({"submitted":"contribution"}));
        let found = api.knowledge("west", Knowledge::Search("Routine 雪".into()))?;
        ensure!(
            found["results"][0]["content"] == "Routine 雪"
                && found["results"][0].get("document_id").is_none()
        );
        api.knowledge(
            "west",
            Knowledge::Report {
                chunk: found["results"][0]["chunk_id"]
                    .as_str()
                    .context("Missing chunk")?
                    .into(),
                category: "outdated".into(),
                detail: "Hours changed".into(),
            },
        )?;
        let error = api
            .knowledge("west", Knowledge::Search("Sample".into()))
            .unwrap_err()
            .to_string();
        ensure!(error.contains("unavailable") && !error.contains("hidden"));
        Ok(())
    });
    listener.set_nonblocking(true)?;
    for (path, expected, status, reply) in cases {
        let mut conn = loop {
            match listener.accept() {
                Ok((socket, _)) => break socket,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock && !job.is_finished() => {
                    std::thread::sleep(Duration::from_millis(5))
                }
                Err(e) => return Err(e.into()),
            }
        };
        conn.set_nonblocking(false)?;
        conn.set_read_timeout(Some(Duration::from_secs(3)))?;
        let mut reader = BufReader::new(&mut conn);
        let mut line = String::new();
        reader.read_line(&mut line)?;
        ensure!(line == format!("POST /_workspace/teams/west/knowledge/{path} HTTP/1.1\r\n"));
        let mut length = None;
        loop {
            line.clear();
            ensure!(reader.read_line(&mut line)? > 0);
            if line == "\r\n" {
                break;
            }
            if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length: ") {
                length = Some(value.trim().parse::<usize>()?);
            }
        }
        let mut body = vec![
            0;
            length
                .filter(|n| *n <= 1024)
                .context("Unexpected request length")?
        ];
        reader.read_exact(&mut body)?;
        ensure!(
            serde_json::from_slice::<Value>(&body)? == expected,
            "Unexpected {path} request"
        );
        let text = serde_json::to_string(&reply)?;
        write!(
            conn,
            "HTTP/1.1 {status} Fixture\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",
            text.len()
        )?;
    }
    job.join().unwrap()
}
