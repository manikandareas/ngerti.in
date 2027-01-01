//! Wayland always goes through the desktop portal. No saved grant, bare
//! PipeWire node, XWayland input or compositor-specific shell extension.
use super::{Event, Size, Surface};
use anyhow::{Context, Result, bail, ensure};
use ashpd::desktop::{
    PersistMode, Session,
    remote_desktop::{Axis, DeviceType, KeyState, RemoteDesktop},
    screencast::{CursorMode, Screencast, SourceType, Stream},
};
use futures_util::{FutureExt, StreamExt, stream::LocalBoxStream};
use std::{
    ffi::{c_int, c_void},
    os::fd::{AsRawFd, OwnedFd},
    ptr::NonNull,
};
use tokio::runtime::{Builder, Runtime};

unsafe extern "C" {
    fn ng_pw_available() -> c_int;
    fn ng_pw_open(fd: c_int, node: u32) -> *mut c_void;
    fn ng_pw_close(handle: *mut c_void);
    fn ng_pw_current(handle: *mut c_void) -> c_int;
    fn ng_pw_read(
        handle: *mut c_void,
        pixels: *mut *mut u8,
        width: *mut c_int,
        height: *mut c_int,
    ) -> c_int;
    fn ng_pw_free(pixels: *mut u8);
}

struct Pipe {
    handle: NonNull<c_void>,
    _fd: OwnedFd,
}
impl Drop for Pipe {
    fn drop(&mut self) {
        // SAFETY: sole owner, called before closing the portal remote.
        unsafe {
            ng_pw_close(self.handle.as_ptr());
        }
    }
}
impl Pipe {
    fn open(fd: OwnedFd, node: u32) -> Result<Self> {
        // SAFETY: the borrowed remote lives through the whole pipeline.
        let handle = NonNull::new(unsafe { ng_pw_open(fd.as_raw_fd(), node) })
            .context("Could not open the selected source")?;
        Ok(Self { handle, _fd: fd })
    }
    fn current(&self) -> bool {
        // SAFETY: this worker is the only client of its live pipeline.
        unsafe { ng_pw_current(self.handle.as_ptr()) != 0 }
    }
    fn next(&mut self) -> Result<Option<(Size, Vec<u8>)>> {
        let (mut pixels, mut w, mut h) = (std::ptr::null_mut(), 0, 0);
        // SAFETY: the output variables live through the call. The bridge
        // returns one owned allocation of exactly w*h*4 bytes on success.
        unsafe {
            match ng_pw_read(self.handle.as_ptr(), &mut pixels, &mut w, &mut h) {
                0 => Ok(None),
                1 if !pixels.is_null() => {
                    let frame = (|| -> Result<_> {
                        let size = Size::new(w.try_into()?, h.try_into()?)?;
                        let data = std::slice::from_raw_parts(pixels, size.bytes()).to_vec();
                        Ok((size, data))
                    })();
                    ng_pw_free(pixels);
                    frame.map(Some)
                }
                _ => bail!("Screen sharing ended"),
            }
        }
    }
}

