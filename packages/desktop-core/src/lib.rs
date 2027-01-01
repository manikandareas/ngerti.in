//! Native desktop services shared by the reference shell and the Rune client.
//! The client build contains no loopback listener or local process supervisor.
pub mod files;
mod login;
mod policy;
pub use login::{LoginReturn, login_callback, opaque, provider_options};
pub use policy::*;
pub mod profile;
pub mod transport;
#[cfg(windows)]
pub mod windows_files;

#[cfg(all(feature = "host", not(target_os = "macos")))]
mod bridge_transfer;
#[cfg(feature = "host")]
mod child_env;
#[cfg(feature = "host")]
mod credential_store;
#[cfg(feature = "host")]
pub mod desktop_session;
#[cfg(all(feature = "host", target_os = "linux"))]
mod download_names;
#[cfg(feature = "host")]
pub mod gateway;
#[cfg(feature = "host")]
pub mod host;
#[cfg(all(feature = "host", target_os = "linux"))]
pub mod linux_portal;
#[cfg(feature = "host")]
pub mod local_runtime;
#[cfg(feature = "host")]
mod local_sessions;
#[cfg(feature = "host")]
mod local_setup;
#[cfg(feature = "host")]
pub mod log;
#[cfg(feature = "host")]
mod native_auth;
#[cfg(all(feature = "host", not(target_os = "macos")))]
pub mod native_control;
#[cfg(feature = "host")]
pub mod notifications;
#[cfg(feature = "host")]
mod personal_credential;
#[cfg(feature = "host")]
mod project_folders;
#[cfg(feature = "host")]
mod remote;
#[cfg(feature = "host")]
mod ssh_join;
#[cfg(all(feature = "host", test))]
mod tests;
#[cfg(feature = "host")]
mod workspace_html;
#[cfg(feature = "host")]
pub mod workspace_local_files;
#[cfg(feature = "host")]
mod workspace_login;
