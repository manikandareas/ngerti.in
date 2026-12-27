use super::*;
use windows_sys::Win32::UI::{
    Input::KeyboardAndMouse::{
        MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, RegisterHotKey, UnregisterHotKey, VK_F9,
    },
    WindowsAndMessaging::{
        MSG, MWMO_INPUTAVAILABLE, MsgWaitForMultipleObjectsEx, PM_REMOVE, PeekMessageW,
        QS_ALLINPUT, WM_HOTKEY,
    },
};
const ID: i32 = 0x4e47;
pub(super) fn session() -> &'static str {
    "windows"
}
pub(super) fn listen(mut listener: Listener, _ask: bool) {
    std::thread::spawn(move || {
        // SAFETY: this thread owns its message queue and the complete lifetime
        // of the registration. No HWND or external message pointers are used.
        unsafe {
            if RegisterHotKey(
                std::ptr::null_mut(),
                ID,
                MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
                u32::from(VK_F9),
            ) == 0
            {
                return;
            }
            listener.bound("Ctrl+Shift+F9".into());
            let mut message = MSG::default();
            while !listener.stop.is_cancelled() {
                if MsgWaitForMultipleObjectsEx(
                    0,
                    std::ptr::null(),
                    180,
                    QS_ALLINPUT,
                    MWMO_INPUTAVAILABLE,
                ) == u32::MAX
                {
                    break;
                }
                while PeekMessageW(
                    &mut message,
                    std::ptr::null_mut(),
                    WM_HOTKEY,
                    WM_HOTKEY,
                    PM_REMOVE,
                ) != 0
                {
                    if message.message != WM_HOTKEY {
                        break;
                    }
                    if message.wParam == ID as usize {
                        listener.trigger();
                    }
                }
            }
            UnregisterHotKey(std::ptr::null_mut(), ID);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires the disposable Windows desktop session"]
    fn windows_hotkey_conflict_and_release() {
        assert_eq!(std::env::var("NGERTIIN_TEST_SESSION").as_deref(), Ok("1"));
        let register = || {
            // SAFETY: registration is bound to the calling thread.
            unsafe {
                RegisterHotKey(
                    std::ptr::null_mut(),
                    ID,
                    MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
                    u32::from(VK_F9),
                ) != 0
            }
        };
        assert!(register());
        let conflict = std::thread::spawn(register).join().unwrap();
        // SAFETY: no HWND, only the hotkey this thread registered.
        assert_ne!(unsafe { UnregisterHotKey(std::ptr::null_mut(), ID) }, 0);
        assert!(!conflict);
        assert!(register());
        assert_ne!(unsafe { UnregisterHotKey(std::ptr::null_mut(), ID) }, 0);
    }
}
