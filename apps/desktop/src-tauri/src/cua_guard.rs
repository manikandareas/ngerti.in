use crate::host::Host;
use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[cfg(target_os = "linux")]
mod indicator;

const HUD_LABEL: &str = "cua-hud";

#[derive(Default)]
pub struct CuaGuardState {
    active: AtomicBool,
}

impl CuaGuardState {
    pub fn is_active(&self) -> bool {
        self.active.load(Ordering::Acquire)
    }
}

pub fn install(app: &tauri::App) {
    app.manage(CuaGuardState::default());
    #[cfg(target_os = "macos")]
    macos_hotkey::install(app.handle().clone());
    #[cfg(not(target_os = "macos"))]
    crate::emergency_shortcut::install(app);
}

pub fn clear(app: &AppHandle) {
    #[cfg(target_os = "linux")]
    let _ = app.run_on_main_thread(indicator::hide);
    if let Some(window) = app.get_webview_window(HUD_LABEL) {
        let _ = window.close();
    }
    #[cfg(target_os = "macos")]
    macos_hotkey::clear();
    #[cfg(not(target_os = "macos"))]
    crate::emergency_shortcut::clear(app);
}

pub fn is_active(app: &AppHandle) -> bool {
    app.try_state::<CuaGuardState>()
        .is_some_and(|state| state.is_active())
}

#[cfg(target_os = "linux")]
pub(crate) fn modal_stop(app: &AppHandle) -> Option<&'static str> {
    if !crate::linux_portal::wayland() || !is_active(app) {
        return None;
    }
    let host = app.try_state::<Host>()?;
    Some(if host.gateway.cua.indonesian.load(Ordering::Acquire) {
        "Hentikan"
    } else {
        "Stop now"
    })
}

pub fn set_lease(app: &AppHandle, active: bool, session_id: Option<String>, title: Option<String>) {
    if let Some(state) = app.try_state::<CuaGuardState>() {
        state.active.store(active, Ordering::Release);
    }
    if let Some(host) = app.try_state::<Host>() {
        host.session.log.event(
            "desktop.cua.lease_changed",
            json!({
                "active": active,
                "pending": host.gateway.cua.pending(),
            }),
        );
    }
    crate::tray_menu::set_cua_active(app, active, title.clone());
    update_hud(app, active, title.clone());
    if let Some(main) = app.get_webview_window("main") {
        let detail = json!({ "active": active, "sessionId": session_id, "title": title });
        let _ = main.eval(format!(
            "window.dispatchEvent(new CustomEvent('ngertiin:cua-lease', {{detail: {detail}}}))"
        ));
    }
}

/// Keep the indicator visible until the bound process confirms that input has stopped.
pub fn trigger_panic_stop(app: &AppHandle) {
    let Some(host) = app.try_state::<Host>() else {
        return;
    };
    host.session.log.event(
        "desktop.cua.panic_stop",
        json!({ "was_active": is_active(app) }),
    );
    host.gateway.cua.panic_stop();
    if host.gateway.cua.pending() {
        crate::tray_menu::refresh_control(app);
        update_hud(app, true, None);
        if let Some(window) = app.get_webview_window("main") {
            let _=window.eval("window.dispatchEvent(new CustomEvent('ngertiin:cua-lease',{detail:{active:true,pending:true}}))");
        }
    }
}

pub(crate) fn label(
    title: Option<&str>,
    shortcut: Option<&str>,
    pending: bool,
    indonesian: bool,
) -> String {
    if pending {
        return if indonesian {
            "Menghentikan kendali jarak jauh… Menunggu konfirmasi."
        } else {
            "Stopping remote control… Waiting for confirmation."
        }
        .into();
    }
    // A viewer can only observe until the owner grants control. In particular,
    // a Wayland session without a registered stop never accepts input.
    if title == Some("Screen sharing") {
        return match (indonesian, shortcut) {
            (true, Some(key)) => format!("Berbagi layar · Tekan {key} untuk berhenti"),
            (true, None) => "Berbagi layar · Hanya lihat".into(),
            (false, Some(key)) => format!("Screen sharing · {key} to stop"),
            (false, None) => "Screen sharing · View only".into(),
        };
    }
    let action = title
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!(" ({s})"))
        .unwrap_or_default();
    if indonesian {
        let key = shortcut
            .map(|s| format!(" · Tekan {s} untuk berhenti"))
            .unwrap_or_default();
        return format!("Kendali jarak jauh aktif{key}{action}");
    }
    let stop = shortcut
        .map(|s| format!(" · {s} to stop"))
        .unwrap_or_default();
    format!("Remote control is active{stop}{action}")
}

