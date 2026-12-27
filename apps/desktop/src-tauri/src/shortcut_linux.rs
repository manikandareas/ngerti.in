use super::*;
use anyhow::{Context, Result};
use ashpd::desktop::global_shortcuts::{GlobalShortcuts, NewShortcut, Shortcut};
use futures_util::StreamExt;
use x11rb::{
    connection::Connection,
    protocol::{
        Event,
        xproto::{ConnectionExt, GrabMode, ModMask},
    },
    rust_connection::RustConnection,
};
#[path = "gnome_shortcut.rs"]
mod gnome;

const ACTION: &str = "ngertiin-stop";
const F9: u32 = 0xffc6;

pub(super) fn session() -> &'static str {
    if std::env::var_os("WAYLAND_DISPLAY").is_some()
        || std::env::var("XDG_SESSION_TYPE").is_ok_and(|s| s == "wayland")
    {
        "wayland"
    } else {
        "x11"
    }
}

pub(super) fn listen(mut listener: Listener, ask: bool) {
    if session() == "wayland" {
        tauri::async_runtime::spawn(async move {
            if ask && gnome::only_custom_shortcuts().await {
                // GSettings is owned by this thread for the lifetime of the
                // binding. The desktop event loop stays free for consent.
                std::thread::spawn(move || {
                    let _ = tauri::async_runtime::block_on(gnome::listen(&mut listener));
                });
            } else {
                let _ = portal(&mut listener, ask).await;
            }
        });
    } else {
        std::thread::spawn(move || {
            if let Ok((connection, key)) = grab() {
                listener.bound("Ctrl+Shift+F9".into());
                let _ = events(&connection, key, &listener.stop, || listener.trigger());
            }
        });
    }
}

// Binding is all-or-nothing, including Caps Lock and Num Lock. Dropping this
// private connection releases successful partial grabs if another app owns one.
fn grab() -> Result<(RustConnection, u8)> {
    let (connection, _) = x11rb::connect(None)?;
    let setup = connection.setup();
    let key = stop_key(&connection)?;
    for screen in &setup.roots {
        for extra in [
            ModMask::default(),
            ModMask::LOCK,
            ModMask::M2,
            ModMask::LOCK | ModMask::M2,
        ] {
            connection
                .grab_key(
                    false,
                    screen.root,
                    ModMask::CONTROL | ModMask::SHIFT | extra,
                    key,
                    GrabMode::ASYNC,
                    GrabMode::ASYNC,
                )?
                .check()?;
        }
    }
    connection.flush()?;
    Ok((connection, key))
}

// XKB can emit MappingNotify when the device changes even though the
// binding remains valid (including the first XTEST key on a fresh display).
fn stop_key(connection: &RustConnection) -> Result<u8> {
    let setup = connection.setup();
    let count = setup.max_keycode - setup.min_keycode + 1;
    let map = connection
        .get_keyboard_mapping(setup.min_keycode, count)?
        .reply()?;
    let width = usize::from(map.keysyms_per_keycode);
    anyhow::ensure!(width > 0);
    let modifiers = connection.get_modifier_mapping()?.reply()?;
    let group = modifiers.keycodes.len() / 8;
    for (index, symbols) in [(0, [0xffe1, 0xffe2]), (2, [0xffe3, 0xffe4])] {
        anyhow::ensure!(
            modifiers.keycodes[index * group..(index + 1) * group]
                .iter()
                .any(|code| {
                    code.checked_sub(setup.min_keycode)
                        .and_then(|i| map.keysyms.get(usize::from(i) * width))
                        .is_some_and(|s| symbols.contains(s))
                }),
            "The shortcut modifiers changed"
        );
    }
    let index = map
        .keysyms
        .chunks(width)
        .position(|row| row.first() == Some(&F9))
        .context("No F9 key")?;
    Ok(setup.min_keycode + u8::try_from(index)?)
}

fn events(
    connection: &RustConnection,
    key: u8,
    stop: &CancellationToken,
    trigger: impl Fn(),
) -> Result<()> {
    use std::os::fd::AsRawFd;
    let mut socket = libc::pollfd {
        fd: connection.stream().as_raw_fd(),
        events: libc::POLLIN,
        revents: 0,
    };
    while !stop.is_cancelled() {
        while let Some(event) = connection.poll_for_event()? {
            match event {
                Event::KeyPress(e) if e.detail == key => trigger(),
                Event::MappingNotify(_) if stop_key(connection)? != key => return Ok(()),
                _ => {}
            }
        }
        // SAFETY: the X11 connection owns the fd for this loop and the slice
        // contains precisely one initialized pollfd.
        if unsafe { libc::poll(&mut socket, 1, 160) } < 0
            && std::io::Error::last_os_error().kind() != std::io::ErrorKind::Interrupted
        {
            break;
        }
    }
    Ok(())
}

fn trigger_name(shortcuts: &[Shortcut]) -> Option<String> {
    let trigger = shortcuts
        .iter()
        .find(|s| s.id() == ACTION)?
        .trigger_description()
        .trim();
    (!trigger.is_empty()
        && !trigger.eq_ignore_ascii_case("disabled")
        && !trigger.chars().any(char::is_control))
    .then(|| shortcut_label(trigger))
}

