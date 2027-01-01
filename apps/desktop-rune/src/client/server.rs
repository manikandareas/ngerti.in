//! Client-only profiles. Never share a session store or cached data between origins.
use super::*;
use crate::{
    State,
    design::{self, Palette, label},
    i18n::tr,
    save_json,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rune::{El, TextEdit, col, text_input};
use std::{fs, path::PathBuf, time::Instant};

#[derive(Default)]
pub struct Connection {
    pub home: Option<PathBuf>,
    pub address: TextEdit,
    pub(crate) retry: Option<Reconnect>,
}

pub(crate) struct Reconnect {
    started: Instant,
    next: Instant,
    delay: Duration,
}

impl Connection {
    // Only an origin check or a session read may be repeated at startup.
    // A login submission or message must always have its own explicit action.
    pub(crate) fn retry_after(&mut self, err: &anyhow::Error, now: Instant) -> bool {
        if !transport_failure(err) {
            self.retry = None;
            return false;
        }
        let attempt = self.retry.get_or_insert(Reconnect {
            started: now,
            next: now,
            delay: Duration::from_secs(1),
        });
        if now.duration_since(attempt.started) >= Duration::from_secs(120) {
            self.retry = None;
            return false;
        }
        attempt.next = now + attempt.delay;
        attempt.delay = (attempt.delay * 2).min(Duration::from_secs(6));
        true
    }
}

pub fn private_root(path: &Path) -> Result<()> {
    ensure!(
        path.is_absolute() && path.is_dir(),
        "Expected a private Rune directory"
    );
    desktop_core::profile::prepare_home(path)
}

fn directory(path: PathBuf) -> Result<PathBuf> {
    desktop_core::profile::prepare_home(&path)?;
    Ok(path)
}

fn origin(value: &str) -> Result<String> {
    let input = value.trim();
    let raw = input.strip_suffix('/').unwrap_or(input);
    desktop_core::server_origin(raw, desktop_core::OriginPolicy::Https)
        .context("Enter an HTTPS origin without a path or credentials")?;
    Ok(raw.into())
}

impl Connection {
    pub fn load() -> Result<Self> {
        let parent = if let Some(root) = std::env::var_os("NGERTIIN_RUNE_HOME") {
            PathBuf::from(root)
        } else {
            let home = std::env::home_dir().context("No application data directory")?;
            if cfg!(target_os = "macos") {
                home.join("Library/Application Support")
            } else if cfg!(windows) {
                std::env::var_os("LOCALAPPDATA")
                    .map(PathBuf::from)
                    .unwrap_or(home)
            } else {
                std::env::var_os("XDG_DATA_HOME")
                    .map(PathBuf::from)
                    .unwrap_or_else(|| home.join(".local/share"))
            }
        };
        ensure!(
            parent.is_absolute(),
            "The Rune home must be an absolute path"
        );
        let home = directory(parent.join("Ngertiin Rune"))?;
        let selected = fs::read(home.join("server.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<String>(&bytes).ok())
            .and_then(|text| origin(&text).ok())
            .unwrap_or_default();
        Ok(Self {
            home: Some(home),
            address: TextEdit::new(selected),
            retry: None,
        })
    }
}

fn profile(home: &Path, address: &str, ca: Option<&[u8]>) -> Result<(String, PathBuf)> {
    let mut hash = ring::digest::Context::new(&ring::digest::SHA256);
    hash.update(address.as_bytes());
    if let Some(ca) = ca {
        hash.update(&[0]);
        hash.update(ca);
    }
    let root = directory(home.join(URL_SAFE_NO_PAD.encode(hash.finish().as_ref())))?;
    let identity = root.join("profile.json");
    let uuid = match identity.symlink_metadata() {
        Ok(_) => desktop_core::profile::private_json::<String>(&identity)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let id = Uuid::new_v4().to_string();
            save_json(&identity, &id)?;
            id
        }
        Err(e) => return Err(e.into()),
    };
    Uuid::parse_str(&uuid)?;
    Ok((uuid, root))
}

pub(crate) fn remote(home: &Path, input: &str) -> Result<(Workspace, PathBuf)> {
    let address = origin(input)?;
    // Debug builds can use an explicit development CA on IPv4 loopback only.
    let local_ca = if cfg!(debug_assertions) && address.starts_with("https://127.0.0.1:") {
        std::env::var_os("NGERTIIN_RUNE_LOCAL_CA")
            .map(fs::read)
            .transpose()?
    } else {
        None
    };
    let (uuid, root) = profile(home, &address, local_ca.as_deref())?;
    let api = Workspace::connect(&address, local_ca.as_deref(), &uuid, false)?;
    ensure!(
        api.get("/auth/accounts")?.is_array(),
        "Invalid workspace response"
    );
    save_json(&home.join("server.json"), &address)?;
    Ok((api, root))
}

impl State {
    fn retry_connection(&mut self) {
        if self.busy || self.connection.retry.is_none() || !self.user.is_empty() {
            return;
        }
        if self.api.is_some() {
            self.restore();
        } else {
            self.start();
        }
    }

    pub(crate) fn poll_connection(&mut self, tx: &mut rune::Tx) -> bool {
        if self.busy || self.platform.suspended() {
            return false;
        }
        if let Some(attempt) = &self.connection.retry {
            let wait = attempt.next.saturating_duration_since(Instant::now());
            if wait.is_zero() {
                self.retry_connection();
                return true;
            }
            tx.wake_after(wait);
        }
        false
    }

    pub fn start(&mut self) {
        if self.busy || self.api.is_some() {
            return;
        }
        let Some(handle) = self.handle.clone() else {
            return;
        };
        let home = self.connection.home.clone();
        let fixture = self.root.clone();
        let address = self.connection.address.text.trim().to_owned();
        if home.is_some() && address.is_empty() {
            handle.update(|_, tx| tx.focus_when_shown("server-address", false));
            return;
        }
        if home.is_none() && fixture.is_none() {
            return;
        }
        let generation = self.generation;
        self.busy = true;
        self.notice.clear();
        std::thread::spawn(move || {
            let result = if let Some(home) = home {
                remote(&home, &address)
            } else {
                let root = fixture.unwrap();
                Workspace::open(&root).map(|api| (api, root))
            };
            handle.update(move |s, _| {
                if s.generation != generation {
                    return;
                }
                s.busy = false;
                match result {
                    Ok((api, root)) => {
                        s.root = Some(root);
                        s.api = Some(api);
                        s.restore();
                    }
                    Err(e) if s.connection.retry_after(&e, Instant::now()) => (),
                    Err(e) => s.notice = e.to_string(),
                }
            });
        });
    }

    pub fn change_server(&mut self) {
        if !self.user.is_empty() || self.busy || self.connection.home.is_none() {
            return;
        }
        self.reset_account();
        self.api = None;
        self.root = None;
        self.connection.retry = None;
        self.connection.address = TextEdit::default();
        self.start()
    }
}

pub fn reconnect(s: &State, p: &Palette) -> El {
    let origin = s
        .api
        .as_ref()
        .map_or_else(|| s.connection.address.text.trim(), Workspace::server_label);
    let mut form = col()
        .key("reconnect-workspace")
        .role("status")
        .w_full()
        .max_w(384.)
        .gap(12.)
        .child(p.login_artwork(false, false))
        .child(label(tr("Reconnecting…"), 26., 600., p.ink))
        .child(label(origin, 14., 400., p.secondary).wrap())
        .child(
            p.primary("Retry", !s.busy, State::retry_connection)
                .w_full(),
        );
    if s.connection.home.is_some() {
        form = form.child(
            p.button("Change server", State::change_server)
                .disabled(s.busy),
        );
    }
    col().w_full().grow(1.).window_drag().center().child(form)
}

pub fn chooser(s: &State, p: &Palette) -> El {
    let address = &s.connection.address;
    let invalid = !address.text.trim().is_empty() && origin(&address.text).is_err();
    let field = text_input(address, design::font(15., 400.))
        .key("server-address")
        .label(tr("Server address"))
        .single_line()
        .w_full()
        .h(42.)
        .px(12.)
        .py(9.)
        .placeholder("https://workspace.example.com", p.muted)
        .on_edit_opt(|s: &mut State| (!s.busy).then_some(&mut s.connection.address))
        .on_submit(|s: &mut State, _| s.start());
    let mut form = col()
        .key("server-selector")
        .role("form")
        .label(tr("Connect to server"))
        .w_full()
        .max_w(384.)
        .gap(12.)
        .child(p.login_artwork(false, false))
        .child(label(tr("Connect to server"), 26., 600., p.ink).wrap())
        .child(label(tr("Server address"), 14., 500., p.secondary))
        .child(p.field(field, invalid).fill(p.sheet));
    if invalid {
        form = form.child(
            label(
                tr("Enter an HTTPS origin without a path or credentials"),
                13.,
                400.,
                p.danger,
            )
            .wrap(),
        );
    }
    form = form.child(
        p.primary(
            if s.busy { "Connecting…" } else { "Connect" },
            !s.busy && !invalid && !address.text.trim().is_empty(),
            State::start,
        )
        .w_full(),
    );
    col()
        .w_full()
        .grow(1.)
        .min_h(0.)
        .window_drag()
        .scroll(rune::ScrollSpec {
            stick_bottom: false,
        })
        .child(col().w_full().grow(1.).center().padding(24.).child(form))
}

#[test]
fn startup_retries_only_connection_failures_for_a_bounded_time() {
    let now = Instant::now();
    let offline = anyhow::Error::from(std::io::Error::from(std::io::ErrorKind::ConnectionRefused));
    let mut server = Connection::default();
    assert!(server.retry_after(&offline, now));
    assert_eq!(
        server.retry.as_ref().unwrap().next,
        now + Duration::from_secs(1)
    );
    for offset in 1..10 {
        assert!(server.retry_after(&offline, now + Duration::from_secs(offset)));
    }
    assert_eq!(
        server.retry.as_ref().unwrap().next,
        now + Duration::from_secs(15)
    );
    assert!(!server.retry_after(&offline, now + Duration::from_secs(120)));
    assert!(server.retry.is_none());
    assert!(!server.retry_after(&anyhow::anyhow!("Wrong account"), now));
    assert!(server.retry.is_none());
}

#[test]
fn selected_server_has_its_own_private_profile_and_trust_scope() {
    let home = directory(std::env::temp_dir().join(Uuid::new_v4().to_string())).unwrap();
    let host = origin("https://example.test/").unwrap();
    for bad in [
        "http://example.test",
        "https://user@example.test",
        "https://example.test/?q=1",
        "https://example.test/path",
        "https://example.test#x",
        "file:///tmp",
    ] {
        assert!(origin(bad).is_err());
    }
    let first = profile(&home, &host, None).unwrap();
    assert_eq!(profile(&home, &host, None).unwrap(), first);
    assert_ne!(
        profile(&home, "https://second.test", None).unwrap().0,
        first.0
    );
    assert_ne!(
        profile(&home, &host, Some(b"local test trust")).unwrap().0,
        first.0
    );
    assert!(Workspace::validate_root(&first.1).is_err());
    fs::remove_dir_all(home).unwrap();
}
