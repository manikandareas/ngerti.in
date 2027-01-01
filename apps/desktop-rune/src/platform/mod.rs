use crate::{
    App, AppHandle, State,
    i18n::{self, tr},
    media, save_json,
};
use rune::{CloseResponse, OffscreenPlacement, PowerEvent, Tray, Tx, WindowPlacement};
use serde::{Deserialize, Serialize};
use std::{
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    sync::LazyLock,
    thread::JoinHandle,
    time::{Duration, Instant},
};

mod icons;
mod menu;
mod notifications;
mod tray;
mod windows;
pub use icons::icon_choices;
pub use menu::on_key;
pub(crate) use menu::reserved;
pub use notifications::{clear_notifications, disable_notifications, enable_notifications, notify};
pub(crate) use windows::new_window;

const APP_ID: &str = "in.ngertiin.rune.fixture";
const SAVE_DELAY: Duration = Duration::from_millis(250);

impl State {
    pub(crate) fn dialog_selection<T>(
        &mut self,
        result: Result<Option<T>, rune::FileDialogError>,
    ) -> Option<T> {
        result.unwrap_or_else(|_| {
            self.notice = tr("Could not open the file picker.").into();
            None
        })
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
struct Geometry {
    position: (i32, i32),
    size: (u32, u32),
    scale: f64,
    maximized: bool,
}

impl Geometry {
    fn placement(self) -> Option<WindowPlacement> {
        let scale = self.scale;
        if !(0.5..=8.).contains(&scale) || self.size.0 == 0 || self.size.1 == 0 {
            return None;
        }
        let pixels =
            |n: u32, min: f64| (f64::from(n).clamp(min * scale, 10000. * scale)).round() as u32;
        Some(WindowPlacement {
            position: self.position,
            content_size: (pixels(self.size.0, 720.), pixels(self.size.1, 500.)),
            scale,
            maximized: self.maximized,
            ..Default::default()
        })
    }
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct Preferences {
    geometry: Option<Geometry>,
    zoom: u16,
    icon: String,
    notifications: std::collections::BTreeSet<String>,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            geometry: None,
            zoom: 100,
            icon: "A".into(),
            notifications: Default::default(),
        }
    }
}

#[derive(Default)]
pub struct Platform {
    member: windows::Member,
    prefs: Preferences,
    path: Option<PathBuf>,
    save_at: Option<Instant>,
    saving: Option<JoinHandle<std::io::Result<()>>>,

    locked: bool,
    asleep: bool,
    inactive: bool,
    focused: bool,
    tray: Option<Tray>,
    tray_state: Option<tray::Status>,
    locale: usize,
    thumbnails: std::cell::OnceCell<Vec<rune::Pixels>>,
    alerts: notifications::Alerts,
}

impl Platform {
    pub fn zoom(&self) -> f32 {
        f32::from(self.prefs.zoom) / 100.
    }
    pub fn set_zoom(&mut self, percent: u16) {
        let zoom = percent.clamp(50, 200);
        if zoom != self.prefs.zoom {
            self.prefs.zoom = zoom;
            self.changed();
        }
    }
    pub(crate) fn foreground(&self) -> bool {
        self.focused && !self.suspended()
    }
    pub fn suspended(&self) -> bool {
        self.locked || self.inactive || self.asleep
    }
    fn changed(&mut self) {
        self.member.broadcast(&self.prefs);
        self.dirty();
    }
    fn dirty(&mut self) {
        if self.path.is_some() {
            self.save_at = Some(Instant::now() + SAVE_DELAY);
        }
    }
    fn place(&mut self, p: WindowPlacement) {
        if p.minimized || p.full_screen || p.content_size.0 == 0 || p.content_size.1 == 0 {
            return;
        }
        // A maximize must keep the last normal frame for the window's Restore action.
        let mut frame = Geometry {
            position: p.position,
            size: p.content_size,
            scale: p.scale,
            maximized: p.maximized,
        };
        if p.maximized {
            if let Some((position, size)) = p.restore {
                frame.position = position;
                frame.size = size;
            } else if let Some(saved) = self.prefs.geometry {
                frame = Geometry {
                    maximized: true,
                    ..saved
                };
            }
        }
        if frame.placement().is_some() && self.prefs.geometry != Some(frame) {
            self.prefs.geometry = Some(frame);
            self.changed();
        }
    }

