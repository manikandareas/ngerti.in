use super::Size;
use anyhow::{Context, Result, ensure};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use windows::{
    Foundation::TypedEventHandler,
    Graphics::{
        Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession},
        DirectX::{Direct3D11::IDirect3DDevice, DirectXPixelFormat},
    },
    Win32::{
        Foundation::HMODULE,
        Graphics::{
            Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP},
            Direct3D11::*,
            Dxgi::{Common::DXGI_FORMAT_B8G8R8A8_UNORM, IDXGIDevice},
            Gdi::HMONITOR,
        },
        System::WinRT::{
            Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess},
            Graphics::Capture::IGraphicsCaptureItemInterop,
        },
    },
    core::{Interface, factory},
};

fn device() -> Result<(ID3D11Device, ID3D11DeviceContext)> {
    // WARP is the system software Direct3D driver. Both paths still use
    // Windows Graphics Capture and the same granted monitor.
    for kind in [D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP] {
        let (mut device, mut context) = (None, None);
        // SAFETY: the default adapter and feature levels are requested.
        let result = unsafe {
            D3D11CreateDevice(
                None,
                kind,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )
        };
        if result.is_ok()
            && let (Some(device), Some(context)) = (device, context)
        {
            return Ok((device, context));
        }
    }
    anyhow::bail!("Direct3D is unavailable")
}
pub(super) struct Capture {
    item: GraphicsCaptureItem,
    session: GraphicsCaptureSession,
    pool: Direct3D11CaptureFramePool,
    context: ID3D11DeviceContext,
    staging: ID3D11Texture2D,
    closed: Arc<AtomicBool>,
    arrived: Arc<AtomicBool>,
    events: (i64, i64),
    size: Size,
}
impl Capture {
    pub fn new(monitor: *mut std::ffi::c_void, size: Size) -> Result<Self> {
        let interop: IGraphicsCaptureItemInterop = factory::<GraphicsCaptureItem, _>()?;
        // SAFETY: the caller pinned and validated this HMONITOR immediately
        // after local consent. No capture is started while discovering it.
        let item: GraphicsCaptureItem = unsafe { interop.CreateForMonitor(HMONITOR(monitor))? };
        let bounds = item.Size()?;
        ensure!((bounds.Width, bounds.Height) == (i32::from(size.width), i32::from(size.height)));
        let (device, context) = device()?;
        // SAFETY: the interface comes from the live D3D11 device.
        let direct: IDirect3DDevice = unsafe {
            CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)?.cast()?
        };
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &direct,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            bounds,
        )?;
        let session = pool.CreateCaptureSession(&item)?;
        session.SetIsCursorCaptureEnabled(true)?;
        let mut desc = D3D11_TEXTURE2D_DESC {
            Width: size.width.into(),
            Height: size.height.into(),
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            Usage: D3D11_USAGE_STAGING,
            CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
            ..Default::default()
        };
        desc.SampleDesc.Count = 1;
        let mut staging = None;
        // SAFETY: dimensions match the validated source and no initial data is borrowed.
        unsafe {
            device.CreateTexture2D(&desc, None, Some(&mut staging))?;
        }
        let staging = staging.context("Missing capture staging texture")?;
        let closed = Arc::new(AtomicBool::new(false));
        let arrived = Arc::new(AtomicBool::new(false));
        let notify = closed.clone();
        let lost = item.Closed(&TypedEventHandler::new(move |_, _| {
            notify.store(true, Ordering::Release);
            Ok(())
        }))?;
        let notify = arrived.clone();
        let frames = pool.FrameArrived(&TypedEventHandler::new(move |_, _| {
            notify.store(true, Ordering::Release);
            Ok(())
        }))?;
        let result = Self {
            item,
            session,
            pool,
            context,
            staging,
            closed,
            arrived,
            events: (lost, frames),
            size,
        };
        result.session.StartCapture()?;
        Ok(result)
    }
    pub fn current(&self) -> Result<()> {
        ensure!(!self.closed.load(Ordering::Acquire));
        let bounds = self.item.Size()?;
        ensure!(
            (bounds.Width, bounds.Height)
                == (i32::from(self.size.width), i32::from(self.size.height))
        );
        Ok(())
    }
    pub fn frame(&self) -> Result<Option<Vec<u8>>> {
        if !self.arrived.swap(false, Ordering::AcqRel) {
            return Ok(None);
        }
        let frame = self.pool.TryGetNextFrame()?;
        let bounds = frame.ContentSize()?;
        ensure!(
            (bounds.Width, bounds.Height)
                == (i32::from(self.size.width), i32::from(self.size.height))
        );
        let access: IDirect3DDxgiInterfaceAccess = frame.Surface()?.cast()?;
        let mut bytes = Vec::with_capacity(self.size.bytes());
        // SAFETY: the frame owns the texture for the copy. Check type and
        // dimensions before mapping. Only read active pixels, skipping driver
        // padding. Always unmap a successful map before returning.
        unsafe {
            let source: ID3D11Texture2D = access.GetInterface()?;
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            source.GetDesc(&mut desc);
            ensure!(
                (desc.Width, desc.Height) == (self.size.width.into(), self.size.height.into())
                    && desc.Format == DXGI_FORMAT_B8G8R8A8_UNORM
                    && desc.SampleDesc.Count == 1
                    && desc.ArraySize == 1
                    && desc.MipLevels == 1
            );
            self.context.CopyResource(&self.staging, &source);
            let mut map = D3D11_MAPPED_SUBRESOURCE::default();
            self.context
                .Map(&self.staging, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
            let stride = map.RowPitch as usize;
            let row = usize::from(self.size.width) * 4;
            if !map.pData.is_null() && stride >= row {
                for y in 0..usize::from(self.size.height) {
                    bytes.extend_from_slice(std::slice::from_raw_parts(
                        map.pData.cast::<u8>().add(y * stride),
                        row,
                    ));
                }
            }
            self.context.Unmap(&self.staging, 0);
        }
        frame.Close()?;
        ensure!(bytes.len() == self.size.bytes());
        Ok(Some(bytes))
    }
}
impl Drop for Capture {
    fn drop(&mut self) {
        let _ = self.item.RemoveClosed(self.events.0);
        let _ = self.pool.RemoveFrameArrived(self.events.1);
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}