type Remote = RemoteDesktop<'static>;
type Cast = Screencast<'static>;
type RemoteSession = Session<'static, Remote>;
enum Grant {
    View(Session<'static, Cast>),
    Interactive(Remote, RemoteSession),
}
struct Source {
    pipe: Pipe,
    grant: Grant,
    closed: LocalBoxStream<'static, ()>,
    stream: Stream,
    size: Size,
    interactive: bool,
    initial: Option<Vec<u8>>,
}
struct Portal {
    rt: Runtime,
    cast: Cast,
    source: Option<Source>,
}

pub(super) fn select() -> Result<Box<dyn Surface>> {
    // SAFETY: only probes the installed GStreamer factories, in the worker.
    ensure!(unsafe { ng_pw_available() != 0 });
    let rt = Builder::new_current_thread().enable_all().build()?;
    rt.block_on(crate::linux_portal::register());
    let cast = rt.block_on(Screencast::new())?;
    ensure!(
        rt.block_on(cast.available_source_types())?
            .contains(SourceType::Monitor)
    );
    Ok(Box::new(Portal {
        rt,
        cast,
        source: None,
    }))
}

impl Source {
    fn current(&mut self) -> Result<()> {
        ensure!(
            self.closed.next().now_or_never().is_none() && self.pipe.current(),
            "Screen sharing ended"
        );
        Ok(())
    }
    fn capture(&mut self) -> Result<Option<Vec<u8>>> {
        self.current()?;
        if let Some(data) = self.initial.take() {
            return Ok(Some(data));
        }
        let Some((size, data)) = self.pipe.next()? else {
            return Ok(None);
        };
        self.current()?;
        ensure!(size == self.size);
        Ok(Some(data))
    }
    async fn send(&mut self, event: Event) -> Result<()> {
        self.current()?;
        let Grant::Interactive(desktop, session) = &self.grant else {
            bail!("View only")
        };
        let state = |down| {
            if down {
                KeyState::Pressed
            } else {
                KeyState::Released
            }
        };
        match event {
            Event::Key(key, down) => {
                desktop
                    .notify_keyboard_keysym(session, key.try_into()?, state(down))
                    .await?
            }
            Event::Button(n, down) if n < 3 => {
                let button = [0x110, 0x112, 0x111][usize::from(n)];
                desktop
                    .notify_pointer_button(session, button, state(down))
                    .await?
            }
            Event::Button(n, true) => {
                let axis = if n < 5 {
                    Axis::Vertical
                } else {
                    Axis::Horizontal
                };
                desktop
                    .notify_pointer_axis_discrete(
                        session,
                        axis,
                        if n == 3 || n == 5 { -1 } else { 1 },
                    )
                    .await?
            }
            Event::Button(_, false) => (),
            Event::Move(x, y) => {
                let (w, h) = self.stream.size().context("Missing logical screen size")?;
                let scale = |n: u16, logical: i32, physical: u16| {
                    (f64::from(n) + 0.5) * f64::from(logical) / f64::from(physical)
                };
                desktop
                    .notify_pointer_motion_absolute(
                        session,
                        self.stream.pipe_wire_node_id(),
                        scale(x, w, self.size.width),
                        scale(y, h, self.size.height),
                    )
                    .await?;
            }
        }
        Ok(())
    }
}
fn one(streams: &[Stream]) -> Result<Stream> {
    let [stream] = streams else {
        bail!("Select one display")
    };
    ensure!(
        stream
            .source_type()
            .is_none_or(|s| s == SourceType::Monitor)
    );
    Ok(stream.clone())
}
async fn begin(cast: &Cast, interactive: bool) -> Result<Source> {
    let cursor = if cast
        .available_cursor_modes()
        .await?
        .contains(CursorMode::Embedded)
    {
        CursorMode::Embedded
    } else {
        CursorMode::Hidden
    };
    let devices = DeviceType::Keyboard | DeviceType::Pointer;
    let remote = if interactive {
        match Remote::new().await {
            Ok(d)
                if d.available_device_types()
                    .await
                    .is_ok_and(|types| types.contains(devices)) =>
            {
                Some(d)
            }
            _ => None,
        }
    } else {
        None
    };
    let (grant, closed, stream, fd, allow) = if let Some(remote) = remote {
        let session = remote.create_session().await?;
        let closed = session.receive_closed().await?.boxed_local();
        remote
            .select_devices(&session, devices, None, PersistMode::DoNot)
            .await?
            .response()?;
        cast.select_sources(
            &session,
            cursor,
            SourceType::Monitor.into(),
            false,
            None,
            PersistMode::DoNot,
        )
        .await?
        .response()?;
        let selected = remote.start(&session, None).await?.response()?;
        let stream = one(selected.streams().unwrap_or_default())?;
        let allowed = selected.devices().contains(devices)
            && stream.size().is_some_and(|(w, h)| w > 0 && h > 0);
        let fd = cast.open_pipe_wire_remote(&session).await?;
        (
            Grant::Interactive(remote, session),
            closed,
            stream,
            fd,
            allowed,
        )
    } else {
        let session = cast.create_session().await?;
        let closed = session.receive_closed().await?.boxed_local();
        cast.select_sources(
            &session,
            cursor,
            SourceType::Monitor.into(),
            false,
            None,
            PersistMode::DoNot,
        )
        .await?
        .response()?;
        let stream = one(cast.start(&session, None).await?.response()?.streams())?;
        let fd = cast.open_pipe_wire_remote(&session).await?;
        (Grant::View(session), closed, stream, fd, false)
    };
    let mut pipe = Pipe::open(fd, stream.pipe_wire_node_id())?;
    let (size, pixels) = pipe.next()?.context("No first screen frame")?;
    Ok(Source {
        grant,
        closed,
        stream,
        pipe,
        size,
        interactive: allow,
        initial: Some(pixels),
    })
}
impl Surface for Portal {
    fn label(&self) -> &str {
        "Wayland · ScreenCast / RemoteDesktop"
    }
    fn start(&mut self, input: bool) -> Result<(Size, bool)> {
        ensure!(self.source.is_none());
        let source = self
            .source
            .insert(self.rt.block_on(begin(&self.cast, input))?);
        let result = source.current().map(|()| (source.size, source.interactive));
        self.finish(result)
    }
    fn capture(&mut self) -> Result<Option<Vec<u8>>> {
        let source = self.source.as_mut().context("No portal session")?;
        let result = source.capture();
        self.finish(result)
    }
    fn dispatch(&mut self, event: Event) -> Result<()> {
        let source = self.source.as_mut().context("No portal session")?;
        ensure!(source.interactive, "View only");
        let result = self.rt.block_on(source.send(event));
        self.finish(result)
    }
    fn release(&mut self, event: Event) {
        let _ = self.dispatch(event);
    }
}
impl Portal {
    // Both the portal Closed signal and PipeWire errors are consumed on read.
    // Retire the session on the first failure, including for later key releases.
    fn finish<T>(&mut self, result: Result<T>) -> Result<T> {
        if result.is_err() {
            self.close();
        }
        result
    }
    fn close(&mut self) {
        if let Some(s) = self.source.take() {
            let _ = self.rt.block_on(async {
                match &s.grant {
                    Grant::View(session) => session.close().await,
                    Grant::Interactive(_, session) => session.close().await,
                }
            });
        }
    }
}
impl Drop for Portal {
    fn drop(&mut self) {
        self.close();
    }
}
