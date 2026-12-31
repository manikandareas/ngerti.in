use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Profile {
    pub version: u32,
    pub manager_id: String,
    pub server_origin: String,
    pub server_certificate: Option<PathBuf>,
    pub initial_path: Option<String>,
    pub project_root: PathBuf,
    pub ui_port: u16,
}

pub fn server_origin(value: &str) -> Result<url::Url> {
    let url = url::Url::parse(value)?;
    let local_development = cfg!(debug_assertions)
        && url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1")
        && url.port().is_some();
    anyhow::ensure!(
        (url.scheme() == "https" || local_development)
            && url.origin().ascii_serialization() == value
            && url.username().is_empty()
            && url.password().is_none(),
        "Select a canonical HTTPS server; debug builds also support explicit IPv4 loopback HTTP."
    );
    Ok(url)
}

pub fn desktop_home() -> Result<PathBuf> {
    if let Some(path) = std::env::var_os("NGERTIIN_DESKTOP_HOME") {
        let path = PathBuf::from(path);
        if !path.is_absolute() {
            bail!("The desktop home must be an absolute path.");
        }
        return Ok(path);
    }
    // Keep the existing account profile when the application display name changes.
    Ok(dirs::data_dir()
        .context("The application data directory is unavailable.")?
        .join("Ngertiin Tauri"))
}

pub fn prepare_home(home: &Path) -> Result<()> {
    let create = !home.exists();
    if create {
        fs::create_dir_all(home)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(home, fs::Permissions::from_mode(0o700))?;
        }
    }
    #[cfg(windows)]
    crate::windows_files::private(home, create)?;
    let meta = fs::symlink_metadata(home)?;
    if !meta.is_dir() || meta.file_type().is_symlink() {
        bail!("The desktop directory must be private.");
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.mode() & 0o077 != 0 || meta.uid() != unsafe { libc::geteuid() } {
            bail!("The desktop directory must belong to you with permissions 0700.");
        }
    }
    Ok(())
}

/// The file must stay open for the lifetime of the owning desktop.
pub fn try_lock(home: &Path) -> Result<Option<fs::File>> {
    prepare_home(home)?;
    let mut options = fs::OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
    }
    let lock = options.open(home.join("desktop.lock"))?;
    match lock.try_lock() {
        Ok(()) => Ok(Some(lock)),
        Err(fs::TryLockError::WouldBlock) => Ok(None),
        Err(fs::TryLockError::Error(e)) => Err(e.into()),
    }
}

/// Derive a private, unambiguous directory component without putting account
/// names, server URLs or separators in filenames.
pub fn scope_key(origin: &str, account: &str) -> String {
    use sha2::{Digest, Sha256};
    format!("{:x}", Sha256::digest(format!("{origin}\0{account}")))
}

pub fn private_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T> {
    #[cfg(windows)]
    crate::windows_files::private(path, false)?;
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.len() > 65536 {
        bail!("Private configuration has an invalid format.");
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.mode() & 0o077 != 0 || meta.uid() != unsafe { libc::geteuid() } {
            bail!("Private configuration has invalid permissions.");
        }
    }
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}