    fn flush(&mut self, tx: &mut Tx, quitting: bool) -> bool {
        let Some(path) = &self.path else { return true };
        let mut ok = true;
        if let Some(worker) = &self.saving {
            if !quitting && !worker.is_finished() {
                tx.wake_after(SAVE_DELAY);
                return true;
            }
            ok = matches!(self.saving.take().unwrap().join(), Ok(Ok(())));
        }
        if let Some(at) = self.save_at {
            let delay = at.saturating_duration_since(Instant::now());
            if !quitting && !delay.is_zero() {
                tx.wake_after(delay);
                return ok;
            }
            self.save_at = None;
            if quitting {
                return save_json(path, &self.prefs).is_ok();
            }
            let (path, prefs) = (path.clone(), self.prefs.clone());
            self.saving = Some(std::thread::spawn(move || save_json(&path, &prefs)));
            tx.wake_after(SAVE_DELAY);
        }
        ok
    }
}

pub fn poll(s: &mut State, now: f64, tx: &mut Tx) -> bool {
    let connecting = s.poll_connection(tx);
    #[cfg(target_os = "linux")]
    crate::preview::poll(s, tx);
    if s.platform.locale != i18n::current() {
        s.platform.locale = i18n::current();
        s.platform.tray_state = None;
        if let Some(h) = &s.handle {
            let _ = h.set_menu(menu::items());
        }
    }
    if s.viewing_display()
        && (!s.on_surface(&crate::workspace::Surface::Computer)
            || s.nav.has_overlay()
            || s.nav.expanded)
    {
        s.disconnect_display();
    }
    s.poll_website_access(tx);
    notifications::sync(s);
    tray::sync(s, now, tx);
    let playing = crate::transcript::poll(s, tx) | media::poll(s, now, tx);
    if !s.platform.flush(tx, false) {
        s.notice = tr("Could not save desktop preferences.").into();
        return true;
    }
    playing || connecting
}

fn popup(s: &mut State, request: rune::PopupMenuRequest, tx: &mut Tx) {
    if s.platform.suspended() || s.preview.is_some() {
        tx.resolve_popup_menu(None);
    } else {
        s.popup = Some(request);
    }
}

fn clear_private_state(s: &mut State) {
    s.popup = None;
    s.disconnect_display();
    s.clear_website_access();
    s.clear_integration_key();
    s.clear_provider_key();
    s.clear_security();
}
fn power(s: &mut State, event: PowerEvent, tx: &mut Tx) {
    let was_suspended = s.platform.suspended();
    match event {
        PowerEvent::WillSleep => s.platform.asleep = true,
        PowerEvent::DidWake { user } => s.platform.asleep = !user,
        PowerEvent::ScreenLocked => s.platform.locked = true,
        PowerEvent::ScreenUnlocked => {
            s.platform.locked = false;
            s.platform.asleep = false;
        }
        PowerEvent::SessionInactive => s.platform.inactive = true,
        PowerEvent::SessionActive => s.platform.inactive = false,
        _ => return,
    }
    if s.platform.suspended() && !was_suspended {
        s.account.clear_dialogs();
        s.stop_code_streams();
        clear_private_state(s);
        // Remove scoped unread titles immediately, even when there is no visible window.
        tray::sync(s, 0., tx);
        s.save();
        s.media = None;
        s.transcript = Default::default();
        s.conversations.voice = None;
        s.preview = None;
        s.preview_address = Default::default();
        clear_notifications(s);
    } else if was_suspended && !s.platform.suspended() && !s.user.is_empty() {
        s.check_session();
    }
}

fn instance_id(root: Option<&Path>) -> String {
    let mut hash = DefaultHasher::new();
    root.and_then(|p| p.canonicalize().ok()).hash(&mut hash);
    // The Unix-domain socket also includes the runtime directory and Rune's prefix.
    format!("in.ng.r{:016x}", hash.finish())
}

#[cfg(unix)]
fn claim_profile(path: &Path) -> std::io::Result<std::fs::File> {
    // Rune permits unclaimed startup if the socket path exceeds sun_path.
    // The profile still needs exactly one writer. A directory lock survives
    // atomic preference replacements and is released even after a hard crash.
    let file = std::fs::File::open(path)?;
    file.try_lock()?;
    Ok(file)
}

fn configure(app: App<State>) -> App<State> {
    #[cfg(target_os = "macos")]
    let app = app.titlebar(rune::Titlebar::new(48.)).chrome(rune::Chrome {
        full_size_content: true,
        traffic_lights: Some((19., 24.)),
        drag_regions: true,
    });
    menu::items()
        .into_iter()
        .fold(
            app.tab_visits_controls(true)
                .on_popup_menu(popup)
                .on_key_capture(menu::capture)
                .on_key_up_capture(crate::conversations::release_ime)
                .app_menu_title("Ngertiin")
                .standard_menus(),
            App::menu_item,
        )
        .on_power(power)
        .on_focus(windows::focus)
}

pub fn run(mut app: App<State>, root: Option<&Path>) {
    let headless = rune::is_headless();
    #[cfg(unix)]
    let _profile_lock;
    if !headless {
        rune::set_app_id(APP_ID);
        if !rune::single_instance_with(
            &instance_id(root),
            rune::SingleInstanceOptions::new().macos_bundled(true),
        ) {
            return;
        }
        #[cfg(unix)]
        {
            let Ok(lock) = root.map(claim_profile).transpose() else {
                eprintln!("This desktop profile is in use or unavailable.");
                return;
            };
            _profile_lock = lock;
        }
        let path = root
            .filter(|root| crate::client::server::private_root(root).is_ok())
            .map(|root| root.join("rune-window.json"));
        let mut prefs: Preferences = path
            .as_ref()
            .filter(|path| {
                path.symlink_metadata()
                    .is_ok_and(|m| m.is_file() && m.len() <= 65536)
            })
            .and_then(|path| std::fs::read(path).ok())
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        prefs.zoom = prefs.zoom.clamp(50, 200);
        if let Some(saved) = prefs.geometry.and_then(Geometry::placement) {
            app = app
                .window_placement(saved)
                .offscreen_placement(OffscreenPlacement::ClampToNearest);
        }
        if icons::apply(&prefs.icon).is_err() {
            prefs.icon = "A".into();
        }
        app.handle().update(move |s, _| {
            s.platform.prefs = prefs;
            s.platform.path = path;
        });
        notifications::install(app.handle());
    }
    let handle = app.handle();
    let mut ready = false;
    configure(app)
        .keep_running()
        .on_ready(move |_| {
            // Rune calls on_ready again when a closed window is recreated.
            if std::mem::replace(&mut ready, true) {
                return;
            }
            let tray = tray::install(handle.clone());
            handle.update(move |s, _| {
                s.platform.tray = tray;
                notifications::check_permission(s);
                s.start();
            });
        })
        .on_placement(|s, placement, tx| {
            s.platform.place(placement);
            tx.wake_after(SAVE_DELAY);
            false
        })
        .on_close_request(|s, tx| {
            if !cfg!(target_os = "macos")
                && !s
                    .platform
                    .tray
                    .as_ref()
                    .is_some_and(|tray| tray.host_shown() == Some(true))
            {
                s.save();
                tx.minimize();
                return CloseResponse::Defer;
            }
            CloseResponse::Close
        })
        .on_close(|s, tx| {
            if s.preview
                .as_ref()
                .is_some_and(|v| v.belongs_to(tx.window_key()))
            {
                s.preview = None;
            }
            s.platform.focused = false;
            s.account.clear_dialogs();
            clear_private_state(s);
            s.media = None;
            s.transcript = Default::default();
            s.conversations.voice = None;
            s.save();
        })
        .on_open_args(|s, _, _| {
            if let Some(handle) = &s.handle {
                handle.open()
            }
        })
        .on_quit(|s, tx| {
            clear_notifications(s);
            s.save();
            crate::flush_writes();
            if !s.platform.flush(tx, true) {
                eprintln!("Failed to save desktop preferences.");
            }
        })
        .run();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    #[test]
    fn profile_lock_excludes_a_second_process_and_releases_on_drop() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let lock = claim_profile(&dir).unwrap();
        assert!(claim_profile(&dir).is_err());
        drop(lock);
        drop(claim_profile(&dir).unwrap());
        std::fs::remove_dir(dir).unwrap();
    }
    fn focused_workspace() -> State {
        State {
            user: "owner".into(),
            team: "north".into(),
            teams: vec![
                serde_json::json!({"id":"north"}),
                serde_json::json!({"id":"south"}),
            ],
            platform: Platform {
                focused: true,
                ..Default::default()
            },
            ..Default::default()
        }
    }

