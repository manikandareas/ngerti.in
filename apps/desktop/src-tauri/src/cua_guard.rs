use crate::host::Host;
use serde_json::json;
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const HUD_LABEL: &str = "cua-hud";

#[derive(Default)]
pub struct CuaGuardState {
    active: AtomicBool,
    title: Mutex<Option<String>>,
}

impl CuaGuardState {
    pub fn is_active(&self) -> bool {
        self.active.load(Ordering::Acquire)
    }

    pub fn current_title(&self) -> Option<String> {
        self.title.lock().ok().and_then(|guard| guard.clone())
    }
}

pub fn install(app: &tauri::App) {
    app.manage(CuaGuardState::default());
    #[cfg(target_os = "macos")]
    macos_hotkey::install(app.handle().clone());
}

pub fn clear(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(HUD_LABEL) {
        let _ = window.close();
    }
    #[cfg(target_os = "macos")]
    macos_hotkey::clear();
}

pub fn is_active(app: &AppHandle) -> bool {
    app.try_state::<CuaGuardState>()
        .is_some_and(|state| state.is_active())
}

pub fn set_lease(app: &AppHandle, active: bool, session_id: Option<String>, title: Option<String>) {
    if let Some(state) = app.try_state::<CuaGuardState>() {
        state.active.store(active, Ordering::Release);
        if let Ok(mut guard) = state.title.lock() {
            *guard = if active { title.clone() } else { None };
        }
    }
    if let Some(host) = app.try_state::<Host>() {
        host.session.log.event(
            "desktop.cua.lease_changed",
            json!({
                "active": active,
                "session_id": session_id,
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

/// Immediately halts any active remote Computer Use (`local_cua`) stream on this Mac
/// and emits an explicit `user_local_stop` frame back to the VPS run.
pub fn trigger_panic_stop(app: &AppHandle) {
    let Some(host) = app.try_state::<Host>() else {
        return;
    };
    host.session.log.event(
        "desktop.cua.panic_stop",
        json!({ "was_active": is_active(app) }),
    );
    let runtime = host.gateway.local_runtime.clone();
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        runtime.lock().await.panic_stop_cua();
        set_lease(&handle, false, None, None);
    });
}

fn update_hud(app: &AppHandle, active: bool, title: Option<String>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if !active {
            if let Some(window) = handle.get_webview_window(HUD_LABEL) {
                let _ = window.hide();
            }
            return;
        }
        let Some(host) = handle.try_state::<Host>() else {
            return;
        };
        let label_text = title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("Remote agent controlling this Mac ({s}) — Press ⌘⇧. to stop"))
            .unwrap_or_else(|| "Remote agent controlling this Mac — Press ⌘⇧. to stop".into());
        let url = format!("{}/_desktop/cua-hud", host.gateway.origin);
        if let Some(window) = handle.get_webview_window(HUD_LABEL) {
            let escaped = serde_json::to_string(&label_text).unwrap_or_else(|_| "\"\"".into());
            let _ = window.eval(format!("window.__setCuaHudLabel?.({escaped})"));
            let _ = window.show();
            return;
        }
        let Ok(parsed_url) = url.parse() else {
            return;
        };
        let mut builder =
            WebviewWindowBuilder::new(&handle, HUD_LABEL, WebviewUrl::External(parsed_url))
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

pub fn hud_html(token: &str, label: Option<&str>) -> String {
    let text = label
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("Remote agent controlling this Mac ({s}) — Press ⌘⇧. to stop"))
        .unwrap_or_else(|| "Remote agent controlling this Mac — Press ⌘⇧. to stop".into());
    let text_json = serde_json::to_string(&text).unwrap_or_else(|_| "\"\"".into());
    let token_json = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".into());
    format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  html, body {{
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: #18181b; color: #fafafa;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
    display: flex; align-items: center; justify-content: space-between;
    box-sizing: border-box; padding: 0 12px; gap: 10px;
    border: 1px solid rgba(239, 68, 68, 0.55);
    user-select: none; -webkit-user-select: none;
  }}
  .left {{ display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }}
  .dot {{
    width: 9px; height: 9px; border-radius: 999px; background: #ef4444; flex-shrink: 0;
    box-shadow: 0 0 8px rgba(239, 68, 68, 0.85);
    animation: pulse 1.2s ease-in-out infinite;
  }}
  @keyframes pulse {{ 0%, 100% {{ opacity: 1; }} 50% {{ opacity: 0.35; }} }}
  .label {{ font-size: 12px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
  button {{
    background: #dc2626; color: #fff; border: 0; border-radius: 6px;
    padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer; flex-shrink: 0;
  }}
  button:hover {{ background: #b91c1c; }}
</style>
</head>
<body>
  <div class="left">
    <span class="dot"></span>
    <span id="label" class="label"></span>
  </div>
  <button id="stop" type="button">Stop (⌘⇧.)</button>
  <script>
    const token = {token_json};
    const labelEl = document.getElementById("label");
    window.__setCuaHudLabel = (text) => {{ labelEl.textContent = text; }};
    window.__setCuaHudLabel({text_json});
    document.getElementById("stop").addEventListener("click", () => {{
      fetch("/_desktop/cua-panic-stop", {{
        method: "POST",
        headers: {{ "x-ngertiin-desktop": token }},
      }}).catch(() => {{}});
    }});
  </script>
</body>
</html>"#
    )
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
    fn hud_renders_panic_stop_instruction_and_token() {
        let html = hud_html("secret-token", Some("Safari"));
        assert!(html.contains("Remote agent controlling this Mac (Safari) — Press ⌘⇧. to stop"));
        assert!(html.contains("/_desktop/cua-panic-stop"));
        assert!(html.contains("secret-token"));
    }
}