pub fn write_private<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    use std::io::Write;
    let temporary = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result = (|| -> Result<()> {
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            use windows_sys::Win32::Storage::FileSystem::{
                FILE_GENERIC_WRITE, FILE_READ_ATTRIBUTES, WRITE_DAC, WRITE_OWNER,
            };
            options
                .access_mode(FILE_GENERIC_WRITE | FILE_READ_ATTRIBUTES | WRITE_DAC | WRITE_OWNER);
        }
        let mut file = options.open(&temporary)?;
        #[cfg(windows)]
        crate::windows_files::protect(&file, true)?;
        file.write_all(&serde_json::to_vec_pretty(value)?)?;
        file.sync_all()?;
        fs::rename(&temporary, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

fn preserve_profile(path: &Path, backup: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        fs::hard_link(path, backup)
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_GENERIC_WRITE, FILE_READ_ATTRIBUTES, WRITE_DAC, WRITE_OWNER,
        };
        let mut original = fs::File::open(path)?;
        crate::windows_files::protect(&original, false)?;
        // An elevated account may otherwise leave a backup owned by the
        // Administrators group. Apply the same per-user ACL before any write.
        let dir = backup.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
        let mut copy = tempfile::Builder::new()
            .prefix(".profile-")
            .make_in(dir, |path| {
                fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .access_mode(
                        FILE_GENERIC_WRITE | FILE_READ_ATTRIBUTES | WRITE_DAC | WRITE_OWNER,
                    )
                    .open(path)
            })?;
        crate::windows_files::protect(copy.as_file(), true)?;
        std::io::copy(&mut original, &mut copy)?;
        copy.as_file().sync_all()?;
        copy.persist_noclobber(backup)
            .map(|_| ())
            .map_err(|e| e.error)
    }
}
impl Profile {
    pub fn load_or_create(home: &Path) -> Result<Self> {
        let path = home.join("profile.json");
        match fs::symlink_metadata(&path) {
            Ok(_) => {
                let saved: serde_json::Value = private_json(&path).context(
                    "Run bun run setup:desktop to configure an account-authenticated server.",
                )?;
                if saved.get("version").and_then(serde_json::Value::as_u64) != Some(1) {
                    return Self::load(home);
                }
                // Keep the original before atomically creating a separate account profile.
                let backup = home.join("profile-v1.json");
                match preserve_profile(&path, &backup) {
                    Ok(()) => {}
                    Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                        anyhow::ensure!(
                            private_json::<serde_json::Value>(&backup)? == saved,
                            "A different legacy profile is already backed up."
                        );
                    }
                    Err(error) => {
                        return Err(error).context("Could not preserve the legacy profile.");
                    }
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error).context("Could not inspect the desktop profile."),
        }
        let value = Self {
            version: 2,
            manager_id: uuid::Uuid::new_v4().to_string(),
            server_origin: String::new(),
            server_certificate: None,
            initial_path: None,
            project_root: home.to_owned(),
            ui_port: available_port()?,
        };
        write_private(&path, &value)?;
        Ok(value)
    }

    pub fn load(home: &Path) -> Result<Self> {
        let value: Self = private_json(&home.join("profile.json"))
            .context("Run bun run setup:desktop to configure an account-authenticated server.")?;
        anyhow::ensure!(
            value.version == 2
                && uuid::Uuid::parse_str(&value.manager_id).is_ok()
                && value.ui_port >= 1024,
            "The desktop profile is invalid. Run setup:desktop again."
        );
        if !value.server_origin.is_empty() {
            server_origin(&value.server_origin)?;
        }
        anyhow::ensure!(
            value
                .server_certificate
                .as_ref()
                .is_none_or(|path| path.is_absolute()),
            "The server certificate path must be absolute."
        );
        if let Some(path) = &value.initial_path {
            let id = path
                .strip_prefix("/invitations/")
                .context("Invalid invitation handoff.")?;
            uuid::Uuid::parse_str(id).context("Invalid invitation handoff.")?;
        }
        Ok(value)
    }

    pub fn with_server(&self, input: &str) -> Result<Self> {
        let url = url::Url::parse(input.trim())?;
        anyhow::ensure!(
            url.path() == "/"
                && url.query().is_none()
                && url.fragment().is_none()
                && url.username().is_empty()
                && url.password().is_none(),
            "Enter a server origin without a path, query, fragment or credentials."
        );
        let origin = url.origin().ascii_serialization();
        server_origin(&origin)?;
        if origin == self.server_origin {
            return Ok(self.clone());
        }
        Ok(Self {
            manager_id: uuid::Uuid::new_v4().to_string(),
            server_origin: origin,
            server_certificate: None,
            initial_path: None,
            ui_port: available_port()?,
            ..self.clone()
        })
    }
}

fn available_port() -> Result<u16> {
    let listener = std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))?;
    Ok(listener.local_addr()?.port())
}

#[derive(Clone)]
pub struct RuntimePaths {
    pub assets: PathBuf,
    pub packaged: bool,
}
impl RuntimePaths {
    pub fn resolve(profile: &Profile, resource: &Path) -> Result<Self> {
        let packaged = resource.join("web/index.html").is_file();
        anyhow::ensure!(
            packaged || cfg!(debug_assertions),
            "The application is missing its workspace resources. Reinstall Ngertiin."
        );
        let assets = if packaged {
            resource.join("web")
        } else {
            profile.project_root.join("apps/web/dist-workspace")
        };
        Ok(Self { assets, packaged })
    }
}

#[test]
fn a_profile_has_one_host_until_it_releases_the_lock() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let home = temp.path().join("Private account with spaces");
    let lock = try_lock(&home)?.context("First host did not acquire its profile")?;
    assert!(try_lock(&home)?.is_none());
    let other = temp.path().join("Other account");
    assert!(try_lock(&other)?.is_some());
    lock.unlock()?;
    assert!(try_lock(&home)?.is_some());
    Ok(())
}
