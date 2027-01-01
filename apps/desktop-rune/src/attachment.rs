use anyhow::{Context, Result, ensure};
use std::{fs, io::Write, path::Path};
use zip::{ZipWriter, write::SimpleFileOptions};

// The desktop fixture has a 4 MiB object store. Keep all reads inside its sample folder.
pub fn pack(root: &Path, path: &Path) -> Result<(String, Vec<u8>)> {
    let samples = root.join("Samples");
    ensure!(
        samples.symlink_metadata()?.is_dir()
            && path.starts_with(&samples)
            && path.canonicalize()? == path,
        "Choose a fixture attachment from Samples"
    );
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .context("Invalid attachment name")?
        .to_owned();
    let read = |file: &Path| -> Result<Vec<u8>> {
        Ok(desktop_core::files::read_beneath(
            &samples,
            file.strip_prefix(&samples)?,
            4 * 1024 * 1024,
        )?)
    };
    if !path.is_dir() {
        return Ok((name, read(path)?));
    }
    let mut files = fs::read_dir(path)?
        .take(21)
        .collect::<std::io::Result<Vec<_>>>()?;
    ensure!(
        (1..=20).contains(&files.len()),
        "Choose a folder containing 1–20 test files"
    );
    files.sort_by_key(|e| e.file_name());
    let mut archive = ZipWriter::new_stream(Vec::new());
    let options = SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .compression_level(Some(6));
    let mut total = 0;
    for entry in files {
        let bytes = read(&entry.path())?;
        total += bytes.len();
        ensure!(
            total < 4 * 1024 * 1024 - 16384,
            "Folder exceeds the fixture capacity"
        );
        let file = entry
            .file_name()
            .into_string()
            .map_err(|_| anyhow::anyhow!("Invalid filename"))?;
        ensure!(!file.contains('\\'), "Unexpected filename");
        archive.start_file(format!("{name}/{file}"), options)?;
        archive.write_all(&bytes)?;
    }
    let archive = archive.finish()?.into_inner();
    ensure!(
        archive.len() <= 4 * 1024 * 1024,
        "ZIP exceeds the fixture capacity"
    );
    Ok((format!("{name}.zip"), archive))
}

#[test]
fn a_retry_keeps_unicode_and_refuses_outside_paths() -> Result<()> {
    let root = std::env::temp_dir()
        .canonicalize()?
        .join(format!("ngertiin-pack-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&root)?;
    let folder = root.join("Samples");
    fs::create_dir(&folder)?;
    assert!(pack(&root, &folder).is_err());
    assert!(pack(&root, &root).is_err());
    let file = folder.join("雪.txt");
    fs::write(&file, "One · 日本")?;
    let (name, bytes) = pack(&root, &folder)?;
    assert_eq!(name, "Samples.zip");
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes))?;
    let saved = zip.by_name("Samples/雪.txt")?;
    assert_eq!(saved.compression(), zip::CompressionMethod::Deflated);
    assert_eq!(std::io::read_to_string(saved)?, "One · 日本");
    fs::remove_file(file)?;
    fs::remove_dir(folder)?;
    fs::remove_dir(root)?;
    Ok(())
}

// A non-fixture selection comes only from an explicit picker, a drop or retry.
// Never traverse a symlink, package an absolute name or follow a special file.
const LIMIT: u64 = 100 * 1024 * 1024;
fn name(path: &Path) -> Result<&str> {
    path.file_name()
        .and_then(|s| s.to_str())
        .filter(|v| !v.contains(['\\', ':', '/']) && !v.chars().any(char::is_control))
        .context("Invalid filename")
}

