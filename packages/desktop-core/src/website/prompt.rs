use std::{
    ffi::{CString, c_char, c_int, c_void},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use zeroize::Zeroizing;

unsafe extern "C" {
    fn ngertiin_confirm_login(
        url: *const c_char,
        indonesian: bool,
        flag: *const c_void,
        cancelled: extern "C" fn(*const c_void) -> bool,
    ) -> c_int;
    fn ngertiin_login_prompt(
        url: *const c_char,
        code: bool,
        indonesian: bool,
        flag: *const c_void,
        cancelled: extern "C" fn(*const c_void) -> bool,
        user: *mut u8,
        user_size: usize,
        password: *mut u8,
        password_size: usize,
    ) -> c_int;
    fn ngertiin_login_reserve(service: *const c_char, account: *const c_char) -> c_int;
    fn ngertiin_login_present(service: *const c_char, account: *const c_char) -> c_int;
}

pub fn present(service: &str, account: &str) -> Result<bool, ()> {
    item_query(ngertiin_login_present, service, account)
}

pub fn reserve(service: &str, account: &str) -> Result<bool, ()> {
    item_query(ngertiin_login_reserve, service, account)
}

fn item_query(
    query: unsafe extern "C" fn(*const c_char, *const c_char) -> c_int,
    service: &str,
    account: &str,
) -> Result<bool, ()> {
    let service = CString::new(service).map_err(|_| ())?;
    let account = CString::new(account).map_err(|_| ())?;
    // SAFETY: Both strings outlive the synchronous call. No pointers escape.
    match unsafe { query(service.as_ptr(), account.as_ptr()) } {
        1 => Ok(true),
        0 => Ok(false),
        _ => Err(()),
    }
}

struct Cancel(Arc<AtomicBool>);
impl Drop for Cancel {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Release);
    }
}

extern "C" fn cancelled(pointer: *const c_void) -> bool {
    // SAFETY: The blocking closure owns an Arc until the modal timer is invalidated.
    unsafe { &*pointer.cast::<AtomicBool>() }.load(Ordering::Acquire)
}

fn field(buffer: &[u8]) -> Result<Zeroizing<String>, ()> {
    let end = buffer.iter().position(|b| *b == 0).ok_or(())?;
    let value = std::str::from_utf8(&buffer[..end]).map_err(|_| ())?;
    Ok(Zeroizing::new(value.to_owned()))
}

pub async fn confirm(url: &str, indonesian: bool) -> bool {
    let Ok(dest) = CString::new(url) else {
        return false;
    };
    let cancel = Cancel(Arc::new(AtomicBool::new(false)));
    let flag = cancel.0.clone();
    // SAFETY: The worker owns the URL and cancellation flag until the synchronous call returns.
    let task = tokio::task::spawn_blocking(move || unsafe {
        ngertiin_confirm_login(
            dest.as_ptr(),
            indonesian,
            Arc::as_ptr(&flag).cast(),
            cancelled,
        ) == 1
    });
    matches!(
        tokio::time::timeout(std::time::Duration::from_secs(45), task).await,
        Ok(Ok(true))
    )
}

pub async fn ask(
    url: &str,
    code: bool,
    indonesian: bool,
) -> Result<Option<(Zeroizing<String>, Zeroizing<String>)>, ()> {
    let dest = CString::new(url).map_err(|_| ())?;
    let cancel = Cancel(Arc::new(AtomicBool::new(false)));
    let flag = cancel.0.clone();
    let task = tokio::task::spawn_blocking(move || {
        let mut user = Zeroizing::new([0u8; 513]);
        let mut password = Zeroizing::new([0u8; 4097]);
        // SAFETY: dispatch_sync keeps all pointers within the blocking closure.
        let result = unsafe {
            ngertiin_login_prompt(
                dest.as_ptr(),
                code,
                indonesian,
                Arc::as_ptr(&flag).cast(),
                cancelled,
                user.as_mut_ptr(),
                user.len(),
                password.as_mut_ptr(),
                password.len(),
            )
        };
        match result {
            1 => Ok(Some((field(&*user)?, field(&*password)?))),
            0 => Ok(None),
            _ => Err(()),
        }
    });
    tokio::time::timeout(std::time::Duration::from_secs(180), task)
        .await
        .map_err(|_| ())?
        .map_err(|_| ())?
}
