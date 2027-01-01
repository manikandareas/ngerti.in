//! Workspace cookies have their own service, origin and profile. Never place
//! them in the host renewal store, local preferences, drafts or browser storage.
use anyhow::{Result, anyhow, bail};
use std::sync::{Mutex, MutexGuard};

pub(super) struct Store {
    writes: Mutex<()>,
    #[cfg(target_os = "macos")]
    service: &'static str,
    #[cfg(target_os = "macos")]
    account: String,
    #[cfg(any(windows, target_os = "linux"))]
    entry: Option<keyring_core::Entry>,
}

impl Store {
    pub(super) fn open(fixture: bool, account: &str) -> Result<Self> {
        let service = if fixture {
            "in.ngertiin.rune.fixture"
        } else {
            "in.ngertiin.rune.workspace"
        };
        #[cfg(any(windows, target_os = "linux"))]
        let entry = {
            #[cfg(windows)]
            use windows_native_keyring_store::Store as Native;
            #[cfg(target_os = "linux")]
            use zbus_secret_service_keyring_store::Store as Native;
            // A session bus without a Secret Service supports an explicitly
            // memory-only sign-in. Never replace a locked entry with an empty jar.
            let store: Option<std::sync::Arc<keyring_core::CredentialStore>> =
                Native::new().ok().map(|store| store as _);
            store
                .map(|store| store.build(service, account, None))
                .transpose()
                .map_err(|_| anyhow!("Could not open the system credential store."))?
        };
        Ok(Self {
            writes: Mutex::new(()),
            #[cfg(target_os = "macos")]
            service,
            #[cfg(target_os = "macos")]
            account: account.into(),
            #[cfg(any(windows, target_os = "linux"))]
            entry,
        })
    }

    pub(super) fn lock(&self) -> Result<MutexGuard<'_, ()>> {
        self.writes
            .lock()
            .map_err(|_| anyhow!("Could not save the session."))
    }

    pub(super) fn memory_only(&self) -> bool {
        #[cfg(any(windows, target_os = "linux"))]
        return self.entry.is_none();
        #[cfg(target_os = "macos")]
        false
    }

    #[cfg(any(windows, target_os = "linux"))]
    pub(super) fn load(&self) -> Result<Option<String>> {
        let Some(entry) = &self.entry else {
            return Ok(None);
        };
        match entry.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(_) => bail!("Unlock the system credential store and try again."),
        }
    }

    #[cfg(any(windows, target_os = "linux"))]
    pub(super) fn save(&self, records: &str) -> Result<()> {
        let Some(entry) = &self.entry else {
            return Ok(());
        };
        if records.is_empty() {
            match entry.delete_credential() {
                Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
                Err(_) => bail!("Could not clear the saved session."),
            }
        } else {
            entry
                .set_password(records)
                .map_err(|_| anyhow!("Could not save the session in the system credential store."))
        }
    }

    #[cfg(target_os = "macos")]
    pub(super) fn load(&self) -> Result<Option<String>> {
        match security_framework::passwords::get_generic_password(self.service, &self.account) {
            Ok(bytes) => Ok(Some(
                String::from_utf8(bytes).map_err(|_| anyhow!("Invalid session data."))?,
            )),
            Err(error) if error.code() == -25300 => Ok(None),
            Err(_) => bail!("Could not open the saved session in Keychain."),
        }
    }

    #[cfg(target_os = "macos")]
    pub(super) fn save(&self, records: &str) -> Result<()> {
        use security_framework::passwords::{delete_generic_password, set_generic_password};
        if records.is_empty() {
            match delete_generic_password(self.service, &self.account) {
                Ok(()) => Ok(()),
                Err(e) if e.code() == -25300 => Ok(()),
                Err(_) => bail!("Could not clear the saved session."),
            }
        } else {
            set_generic_password(self.service, &self.account, records.as_bytes())
                .map_err(|_| anyhow!("Could not save the session in Keychain."))
        }
    }
}