fn selected(paths: &[std::path::PathBuf]) -> Result<(String, Vec<u8>)> {
    use std::{collections::HashSet, io::Read};
    fn plain(path: &Path, budget: u64) -> Result<Vec<u8>> {
        let meta = path.symlink_metadata()?;
        ensure!(
            meta.is_file() && meta.len() <= budget,
            "Select a regular file of at most 100 MiB"
        );
        let mut bytes = Vec::new();
        fs::File::open(path)?
            .take(budget + 1)
            .read_to_end(&mut bytes)?;
        ensure!(
            bytes.len() as u64 == meta.len(),
            "The selected file changed"
        );
        Ok(bytes)
    }
    ensure!(
        !paths.is_empty() && paths.len() <= 10000 && paths.iter().all(|p| p.is_absolute()),
        "Select files or a folder"
    );
    if paths.len() == 1 && paths[0].symlink_metadata()?.is_file() {
        return Ok((name(&paths[0])?.into(), plain(&paths[0], LIMIT)?));
    }
    let mut queue = paths
        .iter()
        .map(|p| Ok((p.clone(), name(p)?.to_owned())))
        .collect::<Result<Vec<_>>>()?;
    let mut names = HashSet::new();
    let mut archive = ZipWriter::new_stream(Vec::new());
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut budget = LIMIT;
    let mut files = 0;
    while let Some((path, relative)) = queue.pop() {
        ensure!(
            names.len() < 10000 && names.insert(relative.to_lowercase()),
            "Too many files or duplicate paths"
        );
        let info = path.symlink_metadata()?;
        if info.is_dir() {
            for child in fs::read_dir(&path)? {
                let next = child?.path();
                let file = name(&next)?;
                // A folder selection must not silently include hidden account data.
                if file.starts_with('.') {
                    continue;
                }
                ensure!(queue.len() + names.len() < 10000, "Too many files");
                let entry = format!("{relative}/{file}");
                queue.push((next, entry));
            }
        } else {
            let data = plain(&path, budget)?;
            budget -= data.len() as u64;
            archive.start_file(relative, options)?;
            archive.write_all(&data)?;
            files += 1;
        }
    }
    ensure!(files > 0, "No files to upload.");
    let bytes = archive.finish()?.into_inner();
    ensure!(bytes.len() as u64 <= LIMIT, "ZIP exceeds 100 MiB");
    let label = if paths.len() == 1 {
        name(&paths[0])?
    } else {
        "attachments"
    };
    Ok((format!("{label}.zip"), bytes))
}

pub(crate) fn stream_body(
    file: impl tokio::io::AsyncRead + Send + 'static,
    len: u64,
) -> reqwest::Body {
    use tokio::io::AsyncReadExt;
    reqwest::Body::wrap_stream(tokio_util::io::ReaderStream::new(file.take(len)))
}

// Hold each selected file open while streaming instead of buffering a 500 MiB batch.
fn ordinary_files(paths: &[std::path::PathBuf]) -> Result<Vec<(String, usize, reqwest::Body)>> {
    let mut names = std::collections::HashSet::new();
    paths
        .iter()
        .map(|path| {
            ensure!(
                path.is_absolute() && path.symlink_metadata()?.is_file(),
                "Select regular files"
            );
            let name = name(path)?;
            ensure!(
                names.insert(name.to_lowercase()),
                "Select files with different names"
            );
            let file = fs::File::open(path)?;
            let info = file.metadata()?;
            ensure!(
                info.is_file() && info.len() <= LIMIT,
                "An attachment exceeds 100 MiB."
            );
            Ok((
                name.into(),
                info.len() as usize,
                stream_body(tokio::fs::File::from_std(file), info.len()),
            ))
        })
        .collect()
}

