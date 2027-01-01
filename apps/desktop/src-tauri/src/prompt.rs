//! A pending consent dialog belongs to one live request. Closing that
//! request dismisses the prompt, including while the native provider stalls.
use anyhow::{Context, Result, ensure};
use tauri::{AppHandle, Manager};
use tokio_util::sync::CancellationToken;

pub(super) async fn consent(app: &AppHandle, message: String, id: bool) -> Result<()> {
    let (yes, no) = if id {
        ("Izinkan sekali", "Tolak")
    } else {
        ("Allow once", "Deny")
    };
    ask(app, message, yes, no).await
}

pub(crate) async fn ask(
    app: &AppHandle,
    message: String,
    yes: &'static str,
    no: &'static str,
) -> Result<()> {
    let main = app
        .get_webview_window("main")
        .context("No workspace window")?;
    let (send, receive) = tokio::sync::oneshot::channel();
    let cancel = CancellationToken::new();
    let _dismiss = cancel.clone().drop_guard();
    #[cfg(target_os = "linux")]
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if cancel.is_cancelled() {
            return;
        }
        #[cfg(target_os = "linux")]
        {
            use gtk::prelude::*;
            let Ok(parent) = main.gtk_window() else {
                return;
            };
            let dialog = gtk::MessageDialog::new(
                Some(&parent),
                gtk::DialogFlags::MODAL | gtk::DialogFlags::DESTROY_WITH_PARENT,
                gtk::MessageType::Question,
                gtk::ButtonsType::None,
                &message,
            );
            dialog.set_title("Ngertiin · Computer Use");
            // Wayland confines the grab to this prompt, including while the
            // main window's emergency control is visible behind it.
            if let Some(stop) = crate::cua_guard::modal_stop(&handle) {
                dialog
                    .add_button(stop, gtk::ResponseType::Reject)
                    .style_context()
                    .add_class("destructive-action");
                dialog.connect_response(move |_, action| {
                    if action == gtk::ResponseType::Reject {
                        crate::cua_guard::trigger_panic_stop(&handle);
                    }
                });
            }
            if !yes.is_empty() {
                dialog.add_button(yes, gtk::ResponseType::Accept);
            }
            dialog.add_button(no, gtk::ResponseType::Cancel);
            dialog.set_default_response(gtk::ResponseType::Cancel);
            gtk::glib::MainContext::default().spawn_local(async move {
                let approved = tokio::select! {
                    biased;
                    _=cancel.cancelled()=>false,
                    choice=dialog.run_future()=>choice==gtk::ResponseType::Accept,
                };
                dialog.close();
                let _ = send.send(approved);
            });
        }
        #[cfg(windows)]
        {
            let Ok(parent) = main.hwnd() else { return };
            let _ = send.send(show(parent.0, &message, yes, no, &cancel));
        }
    })?;
    ensure!(receive.await?);
    Ok(())
}

#[cfg(windows)]
fn show(
    parent: windows_sys::Win32::Foundation::HWND,
    message: &str,
    yes: &str,
    no: &str,
    cancel: &CancellationToken,
) -> bool {
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::{
            Controls::*,
            WindowsAndMessaging::{IDCANCEL, IDOK, PostMessageW},
        },
    };
    unsafe extern "system" fn tick(hwnd: HWND, msg: u32, _: usize, _: isize, data: isize) -> i32 {
        // SAFETY: data borrows the token for the synchronous dialog lifetime.
        // Only the callback for this dialog sends a cancel to its own HWND.
        unsafe {
            if matches!(msg,m if m==TDN_CREATED as u32||m==TDN_TIMER as u32)
                && (*(data as *const CancellationToken)).is_cancelled()
            {
                PostMessageW(hwnd, TDM_CLICK_BUTTON as u32, IDCANCEL as usize, 0);
            }
        }
        0
    }
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
    let (title, body, allow, deny) = (
        wide("Ngertiin · Computer Use"),
        wide(message),
        wide(yes),
        wide(no),
    );
    let buttons = [
        TASKDIALOG_BUTTON {
            nButtonID: IDOK,
            pszButtonText: allow.as_ptr(),
        },
        TASKDIALOG_BUTTON {
            nButtonID: IDCANCEL,
            pszButtonText: deny.as_ptr(),
        },
    ];
    let config = TASKDIALOGCONFIG {
        cbSize: size_of::<TASKDIALOGCONFIG>() as u32,
        hwndParent: parent,
        dwFlags: TDF_CALLBACK_TIMER
            | TDF_ALLOW_DIALOG_CANCELLATION
            | TDF_POSITION_RELATIVE_TO_WINDOW,
        pszWindowTitle: title.as_ptr(),
        pszContent: body.as_ptr(),
        nDefaultButton: IDCANCEL,
        cButtons: 2,
        pButtons: buttons.as_ptr(),
        pfCallback: Some(tick),
        lpCallbackData: std::ptr::from_ref(cancel) as isize,
        ..Default::default()
    };
    let mut choice = IDCANCEL;
    // SAFETY: the parent belongs to this app, and all arguments including
    // text buffers live through the entire synchronous modal loop.
    let hr = unsafe {
        TaskDialogIndirect(
            &config,
            &mut choice,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    hr >= 0 && choice == IDOK && !cancel.is_cancelled()
}
