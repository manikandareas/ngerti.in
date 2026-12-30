//! Reopen the path after native consent and immediately before publishing.
//! Linux uses an anchored directory descriptor. Windows pins every ancestor
//! without delete sharing and checks reparse points on the opened handles.
#[cfg(windows)]
use crate::windows_files::{identity, open_beneath};
#[cfg(target_os = "linux")]
use crate::workspace_local_files::identity;
use anyhow::{Context, Result, ensure};
use std::{
    fs::File,
    io::{ErrorKind, Read},
    path::{Component, Path, PathBuf},
    time::SystemTime,
};
use tempfile::NamedTempFile;

pub(super) const MAX_BYTES: u64 = 100 * 1024 * 1024;
pub(super) type Key = (u64, u64);
const TEMP: &str = ".ngertiin-download-";

#[derive(PartialEq, Eq)]
struct Entry {
    key: Key,
    len: u64,
    modified: SystemTime,
    #[cfg(target_os = "linux")]
    change: (i64, i64),
}

fn stamp(file: &File) -> Result<Entry> {
    #[cfg(target_os = "linux")]
    use std::os::unix::fs::MetadataExt;
    let key = identity(file)?;
    let info = file.metadata()?;
    Ok(Entry {
        key,
        len: info.len(),
        modified: info.modified()?,
        #[cfg(target_os = "linux")]
        change: (info.ctime(), info.ctime_nsec()),
    })
}

struct Folder {
    key: Key,
    anchor: PathBuf,
    _handles: Vec<File>,
}

#[cfg(target_os = "linux")]
fn pin(path: &Path) -> Result<Folder> {
    use std::{
        fs::OpenOptions,
        os::{
            fd::AsRawFd,
            unix::fs::{MetadataExt, OpenOptionsExt},
        },
    };
    let flags = libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC;
    let mut dir = OpenOptions::new()
        .read(true)
        .custom_flags(flags)
        .open("/")?;
    let mut anchor = PathBuf::from(format!("/proc/self/fd/{}", dir.as_raw_fd()));
    for part in path.strip_prefix("/")?.components() {
        let Component::Normal(name) = part else {
            anyhow::bail!("Invalid transfer folder")
        };
        let next = OpenOptions::new()
            .read(true)
            .custom_flags(flags)
            .open(anchor.join(name))?;
        anchor = PathBuf::from(format!("/proc/self/fd/{}", next.as_raw_fd()));
        dir = next;
    }
    let info = dir.metadata()?;
    Ok(Folder {
        key: (info.dev(), info.ino()),
        anchor,
        _handles: vec![dir],
    })
}

#[cfg(windows)]
fn pin(path: &Path) -> Result<Folder> {
    use crate::windows_files::{local_path, pin_directory};
    ensure!(local_path(path), "Not a local folder");
    let mut parents = path.ancestors().collect::<Vec<_>>();
    parents.reverse();
    let mut handles = Vec::new();
    let mut key = None;
    for parent in parents {
        let (handle, id) = pin_directory(parent)?;
        handles.push(handle);
        key = Some(id);
    }
    Ok(Folder {
        key: key.context("Missing folder")?,
        anchor: path.into(),
        _handles: handles,
    })
}

#[cfg(target_os = "linux")]
fn open_beneath(anchor: &Path, name: &Path) -> std::io::Result<File> {
    use std::os::unix::fs::OpenOptionsExt;
    if name.file_name() != Some(name.as_os_str()) {
        return Err(std::io::ErrorKind::InvalidInput.into());
    }
    std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY | libc::O_CLOEXEC)
        .open(anchor.join(name))
}

