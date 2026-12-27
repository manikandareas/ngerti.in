use anyhow::{Result, bail};

/// Only rotating renewal credentials enter this store. Access tokens stay in native memory.
pub trait CredentialStore: Send + Sync {
    fn read(&self) -> Result<Option<String>>;
    fn write(&self, value: &str) -> Result<()>;
    fn clear(&self) -> Result<()>;
}

pub struct OsStore {
    account: String,
}
impl OsStore {
    pub fn new(manager: &str, origin: &str) -> Self {
        Self {
            account: format!("{manager}@{origin}"),
        }
    }
}

#[cfg(target_os = "macos")]
impl CredentialStore for OsStore {
    fn read(&self) -> Result<Option<String>> {
        match security_framework::passwords::generic_password(
            security_framework::passwords::PasswordOptions::new_generic_password(
                "app.ngertiin.tauri.remote",
                &self.account,
            ),
        ) {
            Ok(bytes) => Ok(Some(String::from_utf8(bytes)?)),
            Err(error) if error.code() == -25300 => Ok(None),
            Err(_) => bail!("Unlock the macOS credential store and try again."),
        }
    }
    fn write(&self, value: &str) -> Result<()> {
        security_framework::passwords::set_generic_password(
            "app.ngertiin.tauri.remote",
            &self.account,
            value.as_bytes(),
        )
        .map_err(|_| anyhow::anyhow!("The native credential could not be saved."))
    }
    fn clear(&self) -> Result<()> {
        match security_framework::passwords::delete_generic_password(
            "app.ngertiin.tauri.remote",
            &self.account,
        ) {
            Ok(()) => Ok(()),
            Err(error) if error.code() == -25300 => Ok(()),
            Err(_) => bail!("The native credential could not be removed."),
        }
    }
}

#[cfg(any(windows, target_os = "linux"))]
impl OsStore {
    fn entry(&self) -> Result<keyring_core::Entry> {
        #[cfg(windows)]
        use windows_native_keyring_store::Store;
        #[cfg(target_os = "linux")]
        use zbus_secret_service_keyring_store::Store;
        let store: std::sync::Arc<keyring_core::CredentialStore> = Store::new()
            .map_err(|_| anyhow::anyhow!("Unlock the system credential store and try again."))?;
        store
            .build("app.ngertiin.tauri.remote", &self.account, None)
            .map_err(|_| anyhow::anyhow!("The native credential store is unavailable."))
    }
}

#[cfg(any(windows, target_os = "linux"))]
impl CredentialStore for OsStore {
    fn read(&self) -> Result<Option<String>> {
        match self.entry()?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(_) => bail!("Unlock the system credential store and try again."),
        }
    }
    fn write(&self, value: &str) -> Result<()> {
        self.entry()?
            .set_password(value)
            .map_err(|_| anyhow::anyhow!("The native credential could not be saved."))
    }
    fn clear(&self) -> Result<()> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
            Err(_) => bail!("The native credential could not be removed."),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "Requires a missing session bus in a disposable test process."]
    fn no_secret_service_fails_closed() {
        assert_eq!(
            std::env::var("DBUS_SESSION_BUS_ADDRESS").as_deref(),
            Ok("unix:path=/dev/null")
        );
        let store = OsStore::new(
            &uuid::Uuid::new_v4().to_string(),
            "https://missing.fixture.invalid",
        );
        assert!(store.read().is_err());
        assert!(store.write("test with no unlocked store").is_err());
        assert!(store.clear().is_err());
    }

    #[test]
    #[ignore = "Explicit native store probe; uses and removes a unique fixture entry."]
    fn native_store_is_private_persistent_and_origin_bound() {
        let manager = uuid::Uuid::new_v4().to_string();
        let first = OsStore::new(&manager, "https://nma081.fixture.invalid");
        let foreign = OsStore::new(&manager, "https://other.fixture.invalid");
        assert!(first.read().unwrap().is_none());
        first.write("ng_rt_nma081_disposable_fixture").unwrap();
        assert!(foreign.read().unwrap().is_none());
        assert!(
            OsStore::new(&manager, "https://nma081.fixture.invalid")
                .read()
                .unwrap()
                .is_some()
        );
        first.write("ng_rt_nma081_rotated_fixture").unwrap();
        assert_eq!(
            first.read().unwrap().as_deref(),
            Some("ng_rt_nma081_rotated_fixture")
        );
        first.clear().unwrap();
        assert!(first.read().unwrap().is_none());
    }
}
