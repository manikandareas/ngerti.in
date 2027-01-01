//! A team ZIP preview is bound to a signed-in account and exact bytes.
//! An import creates a new workspace, so a lost response must never be retried.
use super::*;
use ring::digest::{SHA256, digest};
use std::{io::Cursor, path::PathBuf, time::Instant};

const LIMIT: u64 = 100 * 1024 * 1024;
const LIFETIME: Duration = Duration::from_secs(600);

pub(crate) struct Preview {
    owner: String,
    team: String,
    path: PathBuf,
    until: Instant,
    hash: String,
    pub data: Value,
    pub member: Option<String>,
}

fn archive(path: &Path) -> Result<(Vec<u8>, String)> {
    use std::fmt::Write;
    let invalid = "Choose a team ZIP file up to 100 MiB.";
    ensure!(
        path.is_absolute()
            && path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("zip")),
        "{invalid}"
    );
    let bytes = desktop_core::files::read_beneath(
        path.parent().context(invalid)?,
        Path::new(path.file_name().context(invalid)?),
        LIMIT,
    )
    .context(invalid)?;
    ensure!(bytes.starts_with(b"PK\x03\x04"), "{invalid}");
    let mut hex = String::with_capacity(64);
    for b in digest(&SHA256, &bytes).as_ref() {
        write!(hex, "{b:02x}")?;
    }
    Ok((bytes, hex))
}

impl Workspace {
    fn transfer(&self, owner: &str, team: &str, path: &str) -> Result<reqwest::RequestBuilder> {
        self.check_team(team)?;
        ensure!(
            self.scope
                .as_ref()
                .is_some_and(|s| s.owner == owner && s.current()),
            "Workspace changed"
        );
        let url = transport::workspace_url(self.conversation_origin(), path)?;
        Ok(self
            .client
            .post(url)
            .header("x-ngertiin-client", "workspace")
            .header("x-migration-account", owner)
            .timeout(Duration::from_secs(120)))
    }

    pub(crate) fn export_team(&self, owner: &str, team: &str, path: &Path) -> Result<()> {
        ensure!(
            path.extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("zip")),
            "Choose a ZIP file"
        );
        let request = self.transfer(owner, team, &format!("/teams/{team}/migration/export"))?;
        let response = self.checked(self.execute(request)?)?;
        let mime = response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(';').next());
        let len = response.content_length();
        ensure!(
            response.status() == 200
                && mime == Some("application/zip")
                && len.is_none_or(|n| (22..=LIMIT).contains(&n)),
            "Invalid team ZIP"
        );
        let mut bytes = Vec::new();
        self.read_body(response)
            .take(LIMIT + 1)
            .read_to_end(&mut bytes)?;
        ensure!(
            (22..=LIMIT).contains(&(bytes.len() as u64))
                && len.is_none_or(|n| n == bytes.len() as u64),
            "Incomplete team ZIP"
        );
        let zip = zip::ZipArchive::new(Cursor::new(&bytes)).context("Incomplete team ZIP")?;
        for entry in ["manifest.json", "team.json", "members.json"] {
            ensure!(zip.index_for_name(entry).is_some(), "Incomplete team ZIP");
        }
        super::integrations::save_export(self, team, path, &bytes)
    }

    pub(crate) fn preview_team(
        &self,
        owner: String,
        team: String,
        path: PathBuf,
    ) -> Result<Preview> {
        let (bytes, hash) = archive(&path)?;
        let request = self
            .transfer(&owner, &team, "/teams/migration/preview")?
            .header("content-type", "application/zip")
            .body(bytes);
        let data = self.json(self.checked(self.execute(request)?)?)?;
        ensure!(
            data["sha256"] == hash
                && data["createsNewTeam"] == true
                && data["name"].is_string()
                && data["members"].is_array()
                && data["excluded"].is_array(),
            "The server did not validate this ZIP"
        );
        Ok(Preview {
            owner,
            team,
            path,
            until: Instant::now() + LIFETIME,
            hash,
            data,
            member: None,
        })
    }

    pub(crate) fn import_team(&self, preview: Preview) -> Result<String> {
        let (bytes, hash) = archive(&preview.path)?;
        ensure!(
            Instant::now() < preview.until && hash == preview.hash,
            "Choose the team ZIP again"
        );
        let mut request = self
            .transfer(&preview.owner, &preview.team, "/teams/migration/import")?
            .header("content-type", "application/zip")
            .header("x-migration-sha256", hash)
            .body(bytes);
        if let Some(member) = preview.member {
            ensure!(
                preview.data["members"]
                    .as_array()
                    .is_some_and(|members| members.iter().any(|m| m["sourceUserId"] == member)),
                "Choose a member from the archive"
            );
            request = request.header("x-migration-source-member", member);
        }
        self.invalidate_reads();
        let result = self.execute(request);
        self.invalidate_reads();
        let interrupted = "Import status unknown. Check your teams before trying again.";
        let response = self.checked(result.context(interrupted)?)?;
        let data = self.json(response).context(interrupted)?;
        let team = id(&data["team"]["id"]).context(interrupted)?;
        ensure!(team != preview.team, "Expected a new workspace");
        Ok(team.to_owned())
    }
}
