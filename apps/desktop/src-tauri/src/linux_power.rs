use super::*;
use futures_util::StreamExt;
use gtk::prelude::WidgetExt;
use zbus::{Connection, Proxy, zvariant::OwnedObjectPath};

const LOGIN: &str = "org.freedesktop.login1";

async fn watch_sleep(app: &tauri::AppHandle) -> zbus::Result<()> {
    let bus = Connection::system().await?;
    let manager = Proxy::new(
        &bus,
        LOGIN,
        "/org/freedesktop/login1",
        "org.freedesktop.login1.Manager",
    )
    .await?;
    let mut prepare = manager.receive_signal("PrepareForSleep").await?;
    if let Ok(sleeping) = manager.get_property::<bool>("PreparingForSleep").await {
        update(app, SLEEP, sleeping);
    }
    while let Some(event) = prepare.next().await {
        if let Ok((sleeping,)) = event.body().deserialize::<(bool,)>() {
            update(app, SLEEP, sleeping);
        }
    }
    Ok(())
}

async fn watch_lock(app: &tauri::AppHandle) -> zbus::Result<()> {
    let bus = Connection::system().await?;
    let manager = Proxy::new(
        &bus,
        LOGIN,
        "/org/freedesktop/login1",
        "org.freedesktop.login1.Manager",
    )
    .await?;
    let path: OwnedObjectPath = match std::env::var("XDG_SESSION_ID") {
        Ok(session) if !session.is_empty() => manager.call("GetSession", &(session,)).await?,
        _ => {
            manager
                .call("GetSessionByPID", &(std::process::id(),))
                .await?
        }
    };
    let session = Proxy::new(&bus, LOGIN, path, "org.freedesktop.login1.Session").await?;
    let mut changes = session.receive_property_changed::<bool>("LockedHint").await;
    update(app, LOCKED, session.get_property("LockedHint").await?);
    while let Some(change) = changes.next().await {
        update(app, LOCKED, change.get().await?);
    }
    Ok(())
}

async fn watch_saver(app: &tauri::AppHandle) -> zbus::Result<()> {
    let bus = Connection::session().await?;
    let saver = Proxy::new(
        &bus,
        "org.gnome.ScreenSaver",
        "/org/gnome/ScreenSaver",
        "org.gnome.ScreenSaver",
    )
    .await?;
    let mut changes = saver.receive_signal("ActiveChanged").await?;
    update(app, SAVER, saver.call("GetActive", &()).await?);
    while let Some(event) = changes.next().await {
        if let Ok((active,)) = event.body().deserialize::<(bool,)>() {
            update(app, SAVER, active);
        }
    }
    Ok(())
}

pub(super) fn observe(app: &tauri::AppHandle) -> anyhow::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        let handle = app.clone();
        window
            .gtk_window()?
            .connect_window_state_event(move |_, event| {
                let mask = gtk::gdk::WindowState::ICONIFIED | gtk::gdk::WindowState::WITHDRAWN;
                if event.changed_mask().intersects(mask) {
                    update(
                        &handle,
                        MINIMIZED,
                        event.new_window_state().intersects(mask),
                    );
                }
                gtk::glib::Propagation::Proceed
            });
    }
    for source in [SLEEP, LOCKED, SAVER] {
        let handle = app.clone();
        let shutdown = app.state::<crate::host::Host>().gateway.shutdown.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::select! {
                    _=shutdown.cancelled()=>break,
                    _=async{
                        match source{
                            SLEEP=>watch_sleep(&handle).await,
                            LOCKED=>watch_lock(&handle).await,
                            _=>watch_saver(&handle).await,
                        }
                    }=>{}
                }
                tokio::select! {
                    _=shutdown.cancelled()=>break,
                    _=tokio::time::sleep(std::time::Duration::from_secs(30))=>{}
                }
            }
        });
    }
    Ok(())
}
