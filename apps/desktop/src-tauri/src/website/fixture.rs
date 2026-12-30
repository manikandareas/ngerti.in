//! Test-only storage for generated loopback accounts. This is deliberately
//! separate from account renewal. Neither store proves same-user isolation.
//! Do not accept any real credentials, secondary codes or approval prompts.
use super::store::SERVICE;
use keyring_core::{Entry, Error};
use zeroize::Zeroizing;

fn entry(key: &str) -> Result<Entry, ()> {
    #[cfg(windows)]
    use windows_native_keyring_store::Store;
    #[cfg(target_os = "linux")]
    use zbus_secret_service_keyring_store::Store;
    let store: std::sync::Arc<keyring_core::CredentialStore> = Store::new().map_err(|_| ())?;
    store.build(SERVICE, key, None).map_err(|_| ())
}

pub(super) fn read(key: &str) -> Result<Option<Zeroizing<Vec<u8>>>, ()> {
    match entry(key)?.get_secret() {
        Ok(bytes) => Ok(Some(Zeroizing::new(bytes))),
        Err(Error::NoEntry) => Ok(None),
        Err(_) => Err(()),
    }
}

pub(super) fn write(key: &str, value: &[u8]) -> Result<(), ()> {
    entry(key)?.set_secret(value).map_err(|_| ())
}

pub(super) fn remove(key: &str) -> Result<(), ()> {
    match entry(key)?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(_) => Err(()),
    }
}

pub(super) fn present(service: &str, key: &str) -> Result<bool, ()> {
    if service != SERVICE {
        return Err(());
    }
    Ok(read(key)?.is_some())
}

pub(super) fn reserve(service: &str, key: &str) -> Result<bool, ()> {
    // The parent and the restarted test process share one private directory.
    // Serialize the conditional insert. No proof or report is written here.
    let directory = std::env::var_os("NGERTIIN_WEBSITE_PROBE_DIR").ok_or(())?;
    let guard = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(std::path::PathBuf::from(directory).join("operation.lock"))
        .map_err(|_| ())?;
    guard.lock().map_err(|_| ())?;
    if present(service, key)? {
        return Ok(false);
    }
    write(key, br#"{"status":"unknown"}"#)?;
    Ok(true)
}

pub(super) async fn confirm(_: &str, _: bool) -> bool {
    false
}

pub(super) async fn ask(
    _: &str,
    _: bool,
    _: bool,
) -> Result<Option<(Zeroizing<String>, Zeroizing<String>)>, ()> {
    Ok(None)
}
