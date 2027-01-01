//! Runs in a disposable child. Nothing accesses pixels until local consent.
//! The PipeWire remote or capture device and all of its input handles die
//! with this process, even when one of the native calls stops responding.
use super::{Input, Size, encode::Picture};
#[cfg(target_os = "linux")]
use crate::linux_portal::wayland;
use crate::native_control::worker::{input, report};
use anyhow::{Result, bail, ensure};
use std::{collections::BTreeSet, io::Write};

#[cfg(target_os = "linux")]
#[path = "portal.rs"]
mod portal;
#[cfg(windows)]
#[path = "windows.rs"]
mod windows;
#[cfg(target_os = "linux")]
#[path = "x11.rs"]
mod x11;

pub(super) trait Surface {
    fn label(&self) -> &str;
    fn start(&mut self, request_input: bool) -> Result<(Size, bool)>;
    /// Return the complete pinned source in top-down BGRA order. A source
    /// change, lost grant or secure desktop must return an error.
    fn capture(&mut self) -> Result<Option<Vec<u8>>>;
    fn dispatch(&mut self, event: Event) -> Result<()>;
    fn release(&mut self, event: Event);
}

#[derive(Clone, Copy, Debug)]
pub(super) enum Event {
    Key(u32, bool),
    Button(u8, bool),
    Move(u16, u16),
}

#[derive(Default, Clone, Debug)]
pub(super) struct Held {
    keys: BTreeSet<u32>,
    mask: u8,
}
impl Held {
    pub fn empty(&self) -> bool {
        self.keys.is_empty() && self.mask == 0
    }
    pub fn releases(&self) -> impl Iterator<Item = Event> + '_ {
        (0..3)
            .filter(|b| (self.mask & (1 << b)) != 0)
            .map(|b| Event::Button(b, false))
            .chain(self.keys.iter().rev().map(|key| Event::Key(*key, false)))
    }
    /// The parent retains the union of potentially pressed keys while a
    /// request is in flight. Commit releases only after the child's reply.
    pub fn prepare(&mut self, inputs: &[Input]) -> Result<Self> {
        let mut next = self.clone();
        for action in inputs {
            match *action {
                Input::Key { key, down: true } => {
                    self.keys.insert(key);
                    next.keys.insert(key);
                }
                Input::Key { key, down: false } => {
                    next.keys.remove(&key);
                }
                Input::Pointer { mask, .. } => {
                    self.mask |= mask & 7;
                    next.mask = mask & 7;
                }
            }
        }
        ensure!(self.keys.len() <= 128);
        Ok(next)
    }
}

struct Driver {
    surface: Box<dyn Surface>,
    held: Held,
}
impl Drop for Driver {
    fn drop(&mut self) {
        self.reset()
    }
}
impl Driver {
    fn reset(&mut self) {
        for event in self.held.releases() {
            self.surface.release(event)
        }
        self.held = Held::default();
    }
    fn send(&mut self, action: Input, picture: &Picture) -> Result<()> {
        match action {
            Input::Key { key, down } => {
                if down {
                    ensure!(self.held.keys.len() < 128);
                    self.held.keys.insert(key);
                } else if !self.held.keys.contains(&key) {
                    return Ok(());
                }
                self.surface.dispatch(Event::Key(key, down))?;
                if !down {
                    self.held.keys.remove(&key);
                }
            }
            Input::Pointer { x, y, mask } => {
                let (x, y) = picture.position(x, y)?;
                self.surface.dispatch(Event::Move(x, y))?;
                for button in 0..7 {
                    let flag = 1 << button;
                    if (self.held.mask ^ mask) & flag != 0 {
                        let down = mask & flag != 0;
                        if down {
                            self.held.mask |= flag;
                        }
                        self.surface.dispatch(Event::Button(button, down))?;
                        if !down {
                            self.held.mask &= !flag;
                        }
                    }
                }
            }
        }
        Ok(())
    }
}

pub(super) fn cleanup(held: Held) {
    #[cfg(target_os = "linux")]
    if !wayland() {
        x11::cleanup(held);
    }
    #[cfg(windows)]
    windows::cleanup(held);
}

fn select() -> Result<Box<dyn Surface>> {
    #[cfg(target_os = "linux")]
    if wayland() {
        portal::select()
    } else {
        x11::select()
    }
    #[cfg(windows)]
    windows::select()
}

pub(crate) fn probe() -> bool {
    select().is_ok()
}

