//! GNOME 46 has a custom shortcuts service but no GlobalShortcuts portal.
//! The fixed command can only stop this session. No display, account data
//! or capability grant is exposed on the session bus.
use super::Listener;
use crate::{cua_guard, host::Host, native_control::prompt, power};
use anyhow::{Context, Result, ensure};
use gtk::gio::{self, Settings, SettingsSchemaSource, prelude::*};
use std::{path::Path, sync::atomic::Ordering, time::Duration};
use tauri::Manager;
use tokio::{sync::mpsc, time::timeout};
use zbus::{Connection, Proxy, fdo::DBusProxy};

const MEDIA: &str = "org.gnome.SettingsDaemon.MediaKeys";
const SHELL: &str = "org.gnome.Shell";
const KEYS: &str = "org.gnome.settings-daemon.plugins.media-keys";
const CUSTOM: &str = "org.gnome.settings-daemon.plugins.media-keys.custom-keybinding";
const LIST: &str = "custom-keybindings";
const ENTRY: &str =
    "/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/ngertiin-stop/";
const NAME: &str = "Ngertiin · Stop remote control";
const KEY: &str = "<Control><Shift>F9";
const SERVICE: &str = "in.ngertiin.desktop.Emergency";
const OBJECT: &str = "/in/ngertiin/desktop/Emergency";
const COMMAND: &str = "/usr/bin/gdbus call --session --dest in.ngertiin.desktop.Emergency --object-path /in/ngertiin/desktop/Emergency --method in.ngertiin.desktop.Emergency.Stop";

async fn owners(bus: &Connection) -> Result<(String, String)> {
    let proxy = DBusProxy::new(bus).await?;
    Ok((
        proxy.get_name_owner(MEDIA.try_into()?).await?.to_string(),
        proxy.get_name_owner(SHELL.try_into()?).await?.to_string(),
    ))
}

async fn supported() -> Result<()> {
    ensure!(
        std::env::var("XDG_CURRENT_DESKTOP")
            .is_ok_and(|v| v.split(':').any(|s| s.eq_ignore_ascii_case("gnome")))
    );
    ensure!(Path::new("/usr/bin/gdbus").is_file());
    let bus = Connection::session().await?;
    owners(&bus).await?;
    let proxy = Proxy::new(
        &bus,
        "org.freedesktop.portal.Desktop",
        "/org/freedesktop/portal/desktop",
        "org.freedesktop.DBus.Introspectable",
    )
    .await?;
    let xml: String = proxy.call("Introspect", &()).await?;
    // A denied or cancelled portal request must remain denied.
    ensure!(!xml.contains("org.freedesktop.portal.GlobalShortcuts"));
    Ok(())
}

pub(super) async fn only_custom_shortcuts() -> bool {
    matches!(
        timeout(Duration::from_secs(3), supported()).await,
        Ok(Ok(()))
    )
}

struct Stop(mpsc::Sender<()>);

#[zbus::interface(name = "in.ngertiin.desktop.Emergency")]
impl Stop {
    fn stop(&self) {
        let _ = self.0.try_send(());
    }
}

fn conflicts(binding: &str) -> bool {
    let key = binding
        .to_ascii_lowercase()
        .replace("<primary>", "<control>")
        .replace("<ctrl>", "<control>");
    key == "<control><shift>f9" || key == "<shift><control>f9"
}

struct Entry {
    owned: bool,
    list: Settings,
    item: Settings,
}

impl Entry {
    fn paths(&self) -> Vec<String> {
        self.list.strv(LIST).iter().map(|v| v.to_string()).collect()
    }

    fn matches(&self) -> bool {
        self.item.string("command") == COMMAND
            && self.item.string("name") == NAME
            && self.item.string("binding") == KEY
    }
    fn valid(&self) -> bool {
        let paths = self.paths();
        self.matches() && paths.iter().any(|path| path == ENTRY) && self.available(&paths)
    }

