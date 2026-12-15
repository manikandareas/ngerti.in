use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use block2::{DynBlock, RcBlock};
use objc2::{
    AnyThread, DefinedClass, define_class, msg_send,
    rc::Retained,
    runtime::{Bool, ProtocolObject},
};
use objc2_foundation::{NSArray, NSBundle, NSError, NSObject, NSObjectProtocol, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNMutableNotificationContent, UNNotification,
    UNNotificationDefaultActionIdentifier, UNNotificationPresentationOptions,
    UNNotificationRequest, UNNotificationResponse, UNNotificationSettings,
    UNUserNotificationCenter as Center, UNUserNotificationCenterDelegate,
};
use std::{cell::OnceCell, collections::VecDeque, ptr::NonNull, sync::Mutex, time::Duration};
use tauri::Manager;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

// The owning document holds the actual conversation and click handler. Notifications contain
// an opaque handle only, never an account identifier, a Task URL or an executable command.
#[derive(Default)]
struct Live(Mutex<VecDeque<Uuid>>);

impl Live {
    fn take(&self, id: Uuid) -> bool {
        let mut ids = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let Some(index) = ids.iter().position(|item| *item == id) else {
            return false;
        };
        ids.remove(index);
        true
    }
}

define_class!(
    // SAFETY: NSObject is subclassable. AppHandle is Send + Sync. The delegate may
    // receive responses on a system queue and dispatches all window work to the main thread.
    #[unsafe(super = NSObject)]
    #[ivars = tauri::AppHandle]
    struct NgertiinNoticeDelegate;

    unsafe impl NSObjectProtocol for NgertiinNoticeDelegate {}
    unsafe impl UNUserNotificationCenterDelegate for NgertiinNoticeDelegate {
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn present(
            &self,
            _: &Center,
            notification: &UNNotification,
            complete: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
        ) {
            let options = if known(self.ivars(), notification).is_some() {
                UNNotificationPresentationOptions::List | UNNotificationPresentationOptions::Banner
            } else {
                UNNotificationPresentationOptions::empty()
            };
            complete.call((options,));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn respond(
            &self,
            _: &Center,
            response: &UNNotificationResponse,
            complete: &DynBlock<dyn Fn()>,
        ) {
            let app = self.ivars().clone();
            // SAFETY: The system default action identifier is an immutable framework constant.
            let open =
                &*response.actionIdentifier() == unsafe { UNNotificationDefaultActionIdentifier };
            if let Some(id) = known(&app, &response.notification()) {
                let _ = self.ivars().run_on_main_thread(move || {
                    if !app.state::<Live>().take(id) {
                        return;
                    }
                    remove([id]);
                    if let Some(window) = app.get_webview_window("main") {
                        if open {
                            crate::host::show(&app);
                        }
                        // Both arguments have been parsed to concrete types. No title or body
                        // crosses this boundary on click.
                        let _ = window.eval(format!("window.__ngertiinNotice?.('{id}', {open})"));
                    }
                });
            }
            complete.call(());
        }
    }
);

fn known(app: &tauri::AppHandle, notification: &UNNotification) -> Option<Uuid> {
    let id = Uuid::parse_str(&notification.request().identifier().to_string()).ok()?;
    let live = app.try_state::<Live>()?;
    live.0.lock().ok()?.contains(&id).then_some(id)
}

thread_local! {
    // UNUserNotificationCenter holds a weak delegate.
    static DELEGATE: OnceCell<Retained<NgertiinNoticeDelegate>> = const { OnceCell::new() };
}

pub fn install(app: &tauri::AppHandle) {
    // Apple's notification center requires an application bundle. A bare debug
    // executable still supports notices in the workspace.
    if NSBundle::mainBundle().bundleIdentifier().is_none() {
        return;
    }
    app.manage(Live::default());
    DELEGATE.with(|cell| {
        let delegate = cell.get_or_init(|| {
            let this = NgertiinNoticeDelegate::alloc().set_ivars(app.clone());
            // SAFETY: The superclass is NSObject and init takes no arguments.
            unsafe { msg_send![super(this), init] }
        });
        Center::currentNotificationCenter()
            .setDelegate(Some(ProtocolObject::from_ref(&**delegate)));
    });
}

fn remove(ids: impl IntoIterator<Item = Uuid>) {
    let identifiers: Vec<_> = ids
        .into_iter()
        .map(|id| NSString::from_str(&id.to_string()))
        .collect();
    if identifiers.is_empty() {
        return;
    }
    let ids = NSArray::from_retained_slice(&identifiers);
    let center = Center::currentNotificationCenter();
    center.removePendingNotificationRequestsWithIdentifiers(&ids);
    center.removeDeliveredNotificationsWithIdentifiers(&ids);
}

pub fn clear(app: &tauri::AppHandle) {
    if let Some(live) = app.try_state::<Live>() {
        let ids = std::mem::take(&mut *live.0.lock().unwrap_or_else(|e| e.into_inner()));
        remove(ids);
    }
}

#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
enum Action {
    Status,
    Request,
    Show {
        id: String,
        title: String,
        body: String,
    },
    Close {
        id: String,
    },
}

async fn permission(request: bool) -> &'static str {
    let (tx, mut rx) = mpsc::channel(1);
    if request {
        let callback = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            let _ = tx.try_send(if !error.is_null() {
                "unsupported"
            } else if granted.as_bool() {
                "granted"
            } else {
                "denied"
            });
        });
        Center::currentNotificationCenter().requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert,
            &callback,
        );
    } else {
        let callback = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
            // SAFETY: The framework provides a nonnull settings object for this block's lifetime.
            let status = unsafe { settings.as_ref() }.authorizationStatus();
            let _ = tx.try_send(match status {
                UNAuthorizationStatus::Authorized | UNAuthorizationStatus::Provisional => "granted",
                UNAuthorizationStatus::NotDetermined => "default",
                _ => "denied",
            });
        });
        Center::currentNotificationCenter().getNotificationSettingsWithCompletionHandler(&callback);
    }
    let limit = if request { 120 } else { 5 };
    tokio::time::timeout(Duration::from_secs(limit), rx.recv())
        .await
        .ok()
        .flatten()
        .unwrap_or("unsupported")
}

