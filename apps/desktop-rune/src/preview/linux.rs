//! XEmbed can attach to Rune's XCB child. On Wayland, GTK owns a different
//! compositor connection and cannot attach to Rune's wl_surface. Keep the
//! same isolated document in a dedicated top-level, bound to the same owner.
use super::*;
use gtk::prelude::*;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use webkit2gtk::{FileChooserRequestExt, SettingsExt, WebViewExt};
use wry::{WebViewBuilderExtUnix, WebViewExtUnix};

pub(super) struct Embedded {
    web: Option<WebView>,
    host: gtk::Window,
    separate: bool,
}

impl Drop for Embedded {
    fn drop(&mut self) {
        // Retire the ephemeral process even if the page is busy. Flush GTK
        // before Rune destroys the parent's XID on its own connection.
        if let Some(web) = self.web.take() {
            web.webview().terminate_web_process();
        }
        let display = self.host.display();
        self.host.hide();
        self.host.close();
        for _ in 0..16 {
            if !self.host.is_realized() || !gtk::events_pending() {
                break;
            }
            gtk::main_iteration_do(false);
        }
        if self.host.is_realized() {
            self.host.unrealize();
        }
        display.sync();
    }
}

impl Embedded {
    pub(super) fn new(
        slot: &NativeView,
        builder: WebViewBuilder<'_>,
        bounds: Rect,
        on_close: impl Fn() + 'static,
    ) -> Result<Self> {
        let xid = match slot.window_handle()?.as_raw() {
            RawWindowHandle::Xcb(w) => Some(u64::from(w.window.get())),
            RawWindowHandle::Xlib(w) => Some(w.window),
            RawWindowHandle::Wayland(_) => None,
            _ => anyhow::bail!("Unsupported preview surface"),
        };
        gtk::init()?;
        let host = if let Some(xid) = xid {
            ensure!(
                gtk::gdk::Display::default().is_some_and(|d| d.type_().name() == "GdkX11Display")
            );
            gtk::Plug::new(xid.try_into()?).upcast::<gtk::Window>()
        } else {
            let window = gtk::Window::new(gtk::WindowType::Toplevel);
            window.set_title(tr("Isolated preview"));
            let size = bounds.size.to_logical::<i32>(1.);
            window.set_default_size(size.width, size.height);
            window.connect_delete_event(move |_, _| {
                on_close();
                gtk::glib::Propagation::Proceed
            });
            window
        };
        let column = gtk::Box::new(gtk::Orientation::Vertical, 0);
        host.add(&column);
        let web = builder.build_gtk(&column)?;
        let child = web.webview();
        ensure!(
            child.is_ephemeral(),
            "Preview requires an ephemeral context"
        );
        if let Some(settings) = WebViewExt::settings(&child) {
            settings.set_javascript_can_access_clipboard(false);
            settings.set_javascript_can_open_windows_automatically(false);
            settings.set_enable_webrtc(false);
            settings.set_enable_media_stream(false);
            settings.set_enable_html5_local_storage(false);
            settings.set_enable_page_cache(false);
            settings.set_allow_file_access_from_file_urls(false);
            settings.set_allow_universal_access_from_file_urls(false);
        }
        child.connect_context_menu(|_, _, _, _| true);
        child.connect_run_file_chooser(|_, request| {
            request.cancel();
            true
        });
        let result = Self {
            web: Some(web),
            host,
            separate: xid.is_none(),
        };
        result.host.show_all();
        result.set_bounds(bounds)?;
        if result.separate {
            result.present();
        }
        Ok(result)
    }

    pub(super) fn separate(&self) -> bool {
        self.separate
    }

    pub(super) fn present(&self) {
        self.host.present();
    }

    pub(super) fn set_bounds(&self, bounds: Rect) -> Result<()> {
        if self.separate {
            return Ok(());
        }
        let size = bounds
            .size
            .to_logical::<i32>(self.host.scale_factor().into());
        let window = self
            .host
            .window()
            .ok_or_else(|| anyhow::anyhow!("Missing preview window"))?;
        window.resize(size.width, size.height);
        // Rune owns an X11 child, not a GtkSocket. Map the plug explicitly.
        window.show_unraised();
        self.host
            .size_allocate(&gtk::Allocation::new(0, 0, size.width, size.height));
        Ok(())
    }
}
