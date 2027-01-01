//! A single, explicitly opened, disposable document. The HTML lives in a
//! sandboxed opaque frame. The outer web view never loads a workspace URL,
//! registers a protocol or exposes an IPC handler.
use crate::{
    State,
    design::{Palette, label},
    i18n::tr,
};
use anyhow::{Result, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rune::{Color, El, NativeView, Tx, col, el, row, text_input};
use std::time::Duration;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;
use wry::{NewWindowResponse, PermissionResponse, Rect, WebView, WebViewBuilder, dpi::LogicalSize};

#[cfg(target_os = "linux")]
mod linux;
mod local;
#[cfg(target_os = "linux")]
use linux::Embedded;
#[cfg(not(target_os = "linux"))]
type Embedded = WebView;

const LIMIT: usize = 1024 * 1024;

pub(crate) struct Preview {
    // Drop the child before its parent, including during window teardown.
    web: Option<Embedded>,
    slot: NativeView,
    id: Uuid,
    window: Option<String>,
    title: String,
    local: Option<reqwest::Url>,
    html: Option<String>,
    size: (u32, u32),
    status: &'static str,
    cancel: CancellationToken,
}

impl Drop for Preview {
    fn drop(&mut self) {
        self.cancel.cancel();
    }
}

fn document(html: &str) -> Result<String> {
    ensure!(!html.trim().is_empty() && html.len() <= LIMIT && !html.contains('\0'));
    // No user bytes in an HTML attribute or a script literal. Keep the full
    // outer document under WebView2's NavigateToString limit.
    let inner = [include_str!("preview/head.html"), html].concat();
    Ok(include_str!("preview.html").replace("{{source}}", &STANDARD.encode(inner)))
}

pub(crate) fn button(p: &Palette, title: &str, html: &str) -> El {
    let title = title.to_owned();
    let html = html.to_owned();
    p.button_base(tr("Preview"))
        .on_press(move |s: &mut State, tx: &mut Tx| {
            let Ok(page) = document(&html) else {
                s.notice = tr("Choose a non-empty HTML file of up to 1 MiB.").into();
                return;
            };
            let mut preview = Preview::new(tx.window_key().map(String::from), &title);
            preview.html = Some(page);
            s.notice.clear();
            s.preview = Some(preview);
        })
}

pub(crate) fn notes_button(p: &Palette, notes: &str) -> El {
    let text = notes
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    button(
        p,
        "notes.txt",
        &format!("<pre style=\"white-space:pre-wrap\">{text}</pre>"),
    )
}

pub(crate) fn local_form(s: &State, p: &Palette) -> El {
    col()
        .w_full()
        .gap(6.)
        .child(label(tr("Preview HTML from this device"), 14., 550., p.ink))
        .child(
            label(
                tr("Loads one local page. External resources and navigation are blocked."),
                12.,
                400.,
                p.muted,
            )
            .wrap(),
        )
        .child(
            text_input(&s.preview_address, crate::design::font(13., 400.))
                .key("local-project-url")
                .label(tr("Local project URL"))
                .placeholder("http://localhost:3000/", p.muted)
                .w_full()
                .h(34.)
                .px(8.)
                .radius(6.)
                .fill(p.sunken)
                .color(p.ink)
                .on_edit(|s: &mut State| &mut s.preview_address)
                .on_submit(local::open),
        )
        .child(
            p.button_base(tr("Project preview"))
                .key("local-project-open")
                .on_press(local::open),
        )
}

impl Preview {
    fn new(window: Option<String>, title: &str) -> Self {
        Self {
            web: None,
            slot: NativeView::new(),
            window,
            id: Uuid::new_v4(),
            local: None,
            title: title
                .chars()
                .filter(|c| !c.is_control())
                .take(128)
                .collect(),
            size: (0, 0),
            status: "",
            html: None,
            cancel: CancellationToken::new(),
        }
    }

    pub(crate) fn belongs_to(&self, window: Option<&str>) -> bool {
        self.window.as_deref() == window
    }

    pub(crate) fn view(&self, p: &Palette, w: f32, h: f32) -> El {
        let mut body = col()
            .key("html-preview")
            .role("dialog")
            .label(tr("Interactive preview"))
            .modal(true, close)
            .w((w - 32.).min(1400.))
            .h((h - 64.).max(120.))
            .padding(12.)
            .gap(8.)
            .fill(p.raised)
            .border(1., p.line)
            .radius(14.)
            .child(
                row()
                    .w_full()
                    .gap(8.)
                    .center_y()
                    .child(
                        label(&self.title, 14., 550., p.ink)
                            .grow(1.)
                            .min_w(0.)
                            .max_lines(1),
                    )
                    .child(label(tr("Isolated preview"), 12., 400., p.muted))
                    .child(
                        p.button("Reload", |s| {
                            if let Some(v) = &mut s.preview {
                                if let Some(url) = v.local.clone() {
                                    let window = v.window.clone();
                                    return local::start(s, window, url);
                                }
                                v.web = None;
                                v.id = Uuid::new_v4();
                                v.slot = NativeView::new();
                                v.status = "";
                            }
                        })
                        .disabled(
                            self.html.is_none()
                                && (self.local.is_none() || self.status == tr("Loading…")),
                        ),
                    )
                    .child(p.button("Close", close).key("preview-close")),
            );
        if !self.status.is_empty() {
            body = body.child(
                label(self.status, 13., 500., p.secondary)
                    .key("preview-status")
                    .wrap(),
            );
        }
        #[cfg(target_os = "linux")]
        if self.web.as_ref().is_some_and(Embedded::separate) {
            body = body.child(p.button("Show preview window", |s| {
                if let Some(web) = s.preview.as_ref().and_then(|p| p.web.as_ref()) {
                    web.present();
                }
            }));
        }
        if self.html.is_some() {
            let id = self.id;
            body = body.child(
                el().key(format!("web-{id}"))
                    .grow(1.)
                    .min_h(0.)
                    .w_full()
                    .native_view(&self.slot)
                    .on_layout(move |s: &mut State, [_, _, w, h]| {
                        let Some(v) = s.preview.as_mut().filter(|v| v.id == id) else {
                            return;
                        };
                        let zoom = s.platform.zoom();
                        v.size = (
                            (w * zoom).round().max(1.) as u32,
                            (h * zoom).round().max(1.) as u32,
                        );
                        if let Some(handle) = &s.handle {
                            handle.update(move |s, tx| {
                                let Some(v) = s.preview.as_ref().filter(|v| v.id == id) else {
                                    return;
                                };
                                // NativeView acquires its parent during presentation. The
                                // first layout can arrive before a platform handle exists.
                                if v.slot.in_window() {
                                    mount(s, id);
                                } else {
                                    tx.after_presented(move |s: &mut State, _, _| mount(s, id));
                                }
                            })
                        }
                    }),
            );
        }
        el().pin(Some(0.), Some(0.), Some(0.), Some(0.))
            .center()
            .fill(Color::BLACK.alpha(0.32))
            .child(body)
    }
}

pub(crate) fn close(s: &mut State) {
    #[cfg(not(target_os = "linux"))]
    if let Some(web) = s.preview.as_ref().and_then(|v| v.web.as_ref()) {
        let _ = web.focus_parent();
    }
    s.preview = None;
}

fn mount(s: &mut State, id: Uuid) {
    let Some(view) = s.preview.as_mut().filter(|v| v.id == id) else {
        return;
    };
    let Some(html) = view.html.as_ref() else {
        return;
    };
    let bounds = Rect {
        position: wry::dpi::LogicalPosition::new(0, 0).into(),
        size: LogicalSize::new(view.size.0, view.size.1).into(),
    };
    if let Some(web) = &view.web {
        if web.set_bounds(bounds).is_err() {
            view.status = tr("Could not resize the preview.");
        } else if view.status == tr("Could not resize the preview.") {
            view.status = "";
        }
        return;
    }
    if !view.slot.in_window() {
        view.status = tr("Preview is not attached.");
        return;
    }
    let Some(handle) = s.handle.clone() else {
        return;
    };
    #[cfg(target_os = "linux")]
    let close_handle = handle.clone();
    let builder = WebViewBuilder::new()
        .with_incognito(true)
        .with_devtools(false)
        .with_autoplay(false)
        .with_clipboard(false)
        .with_navigation_handler(|url| matches!(url.as_str(), "about:blank" | "about:srcdoc"))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_permission_handler(|_| PermissionResponse::Deny)
        .with_download_started_handler(|_, _| false)
        .with_drag_drop_handler(|_| true)
        .with_document_title_changed_handler(move |title| {
            let signal = match title.as_str() {
                "close-preview" => None,
                "preview-error" => Some("Some preview content could not run."),
                "blocked-link" => Some("Links outside the preview are blocked."),
                _ => return,
            };
            handle.update(move |s, _| {
                let Some(v) = s.preview.as_mut().filter(|v| v.id == id) else {
                    return;
                };
                if let Some(status) = signal {
                    v.status = tr(status);
                } else {
                    close(s);
                }
            })
        })
        .with_bounds(bounds)
        .with_html(html);
    #[cfg(target_os = "windows")]
    let builder = {
        use wry::WebViewBuilderExtWindows;
        builder
            .with_browser_accelerator_keys(false)
            .with_default_context_menus(false)
    };
    #[cfg(target_os = "linux")]
    let result = Embedded::new(&view.slot, builder, bounds, {
        move || {
            close_handle.update(move |s, _| {
                if s.preview.as_ref().is_some_and(|v| v.id == id) {
                    close(s);
                }
            })
        }
    });
    #[cfg(not(target_os = "linux"))]
    let result = builder.build_as_child(&view.slot);
    match result {
        Ok(web) => {
            view.status = "";
            view.slot.set_occupied(true);
            view.web = Some(web);
        }
        Err(_) => view.status = tr("Could not open the isolated preview."),
    }
}

#[cfg(target_os = "linux")]
pub(crate) fn poll(s: &State, tx: &mut Tx) {
    if gtk::is_initialized_main_thread() {
        // Rune owns the event loop. Bound GTK work so a busy page cannot
        // crowd out input, even when the page has a continuous animation.
        for _ in 0..16 {
            if !gtk::events_pending() {
                break;
            }
            gtk::main_iteration_do(false);
        }
        if s.preview.as_ref().is_some_and(|v| v.web.is_some()) {
            tx.wake_after(Duration::from_millis(16));
        }
    }
}

#[test]
fn html_stays_inside_a_single_opaque_document() {
    let untrusted = r#"</script></iframe><input value="雪"><script>doSomething()</script>"#;
    let html = document(untrusted).unwrap();
    assert_eq!(html.matches("<iframe ").count(), 1);
    assert!(html.contains(r#"sandbox="allow-scripts""#));
    assert!(!html.contains("allow-same-origin") && !html.contains("doSomething()"));
    let encoded = html
        .split_once("atob('")
        .unwrap()
        .1
        .split_once('\'')
        .unwrap()
        .0;
    let inner = String::from_utf8(STANDARD.decode(encoded).unwrap()).unwrap();
    assert!(inner.ends_with(untrusted));
    assert!(inner.starts_with(include_str!("preview/head.html")));
    assert!(document(&"x".repeat(LIMIT + 1)).is_err());
    assert!(document("\0").is_err());
}
