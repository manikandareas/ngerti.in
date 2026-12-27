use super::Action;
use anyhow::{Context, Result, ensure};
use std::{
    ffi::{CStr, CString, c_char, c_int},
    os::unix::fs::FileTypeExt,
    path::PathBuf,
    ptr,
};

unsafe extern "C" {
    fn ng_atspi_available() -> c_int;
    fn ng_atspi_select(app: *const c_char) -> *const c_char;
    fn ng_atspi_active() -> c_int;
    fn ng_atspi_prepare(button: *const c_char, inspect: c_int) -> c_int;
    fn ng_atspi_apply(button: *const c_char, text: *const c_char, inspect: c_int) -> *const c_char;
}

pub(super) fn verify_parent() -> Result<()> {
    // SAFETY: these calls have no borrowed arguments. The pipe and executable
    // checks are made after arming the parent-death signal to cover reparenting.
    let pid = unsafe {
        ensure!(libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) == 0);
        libc::getppid()
    };
    ensure!(pid > 1 && std::fs::metadata("/proc/self/fd/0")?.file_type().is_fifo());
    let exe = std::fs::read_link(format!("/proc/{pid}/exe"))?;
    ensure!(exe == std::env::current_exe()?);
    Ok(())
}

pub(super) fn probe() -> Result<()> {
    // SAFETY: one thread initializes AT-SPI in a disposable child.
    ensure!(unsafe { ng_atspi_available() } != 0);
    Ok(())
}

pub(super) struct Target {
    pub label: String,
}
pub(super) struct Selection {
    button: Option<CString>,
    inspect: c_int,
}
impl Target {
    pub fn select(action: &Action) -> Result<Self> {
        let app = CString::new(action.app())?;
        // SAFETY: the argument lives through the call. All non-null results
        // are worker-owned NUL-terminated strings retained until worker exit.
        let label = unsafe {
            let p = ng_atspi_select(app.as_ptr());
            ensure!(!p.is_null());
            CStr::from_ptr(p).to_str()?.to_owned()
        };
        let (path, title) = label.split_once('\n').context("Unnamed window")?;
        ensure!(PathBuf::from(path).file_name().and_then(|s| s.to_str()) == Some(action.app()));
        ensure!(!title.chars().any(char::is_control));
        Ok(Self { label })
    }
    pub fn active(&self) -> bool {
        // SAFETY: all calls refer to this worker's one pinned window.
        unsafe { ng_atspi_active() != 0 }
    }
    pub fn prepare(&self, action: &Action) -> Result<Selection> {
        let button = if let Action::Click { button, .. } = action {
            Some(CString::new(button.as_str())?)
        } else {
            None
        };
        let inspect = i32::from(matches!(action, Action::Inspect { .. }));
        // SAFETY: the button string is retained in the selection.
        ensure!(
            unsafe {
                ng_atspi_prepare(button.as_ref().map_or(ptr::null(), |s| s.as_ptr()), inspect)
            } != 0
        );
        Ok(Selection { button, inspect })
    }
    pub fn apply(&self, action: &Action, selection: Selection) -> Result<String> {
        let text = if let Action::Type { text, .. } = action {
            Some(CString::new(text.as_str())?)
        } else {
            None
        };
        // SAFETY: both inputs live across this call. The returned UTF-8 string
        // is copied while the same worker still owns the accessibility objects.
        unsafe {
            let p = ng_atspi_apply(
                selection
                    .button
                    .as_ref()
                    .map_or(ptr::null(), |s| s.as_ptr()),
                text.as_ref().map_or(ptr::null(), |t| t.as_ptr()),
                selection.inspect,
            );
            ensure!(!p.is_null());
            Ok(CStr::from_ptr(p).to_str()?.to_owned())
        }
    }
}