    #[test]
    fn team_change_clears_website_decisions_and_closes_a_held_viewer() -> anyhow::Result<()> {
        use std::io::Read;
        let mut state = focused_workspace();
        state.root = Some(std::env::temp_dir().join(uuid::Uuid::new_v4().to_string()));
        let ticket = state.seed_website_decision();
        let (_worker, mut peer) = state.hold_test_display()?;
        state.select_team("south".into());
        assert_eq!(state.team, "south");
        state.assert_website_decision_cleared(ticket);
        assert!(!state.viewing_display());
        assert_eq!(peer.read(&mut [0])?, 0);
        state.select_team("north".into());
        assert_eq!(state.team, "north");
        state.assert_website_decision_cleared(ticket);
        assert!(!state.viewing_display());
        Ok(())
    }

    #[test]
    fn power_transitions_do_not_restore_website_decisions_or_a_held_viewer() -> anyhow::Result<()> {
        use std::io::Read;
        for (suspend, resume) in [
            (PowerEvent::ScreenLocked, PowerEvent::ScreenUnlocked),
            (PowerEvent::WillSleep, PowerEvent::DidWake { user: true }),
            (
                PowerEvent::DidWake { user: false },
                PowerEvent::DidWake { user: true },
            ),
            (PowerEvent::SessionInactive, PowerEvent::SessionActive),
        ] {
            let mut rt = rune::Runtime::new(
                focused_workspace(),
                crate::view::render,
                (900., 600.),
                rune::Env::default(),
            );
            let ticket = rt.state.seed_website_decision();
            let (_worker, mut peer) = rt.state.hold_test_display()?;
            rt.update(|s, tx| power(s, suspend, tx));
            assert!(!rt.state.platform.foreground());
            assert!(!rt.state.viewing_display());
            rt.state.assert_website_decision_cleared(ticket);
            assert_eq!(peer.read(&mut [0])?, 0);
            if suspend == PowerEvent::WillSleep {
                rt.update(|s, tx| power(s, PowerEvent::DidWake { user: false }, tx));
                assert!(rt.state.platform.suspended());
                rt.state.assert_website_decision_cleared(ticket);
            }
            rt.update(|s, tx| power(s, resume, tx));
            assert!(rt.state.platform.foreground());
            rt.state.assert_website_decision_cleared(ticket);
            assert!(!rt.state.viewing_display());
        }
        Ok(())
    }

