//! A task can move to another checkout without changing its session ID.
use super::{Workspace, id};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Project {
    pub team: String,
    pub sid: String,
    pub binding: Value,
}

pub(crate) fn relative(path: &str) -> Result<&str> {
    ensure!(
        !path.is_empty()
            && !path.contains(['\\', ':'])
            && !path.contains(char::is_control)
            && path
                .split('/')
                .all(|part| !matches!(part, "" | "." | "..") && !part.eq_ignore_ascii_case(".git")),
        "Choose a relative project file"
    );
    Ok(path)
}

impl Project {
    pub fn from_chat(team: &str, chat: &Value) -> Result<Self> {
        let ws = &chat["workspace"];
        ensure!(
            chat["readOnly"] != true
                && ws["projectId"].is_string()
                && ws["state"].as_str().is_none_or(|s| s == "ready")
                && ws["path"].as_str().is_some_and(|s| !s.is_empty()),
            "This checkout is unavailable. Review the task and its computer."
        );
        let mut binding = json!({
            "path": ws["path"],
            "computer": {
                "ownerId": id(&ws["computer"]["ownerId"])?,
                "deviceId": id(&ws["computer"]["deviceId"])?,
            }
        });
        if !ws["workspaceId"].is_null() {
            binding["workspaceId"] = id(&ws["workspaceId"])?.into();
        }
        Ok(Self {
            team: id(&json!(team))?.to_owned(),
            sid: id(&chat["sessionId"])?.to_owned(),
            binding,
        })
    }

    pub fn verify(&self, api: &Workspace) -> Result<()> {
        ensure!(
            self == &Self::from_chat(&self.team, &api.thread(&self.team, &self.sid)?)?,
            "The checkout changed. Reopen the task."
        );
        Ok(())
    }

    fn path(&self, endpoint: &str, query: &[(&str, &str)]) -> Result<String> {
        let mut path = format!(
            "/agent/conversations/{}/project-workspace/{}?teamId={}",
            self.sid, endpoint, self.team
        );
        if !query.is_empty() {
            // Use URL form encoding for paths, query text and serialized bindings.
            let mut url = reqwest::Url::parse("https://localhost/")?;
            url.query_pairs_mut().extend_pairs(query);
            path.push('&');
            path.push_str(url.query().unwrap_or_default());
        }
        Ok(path)
    }

    pub fn get(&self, api: &Workspace, endpoint: &str, query: &[(&str, &str)]) -> Result<Value> {
        let binding = self.binding.to_string();
        let mut pairs = query.to_vec();
        if matches!(endpoint, "file" | "files" | "search" | "index") {
            pairs.push(("expectedWorkspace", &binding));
        }
        api.get(&self.path(endpoint, &pairs)?)
    }

    pub fn post(&self, api: &Workspace, endpoint: &str, mut body: Value) -> Result<Value> {
        match endpoint {
            "file" | "attachment" | "git" | "editor" => {
                body["expectedWorkspace"] = self.binding.clone();
                if endpoint != "editor" && body["operationId"].is_null() {
                    body["operationId"] = Uuid::new_v4().to_string().into();
                }
            }
            // Other mutations use a server-issued preview or a live session.
            _ => self.verify(api)?,
        }
        api.post(&self.path(endpoint, &[])?, body)
    }

    pub fn editor(&self, api: &Workspace, app: Option<&str>, path: Option<&str>) -> Result<Value> {
        let mut body = json!({"action":"applications"});
        if let Some(app) = app {
            body = json!({"action":"open", "application":app});
            if let Some(path) = path {
                body["path"] = json!(relative(path)?);
            }
        }
        let result = self.post(api, "editor", body)?;
        let available = result["available"]
            .as_array()
            .context("Editor unavailable")?;
        ensure!(
            app.is_none_or(|app| available.iter().any(|name| name == app)),
            "Editor unavailable"
        );
        Ok(result)
    }

    pub fn read(&self, api: &Workspace, path: &str) -> Result<Value> {
        let file = self.get(api, "file", &[("path", relative(path)?), ("preview", "1")])?;
        ensure!(
            file["revision"].is_string(),
            "No file revision was returned"
        );
        Ok(file)
    }

    pub fn save(
        &self,
        api: &Workspace,
        path: &str,
        text: &str,
        revision: Option<&str>,
    ) -> Result<String> {
        ensure!(
            text.len() <= 48 * 1024 && !text.contains('\0'),
            "Text editing is limited to 48 KiB."
        );
        let response = self.post(
            api,
            "file",
            json!({
                "path":relative(path)?, "text":text, "expectedRevision":revision
            }),
        )?;
        Ok(response["revision"]
            .as_str()
            .context("Review the saved file before continuing")?
            .into())
    }
}

