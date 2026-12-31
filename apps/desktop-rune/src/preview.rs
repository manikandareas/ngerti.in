//! The macOS spike accepts only bundled markup and escaped fixture text.
use super::State;
use rune::{El, NativeView, el};
use wry::{NewWindowResponse, Rect, WebView, WebViewBuilder, dpi::LogicalSize};

#[derive(Default)]
pub struct Preview {
    web: Option<WebView>,
    slot: NativeView,
    size: (u32, u32),
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn document(notes: &str) -> String {
    let body = include_str!("preview.html").replace("{{notes}}", &escape(notes));
    format!(
        r#"<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src 'self' about:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><style>*{{margin:0;border:0}}iframe{{width:100vw;height:100vh;display:block}}</style><iframe title="Project preview" sandbox="allow-scripts" srcdoc="{}"></iframe>"#,
        escape(&body)
    )
}
impl Preview {
    pub fn view(&self) -> El {
        el().key("preview")
            .grow(1.)
            .min_h(0.)
            .w_full()
            .native_view(&self.slot)
            .on_layout(|s: &mut State, [_, _, w, h]| {
                let Some(p) = &mut s.preview else { return };
                p.size = (w as u32, h as u32);
                if let Some(handle) = &s.handle {
                    handle.update(|s, _| Self::mount(s))
                };
            })
    }
    fn mount(s: &mut State) {
        let (Some(p), Some(editor)) = (&mut s.preview, &s.editor) else {
            return;
        };
        if !p.slot.in_window() {
            s.notice = "Preview is not attached.".into();
            return;
        }
        let bounds = Rect {
            position: wry::dpi::LogicalPosition::new(0, 0).into(),
            size: LogicalSize::new(p.size.0, p.size.1).into(),
        };
        if let Some(web) = &p.web {
            if web.set_bounds(bounds).is_err() {
                s.notice = "Could not resize the preview.".into()
            }
            return;
        }
        match WebViewBuilder::new()
            .with_incognito(true)
            .with_devtools(false)
            .with_navigation_handler(|url| matches!(url.as_str(), "about:blank" | "about:srcdoc"))
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_bounds(bounds)
            .with_html(document(&editor.text))
            .build_as_child(&p.slot)
        {
            Ok(web) => p.web = Some(web),
            Err(_) => s.notice = "Could not open the isolated preview.".into(),
        }
    }
}

#[test]
fn project_text_is_inert_inside_the_opaque_frame() {
    let html = document("</pre><script>bad()</script>");
    assert!(html.contains(r#"sandbox="allow-scripts""#));
    assert!(!html.contains("allow-same-origin"));
    assert!(html.contains("&amp;lt;script&amp;gt;bad()"));
}