    #[test]
    fn screen_lock_survives_dark_wake_and_session_switch() {
        let mut rt = rune::Runtime::new(
            State::default(),
            crate::view::render,
            (720., 500.),
            rune::Env::default(),
        );
        for event in [
            PowerEvent::ScreenLocked,
            PowerEvent::WillSleep,
            PowerEvent::SessionInactive,
            PowerEvent::DidWake { user: false },
            PowerEvent::ScreenUnlocked,
            PowerEvent::SessionActive,
        ] {
            let locked = !matches!(event, PowerEvent::SessionActive);
            rt.update(|s, tx| power(s, event, tx));
            rt.frame(0.);
            assert_eq!(rt.state.platform.suspended(), locked);
            assert_eq!(rt.find("locked").is_some(), locked);
        }
    }
    #[test]
    fn restores_normal_geometry_across_native_window_states() {
        let mut platform = Platform::default();
        let normal = WindowPlacement {
            position: (-900, 210),
            content_size: (2560, 1800),
            scale: 2.,
            ..Default::default()
        };
        platform.place(normal);
        for change in [
            WindowPlacement {
                maximized: true,
                ..normal
            },
            WindowPlacement {
                full_screen: true,
                ..normal
            },
            WindowPlacement {
                minimized: true,
                ..normal
            },
        ] {
            platform.place(WindowPlacement {
                content_size: (3500, 2400),
                ..change
            });
        }
        let prefs: Preferences =
            serde_json::from_slice(&serde_json::to_vec(&platform.prefs).unwrap()).unwrap();
        let saved = prefs.geometry.unwrap();
        assert_eq!(
            saved.placement().unwrap(),
            WindowPlacement {
                maximized: true,
                ..normal
            }
        );
        assert_eq!(
            Geometry {
                size: (5, u32::MAX),
                ..saved
            }
            .placement()
            .unwrap()
            .content_size,
            (1440, 20000)
        );
        assert!(Geometry { scale: 0., ..saved }.placement().is_none());
    }
}
