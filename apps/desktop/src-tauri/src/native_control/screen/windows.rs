//! Windows Graphics Capture uses only the monitor named in the local
//! approval. The process never elevates or switches input desktops.
use super::{Event, Held, Size, Surface};
use crate::native_control::windows_session;
use anyhow::{Context, Result, ensure};
use windows::{
    Graphics::Capture::GraphicsCaptureSession,
    Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize},
};
use windows_sys::Win32::{
    Foundation::POINT,
    Graphics::Gdi::*,
    UI::{HiDpi::*, WindowsAndMessaging::*},
};

#[path = "graphics_capture.rs"]
mod graphics_capture;
#[path = "windows_input.rs"]
mod input;

#[derive(PartialEq)]
struct Display {
    device: [u16; 32],
    id: [u16; 128],
    origin: (i32, i32),
    size: Size,
    dpi: (u32, u32),
    orientation: u32,
    desktop: (i32, i32, i32, i32),
}
impl Display {
    fn read(monitor: HMONITOR) -> Result<Self> {
        ensure!(!monitor.is_null() && windows_session::unlocked());
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
        let mut mode = DEVMODEW {
            dmSize: size_of::<DEVMODEW>() as u16,
            ..Default::default()
        };
        let mut panel = DISPLAY_DEVICEW {
            cb: size_of::<DISPLAY_DEVICEW>() as u32,
            ..Default::default()
        };
        let mut dpi = (0, 0);
        // SAFETY: the monitor was returned by User32. All output structures
        // have their native sizes. EnumDisplaySettings returns display mode data.
        unsafe {
            ensure!(GetMonitorInfoW(monitor, &mut info.monitorInfo) != 0);
            let name = info.szDevice.as_ptr();
            ensure!(EnumDisplaySettingsW(name, ENUM_CURRENT_SETTINGS, &mut mode) != 0);
            ensure!(EnumDisplayDevicesW(name, 0, &mut panel, 0) != 0);
            ensure!(GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi.0, &mut dpi.1) >= 0);
            let rect = info.monitorInfo.rcMonitor;
            let size = Size::new(
                (rect.right - rect.left).try_into()?,
                (rect.bottom - rect.top).try_into()?,
            )?;
            ensure!(
                mode.dmPelsWidth == u32::from(size.width)
                    && mode.dmPelsHeight == u32::from(size.height)
            );
            Ok(Self {
                device: info.szDevice,
                id: panel.DeviceID,
                origin: (rect.left, rect.top),
                size,
                dpi,
                orientation: mode.Anonymous1.Anonymous2.dmDisplayOrientation,
                desktop: (
                    GetSystemMetrics(SM_XVIRTUALSCREEN),
                    GetSystemMetrics(SM_YVIRTUALSCREEN),
                    GetSystemMetrics(SM_CXVIRTUALSCREEN),
                    GetSystemMetrics(SM_CYVIRTUALSCREEN),
                ),
            })
        }
    }
    fn point(&self, x: u16, y: u16) -> Result<POINT> {
        ensure!(x < self.size.width && y < self.size.height);
        Ok(POINT {
            x: self.origin.0 + i32::from(x),
            y: self.origin.1 + i32::from(y),
        })
    }
}
fn cursor() -> Result<POINT> {
    let mut p = POINT::default();
    // SAFETY: pointer to a live output structure.
    ensure!(unsafe { GetCursorPos(&mut p) } != 0);
    Ok(p)
}
struct Screen {
    label: String,
    monitor: HMONITOR,
    display: Display,
    capture: Option<graphics_capture::Capture>,
}
pub(super) fn select() -> Result<Box<dyn Surface>> {
    // SAFETY: this worker owns its COM apartment and has no UI thread.
    // Use physical desktop coordinates even on mixed-DPI displays.
    let monitor = unsafe {
        RoInitialize(RO_INIT_MULTITHREADED)?;
        ensure!(GraphicsCaptureSession::IsSupported()?);
        ensure!(
            !SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2).is_null()
        );
        MonitorFromPoint(cursor()?, MONITOR_DEFAULTTONULL)
    };
    let display = Display::read(monitor)?;
    let n = display
        .device
        .iter()
        .position(|&c| c == 0)
        .context("Invalid monitor name")?;
    let name = String::from_utf16(&display.device[..n])?;
    let label = format!(
        "{name} · {} × {} · ({}, {})",
        display.size.width, display.size.height, display.origin.0, display.origin.1
    );
    Ok(Box::new(Screen {
        monitor,
        display,
        label,
        capture: None,
    }))
}

impl Screen {
    fn current(&self) -> Result<()> {
        ensure!(self.display == Display::read(self.monitor)?);
        if let Some(c) = &self.capture {
            c.current()?;
        }
        Ok(())
    }
}
impl Surface for Screen {
    fn label(&self) -> &str {
        &self.label
    }
    fn start(&mut self, input: bool) -> Result<(Size, bool)> {
        self.current()?;
        self.capture = Some(graphics_capture::Capture::new(
            self.monitor,
            self.display.size,
        )?);
        Ok((self.display.size, input))
    }
    fn capture(&mut self) -> Result<Option<Vec<u8>>> {
        self.current()?;
        let frame = self
            .capture
            .as_mut()
            .context("No capture session")?
            .frame()?;
        self.current()?;
        Ok(frame)
    }
    fn dispatch(&mut self, event: Event) -> Result<()> {
        self.current()?;
        // SAFETY: these HWNDs are used only to resolve and compare the
        // current target. SendInput itself also enforces UIPI at delivery.
        unsafe {
            let foreground = GetForegroundWindow();
            match event {
                Event::Key(_, _) => {
                    ensure!(MonitorFromWindow(foreground, MONITOR_DEFAULTTONULL) == self.monitor);
                    let _owner = windows_session::process(foreground)?;
                    ensure!(GetForegroundWindow() == foreground);
                    input::emit(event, Some(&self.display))
                }
                Event::Button(_, _) | Event::Move(_, _) => {
                    let p = if let Event::Move(x, y) = event {
                        self.display.point(x, y)?
                    } else {
                        cursor()?
                    };
                    ensure!(MonitorFromPoint(p, MONITOR_DEFAULTTONULL) == self.monitor);
                    let target = WindowFromPoint(p);
                    let _owner = windows_session::process(target)?;
                    ensure!(WindowFromPoint(p) == target);
                    input::emit(event, Some(&self.display))
                }
            }
        }
    }
    fn release(&mut self, event: Event) {
        if windows_session::unlocked() {
            let _ = input::emit(event, None);
        }
    }
}
pub(super) fn cleanup(held: Held) {
    if windows_session::unlocked() {
        for event in held.releases() {
            let _ = input::emit(event, None);
        }
    }
}
