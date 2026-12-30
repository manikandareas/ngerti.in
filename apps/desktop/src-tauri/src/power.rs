#[cfg(target_os = "macos")]
mod macos {
    use block2::RcBlock;
    use objc2::{Message, rc::Retained, runtime::ProtocolObject};
    use objc2_app_kit::{
        NSApplicationDidHideNotification, NSApplicationDidUnhideNotification,
        NSWindowDidDeminiaturizeNotification, NSWindowDidMiniaturizeNotification, NSWorkspace,
        NSWorkspaceDidWakeNotification, NSWorkspaceWillSleepNotification,
    };
    use objc2_foundation::{NSNotification, NSNotificationCenter, NSObjectProtocol, NSString};
    use std::{cell::RefCell, ptr::NonNull};
    use tauri::Manager;

    type Observer = (
        Retained<NSNotificationCenter>,
        Retained<ProtocolObject<dyn NSObjectProtocol>>,
    );
    thread_local! { static OBSERVERS: RefCell<Vec<Observer>> = const { RefCell::new(Vec::new()) }; }

    pub fn observe(app: &tauri::AppHandle) {
        let workspace = NSWorkspace::sharedWorkspace().notificationCenter();
        let center = NSNotificationCenter::defaultCenter();
        unsafe {
            add(
                app,
                &workspace,
                NSWorkspaceWillSleepNotification,
                false,
                None,
            );
            add(app, &workspace, NSWorkspaceDidWakeNotification, true, None);
            add(app, &center, NSApplicationDidHideNotification, false, None);
            add(app, &center, NSApplicationDidUnhideNotification, true, None);
            if let Some(window) = app
                .get_webview_window("main")
                .and_then(|w| w.ns_window().ok())
            {
                let object = &*window.cast::<objc2::runtime::AnyObject>();
                add(
                    app,
                    &center,
                    NSWindowDidMiniaturizeNotification,
                    false,
                    Some(object),
                );
                add(
                    app,
                    &center,
                    NSWindowDidDeminiaturizeNotification,
                    true,
                    Some(object),
                );
            }
        }
    }

    fn add(
        app: &tauri::AppHandle,
        center: &NSNotificationCenter,
        name: &NSString,
        visible: bool,
        object: Option<&objc2::runtime::AnyObject>,
    ) {
        let app = app.clone();
        let callback = RcBlock::new(move |_notification: NonNull<NSNotification>| {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                let is_visible = visible
                    && handle.get_webview_window("main").is_some_and(|w| {
                        w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(true)
                    });
                crate::host::visibility(&handle, is_visible);
                if is_visible && let Some(host) = handle.try_state::<crate::host::Host>() {
                    let session = host.session.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = session.remote.metadata().await;
                    });
                }
            });
        });
        // AppHandle is Send + Sync; the center retains the block until its observer is removed.
        let observer = unsafe {
            center.addObserverForName_object_queue_usingBlock(Some(name), object, None, &callback)
        };
        OBSERVERS.with(|observers| observers.borrow_mut().push((center.retain(), observer)));
    }

    pub fn clear() {
        OBSERVERS.with(|observers| {
            for (center, observer) in observers.borrow_mut().drain(..) {
                unsafe {
                    center.removeObserver(AsRef::<objc2::runtime::AnyObject>::as_ref(&*observer));
                }
            }
        });
    }
}

pub fn observe(_app: &tauri::AppHandle) -> anyhow::Result<()> {
    #[cfg(target_os = "macos")]
    macos::observe(_app);
    #[cfg(not(target_os = "macos"))]
    {
        _app.manage(Inactive::default());
        platform::observe(_app)?;
    }
    Ok(())
}

pub fn clear() {
    #[cfg(target_os = "macos")]
    macos::clear();
}

#[cfg(target_os = "linux")]
#[path = "linux_power.rs"]
mod platform;
#[cfg(windows)]
#[path = "windows_power.rs"]
mod platform;

#[cfg(not(target_os = "macos"))]
use tauri::Manager;

#[cfg(not(target_os = "macos"))]
const SLEEP: u8 = 1;
#[cfg(not(target_os = "macos"))]
const LOCKED: u8 = 2;
#[cfg(target_os = "linux")]
const SAVER: u8 = 4;
#[cfg(not(target_os = "macos"))]
const MINIMIZED: u8 = 8;

#[cfg(not(target_os = "macos"))]
#[derive(Default)]
struct Inactive(std::sync::atomic::AtomicU8);

#[cfg(not(target_os = "macos"))]
pub fn inactive(app: &tauri::AppHandle) -> bool {
    app.try_state::<Inactive>()
        .is_some_and(|flags| flags.0.load(std::sync::atomic::Ordering::Acquire) != 0)
}

#[cfg(not(target_os = "macos"))]
fn update(app: &tauri::AppHandle, bit: u8, active: bool) {
    use std::sync::atomic::Ordering;
    let Some(flags) = app.try_state::<Inactive>() else {
        return;
    };
    let previous = if active {
        flags.0.fetch_or(bit, Ordering::AcqRel)
    } else {
        flags.0.fetch_and(!bit, Ordering::AcqRel)
    };
    if (previous & bit != 0) == active {
        return;
    }
    if active && let Some(host) = app.try_state::<crate::host::Host>() {
        host.gateway.cua.invalidate_input();
    }
    if active && bit != MINIMIZED && crate::cua_guard::is_active(app) {
        crate::cua_guard::trigger_panic_stop(app);
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let visible = !active
            && !inactive(&handle)
            && handle.get_webview_window("main").is_some_and(|w| {
                w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(true)
            });
        crate::host::visibility(&handle, visible);
        if visible && let Some(host) = handle.try_state::<crate::host::Host>() {
            let session = host.session.clone();
            tauri::async_runtime::spawn(async move {
                let _ = session.remote.metadata().await;
            });
        }
    });
}