pub(crate) fn run() -> Result<()> {
    let mut driver = Driver {
        surface: select()?,
        held: Held::default(),
    };
    report(driver.surface.label())?;
    let grant = input()?;
    let control = match &grant[..] {
        b"view" => false,
        b"interactive" => true,
        _ => bail!("No display grant"),
    };
    let (source, available) = driver.surface.start(control)?;
    let interactive = control && available;
    let mut picture = Picture::new(source);
    report(&serde_json::to_string(&(picture.size, interactive))?)?;
    loop {
        let bytes = input()?;
        match &bytes[..] {
            b"reset" => {
                driver.reset();
                report("ready")?;
            }
            b"end" => {
                driver.reset();
                return report("closed");
            }
            b"frame" | b"full" => {
                let frame = match driver.surface.capture()? {
                    Some(pixels) => picture.encode(pixels, bytes == b"full")?,
                    None if bytes == b"full" => picture.refresh()?,
                    None => Vec::new(),
                };
                let mut out = std::io::stdout().lock();
                out.write_all(&u32::try_from(frame.len())?.to_be_bytes())?;
                out.write_all(&frame)?;
                out.flush()?;
            }
            _ => {
                ensure!(interactive);
                let events: Vec<Input> = serde_json::from_slice(&bytes)?;
                ensure!(events.len() <= 128);
                for event in events {
                    driver.send(event, &picture)?;
                }
                report("ready")?;
            }
        }
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires an isolated nested Mutter session with the 1180x820 fixture monitor and editor"]
    fn nested_portal_editor() -> Result<()> {
        ensure!(std::env::var("NGERTIIN_TEST_SESSION").as_deref() == Ok("1"));
        ensure!(std::env::var("WAYLAND_DISPLAY").as_deref() == Ok("ngertiin-wayland"));
        let mut surface = portal::select()?;
        let control = std::env::var("NGERTIIN_TEST_PORTAL_INPUT").as_deref() == Ok("1");
        let view_only = std::env::var("NGERTIIN_TEST_PORTAL_VIEW_ONLY").as_deref() == Ok("1");
        let (size, input) = surface.start(control)?;
        ensure!(size == Size::new(1180, 820)? && input == (control && !view_only));
        let first = surface.capture()?.unwrap();
        let mut picture = Picture::new(size);
        let initial = picture.encode(first, true)?;
        ensure!(initial.len() > 1000);
        if input {
            surface.dispatch(Event::Move(156, 149))?;
            surface.dispatch(Event::Button(0, true))?;
            surface.dispatch(Event::Button(0, false))?;
            std::thread::sleep(std::time::Duration::from_millis(200));
            surface.dispatch(Event::Key(0x78, true))?;
            surface.dispatch(Event::Key(0x78, false))?;
            let mut changed = false;
            for _ in 0..35 {
                std::thread::sleep(std::time::Duration::from_millis(55));
                if let Some(next) = surface.capture()?
                    && !picture.encode(next, false)?.is_empty()
                {
                    changed = true;
                }
            }
            ensure!(changed);
        } else {
            ensure!(surface.dispatch(Event::Key(0x78, true)).is_err());
        }
        if std::env::var("NGERTIIN_TEST_PORTAL_REVOKE").as_deref() == Ok("1") {
            eprintln!("Revoke the active portal session now");
            let start = std::time::Instant::now();
            while surface.capture().is_ok() {
                ensure!(start.elapsed() < std::time::Duration::from_secs(60));
                std::thread::sleep(std::time::Duration::from_millis(30));
            }
            ensure!(surface.dispatch(Event::Key(0x78, true)).is_err());
            ensure!(surface.dispatch(Event::Move(156, 149)).is_err());
            ensure!(surface.capture().is_err());
        }
        Ok(())
    }
}

#[cfg(test)]
pub(in crate::native_control) fn test_disposable_screen(
    is_editor_focused: impl Fn() -> bool,
) -> Result<()> {
    use std::time::{Duration, Instant};
    ensure!(std::env::var("NGERTIIN_TEST_SESSION").as_deref() == Ok("1"));
    #[cfg(windows)]
    ensure!(std::env::var("RUNNER_ENVIRONMENT").as_deref() == Ok("github-hosted"));
    #[cfg(target_os = "linux")]
    ensure!(!wayland());
    let mut surface = select()?;
    let (source, control) = surface.start(true)?;
    ensure!(control);
    let mut picture = Picture::new(source);
    let start = Instant::now();
    let first = loop {
        if let Some(frame) = surface.capture()? {
            break frame;
        }
        ensure!(start.elapsed() < Duration::from_secs(12));
        std::thread::sleep(Duration::from_millis(40));
    };
    ensure!(first.iter().any(|&c| c != 0 && c != 255));
    ensure!(picture.encode(first, true)?.len() > 1000);
    ensure!(is_editor_focused());
    surface.dispatch(Event::Key(0x78, true))?;
    surface.dispatch(Event::Key(0x78, false))?;
    for _ in 0..60 {
        std::thread::sleep(Duration::from_millis(60));
        if let Some(frame) = surface.capture()?
            && !picture.encode(frame, false)?.is_empty()
        {
            return Ok(());
        }
    }
    bail!("The fixture edit did not change the captured display")
}
