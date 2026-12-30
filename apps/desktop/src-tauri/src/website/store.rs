#[cfg(target_os = "macos")]
use security_framework::passwords::{self, PasswordOptions};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Arc;
use zeroize::{Zeroize, Zeroizing};

#[cfg(not(test))]
const SERVICE: &str = "app.ngertiin.tauri.website.v1";
#[cfg(test)]
pub(super) const SERVICE: &str = "app.ngertiin.tauri.website.synthetic-test.v1";

pub(super) fn digest(bytes: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

#[derive(Clone)]
pub(super) struct Vault {
    namespace: String,
    pub proof: Arc<Zeroizing<String>>,
}

// Security.framework may suspend a call until the owner responds to macOS.
pub(super) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, ()> + Send + 'static,
) -> Result<T, ()> {
    tokio::task::spawn_blocking(work).await.map_err(|_| ())?
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Login {
    pub login_url: String,
    pub username: String,
    pub password: String,
}

impl Drop for Login {
    fn drop(&mut self) {
        self.username.zeroize();
        self.password.zeroize();
    }
}

impl Login {
    pub fn masked(&self) -> Result<String, ()> {
        let (user, domain) = self
            .username
            .rsplit_once('@')
            .unwrap_or((&self.username, ""));
        let first = user.chars().next().filter(|c| c.is_alphanumeric());
        let hint = if user.chars().count() > 1 {
            first
        } else {
            None
        };
        let mut masked = format!("{}•••", hint.map(String::from).unwrap_or_default());
        if !domain.is_empty()
            && domain.len() <= 100
            && domain.contains('.')
            && domain
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
        {
            masked.push('@');
            masked.push_str(domain);
        }
        // An input may itself look like a mask, or match the visible email domain.
        // Fall back to a neutral hint without including either full login field.
        [masked, "•••".to_owned(), "***".to_owned()]
            .into_iter()
            .find(|hint| !hint.contains(&self.username) && !hint.contains(&self.password))
            .ok_or(())
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Item {
    pub id: String,
    pub version: u32,
    pub slot: String,
}

#[cfg(all(test, not(target_os = "macos")))]
pub(super) use super::prompt::{read, remove, write};

#[cfg(target_os = "macos")]
fn write(key: &str, value: &[u8]) -> Result<(), ()> {
    passwords::set_generic_password(SERVICE, key, value).map_err(|_| ())
}

#[cfg(target_os = "macos")]
fn read(key: &str) -> Result<Option<Zeroizing<Vec<u8>>>, ()> {
    match passwords::generic_password(PasswordOptions::new_generic_password(SERVICE, key)) {
        Ok(bytes) => Ok(Some(Zeroizing::new(bytes))),
        Err(error) if error.code() == -25300 => Ok(None),
        Err(_) => Err(()),
    }
}

#[cfg(target_os = "macos")]
pub(super) fn remove(key: &str) -> Result<(), ()> {
    match passwords::delete_generic_password(SERVICE, key) {
        Ok(()) => Ok(()),
        Err(error) if error.code() == -25300 => Ok(()),
        Err(_) => Err(()),
    }
}

impl Vault {
    pub fn open(backend: &str, owner: &str, team: &str, profile: &str) -> Result<Self, ()> {
        let scope = digest(format!("{backend}\0{owner}\0{team}\0{profile}"));
        let device = format!("device-{scope}");
        let proof = if let Some(bytes) = read(&device)? {
            Zeroizing::new(std::str::from_utf8(&bytes).map_err(|_| ())?.to_owned())
        } else {
            let value = Zeroizing::new(uuid::Uuid::new_v4().to_string());
            #[cfg(test)]
            probe::remember(device.clone());
            write(&device, value.as_bytes())?;
            value
        };
        let namespace = digest(format!("{scope}:{}", digest(proof.as_bytes())));
        Ok(Self {
            namespace,
            proof: Arc::new(proof),
        })
    }

    pub async fn worker<T: Send + 'static>(
        &self,
        work: impl FnOnce(&Self) -> Result<T, ()> + Send + 'static,
    ) -> Result<T, ()> {
        let vault = self.clone();
        blocking(move || work(&vault)).await
    }

    pub fn key(&self, item: &Item) -> String {
        digest(format!(
            "{}:{}:{}:{}",
            self.namespace, item.id, item.version, item.slot
        ))
    }

    pub fn present(&self, item: &Item) -> Result<bool, ()> {
        super::prompt::present(SERVICE, &self.key(item))
    }

    pub fn stage(&self, item: &Item, login: &Login) -> Result<(), ()> {
        let bytes = Zeroizing::new(serde_json::to_vec(login).map_err(|_| ())?);
        #[cfg(test)]
        probe::remember(self.key(item));
        write(&self.key(item), &bytes)
    }

    // Only the claimed, origin-checked native operation calls this. There is no read IPC.
    pub(super) fn for_submission(&self, item: &Item, url: &str) -> Result<Login, ()> {
        let bytes = read(&self.key(item))?.ok_or(())?;
        let login: Login = serde_json::from_slice(&bytes).map_err(|_| ())?;
        if login.login_url != url {
            return Err(());
        }
        Ok(login)
    }

    fn receipt_key(&self, operation: &str) -> String {
        format!(
            "receipt-{}",
            digest(format!("{}:{operation}", self.namespace))
        )
    }

    pub fn reserve(&self, operation: &str) -> Result<bool, ()> {
        #[cfg(test)]
        probe::remember(self.receipt_key(operation));
        super::prompt::reserve(SERVICE, &self.receipt_key(operation))
    }

    pub fn receipt(&self, operation: &str) -> Result<Option<super::report::Outcome>, ()> {
        read(&self.receipt_key(operation))?
            .as_deref()
            .map(|data| serde_json::from_slice(data).map_err(|_| ()))
            .transpose()
    }

    pub async fn record(
        &self,
        operation: &str,
        outcome: &super::report::Outcome,
    ) -> Result<(), ()> {
        let key = self.receipt_key(operation);
        let bytes = Zeroizing::new(serde_json::to_vec(outcome).map_err(|_| ())?);
        blocking(move || write(&key, &bytes)).await
    }

    #[cfg(test)]
    pub fn forget_receipt(&self, operation: &str) -> Result<(), ()> {
        remove(&self.receipt_key(operation))
    }
}

// The serialized native probes use disposable entries in a separate service.
// Include keys created by blocking workers in the owning process's cleanup.
#[cfg(test)]
pub(super) mod probe {
    use std::sync::Mutex;
    static KEYS: Mutex<Vec<String>> = Mutex::new(Vec::new());

    pub struct Cleanup;
    pub fn remember(key: String) {
        KEYS.lock().unwrap().push(key);
    }
    impl Drop for Cleanup {
        fn drop(&mut self) {
            for key in KEYS.lock().unwrap().drain(..) {
                let _ = super::remove(&key);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::report::{Outcome, Portal, approved_url};
    use super::*;

    #[test]
    fn hints_never_repeat_either_field() {
        for (user, password, expected) in [
            ("user@example.test", "other", "u•••@example.test"),
            ("x", "other", "•••"),
            ("a•••", "other", "•••"),
            ("•••", "other", "***"),
            ("user@example.test", "example", "•••"),
        ] {
            let login = Login {
                login_url: "https://example.test/login".into(),
                username: user.into(),
                password: password.into(),
            };
            assert_eq!(login.masked().as_deref(), Ok(expected));
        }
    }

    #[test]
    fn exact_https_site_only() {
        assert!(approved_url("https://example.test:8443/login").is_some());
        for url in [
            "http://example.test/login",
            "https://example.test./login",
            "https://example.test:443/login",
            "https://name@example.test/login",
            "https://example.test/login?next=/",
            "https://example.test/login#token",
            "https://example.test/%2flogin",
        ] {
            assert!(approved_url(url).is_none());
        }
    }

    #[tokio::test]
    #[ignore = "Uses disposable native store entries and the loopback website fixture."]
    async fn protected_report_probe() {
        let _cleanup = probe::Cleanup;
        let profile = uuid::Uuid::new_v4().to_string();
        let key = |owner: &str| {
            format!(
                "device-{}",
                digest(format!("fixture\0{owner}\0team\0{profile}"))
            )
        };
        let open = |owner| Vault::open("fixture", owner, "team", &profile).unwrap();
        let vault = open("owner");
        let url = approved_url(&std::env::var("NGERTIIN_PROTECTED_REPORT_URL").unwrap()).unwrap();
        assert_eq!(url.host_str(), Some("127.0.0.1"));
        let operation = uuid::Uuid::new_v4().to_string();
        let item = Item {
            id: profile.clone(),
            slot: uuid::Uuid::new_v4().to_string(),
            version: 1,
        };
        let login = Login {
            login_url: url.to_string(),
            username: format!(
                "ngertiin-fixture-user-{}@example.invalid",
                uuid::Uuid::new_v4()
            ),
            password: format!("ngertiin-fixture-password-{}", uuid::Uuid::new_v4()),
        };
        vault.stage(&item, &login).unwrap();
        assert_eq!(vault.present(&item), Ok(true));
        let independent = open("other");
        assert!(independent.for_submission(&item, url.as_str()).is_err());
        assert!(
            vault
                .for_submission(&item, "https://127.0.0.1:1/login")
                .is_err()
        );
        assert!(
            vault
                .for_submission(&item, "https://127.0.0.1.example.org/login")
                .is_err()
        );
        assert!(
            vault
                .for_submission(
                    &Item {
                        version: 2,
                        ..item.clone()
                    },
                    url.as_str()
                )
                .is_err()
        );
        let result = Portal::inspect(url.clone())
            .await
            .unwrap()
            .submit(
                &open("owner"),
                &item,
                &operation,
                || async { true },
                || async { None },
            )
            .await
            .unwrap();
        assert!(matches!(result, Outcome::Completed { .. }));
        let receipt = serde_json::to_string(&result).unwrap();
        assert!(!receipt.contains(&login.password) && !receipt.contains(&login.username));
        let duplicate = Portal::inspect(url.clone())
            .await
            .unwrap()
            .submit(
                &open("owner"),
                &item,
                &operation,
                || async { true },
                || async { None },
            )
            .await
            .unwrap();
        assert_eq!(serde_json::to_string(&duplicate).unwrap(), receipt);
        remove(&vault.key(&item)).unwrap();
        assert_eq!(vault.present(&item), Ok(false));
        assert!(vault.for_submission(&item, url.as_str()).is_err());
        vault.forget_receipt(&operation).unwrap();
        remove(&key("owner")).unwrap();
        remove(&key("other")).unwrap();
    }
}
