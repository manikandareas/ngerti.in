//! Only workspace routes constructed from validated identifiers may supply a
//! transcript file. A signed URL returned by storage is never dereferenced.
use super::*;

#[cfg(test)]
pub(crate) fn test_workspace() -> Workspace {
    Workspace::connect("https://example.test", None, "test", false).unwrap()
}

pub(crate) struct Page {
    pub first: u64,
    pub rows: Vec<Value>,
}

fn bounded(api: &Workspace, response: Response, limit: u64) -> Result<Vec<u8>> {
    ensure!(
        response.content_length().is_none_or(|len| len <= limit),
        "File too large"
    );
    let mut bytes = Vec::new();
    api.read_body(response)
        .take(limit + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= limit, "File too large");
    Ok(bytes)
}

fn page(mut body: Value, before: u64) -> Result<Page> {
    let first = body["firstIndex"]
        .as_u64()
        .context("Missing history cursor")?;
    let rows = body["messages"]
        .as_array_mut()
        .context("Missing earlier messages")?;
    ensure!(
        first < before
            && rows.len() <= 30
            && rows.len() as u64 <= before - first
            && (!rows.is_empty() || first == 0),
        "Invalid history page"
    );
    Ok(Page {
        first,
        rows: std::mem::take(rows),
    })
}

fn component(raw: &str) -> Result<&str> {
    ensure!(
        !raw.is_empty()
            && raw.len() <= 200
            && raw
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'),
        "Invalid workspace identifier"
    );
    Ok(raw)
}

#[derive(Clone)]
pub(crate) struct Files {
    path: String,
    query: String,
    group: String,
}

impl Files {
    pub fn new(team: &str, session: &str, channel: bool, group: &str) -> Result<Self> {
        let team = component(team)?;
        let session = component(session)?;
        let group = component(group)?;
        let (path, query) = if channel {
            (
                format!("/agent/conversations/{session}/attachments/{group}"),
                format!("?teamId={team}"),
            )
        } else {
            (
                format!("/agent-sessions/{session}/teams/{team}/file-transfers/{group}/download"),
                String::new(),
            )
        };
        Ok(Self {
            path,
            query,
            group: group.into(),
        })
    }

    fn file_path(&self, file: &str) -> Result<String> {
        let file = component(file)?;
        let separator = if self.query.is_empty() { '?' } else { '&' };
        Ok(format!(
            "/file-bytes{}{}{separator}fileId={file}",
            self.path, self.query
        ))
    }

    pub fn files(&self, api: &Workspace) -> Result<Vec<Value>> {
        let bytes = bounded(
            api,
            api.request(&format!("{}{}", self.path, self.query), None)?,
            1024 * 1024,
        )?;
        let mut group: Value = serde_json::from_slice(&bytes)?;
        ensure!(group["groupId"] == self.group, "Invalid transfer group");
        let files = group["files"].as_array_mut().context("Files unavailable")?;
        ensure!(!files.is_empty() && files.len() <= 20, "Files unavailable");
        for item in files.iter_mut() {
            id(&item["id"])?;
            let name = item["fileName"].as_str().context("Missing filename")?;
            ensure!(!name.is_empty() && name.len() <= 1024, "Missing filename");
            // Discard all storage details, including any signed URLs.
            *item = json!({"id":item["id"],"fileName":name,"size":item["size"],"contentType":item["contentType"],"status":item["status"]});
        }
        Ok(std::mem::take(files))
    }

    pub fn bytes(&self, api: &Workspace, file: &str, limit: u64) -> Result<Vec<u8>> {
        let response = api.request(&self.file_path(file)?, None)?;
        ensure!(response.status() == 200, "File unavailable");
        bounded(api, response, limit)
    }
}

impl Workspace {
    pub fn earlier_messages(&self, team: &str, session: &str, before: u64) -> Result<Page> {
        let team = component(team)?;
        let session = component(session)?;
        let path = format!(
            "/agent/conversations/{session}/messages?teamId={team}&before={before}&limit=30&window=1"
        );
        let bytes = bounded(self, self.request(&path, None)?, 8 * 1024 * 1024)?;
        page(serde_json::from_slice(&bytes)?, before)
    }
}

#[test]
fn previous_page_must_advance_and_download_paths_cannot_escape_the_thread() {
    assert_eq!(
        page(json!({"firstIndex":645,"messages":[{"role":"user"}]}), 646)
            .unwrap()
            .first,
        645
    );
    for first in [646, 647, u64::MAX] {
        assert!(page(json!({"firstIndex":first,"messages":[]}), 646).is_err());
    }
    let channel = Files::new("west", "dm", true, "g").unwrap();
    assert_eq!(
        channel.file_path("f").unwrap(),
        "/file-bytes/agent/conversations/dm/attachments/g?teamId=west&fileId=f"
    );
    assert_eq!(
        Files::new("west", "job", false, "g")
            .unwrap()
            .file_path("f")
            .unwrap(),
        "/file-bytes/agent-sessions/job/teams/west/file-transfers/g/download?fileId=f"
    );
    for invalid in [
        "..",
        "%2f",
        "f?teamId=another",
        "https://other.test",
        "../other",
        "",
    ] {
        assert!(Files::new("west", "dm", true, invalid).is_err());
        assert!(channel.file_path(invalid).is_err());
    }
}
