use super::*;
use crate::{
    design::{Palette, label},
    i18n::tr,
    workspace::Surface,
};
use rune::{El, ScrollSpec, col, row, spacer};
use stream::{Command, Lease, Viewer};
mod access;
pub(crate) use access::credentials;
#[cfg(test)]
#[path = "../box_test.rs"]
mod box_test;
mod image;
mod input;
mod rfb;
mod stream;

#[derive(Clone)]
struct Target {
    route: String,
    display: Option<u64>,
}
#[derive(Default)]
pub(crate) struct Computer {
    devices: Value,
    viewer: Option<Viewer>,
    access: access::Access,
    filter: TextEdit,
}
impl State {
    pub(crate) fn open_computer(&mut self) {
        self.disconnect_display();
        self.computer.devices = Value::Null;
        let team = self.team.clone();
        self.run(move |api, _| {
            let devices = api.get(&format!("/agent/devices?teamId={team}"))?;
            Ok(Box::new(move |s| {
                if s.team == team && s.on_surface(&Surface::Computer) {
                    s.computer.devices = devices;
                }
            }))
        })
    }
    fn view_display(&mut self, target: Target) {
        if self.busy || !self.on_surface(&Surface::Computer) || !self.platform.foreground() {
            return;
        }
        if let (Some(api), Some(handle)) = (self.api.clone(), self.handle.clone()) {
            self.notice.clear();
            self.disconnect_display();
            match Viewer::open(api, self.team.clone(), target, handle) {
                Ok(viewer) => self.computer.viewer = Some(viewer),
                Err(_) => self.notice = tr("Display disconnected").into(),
            }
        }
    }
    pub(crate) fn disconnect_display(&mut self) {
        self.computer.viewer = None;
    }
    pub(crate) fn viewing_display(&self) -> bool {
        self.computer.viewer.is_some()
    }
    fn control(&mut self, viewer: Uuid, command: Command) {
        // A queued drag or key event belongs only to the display that rendered it.
        if self
            .computer
            .viewer
            .as_ref()
            .is_none_or(|v| v.key != viewer)
        {
            return;
        }
        if !self.on_surface(&Surface::Computer)
            || !self.platform.foreground()
            || self.nav.has_overlay()
        {
            self.disconnect_display();
            return;
        }
        let Some(v) = self.computer.viewer.as_mut() else {
            return;
        };
        match command {
            Command::Take
                if v.image.is_some() && matches!(v.lease, Lease::Watching | Lease::Busy) =>
            {
                v.lease = Lease::Asking
            }
            Command::Release if v.lease == Lease::Held => v.lease = Lease::Releasing,
            Command::Input(_) if v.lease == Lease::Held => {}
            _ => return,
        }
        if !v.queue(command) {
            self.disconnect_display();
            self.notice = tr("Display disconnected").into();
        }
    }
}
fn screen(p: &Palette, v: &Viewer, w: f32, h: f32) -> El {
    let viewer = v.key;
    let mut actions = row().w_full().center_y().flex_wrap().gap(6.).child(
        p.button("Disconnect", State::disconnect_display)
            .key("display-stop")
            .border(1., p.line),
    );
    let status = match v.lease {
        Lease::Held => "You have control",
        Lease::Asking | Lease::Releasing => "Waiting for computer…",
        Lease::Unsupported => "View only on this computer",
        Lease::Busy => "Another viewer has control",
        Lease::Watching if v.image.is_some() => "View only",
        _ => "Waiting for display…",
    };
    if v.lease == Lease::Held {
        actions = actions.child(
            p.button("Release control", move |s| {
                s.control(viewer, Command::Release)
            })
            .key("display-release"),
        );
    } else if v.image.is_some() && matches!(v.lease, Lease::Watching | Lease::Busy) {
        actions = actions.child(
            p.button("Take control", move |s| s.control(viewer, Command::Take))
                .key("display-take"),
        );
    }
    let mut body = col().grow(1.).min_h(0.).padding(10.).gap(8.).child(
        actions.child(
            label(tr(status), 13., 500., p.ink)
                .key("display-status")
                .role("status")
                .wrap(),
        ),
    );
    if let Some(image) = &v.image {
        let (width, height) = image.size;
        let scale = ((w - 24.).max(1.) / width as f32).min((h - 110.).max(1.) / height as f32);
        let mut panel = image
            .panel(scale)
            .key("display-frame")
            .role("img")
            .label(tr("Live display"));
        if v.lease == Lease::Held {
            panel = panel
                .focusable(true)
                .focus_on_press()
                .focus_ring(2., 1., p.focus)
                .on_drag(move |s: &mut State, e, tx| {
                    tx.focus("display-frame", false);
                    let x = ((e.x * width as f32 / e.w) as u16).min(width - 1);
                    let y = ((e.y * height as f32 / e.h) as u16).min(height - 1);
                    s.control(
                        viewer,
                        Command::Input(pointer(
                            x,
                            y,
                            if e.phase == rune::Phase::Up || e.cancelled {
                                0
                            } else {
                                1
                            },
                        )),
                    );
                })
                .on_secondary_press_local(move |s: &mut State, e, tx| {
                    tx.focus("display-frame", false);
                    let x = ((e.x * width as f32 / e.w) as u16).min(width - 1);
                    let y = ((e.y * height as f32 / e.h) as u16).min(height - 1);
                    s.control(viewer, Command::Input(input::click(x, y, 4)));
                })
                .on_wheel(move |s: &mut State, e, _| {
                    if e.cancelled || e.momentum || e.dx == 0. && e.dy == 0. {
                        return true;
                    }
                    let mask = if e.dy.abs() >= e.dx.abs() {
                        if e.dy > 0. { 8 } else { 16 }
                    } else if e.dx > 0. {
                        32
                    } else {
                        64
                    };
                    let x = ((e.x / scale) as u16).min(width - 1);
                    let y = ((e.y / scale) as u16).min(height - 1);
                    s.control(viewer, Command::Input(input::click(x, y, mask)));
                    true
                })
                .on_key_preview(move |s: &mut State, e, _| {
                    let Some(bytes) = input::chord(e) else {
                        return false;
                    };
                    s.control(viewer, Command::Input(bytes));
                    true
                });
        }
        body = body.child(col().grow(1.).center().child(panel))
    }
    body
}
fn pointer(x: u16, y: u16, mask: u8) -> Vec<u8> {
    let [a, b] = x.to_be_bytes();
    let [c, d] = y.to_be_bytes();
    vec![5, mask, a, b, c, d]
}
pub(crate) fn render(s: &State, p: &Palette, w: f32, h: f32) -> El {
    if let Some(v) = &s.computer.viewer {
        return screen(p, v, w, h);
    }
    let mut pane = col()
        .key("computer-list")
        .grow(1.)
        .min_h(0.)
        .w_full()
        .padding(18.)
        .gap(12.)
        .scroll(ScrollSpec::default());
    pane = access::render(s, p, pane);
    pane = pane.child(
        row()
            .w_full()
            .center_y()
            .flex_wrap()
            .gap(6.)
            .child(label(tr("Computers"), 16., 600., p.ink))
            .child(spacer())
            .child(
                p.button("Computers & runtimes", State::open_computers)
                    .border(1., p.line),
            ),
    );
    let devices = &s.computer.devices["devices"];
    if devices.as_array().is_none_or(Vec::is_empty) {
        pane = pane.child(label(
            tr(if s.busy {
                "Loading…"
            } else {
                "No computers connected."
            }),
            14.,
            400.,
            p.muted,
        ))
    }
    for device in devices.as_array().into_iter().flatten() {
        let online = device["online"] == true;
        let mut card = col()
            .w_full()
            .border(1., p.line)
            .radius(10.)
            .padding(12.)
            .gap(5.);
        let name = device["label"].as_str().unwrap_or("Computer");
        let kind = if device["box"].is_object() {
            "Box"
        } else {
            "Personal computer"
        };
        card = card
            .child(label(name, 15., 550., p.ink).wrap())
            .child(label(
                &format!(
                    "{} · {}",
                    tr(kind),
                    tr(if online { "Online" } else { "Offline" })
                ),
                13.,
                400.,
                p.secondary,
            ));
        if online {
            if let Ok(runtime) = id(&device["desktopRuntimeId"]) {
                let route = format!("runtime/{runtime}");
                card = card.child(p.button("View display", move |s| {
                    s.view_display(Target {
                        route: route.clone(),
                        display: None,
                    })
                }));
            }
            for item in device["desktops"].as_array().into_iter().flatten() {
                if let (Ok(sid), Some(display)) = (id(&item["sessionId"]), item["display"].as_u64())
                    && display > 0
                {
                    let route = sid.to_owned();
                    let name = item["title"].as_str().unwrap_or("Task");
                    card =
                        card.child(p.button_raw(&format!("View {name} · {display}"), move |s| {
                            s.view_display(Target {
                                route: route.clone(),
                                display: Some(display),
                            })
                        }));
                }
            }
        }
        pane = pane.child(card)
    }
    p.scrollbar(pane)
}