// GNOME can return a complete localized instruction containing a GTK
// accelerator. Settings and the HUD already supply their own instruction.
fn shortcut_label(trigger: &str) -> String {
    let Some((_, keys)) = trigger.split_once('<') else {
        return trigger.strip_prefix("Press ").unwrap_or(trigger).to_owned();
    };
    let mut parts = keys.split('>');
    let key = parts.next_back().unwrap_or_default();
    if key.is_empty() || !key.chars().all(|ch| ch.is_alphanumeric() || ch == '_') {
        return trigger.to_owned();
    }
    let mut label = Vec::new();
    for modifier in parts {
        label.push(match modifier.trim_start_matches('<') {
            "Control" | "Ctrl" | "Primary" => "Ctrl",
            "Shift" => "Shift",
            "Alt" => "Alt",
            "Super" => "Super",
            "Meta" => "Meta",
            _ => return trigger.to_owned(),
        });
    }
    if label.is_empty() {
        return trigger.to_owned();
    }
    label.push(key);
    label.join("+")
}

async fn portal(listener: &mut Listener, ask: bool) -> Result<()> {
    let stop = listener.stop.clone();
    crate::linux_portal::register().await;
    let portal = GlobalShortcuts::new().await?;
    let session = portal.create_session().await?;
    let result = tokio::select! {
        _=stop.cancelled()=>Ok(()),
        result=async {
            let path: String = serde_json::from_value(serde_json::to_value(&session)?)?;
            let mut activated = portal.receive_activated().await?;
            let mut changed = portal.receive_shortcuts_changed().await?;
            let mut closed = session.receive_closed().await?;
            let saved = portal.list_shortcuts(&session).await?.response()?;
            if !ask && trigger_name(saved.shortcuts()).is_none() {
                return Ok(());
            }
            let shortcut = NewShortcut::new(ACTION, "Stop remote control in Ngertiin")
                .preferred_trigger("CTRL+SHIFT+F9");
            let granted = portal
                .bind_shortcuts(&session, &[shortcut], None)
                .await?
                .response()?;
            let key = trigger_name(granted.shortcuts())
                .filter(|s| !s.is_empty())
                .context("No binding")?;
            listener.bound(key);
            loop {
                tokio::select! {
                    event=activated.next()=>{
                        let Some(event)=event else{break};
                        if event.session_handle().as_str()==path && event.shortcut_id()==ACTION{
                            listener.trigger();
                        }
                    }
                    update=changed.next()=>{
                        let Some(update)=update else{break};
                        if update.session_handle().as_str()!=path{continue}
                        let Some(key)=trigger_name(update.shortcuts()).filter(|s|!s.is_empty()) else{break};
                        listener.bound(key);
                    }
                    _=closed.next()=>break,
                }
            }
        Ok(())
        }=>result,
    };
    let _ = session.close().await;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use x11rb::protocol::{
        xproto::{KEY_PRESS_EVENT, KEY_RELEASE_EVENT},
        xtest::ConnectionExt as _,
    };

    #[test]
    fn portal_label_preserves_the_actual_key_without_a_second_instruction() {
        assert_eq!(shortcut_label("Press <Shift><Control>F9"), "Shift+Ctrl+F9");
        assert_eq!(shortcut_label("Tekan <Super>F11"), "Super+F11");
        assert_eq!(shortcut_label("Meta+K"), "Meta+K");
        assert_eq!(shortcut_label("Press F11"), "F11");
        assert_eq!(shortcut_label("<Hyper>F9"), "<Hyper>F9");
    }

    // Run only on the private test server. This exercises a competing X client
    // and real XTEST delivery, without touching a developer's keyboard.
    #[test]
    #[ignore = "requires a disposable Xvfb display"]
    fn x11_hotkey_conflict_and_release() -> Result<()> {
        assert_eq!(std::env::var("NGERTIIN_TEST_X11").as_deref(), Ok("1"));
        let (connection, key) = grab()?;
        assert!(grab().is_err());
        let (second, _) = x11rb::connect(None)?;
        let setup = second.setup();
        let map = second
            .get_keyboard_mapping(setup.min_keycode, setup.max_keycode - setup.min_keycode + 1)?
            .reply()?;
        let find = |symbol| {
            setup.min_keycode
                + map
                    .keysyms
                    .chunks(usize::from(map.keysyms_per_keycode))
                    .position(|row| row.first() == Some(&symbol))
                    .unwrap() as u8
        };
        let keys = [find(0xffe3), find(0xffe1), key];
        for code in keys {
            second
                .xtest_fake_input(KEY_PRESS_EVENT, code, 0, 0, 0, 0, 0)?
                .check()?;
        }
        for code in keys.into_iter().rev() {
            second
                .xtest_fake_input(KEY_RELEASE_EVENT, code, 0, 0, 0, 0, 0)?
                .check()?;
        }
        let stop = CancellationToken::new();
        let timer = stop.clone();
        let expired = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(2));
            timer.cancel();
        });
        let calls = std::cell::Cell::new(0);
        events(&connection, key, &stop, || {
            calls.set(calls.get() + 1);
            stop.cancel();
        })?;
        assert_eq!(calls.get(), 1);
        drop(connection);
        drop(grab()?);
        expired.join().unwrap();
        Ok(())
    }
}