impl Workspace {
    pub(crate) fn archived_code_tasks(&self, team: &str) -> Result<Vec<Value>> {
        let mut path = reqwest::Url::parse(&self.base)?;
        let mut seen = std::collections::HashSet::new();
        let mut tasks = Vec::new();
        let team = id(&json!(team))?.to_owned();
        loop {
            let mut page = self.get(&format!(
                "/agent/conversations?teamId={team}&scope=mine&sort=archived&archived=only&limit=50{}",
                path.query().map(|q| format!("&{q}")).unwrap_or_default()
            ))?;
            for row in page["conversations"]
                .as_array_mut()
                .context("Missing archived tasks")?
                .drain(..)
            {
                id(&row["sessionId"])?;
                ensure!(
                    row["teamId"].is_null() || row["teamId"] == team,
                    "Team changed"
                );
                if row["archivedAt"].is_string() && row["workspace"]["projectId"].is_string() {
                    tasks.push(row);
                }
            }
            let Some(cursor) = page["nextCursor"].as_str().filter(|s| !s.is_empty()) else {
                return Ok(tasks);
            };
            ensure!(seen.insert(cursor.to_owned()), "Refresh archived tasks");
            path.query_pairs_mut().clear().append_pair("cursor", cursor);
        }
    }

    pub(crate) fn prepare_private_export(&self, team: &str, key: Uuid) -> Result<Value> {
        let path = format!("/teams/{}/cloud/exports", id(&json!(team))?);
        ensure!(
            self.scope
                .as_ref()
                .is_some_and(|s| s.current() && s.team == team),
            "Workspace changed"
        );
        let response = self.execute(
            self.client
                .post(format!("{}{path}", self.base))
                .header("x-ngertiin-client", "workspace")
                .header("Idempotency-Key", key.to_string())
                .json(&json!({"scope":"private_conversations"})),
        )?;
        self.json(self.checked(response)?)
    }

    pub(crate) fn private_export(&self, team: &str, key: Uuid) -> Result<Vec<u8>> {
        use std::io::Read;
        const LIMIT: u64 = 100 * 1024 * 1024;
        let current = || {
            self.scope
                .as_ref()
                .is_some_and(|s| s.current() && s.team == team)
        };
        ensure!(current(), "Workspace changed");
        let response = self.request(
            &format!("/teams/{}/cloud/exports/{key}/download", id(&json!(team))?),
            None,
        )?;
        // The preparation result estimates content only. The server rechecks
        // access and writes the ZIP directory at the end of the download.
        let length = response.content_length();
        ensure!(
            response.status() == 200
                && length.is_none_or(|n| (22..=LIMIT).contains(&n))
                && response
                    .headers()
                    .get("content-type")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.split(';').next())
                    == Some("application/zip"),
            "Export unavailable"
        );
        let mut bytes = Vec::new();
        let mut stream = self.read_body(response).take(LIMIT + 1);
        let mut buf = [0; 64 * 1024];
        loop {
            ensure!(current(), "Workspace changed");
            let n = stream.read(&mut buf)?;
            if n == 0 {
                break;
            }
            bytes.extend_from_slice(&buf[..n]);
        }
        ensure!(
            bytes.len() as u64 <= LIMIT && length.is_none_or(|n| n == bytes.len() as u64),
            "Incomplete export"
        );
        validate_private_zip(&bytes)?;
        ensure!(current(), "Workspace changed");
        Ok(bytes)
    }
}

