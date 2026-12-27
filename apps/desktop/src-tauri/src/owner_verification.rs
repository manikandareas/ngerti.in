//! Owner verification is scoped to the native action that requested it. A
//! remembered authorization or an unattended desktop cannot approve a prompt.
use std::time::Duration;
use tauri::AppHandle;

#[cfg(target_os = "linux")]
mod os {
    use super::*;
    use std::process::Stdio;
    use tokio::process::Command;

    fn subject() -> Option<String> {
        let line = std::fs::read_to_string("/proc/self/stat").ok()?;
        // Field 22 follows the parenthesized comm (which can contain ')').
        let start = line
            .rsplit_once(") ")?
            .1
            .split_whitespace()
            .nth(19)?
            .parse::<u64>()
            .ok()?;
        // SAFETY: getuid and geteuid read process credentials without pointers.
        let (uid, effective) = unsafe { (libc::getuid(), libc::geteuid()) };
        (uid != 0 && uid == effective).then(|| format!("{},{start},{uid}", std::process::id()))
    }

    async fn check(process: &str, interactive: bool) -> Option<i32> {
        let mut child = Command::new("/usr/bin/pkcheck");
        child.args([
            "--action-id",
            "in.ngertiin.desktop.approve-transfer",
            "--process",
            process,
        ]);
        if interactive {
            child.arg("--allow-user-interaction");
        }
        child
            .kill_on_drop(true)
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .stdout(Stdio::null())
            .status()
            .await
            .ok()?
            .code()
    }
    pub(super) async fn available() -> bool {
        let Some(process) = subject() else {
            return false;
        };
        check(&process, false).await == Some(2)
    }
    pub(super) async fn verify(_app: &AppHandle, _message: &str) -> bool {
        let Some(process) = subject() else {
            return false;
        };
        // Only an actual challenge (exit 2) may open an authentication agent.
        // Recheck that no reusable permission was installed by a site policy.
        if check(&process, false).await != Some(2) {
            return false;
        }
        if check(&process, true).await != Some(0) {
            return false;
        }
        check(&process, false).await == Some(2)
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn binds_the_check_to_the_session_user_and_exact_process() {
            // SAFETY: getuid reads the current real UID.
            let uid = unsafe { libc::getuid() };
            if uid == 0 {
                assert!(subject().is_none());
                return;
            }
            let subject = subject().unwrap();
            assert!(subject.starts_with(&format!("{},", std::process::id())));
            assert!(subject.ends_with(&format!(",{uid}")));
            assert!(subject.split(',').nth(1).unwrap().parse::<u64>().unwrap() > 0);
        }
        #[test]
        fn policy_verifies_only_the_active_user_and_does_not_cache() {
            let policy = include_str!("../assets/in.ngertiin.desktop.policy");
            assert!(policy.contains("<allow_active>auth_self</allow_active>"));
            assert!(policy.contains("<allow_any>no</allow_any>"));
            assert!(policy.contains("<allow_inactive>no</allow_inactive>"));
            assert!(!policy.contains("_keep"));
        }
    }
}

#[cfg(windows)]
mod os {
    use super::*;
    use tauri::Manager;
    use windows::{
        Security::Credentials::UI::{
            UserConsentVerificationResult as ResultCode, UserConsentVerifier as Verifier,
            UserConsentVerifierAvailability as Availability,
        },
        Win32::{Foundation::HWND, System::WinRT::IUserConsentVerifierInterop},
        core::{HSTRING, factory},
    };
    use windows_future::IAsyncOperation;

    pub(super) async fn available() -> bool {
        let Ok(query) = Verifier::CheckAvailabilityAsync() else {
            return false;
        };
        matches!(query.await, Ok(Availability::Available))
    }

    pub(super) async fn verify(app: &AppHandle, message: &str) -> bool {
        if !available().await {
            return false;
        }
        let Some(window) = app.get_webview_window("main") else {
            return false;
        };
        let (send, receive) = tokio::sync::oneshot::channel();
        let message = HSTRING::from(message);
        let parent = window.clone();
        if window
            .run_on_main_thread(move || {
                let Some(hwnd) = parent.hwnd().ok() else {
                    return;
                };
                let Ok(verifier) = factory::<Verifier, IUserConsentVerifierInterop>() else {
                    return;
                };
                // SAFETY: the live main HWND is owned by this process. Invoke WinRT
                // on its UI thread and request the precise result interface.
                let op: windows::core::Result<IAsyncOperation<ResultCode>> =
                    unsafe { verifier.RequestVerificationForWindowAsync(HWND(hwnd.0), &message) };
                if let Ok(op) = op {
                    let _ = send.send(op);
                }
            })
            .is_err()
        {
            return false;
        }
        let Ok(operation) = receive.await else {
            return false;
        };
        struct Pending(IAsyncOperation<ResultCode>);
        impl Drop for Pending {
            fn drop(&mut self) {
                let _ = self.0.Cancel();
            }
        }
        let pending = Pending(operation);
        matches!(pending.0.clone().await, Ok(ResultCode::Verified))
    }
}

pub(crate) async fn available() -> bool {
    tokio::time::timeout(Duration::from_secs(3), os::available())
        .await
        .unwrap_or(false)
}
pub(crate) async fn verify(app: &AppHandle, message: &str) -> bool {
    tokio::time::timeout(Duration::from_secs(75), os::verify(app, message))
        .await
        .unwrap_or(false)
}
