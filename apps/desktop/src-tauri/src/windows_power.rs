use super::*;
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::RemoteDesktop::{
        NOTIFY_FOR_THIS_SESSION, WTSRegisterSessionNotification, WTSUnRegisterSessionNotification,
    },
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

const DISCONNECTED: u8 = 16;

unsafe extern "system" fn observe_event(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    id: usize,
    data: usize,
) -> LRESULT {
    // SAFETY: the boxed application handle lives until WM_NCDESTROY. The
    // subclass is installed, called and removed on the window's own thread.
    unsafe {
        let handle = &*(data as *const tauri::AppHandle);
        match msg {
            WM_WTSSESSION_CHANGE => match w as u32 {
                WTS_SESSION_LOCK => update(handle, LOCKED, true),
                WTS_CONSOLE_DISCONNECT | WTS_REMOTE_DISCONNECT => {
                    update(handle, DISCONNECTED, true)
                }
                WTS_CONSOLE_CONNECT | WTS_REMOTE_CONNECT => update(handle, DISCONNECTED, false),
                WTS_SESSION_UNLOCK => update(handle, LOCKED, false),
                _ => {}
            },
            WM_POWERBROADCAST => match w as u32 {
                PBT_APMSUSPEND => update(handle, SLEEP, true),
                PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND => update(handle, SLEEP, false),
                _ => {}
            },
            WM_SIZE => update(handle, MINIMIZED, w as u32 == SIZE_MINIMIZED),
            WM_NCDESTROY => {
                WTSUnRegisterSessionNotification(hwnd);
                RemoveWindowSubclass(hwnd, Some(observe_event), id);
                drop(Box::from_raw(data as *mut tauri::AppHandle));
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
}
pub(super) fn observe(app: &tauri::AppHandle) -> anyhow::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let hwnd = window.hwnd()?.0;
    let data = Box::into_raw(Box::new(app.clone()));
    // SAFETY: setup owns this HWND on the GUI thread. Failure leaves no
    // subclass, so the allocation is released here instead of by the callback.
    unsafe {
        if SetWindowSubclass(hwnd, Some(observe_event), 1, data as usize) == 0 {
            drop(Box::from_raw(data));
            return Err(std::io::Error::last_os_error().into());
        }
        if WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) == 0 {
            app.state::<crate::host::Host>()
                .session
                .log
                .event("desktop.session_events.unavailable", serde_json::json!({}));
        }
    }
    Ok(())
}