    fn available(&self, paths: &[String]) -> bool {
        let Some(schema) = self.item.settings_schema() else {
            return false;
        };
        paths.iter().filter(|p| p.as_str() != ENTRY).all(|path| {
            // Never pass unvalidated custom paths to GSettings.
            if !path.starts_with('/') || !path.ends_with('/') || path.contains("//") {
                return false;
            }
            let other = Settings::new_full(&schema, None::<&gio::SettingsBackend>, Some(path));
            !conflicts(&other.string("binding"))
        })
    }

    fn register() -> Result<Self> {
        let source = SettingsSchemaSource::default().context("No GNOME settings")?;
        let keys = source.lookup(KEYS, true).context("No shortcut service")?;
        let custom = source
            .lookup(CUSTOM, true)
            .context("No custom shortcut support")?;
        ensure!(
            keys.has_key(LIST)
                && ["command", "binding", "name"]
                    .iter()
                    .all(|name| custom.has_key(name))
        );
        let list = Settings::new_full(&keys, None::<&gio::SettingsBackend>, None);
        let item = Settings::new_full(&custom, None::<&gio::SettingsBackend>, Some(ENTRY));
        ensure!(
            list.is_writable(LIST)
                && ["command", "binding", "name"]
                    .iter()
                    .all(|name| item.is_writable(name))
        );
        let mut entry = Self {
            list,
            item,
            owned: false,
        };
        // Never replace an entry edited by the user or another program.
        let mut entries = entry.paths();
        ensure!(entry.available(&entries));
        entry.item.delay();
        if entries.iter().any(|p| p == ENTRY) {
            ensure!(entry.matches());
            entry.owned = true;
            return Ok(entry);
        }
        ensure!(
            ["command", "binding", "name"]
                .iter()
                .all(|name| entry.item.user_value(name).is_none())
        );
        entry.owned = true;
        entry.item.set_string("name", NAME)?;
        entry.item.set_string("binding", KEY)?;
        entry.item.set_string("command", COMMAND)?;
        entry.item.apply();
        ensure!(entries == entry.paths());
        entries.push(ENTRY.into());
        entry
            .list
            .set_strv(LIST, entries.iter().map(String::as_str).collect::<Vec<_>>())?;
        Settings::sync();
        ensure!(entry.valid());
        Ok(entry)
    }
}

impl Drop for Entry {
    fn drop(&mut self) {
        if !self.owned || !self.matches() {
            return;
        }
        let mut paths = self.paths();
        if paths.iter().any(|path| path == ENTRY) {
            paths.retain(|p| p != ENTRY);
            if self
                .list
                .set_strv(LIST, paths.iter().map(String::as_str).collect::<Vec<_>>())
                .is_err()
            {
                return;
            }
        }
        self.item.reset("binding");
        self.item.reset("command");
        self.item.reset("name");
        self.item.apply();
        Settings::sync();
    }
}

struct Shortcut {
    // Remove only our entry before releasing the well-known bus name.
    entry: Entry,
    bus: Connection,
    owners: (String, String),
    keys: mpsc::Receiver<()>,
}

impl Shortcut {
    async fn open() -> Result<Self> {
        let (tx, keys) = mpsc::channel(1);
        let bus = zbus::connection::Builder::session()?
            .serve_at(OBJECT, Stop(tx))?
            .build()
            .await?;
        let owners = owners(&bus).await?;
        let reply = bus
            .request_name_with_flags(SERVICE, zbus::fdo::RequestNameFlags::DoNotQueue.into())
            .await?;
        ensure!(reply == zbus::fdo::RequestNameReply::PrimaryOwner);
        Ok(Self {
            bus,
            owners,
            keys,
            entry: Entry::register()?,
        })
    }
    async fn valid(&self) -> Result<()> {
        ensure!(self.entry.valid());
        ensure!(timeout(Duration::from_secs(1), owners(&self.bus)).await?? == self.owners);
        Ok(())
    }
    async fn press(&mut self) -> Result<()> {
        loop {
            tokio::select! {
                biased;
                key=self.keys.recv()=>{key.context("The shortcut listener closed")?;return Ok(());}
                _=tokio::time::sleep(Duration::from_millis(400))=>self.valid().await?,
            }
        }
    }
}