fn submit(id: Uuid, title: &str, body: &str) -> mpsc::Receiver<bool> {
    let (tx, rx) = mpsc::channel(1);
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(title));
    content.setBody(&NSString::from_str(body));
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&id.to_string()),
        &content,
        None,
    );
    let callback = RcBlock::new(move |error: *mut NSError| {
        let _ = tx.try_send(error.is_null());
    });
    Center::currentNotificationCenter()
        .addNotificationRequest_withCompletionHandler(&request, Some(&callback));
    rx
}

pub async fn handle(app: &tauri::AppHandle, bytes: &[u8], session: CancellationToken) -> Response {
    let Some(live) = app.try_state::<Live>() else {
        return Json("unsupported").into_response();
    };
    let Ok(action) = serde_json::from_slice::<Action>(bytes) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    match action {
        Action::Status | Action::Request => {
            Json(permission(matches!(action, Action::Request)).await).into_response()
        }
        Action::Close { id } => {
            let Ok(id) = Uuid::parse_str(&id) else {
                return StatusCode::BAD_REQUEST.into_response();
            };
            if live.take(id) {
                remove([id]);
            }
            Json("closed").into_response()
        }
        Action::Show { id, title, body } => {
            let Ok(id) = Uuid::parse_str(&id) else {
                return StatusCode::BAD_REQUEST.into_response();
            };
            if title.chars().count() > 160 || body.chars().count() > 500 {
                return StatusCode::BAD_REQUEST.into_response();
            }
            if permission(false).await != "granted" {
                return Json("unavailable").into_response();
            }
            {
                let mut ids = live.0.lock().unwrap_or_else(|e| e.into_inner());
                if session.is_cancelled() {
                    return StatusCode::UNAUTHORIZED.into_response();
                }
                if ids.contains(&id) {
                    return StatusCode::CONFLICT.into_response();
                }
                if ids.len() >= 50 {
                    return StatusCode::TOO_MANY_REQUESTS.into_response();
                }
                ids.push_back(id);
            }
            let mut result = submit(id, &title, &body);
            let delivered = tokio::time::timeout(Duration::from_secs(5), result.recv()).await;
            if !matches!(delivered, Ok(Some(true)))
                || session.is_cancelled()
                || !live
                    .0
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .contains(&id)
            {
                live.take(id);
                remove([id]);
                return Json("unavailable").into_response();
            }
            Json("accepted").into_response()
        }
    }
}