fn existing(parent: &Folder, name: &Path) -> Result<Option<(File, Entry)>> {
    match open_beneath(&parent.anchor, name) {
        Ok(file) => {
            let info = stamp(&file)?;
            Ok(Some((file, info)))
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

pub(super) struct Target {
    pub(super) path: PathBuf,
    pub(super) parent: PathBuf,
    pub(super) key: Key,
    name: PathBuf,
    entry: Option<Entry>,
}

impl Target {
    pub(super) fn inspect(path: &Path, downloads: Option<&Path>) -> Result<Self> {
        let text = path.to_str().context("Invalid transfer name")?;
        ensure!(path.is_absolute() && !text.chars().any(|c| c.is_control() || matches!(c,'\u{00ad}'|'\u{061c}'|'\u{200b}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}')),"Invalid transfer path");
        ensure!(
            text.split(std::path::is_separator)
                .all(|c| c != "." && c != "..")
                && !text.ends_with(std::path::is_separator),
            "Ambiguous transfer path"
        );
        #[cfg(windows)]
        ensure!(
            matches!(path.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_)))
                && crate::windows_files::local_path(path),
            "Unsupported volume"
        );
        let parent = path.parent().context("Missing parent folder")?;
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .context("Missing file name")?;
        ensure!(
            !name.to_ascii_lowercase().starts_with(TEMP),
            "Cannot transfer a staging file"
        );
        if Some(parent) == downloads {
            let root = pin(parent.parent().context("Missing downloads directory")?)?;
            let dir = root.anchor.join("Ngertiin");
            let options = &mut std::fs::DirBuilder::new();
            #[cfg(target_os = "linux")]
            std::os::unix::fs::DirBuilderExt::mode(options, 0o700);
            match options.create(&dir) {
                Ok(()) => {
                    #[cfg(windows)]
                    crate::windows_files::private(&dir, true)?;
                }
                Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
                Err(e) => return Err(e.into()),
            }
        }
        let folder = pin(parent)?;
        let name = PathBuf::from(name);
        let entry = existing(&folder, &name)?.map(|(_, entry)| entry);
        Ok(Self {
            path: path.into(),
            parent: parent.into(),
            name,
            key: folder.key,
            entry,
        })
    }
    pub(super) fn size(&self) -> Option<u64> {
        self.entry.as_ref().map(|e| e.len)
    }
    fn open(&self) -> Result<(Folder, Option<File>)> {
        let parent = pin(&self.parent)?;
        ensure!(parent.key == self.key, "Transfer folder changed");
        let (file, entry) = existing(&parent, &self.name)?.unzip();
        ensure!(entry == self.entry, "Transfer target changed");
        Ok((parent, file))
    }
    pub(super) fn validate(&self) -> Result<()> {
        self.open().map(drop)
    }
    pub(super) fn read(&self) -> Result<Vec<u8>> {
        let (_parent, file) = self.open()?;
        let file = file.context("No file to upload")?;
        let size = self.size().context("No file size")?;
        ensure!((1..=MAX_BYTES).contains(&size), "Invalid transfer size");
        let mut bytes = Vec::with_capacity(size as usize);
        (&file).take(size + 1).read_to_end(&mut bytes)?;
        ensure!(
            bytes.len() as u64 == size && Some(stamp(&file)?) == self.entry,
            "File changed during upload"
        );
        self.validate()?;
        Ok(bytes)
    }
    pub(super) fn stage(&self) -> Result<Stage> {
        let (folder, _) = self.open()?;
        let file = tempfile::Builder::new()
            .prefix(TEMP)
            .tempfile_in(&folder.anchor)?;
        #[cfg(windows)]
        crate::windows_files::private(file.path(), true)?;
        let key = identity(file.as_file())?;
        Ok(Stage { file, folder, key })
    }
}

// Drop the temporary file before the descriptor its path depends on.
pub(super) struct Stage {
    file: NamedTempFile,
    folder: Folder,
    key: Key,
}
impl Stage {
    pub(super) fn writer(&self) -> Result<File> {
        Ok(self.file.as_file().try_clone()?)
    }
    pub(super) fn publish(
        self,
        target: &Target,
        size: u64,
        live: impl FnOnce() -> bool,
    ) -> Result<()> {
        let staged = stamp(self.file.as_file())?;
        ensure!(
            staged.len == size && staged.key == self.key,
            "Staged file changed"
        );
        let name = Path::new(
            self.file
                .path()
                .file_name()
                .context("Missing staging file")?,
        );
        let current = existing(&self.folder, name)?
            .context("Missing staging file")?
            .1;
        ensure!(current == staged, "Staging location changed");
        target.validate()?;
        ensure!(live(), "Transfer ended");
        let path = self.folder.anchor.join(&target.name);
        if target.entry.is_some() {
            self.file.persist(path)?;
        } else {
            self.file.persist_noclobber(path)?;
        }
        Ok(())
    }
}
