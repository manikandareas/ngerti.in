//! Shared, deliberately small environment for the three bundled Node entries.
use anyhow::{Context, Result};
use std::{env, path::Path};
use tokio::process::Command;

pub const NODE: &str = if cfg!(windows) { "node.exe" } else { "node" };
pub const OPENAB: &str = if cfg!(windows) {
    "openab.exe"
} else {
    "openab"
};

// Tauri resolves the resource folder from the canonical executable. On
// Windows that includes a verbatim prefix, which Node cannot resolve as
// an ESM entry point. Only simplify paths with identical Win32 semantics.
pub fn runtime_bundle(resources: &Path) -> std::path::PathBuf {
    #[cfg(windows)]
    let resources = dunce::simplified(resources);
    resources.join("local-runtime")
}

pub fn node(executable: &Path) -> Result<Command> {
    let mut command = Command::new(executable);
    command.env_clear();
    let mut vars = vec![
        "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TERM", "TMPDIR", "TEMP", "TMP",
    ];
    if cfg!(windows) {
        vars.extend([
            "SystemRoot",
            "WINDIR",
            "USERPROFILE",
            "USERNAME",
            "HOMEDRIVE",
            "HOMEPATH",
            "APPDATA",
            "LOCALAPPDATA",
            "ProgramData",
            "ProgramFiles",
            "ProgramFiles(x86)",
            "ProgramW6432",
            "ComSpec",
            "PATHEXT",
        ]);
    } else if cfg!(target_os = "linux") {
        vars.extend([
            "DISPLAY",
            "XAUTHORITY",
            "WAYLAND_DISPLAY",
            "XDG_RUNTIME_DIR",
            "XDG_CURRENT_DESKTOP",
            "XDG_SESSION_TYPE",
            "XDG_CONFIG_HOME",
            "XDG_DATA_HOME",
            "XDG_CACHE_HOME",
            "DBUS_SESSION_BUS_ADDRESS",
            "XDG_SESSION_ID",
            "XDG_DESKTOP_PORTAL_DIR",
        ]);
    }
    for key in vars {
        if let Some(value) = env::var_os(key) {
            command.env(key, value);
        }
    }
    let home = dirs::home_dir().context("The user home is unavailable.")?;
    let mut paths = vec![
        executable
            .parent()
            .context("Missing Node directory.")?
            .to_owned(),
        home.join(".local/bin"),
    ];
    if cfg!(windows) {
        if let Some(folder) = dirs::data_dir() {
            paths.push(folder.join("npm"));
        }
        if let Some(folder) = dirs::data_local_dir() {
            paths.push(folder.join("Programs/Microsoft VS Code/bin"));
        }
        if let Some(folder) = env::var_os("ProgramFiles") {
            paths.push(Path::new(&folder).join("Git/cmd"));
        }
    } else {
        paths.extend(
            [
                "/opt/homebrew/bin",
                "/usr/local/bin",
                "/usr/bin",
                "/bin",
                "/snap/bin",
            ]
            .map(Into::into),
        );
    }
    paths.extend(
        env::split_paths(&env::var_os("PATH").unwrap_or_default()).filter(|p| p.is_absolute()),
    );
    command.env("PATH", env::join_paths(paths)?);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    Ok(command)
}