fn validate_private_zip(bytes: &[u8]) -> Result<()> {
    use std::io::Read;
    let mut archive =
        zip::ZipArchive::new(std::io::Cursor::new(bytes)).context("Invalid export")?;
    let mut manifest = archive
        .by_name("export.json")
        .context("Incomplete export")?;
    ensure!(manifest.size() <= 64 * 1024, "Invalid export");
    let mut data = Vec::new();
    manifest.read_to_end(&mut data)?;
    let metadata: Value = serde_json::from_slice(&data)?;
    ensure!(
        metadata["version"] == 1
            && metadata["scope"].is_null()
            && metadata["conversations"].is_u64()
            && metadata["files"].is_u64(),
        "Unexpected export type"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn expected_checkout_is_not_interchangeable_with_another_owner_or_path() -> Result<()> {
        let mut chat = json!({"sessionId":"task", "workspace":{"projectId":"repo", "workspaceId":"a",
            "path":"/checkout/a", "computer":{"ownerId":"owner", "deviceId":"local"}}});
        let first = Project::from_chat("team", &chat)?;
        let path = first.path("file", &[("path", "a &☃.rs")])?;
        assert!(path.ends_with("teamId=team&path=a+%26%E2%98%83.rs"));
        chat["workspace"]["computer"]["ownerId"] = "other".into();
        assert_ne!(Project::from_chat("team", &chat)?, first);
        chat["readOnly"] = true.into();
        assert!(Project::from_chat("team", &chat).is_err());
        for path in [
            "",
            "..",
            "a/../b",
            ".git/HEAD",
            "A/.Git/index",
            "/etc",
            "c:\\test",
            "a//b",
            "./a",
            "a\n",
        ] {
            assert!(relative(path).is_err());
        }
        assert_eq!(relative("src/雪 + 食.rs")?, "src/雪 + 食.rs");
        Ok(())
    }
}

#[cfg(test)]
mod host_tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        time::Duration,
    };

    // Exercise the HTTP client and its actual request encoding. No cookies,
    // desktop applications, files or external endpoints are involved.
    fn editor_host(app: &str, status: u16, reply: &str) -> Result<(Result<Value>, Value)> {
        let listener = TcpListener::bind(("127.0.0.1", 0))?;
        let mut api = super::super::transcript::test_workspace();
        api.base = format!("http://{}/_workspace", listener.local_addr()?);
        api.client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(3))
            .build()?;
        api.select_scope("owner", "team");
        let project = Project::from_chat(
            "team",
            &json!({"sessionId":"task", "workspace":{
            "projectId":"repo", "workspaceId":"a", "path":"/checkout/a",
            "computer":{"ownerId":"owner", "deviceId":"local"}}}),
        )?;
        assert!(project.editor(&api, Some(app), Some("../outside")).is_err());
        let binding = project.binding.clone();
        let app = app.to_owned();
        let result =
            std::thread::spawn(move || project.editor(&api, Some(&app), Some("src/雪.rs")));
        listener.set_nonblocking(true)?;
        let (mut conn, _) = loop {
            match listener.accept() {
                Ok(peer) => break peer,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock && !result.is_finished() => {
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
        ensure!(
            line == "POST /_workspace/agent/conversations/task/project-workspace/editor?teamId=team HTTP/1.1\r\n"
        );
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
        let mut bytes = vec![0; length.filter(|n| *n <= 4096).context("Missing body")?];
        reader.read_exact(&mut bytes)?;
        let body: Value = serde_json::from_slice(&bytes)?;
        ensure!(body["expectedWorkspace"] == binding);
        write!(
            conn,
            "HTTP/1.1 {status} Fixture\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
            reply.len()
        )?;
        Ok((result.join().unwrap(), body))
    }

    #[test]
    fn editor_launch_binds_the_selected_file_and_never_reports_a_refusal_as_success() -> Result<()>
    {
        let (result, body) = editor_host("Zed", 200, r#"{"available":["Zed"]}"#)?;
        ensure!(result?["available"][0] == "Zed");
        ensure!(
            body["action"] == "open" && body["application"] == "Zed" && body["path"] == "src/雪.rs"
        );
        ensure!(
            editor_host("Zed", 403, r#"{"error":{"code":"forbidden"}}"#)?
                .0
                .is_err()
        );
        ensure!(editor_host("Zed", 200, r#"{"available":[]}"#)?.0.is_err());
        Ok(())
    }

    #[test]
    fn private_export_needs_a_completed_archive_and_conversation_manifest() -> Result<()> {
        fn archive(manifest: Value) -> Result<Vec<u8>> {
            let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
            zip.start_file(
                "export.json",
                zip::write::SimpleFileOptions::default()
                    .compression_method(zip::CompressionMethod::Stored),
            )?;
            zip.write_all(&serde_json::to_vec(&manifest)?)?;
            Ok(zip.finish()?.into_inner())
        }
        let bytes = archive(json!({"version":1, "conversations":0, "files":0}))?;
        validate_private_zip(&bytes)?;
        ensure!(validate_private_zip(&bytes[..bytes.len() - 22]).is_err());
        ensure!(
            validate_private_zip(&archive(
                json!({"version":1, "scope":"private_workspace","files":1})
            )?)
            .is_err()
        );
        ensure!(validate_private_zip(b"denied").is_err());
        Ok(())
    }
}