// A Wayland compositor chooses the position of a new top-level window.
// A floating Stop window can cover the consent buttons or disappear behind
// the workspace. Use the native bar instead whenever the layout is available.
#[cfg(target_os = "linux")]
fn workspace_indicator(app: &AppHandle, message: Option<(&str, bool)>) -> bool {
    use gtk::prelude::*;
    const NAME: &str = "ngertiin-control-indicator";
    if !crate::linux_portal::wayland() {
        return false;
    }
    let Some(layout) = app
        .get_webview_window("main")
        .and_then(|window| window.default_vbox().ok())
    else {
        return false;
    };
    if let Some(previous) = layout
        .children()
        .into_iter()
        .find(|w| w.widget_name() == NAME)
    {
        layout.remove(&previous);
    }
    let Some((text, indonesian)) = message else {
        return false;
    };
    let bar = gtk::InfoBar::new();
    bar.set_widget_name(NAME);
    bar.set_message_type(gtk::MessageType::Warning);
    let label = gtk::Label::new(Some(text));
    label.set_ellipsize(gtk::pango::EllipsizeMode::End);
    label.set_xalign(0.);
    bar.content_area().pack_start(&label, true, true, 0);
    bar.add_button(
        if indonesian { "Hentikan" } else { "Stop now" },
        gtk::ResponseType::Accept,
    );
    let handle = app.clone();
    bar.connect_response(move |_, response| {
        if response == gtk::ResponseType::Accept {
            trigger_panic_stop(&handle);
        }
    });
    layout.pack_start(&bar, false, false, 0);
    layout.reorder_child(&bar, 0);
    bar.show_all();
    true
}

fn hide_floating_indicator(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(HUD_LABEL) {
        let _ = window.hide();
    }
}

fn update_hud(app: &AppHandle, active: bool, title: Option<String>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if active != is_active(&handle) {
            return;
        }
        if !active {
            #[cfg(target_os = "linux")]
            {
                workspace_indicator(&handle, None);
                indicator::hide();
            }
            hide_floating_indicator(&handle);
            return;
        }
        let Some(host) = handle.try_state::<Host>() else {
            return;
        };
        let indonesian=host.gateway.cua.indonesian.load(Ordering::Acquire);
        let label_text = label(title.as_deref(),host.gateway.cua.shortcut().as_deref(),host.gateway.cua.pending(),indonesian);
        #[cfg(target_os = "linux")]
        if !crate::linux_portal::wayland() {
            indicator::show(&handle, &label_text, indonesian);
            return;
        }
        #[cfg(target_os = "linux")]
        if workspace_indicator(&handle, Some((&label_text, indonesian))) {
            hide_floating_indicator(&handle);
            return;
        }
        let url = format!("{}/_desktop/cua-hud", host.gateway.origin);
        if let Some(window) = handle.get_webview_window(HUD_LABEL) {
            let escaped = serde_json::to_string(&label_text).unwrap_or_else(|_| "\"\"".into());
            let _ = window.eval(format!("window.__setCuaHudLabel?.({escaped},{indonesian})"));
            let _ = window.show();
            return;
        }
        let Ok(parsed_url) = url.parse() else {
            return;
        };
        // Keep the gateway token out of the HTTP document. Only this origin-
        // pinned webview receives the click handler in its initialization script.
        let Ok(token)=serde_json::to_string(&host.gateway.workspace_server_token) else{return};
        let Ok(text)=serde_json::to_string(&label_text) else{return};
        let init=format!(r#"if(window===window.top)window.addEventListener("DOMContentLoaded",()=>{{
           window.__setCuaHudLabel?.({text},{indonesian});
           document.getElementById("stop")?.addEventListener("click",()=>{{
             fetch("/_desktop/cua-panic-stop",{{method:"POST",headers:{{"x-ngertiin-desktop":{token}}}}}).catch(()=>{{}});
           }});
        }},{{once:true}})"#);
        let mut builder =
            WebviewWindowBuilder::new(&handle, HUD_LABEL, WebviewUrl::External(parsed_url))
                .on_navigation(move |target|target.as_str()==url)
                .initialization_script(init)
                .title("Ngertiin Remote Control")
                .inner_size(520., 44.)
                .resizable(false)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focused(false)
                .visible(true)
                .background_color(tauri::window::Color(24, 24, 27, 255));
        if let Ok(Some(monitor)) = handle.primary_monitor() {
            let size = monitor.size().to_logical::<f64>(monitor.scale_factor());
            let origin = monitor.position().to_logical::<f64>(monitor.scale_factor());
            let x = origin.x + ((size.width - 520.) / 2.).max(16.);
            let y = origin.y + 38.;
            builder = builder.position(x, y);
        }
        let _ = builder.build();
    });
}