impl crate::State {
    pub(crate) fn attach(&mut self, path: std::path::PathBuf) {
        self.attach_paths(vec![path]);
    }
    pub(crate) fn attach_paths(&mut self, paths: Vec<std::path::PathBuf>) {
        if self.attachment.is_some() {
            self.notice = "Remove the current attachment before adding another.".into();
            return;
        }
        self.stage_attachment(paths, None)
    }
    pub(crate) fn paste_image(&mut self, png: &[u8]) {
        if self.attachment.is_some() {
            self.notice = "Remove the current attachment before adding another.".into();
            return;
        }
        if png.len() > 100 * 1024 * 1024 || self.api.as_ref().is_none_or(|api| api.fixture) {
            self.notice = "This image cannot be attached.".into();
            return;
        }
        self.stage_attachment(vec!["Clipboard.png".into()], Some(png.into()));
    }
    pub(crate) fn retry_attachment(&mut self) {
        self.stage_attachment(
            self.conversations.paths.clone(),
            self.conversations.pasted.clone(),
        );
    }
    fn stage_attachment(
        &mut self,
        paths: Vec<std::path::PathBuf>,
        pasted: Option<std::sync::Arc<[u8]>>,
    ) {
        if paths.is_empty()
            || self.busy
            || self.queue_busy
            || self.chat.is_null()
            || self.chat["readOnly"] == true
            || self.nav.settings
            || self.platform.suspended()
            || self.api.is_none()
            || self.turn_active() && !self.turn.can_queue(self)
        {
            return;
        }
        let Some(root) = self.root.clone() else {
            return;
        };
        let team = self.team.clone();
        let scope = self.chat["sessionId"].clone();
        self.attachment = Some(paths[0].clone());
        self.conversations.paths = paths.clone();
        self.conversations.pasted = pasted.clone();
        self.upload = None;
        self.run(move |api, _| {
            let upload = if !api.fixture
                && pasted.is_none()
                && paths.len() <= 20
                && paths
                    .iter()
                    .all(|path| path.symlink_metadata().is_ok_and(|meta| meta.is_file()))
            {
                api.upload_batch(&team, ordinary_files(&paths)?)?
            } else {
                let (name, data) = if api.fixture {
                    ensure!(paths.len() == 1, "Choose one fixture attachment");
                    pack(&root, &paths[0])?
                } else if let Some(png) = pasted {
                    ("Clipboard.png".into(), png.to_vec())
                } else {
                    selected(&paths)?
                };
                api.upload(&team, &name, data)?
            };
            Ok(Box::new(move |s| {
                if s.team == team && s.chat["sessionId"] == scope && s.conversations.paths == paths
                {
                    s.upload = Some(upload);
                }
            }))
        });
    }
    pub(crate) fn select_files(&mut self, folder: bool) {
        if self.busy
            || self.queue_busy
            || self.chat["readOnly"] == true
            || self.attachment.is_some()
        {
            return;
        }
        let Some(handle) = &self.handle else { return };
        let owner = self.user.clone();
        let team = self.team.clone();
        let sid = self.chat["sessionId"].clone();
        let generation = self.generation;
        handle.update(move |_, tx| {
            let options = rune::FileDialogOptions {
                title: crate::i18n::tr(if folder {
                    "Choose folder"
                } else {
                    "Choose files"
                })
                .into(),
                ..Default::default()
            };
            let finish = move |s: &mut crate::State, result: rune::FileDialogFilesResult| {
                if s.user != owner
                    || s.team != team
                    || s.chat["sessionId"] != sid
                    || s.generation != generation
                    || s.attachment.is_some()
                {
                    return;
                }
                match result {
                    Ok(Some(paths)) => s.attach_paths(paths),
                    Ok(None) => (),
                    Err(_) => s.notice = "Could not open the file picker.".into(),
                }
            };
            if folder {
                tx.open_folder(options, move |s: &mut crate::State, result, _| {
                    finish(s, result.map(|p| p.map(|p| vec![p])))
                })
            } else {
                tx.open_files(options, move |s: &mut crate::State, result, _| {
                    finish(s, result)
                })
            }
        });
    }
}

#[test]
fn selected_tree_is_bounded_relative_and_skips_hidden_files() -> Result<()> {
    let root = std::env::temp_dir().join(format!("rune-attachment-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(root.join("nested"))?;
    fs::write(root.join("nested/雪.txt"), "Hello")?;
    fs::write(root.join(".hidden"), "skipped")?;
    let (_, bytes) = selected(std::slice::from_ref(&root))?;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&bytes))?;
    assert_eq!(zip.len(), 1);
    let path = zip.by_index(0)?.enclosed_name().unwrap();
    assert!(path.ends_with("nested/雪.txt") && !path.is_absolute());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&root, root.join("link"))?;
        assert!(selected(std::slice::from_ref(&root)).is_err());
    }
    fs::remove_dir_all(root)?;
    Ok(())
}
