//! Open local files relative to an already approved directory.
#[cfg(windows)]
pub(crate) use crate::windows_files::{identity, open_beneath};
#[cfg(unix)]
use std::{
    ffi::CString,
    fs::{File, OpenOptions},
    os::unix::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
        io::{AsRawFd, FromRawFd},
    },
    path::Component,
};
use std::{
    io::{self, Read},
    path::Path,
};
// The actual open walks from the trusted profile directory by descriptor, so a
// symlink introduced after canonicalization can never redirect the read.
#[cfg(unix)]
pub(crate) fn open_beneath(base: &Path, relative: &Path) -> io::Result<File> {
    let mut fd = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
        .open(base)?;
    let mut components = relative.components().peekable();
    while let Some(component) = components.next() {
        let Component::Normal(name) = component else {
            return Err(io::Error::from(io::ErrorKind::InvalidInput));
        };
        let name = CString::new(name.as_bytes())?;
        let mut flags =
            libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY | libc::O_CLOEXEC;
        if components.peek().is_some() {
            flags |= libc::O_DIRECTORY;
        }
        // The path is a single component and `fd` stays open through openat.
        let next = unsafe { libc::openat(fd.as_raw_fd(), name.as_ptr(), flags) };
        if next < 0 {
            return Err(io::Error::last_os_error());
        }
        // openat returned a fresh owned descriptor.
        fd = unsafe { File::from_raw_fd(next) };
    }
    Ok(fd)
}

#[cfg(unix)]
pub(crate) fn identity(file: &File) -> io::Result<(u64, u64)> {
    let info = file.metadata()?;
    if !info.is_file() || info.nlink() != 1 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok((info.dev(), info.ino()))
}

pub fn read_beneath(directory: &Path, relative: &Path, limit: u64) -> io::Result<Vec<u8>> {
    let file = open_beneath(directory, relative)?;
    identity(&file)?;
    if file.metadata()?.len() > limit {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut data = Vec::new();
    file.take(limit.saturating_add(1)).read_to_end(&mut data)?;
    if data.len() as u64 > limit {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(data)
}

#[test]
fn bounded_reads_require_a_single_file_inside_the_selection() -> io::Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let dir = root.join("samples");
    std::fs::create_dir(&dir)?;
    let name = Path::new("雪.txt");
    std::fs::write(dir.join(name), b"abc")?;
    assert_eq!(read_beneath(&dir, name, 3)?, b"abc");
    assert!(read_beneath(&dir, name, 2).is_err());
    assert!(read_beneath(&dir, &dir.join(name), 3).is_err());
    std::fs::write(root.join("private.txt"), b"xyz")?;
    assert!(read_beneath(&dir, Path::new("../private.txt"), 3).is_err());
    let link = Path::new("link.txt");
    std::fs::hard_link(root.join("private.txt"), dir.join(link))?;
    assert!(read_beneath(&dir, link, 3).is_err());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(root, dir.join("outside"))?;
        assert!(read_beneath(&dir, Path::new("outside/private.txt"), 3).is_err());
    }
    Ok(())
}