pub fn hud_html() -> &'static str {
    r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: #18181b; color: #fafafa;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
    display: flex; align-items: center; justify-content: space-between;
    box-sizing: border-box; padding: 0 12px; gap: 10px;
    border: 1px solid rgba(239, 68, 68, 0.55);
    user-select: none; -webkit-user-select: none;
  }
  .left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
  .dot {
    width: 9px; height: 9px; border-radius: 999px; background: #ef4444; flex-shrink: 0;
    box-shadow: 0 0 8px rgba(239, 68, 68, 0.85);
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  .label { font-size: 12px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  button {
    background: #dc2626; color: #fff; border: 0; border-radius: 6px;
    padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer; flex-shrink: 0;
  }
  button:hover { background: #b91c1c; }
</style>
</head>
<body>
  <div class="left">
    <span class="dot"></span>
    <span id="label" class="label"></span>
  </div>
  <button id="stop" type="button">Stop now</button>
  <script>
    const labelEl = document.getElementById("label");
    window.__setCuaHudLabel = (text, indonesian) => {
      labelEl.textContent = text;
      document.documentElement.lang = indonesian ? "id" : "en";
      document.getElementById("stop").textContent = indonesian ? "Hentikan" : "Stop now";
    };
    window.__setCuaHudLabel("Ngertiin");
  </script>
</body>
</html>"#
}

#[cfg(target_os = "macos")]
mod macos_hotkey {
    use super::trigger_panic_stop;
    use std::{
        ffi::c_void,
        ptr::null_mut,
        sync::{Mutex, OnceLock},
    };
    use tauri::AppHandle;

    type EventTargetRef = *mut c_void;
    type EventHandlerRef = *mut c_void;
    type EventHotKeyRef = *mut c_void;
    type EventHandlerCallRef = *mut c_void;
    type EventRef = *mut c_void;
    type OSStatus = i32;

    #[repr(C)]
    struct EventTypeSpec {
        event_class: u32,
        event_kind: u32,
    }

    #[repr(C)]
    struct EventHotKeyID {
        signature: u32,
        id: u32,
    }

    const K_EVENT_CLASS_KEYBOARD: u32 = u32::from_be_bytes(*b"keyb");
    const K_EVENT_HOT_KEY_PRESSED: u32 = 5;
    const CMD_KEY: u32 = 1 << 8;
    const SHIFT_KEY: u32 = 1 << 9;
    /// macOS virtual key code for '.' (kVK_ANSI_Period = 0x2F = 47).
    const K_VK_ANSI_PERIOD: u32 = 0x2F;
    const HOTKEY_SIGNATURE: u32 = u32::from_be_bytes(*b"NGRT");
    const HOTKEY_ID: u32 = 1;

    #[link(name = "Carbon", kind = "framework")]
    unsafe extern "C" {
        fn GetApplicationEventTarget() -> EventTargetRef;
        fn InstallEventHandler(
            in_target: EventTargetRef,
            in_handler: extern "C" fn(EventHandlerCallRef, EventRef, *mut c_void) -> OSStatus,
            in_num_types: u32,
            in_list: *const EventTypeSpec,
            in_user_data: *mut c_void,
            out_ref: *mut EventHandlerRef,
        ) -> OSStatus;
        fn RegisterEventHotKey(
            in_hot_key_code: u32,
            in_hot_key_modifiers: u32,
            in_hot_key_id: EventHotKeyID,
            in_target: EventTargetRef,
            in_options: u32,
            out_ref: *mut EventHotKeyRef,
        ) -> OSStatus;
        fn UnregisterEventHotKey(in_hot_key: EventHotKeyRef) -> OSStatus;
        fn RemoveEventHandler(in_handler_ref: EventHandlerRef) -> OSStatus;
    }

    struct HotkeyHandles {
        hotkey: usize,
        handler: usize,
    }

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
    static HANDLES: Mutex<Option<HotkeyHandles>> = Mutex::new(None);

    extern "C" fn on_hotkey(
        _next: EventHandlerCallRef,
        _event: EventRef,
        _user_data: *mut c_void,
    ) -> OSStatus {
        if let Some(app) = APP_HANDLE.get() {
            trigger_panic_stop(app);
        }
        0
    }

    pub fn install(app: AppHandle) {
        let _ = APP_HANDLE.set(app.clone());
        let _ = app.run_on_main_thread(|| unsafe {
            let target = GetApplicationEventTarget();
            if target.is_null() {
                return;
            }
            let spec = EventTypeSpec {
                event_class: K_EVENT_CLASS_KEYBOARD,
                event_kind: K_EVENT_HOT_KEY_PRESSED,
            };
            let mut handler_ref: EventHandlerRef = null_mut();
            if InstallEventHandler(target, on_hotkey, 1, &spec, null_mut(), &mut handler_ref) != 0 {
                return;
            }
            let id = EventHotKeyID {
                signature: HOTKEY_SIGNATURE,
                id: HOTKEY_ID,
            };
            let mut hotkey_ref: EventHotKeyRef = null_mut();
            let status = RegisterEventHotKey(
                K_VK_ANSI_PERIOD,
                CMD_KEY | SHIFT_KEY,
                id,
                target,
                0,
                &mut hotkey_ref,
            );
            if status != 0 {
                let _ = RemoveEventHandler(handler_ref);
                return;
            }
            if let Some(app) = APP_HANDLE.get() {
                use tauri::Manager;
                app.state::<crate::host::Host>()
                    .gateway
                    .cua
                    .set_shortcut(Some("⌘⇧.".into()));
            }
            if let Ok(mut guard) = HANDLES.lock() {
                *guard = Some(HotkeyHandles {
                    hotkey: hotkey_ref as usize,
                    handler: handler_ref as usize,
                });
            }
        });
    }

    pub fn clear() {
        if let Ok(mut guard) = HANDLES.lock()
            && let Some(handles) = guard.take()
        {
            unsafe {
                let _ = UnregisterEventHotKey(handles.hotkey as EventHotKeyRef);
                let _ = RemoveEventHandler(handles.handler as EventHandlerRef);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::hud_html;

    #[test]
    fn hud_only_claims_a_registered_shortcut_and_contains_no_gateway_secret() {
        assert!(
            super::label(Some("Editor"), Some("Ctrl+Shift+F9"), false, false)
                .contains("Ctrl+Shift+F9")
        );
        assert!(!super::label(None, None, false, false).contains("⌘"));
        assert_eq!(
            super::label(Some("Screen sharing"), None, false, false),
            "Screen sharing · View only"
        );
        assert_eq!(
            super::label(Some("Screen sharing"), None, false, true),
            "Berbagi layar · Hanya lihat"
        );
        assert!(super::label(Some("Screen sharing"), None, true, true).contains("Menunggu"));
        assert!(super::label(None, None, true, false).contains("Waiting for confirmation"));
        assert!(
            super::label(None, Some("Ctrl+Shift+F9"), false, true).contains("Tekan Ctrl+Shift+F9")
        );
        let html = hud_html();
        assert!(html.contains("Stop now"));
        assert!(!html.contains("x-ngertiin-desktop"));
    }
}
