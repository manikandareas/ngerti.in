//! The emergency button must remain clickable during a modal permission
//! request. GTK confines the grab to the dialog's own window group.
use gtk::{gdk, prelude::*};
use std::cell::RefCell;
use tauri::AppHandle;

thread_local! {
    static BAR: RefCell<Option<(gtk::Window, gtk::WindowGroup)>> = const { RefCell::new(None) };
}

pub(super) fn hide() {
    if let Some((window, _group)) = BAR.take() {
        window.hide();
        window.close();
    }
}

pub(super) fn show(app: &AppHandle, text: &str, indonesian: bool) {
    hide();
    let window = gtk::Window::new(gtk::WindowType::Toplevel);
    let group = gtk::WindowGroup::new();
    group.add_window(&window);
    window.set_title("Ngertiin Remote Control");
    window.set_type_hint(gdk::WindowTypeHint::Utility);
    window.set_decorated(false);
    window.set_resizable(false);
    window.set_skip_taskbar_hint(true);
    window.set_skip_pager_hint(true);
    window.set_focus_on_map(false);
    window.set_accept_focus(false);
    window.set_keep_above(true);
    let bar = gtk::Box::new(gtk::Orientation::Horizontal, 10);
    bar.set_border_width(6);
    let label = gtk::Label::new(Some(text));
    label.set_ellipsize(gtk::pango::EllipsizeMode::End);
    // Grow into the space left by the stop button even on narrower displays.
    label.set_max_width_chars(1);
    label.set_xalign(0.);
    label.set_margin_start(6);
    label.set_single_line_mode(true);
    let stop = gtk::Button::with_label(if indonesian { "Hentikan" } else { "Stop now" });
    stop.style_context().add_class("destructive-action");
    let handle = app.clone();
    stop.connect_clicked(move |_| super::trigger_panic_stop(&handle));
    bar.pack_start(&label, true, true, 0);
    bar.pack_end(&stop, false, false, 0);
    window.add(&bar);
    if let Some(monitor) = window.display().primary_monitor() {
        let area = monitor.workarea();
        let width = (area.width() - 16).clamp(200, 520);
        window.set_default_size(width, 44);
        window.move_(area.x() + (area.width() - width) / 2, area.y() + 8);
    } else {
        window.set_default_size(520, 44);
    }
    window.show_all();
    BAR.set(Some((window, group)));
}
