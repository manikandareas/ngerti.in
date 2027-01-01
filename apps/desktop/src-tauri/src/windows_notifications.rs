use super::*;
use uuid::Uuid;
use windows::{
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{
        NotificationSetting, ToastNotification, ToastNotificationManager, ToastNotifier,
    },
    core::HSTRING,
};

const ID: &str = "in.ngertiin.desktop.tauri";

fn notifier() -> windows::core::Result<ToastNotifier> {
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(ID))
}

pub(super) async fn permission(ask: bool) -> &'static str {
    match notifier().and_then(|n| n.Setting()) {
        Ok(NotificationSetting::Enabled) => "granted",
        Ok(_) => {
            if ask {
                let _ = open::that_detached("ms-settings:notifications");
            }
            "denied"
        }
        Err(_) => "unsupported",
    }
}

pub(super) async fn deliver(
    title: String,
    body: String,
    sent: oneshot::Sender<()>,
    cancel: CancellationToken,
) -> anyhow::Result<bool> {
    let source = notifier()?;
    anyhow::ensure!(
        source.Setting()? == NotificationSetting::Enabled,
        "Desktop notifications disabled"
    );
    let content = XmlDocument::new()?;
    content.LoadXml(&HSTRING::from(format!(
        "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual><audio silent=\"true\"/></toast>",
        escape(&title),escape(&body)
    )))?;
    let toast = ToastNotification::CreateToastNotification(&content)?;
    let tag = HSTRING::from(&Uuid::new_v4().simple().to_string()[..16]);
    let group = HSTRING::from("workspace");
    toast.SetTag(&tag)?;
    toast.SetGroup(&group)?;
    let (tx, mut rx) = tokio::sync::mpsc::channel(1);
    let activated = tx.clone();
    let dismissed = tx.clone();
    toast.Activated(&TypedEventHandler::new(move |_, _| {
        let _ = activated.try_send(true);
        Ok(())
    }))?;
    toast.Dismissed(&TypedEventHandler::new(move |_, _| {
        let _ = dismissed.try_send(false);
        Ok(())
    }))?;
    toast.Failed(&TypedEventHandler::new(move |_, _| {
        let _ = tx.try_send(false);
        Ok(())
    }))?;
    if cancel.is_cancelled() {
        return Ok(false);
    }
    source.Show(&toast)?;
    let _ = sent.send(());
    let open = tokio::select! {
        _=cancel.cancelled()=>false,
        value=rx.recv()=>value.unwrap_or(false),
    };
    let _ = source.Hide(&toast);
    if let Ok(history) = ToastNotificationManager::History() {
        let _ = history.RemoveGroupedTagWithId(&tag, &group, &HSTRING::from(ID));
    }
    Ok(open)
}