pub(super) async fn listen(listener: &mut Listener) -> Result<()> {
    let stop = listener.stop.clone();
    tokio::select! {
        biased;
        _=stop.cancelled()=>Ok(()),
        result=register(listener)=>result,
    }
}

async fn register(listener: &mut Listener) -> Result<()> {
    let app = listener.app.clone();
    let indonesian = app
        .state::<Host>()
        .gateway
        .cua
        .indonesian
        .load(Ordering::Acquire);
    let (setup, wait, confirm, add, tested, cancel) = if indonesian {
        (
            "Tambahkan Ctrl+Shift+F9 sebagai pintasan kustom GNOME untuk menghentikan kendali? Ngertiin akan menghapus pintasan ini saat kendali lokal dinonaktifkan. Setelah memilih Tambahkan, tekan pintasan untuk mengujinya.",
            "Beralihlah ke aplikasi lain dan tekan Ctrl+Shift+F9 dalam 30 detik. Kendali tetap nonaktif sampai pengujian berhasil.",
            "Ngertiin menerima sinyal berhenti. Konfirmasi hanya jika kamu sendiri baru menekan Ctrl+Shift+F9.",
            "Tambahkan",
            "Saya menekannya",
            "Batal",
        )
    } else {
        (
            "Add Ctrl+Shift+F9 to GNOME Custom Shortcuts to stop remote control? Ngertiin removes this shortcut when local control is turned off. After selecting Add, press the shortcut to test it.",
            "Switch to another app and press Ctrl+Shift+F9 within 30 seconds. Control stays off until the test succeeds.",
            "Ngertiin received a stop signal. Only confirm if you just pressed Ctrl+Shift+F9 yourself.",
            "Add",
            "I pressed it",
            "Cancel",
        )
    };
    let safe =
        || !power::inactive(&app) && !cua_guard::is_active(&app) && !listener.stop.is_cancelled();
    ensure!(safe());
    prompt::ask(&app, setup.into(), add, cancel).await?;
    ensure!(safe());
    let mut shortcut = Shortcut::open().await?;
    tokio::select! {
        _=prompt::ask(&app,wait.into(),"",cancel)=>return Ok(()),
        press=timeout(Duration::from_secs(30),shortcut.press())=>press??,
    }
    ensure!(safe());
    prompt::ask(&app, confirm.into(), tested, cancel).await?;
    shortcut.valid().await?;
    ensure!(safe());
    listener.bound("Ctrl+Shift+F9".into());
    loop {
        shortcut.press().await?;
        listener.trigger();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equivalent_gnome_accelerators_conflict() {
        for binding in [KEY, "<Shift><Primary>F9", "<ctrl><shift>f9"] {
            assert!(conflicts(binding));
        }
        assert!(!conflicts("<ctrl>F9"));
        assert!(!conflicts("<Alt><Ctrl><Shift>F9"));
    }

    #[tokio::test]
    #[ignore = "Requires a private GNOME 46 session with isolated dconf and a real key press."]
    async fn gnome_custom_shortcut_on_nested_shell() -> Result<()> {
        ensure!(std::env::var("NGERTIIN_TEST_SESSION").as_deref() == Ok("1"));
        ensure!(std::env::var("WAYLAND_DISPLAY").as_deref() == Ok("ngertiin-shell"));
        ensure!(only_custom_shortcuts().await);
        let list = Settings::new(KEYS);
        let before = list.strv(LIST);
        ensure!(!before.iter().any(|v| v == ENTRY));
        let mut shortcut = Shortcut::open().await?;
        shortcut.valid().await?;
        ensure!(Shortcut::open().await.is_err());
        eprintln!("Ready for the GNOME shortcut.");
        timeout(Duration::from_secs(20), shortcut.press()).await??;
        shortcut.valid().await?;
        let item = shortcut.entry.item.clone();
        item.set_string("binding", "<Shift>F8")?;
        item.apply();
        ensure!(shortcut.valid().await.is_err());
        item.set_string("binding", KEY)?;
        item.apply();
        drop(shortcut);
        ensure!(list.strv(LIST) == before);
        ensure!(item.user_value("command").is_none());
        Ok(())
    }
}
