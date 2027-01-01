use crate::{State, i18n::tr};
use rune::{
    Color, Cursor, Curve, Easing, El, Icon, Shadow, TextStyle, Transition, Vec2, row, text,
};
use rune_kit::{ScrollBar, ScrollBarStyle};

mod avatars;
mod defaults;
mod portraits;
pub(crate) use avatars::{chat_avatar, office};
pub(crate) use portraits::{Portraits, profile_avatar, team_avatar, workspace_icon};
include!(concat!(env!("OUT_DIR"), "/design.rs"));

#[cfg(target_os = "macos")]
pub(crate) const SANS: &str = "'.SF NS', 'SF Pro Text', Inter, system-ui, sans-serif";
#[cfg(not(target_os = "macos"))]
pub(crate) const SANS: &str = "Inter, system-ui, sans-serif";

pub(crate) fn font(size: f32, weight: f32) -> TextStyle {
    TextStyle::new(size, weight)
        .lh(size * 1.45)
        .tracking(-0.005 * size)
}

pub(crate) fn label(name: &str, size: f32, weight: f32, color: Color) -> El {
    text(name.to_owned()).font(font(size, weight)).color(color)
}

pub(crate) fn icon(name: &str, size: f32, color: Color) -> El {
    rune::icon(glyph(name), size).color(color).a11y_hidden()
}

fn shadow(y: f32, blur: f32, spread: f32, color: Color) -> Shadow {
    Shadow {
        y,
        blur,
        spread,
        color,
        ..Default::default()
    }
}

impl Palette {
    pub(crate) fn control(&self, name: &str) -> El {
        let quick = Curve::tween_proportional(DURATION_QUICK, Easing::EASE_OUT);
        row()
            .role("button")
            .label(name.to_owned())
            .focusable(true)
            .focus_ring(2., 1., self.focus)
            .cursor(Cursor::Pointer)
            .center()
            .hover_group()
            .hover(self.hover)
            .press(self.selected)
            .press_scale(0.97)
            .hover_motion(quick, quick)
            .press_motion(quick, quick)
    }

    pub fn button(&self, name: &'static str, action: impl Fn(&mut State) + 'static) -> El {
        self.button_raw(tr(name), action)
    }

    pub fn button_raw(&self, name: &str, action: impl Fn(&mut State) + 'static) -> El {
        self.button_base(name).on_press(action)
    }

    pub fn button_base(&self, name: &str) -> El {
        self.control(name).h(32.).px(10.).radius(8.).child(
            label(name, 13., 500., self.secondary)
                .group_color(self.ink)
                .max_lines(1),
        )
    }

    pub fn icon_button(
        &self,
        glyph: &str,
        name: &'static str,
        action: impl Fn(&mut State) + 'static,
    ) -> El {
        self.control(tr(name))
            .on_press(action)
            .size(24., 24.)
            .radius(6.)
            .child(icon(glyph, 16., self.secondary).group_color(self.ink))
    }

    pub fn primary(
        &self,
        name: &'static str,
        enabled: bool,
        action: impl Fn(&mut State) + 'static,
    ) -> El {
        let name = tr(name);
        let button = if enabled {
            self.control(name)
                .on_press(action)
                .fill(self.action)
                .hover_fill(self.action.alpha(0.9))
                .box_shadow(shadow(1., 2., 0., Color::BLACK.alpha(0.12)))
        } else {
            row()
                .role("button")
                .label(name)
                .center()
                .disabled(true)
                .cursor(Cursor::NotAllowed)
                .fill(self.sunken)
        };
        button.h(36.).px(12.).radius(10.).child(
            label(
                name,
                14.,
                500.,
                if enabled { self.inverse } else { self.muted },
            )
            .max_lines(1),
        )
    }

    pub fn field(&self, field: El, invalid: bool) -> El {
        field
            .invalid(invalid)
            .no_focus_ring()
            .color(self.ink)
            .fill(self.raised)
            .radius(10.)
            .border(1., if invalid { self.danger } else { self.line })
            .focus_border(if invalid { self.danger } else { self.active })
    }

    pub fn sheet_style(&self, surface: El) -> El {
        let (edge, near, far) = if self.dark {
            (Color::WHITE, 0.2, 0.5)
        } else {
            (Color::srgb(0x1c1a17), 0.04, 0.1)
        };
        surface
            .fill(self.sheet)
            .radius(14.)
            .box_shadow(shadow(0., 0., 1., edge.alpha(0.05)))
            .box_shadow(shadow(1., 2., 0., Color::BLACK.alpha(near)))
            .box_shadow(shadow(3., 8., -3., Color::BLACK.alpha(far)))
    }

    // The inline toolbar overrides the generic raised composer in bot-composer.css.
    pub fn composer_style(&self, surface: El, _scale: f32) -> El {
        let active = if self.dark {
            Color::WHITE.alpha(0.16)
        } else {
            Color::BLACK.alpha(0.14)
        };
        surface
            .fill(self.sheet)
            .border(1., self.line)
            .focus_within_ring(1., -1., active)
            .box_shadow(shadow(1., 3., 0., Color::BLACK.alpha(0.1)))
            .box_shadow(shadow(1., 2., -1., Color::BLACK.alpha(0.1)))
    }

    #[track_caller]
    pub fn scrollbar(&self, viewport: El) -> El {
        let (base, alpha) = if self.dark {
            (Color::WHITE, 0.18)
        } else {
            (Color::srgb(0x242326), 0.16)
        };
        let fade = Curve::tween_proportional(0.2, Easing::EASE);
        viewport.scroll_bar_styled(
            ScrollBarStyle::native(base.alpha(alpha), base.alpha(alpha + 0.1))
                .webkit_parts(8., 2., 0.)
                .min_thumb(40.)
                .fade(fade, fade),
        )
    }
}

fn animate(surface: El, transition: Transition, enter: f32, exit: f32) -> El {
    surface.transition(transition).transition_motion(
        Curve::tween_proportional(enter, SMOOTH),
        Curve::tween_proportional(exit, SMOOTH),
    )
}

pub(crate) fn dropdown(surface: El) -> El {
    let scale = |k| Transition::scale_anchor(k, Vec2::new(0., 0.));
    animate(
        surface,
        Transition::asymmetric(scale(DROPDOWN_PRE_SCALE), scale(DROPDOWN_CLOSING_SCALE)),
        DROPDOWN_OPEN_DUR,
        DROPDOWN_CLOSE_DUR,
    )
}

pub(crate) fn modal(surface: El) -> El {
    animate(
        surface,
        Transition::asymmetric(
            Transition::scale(MODAL_SCALE),
            Transition::scale(MODAL_SCALE_CLOSE),
        ),
        MODAL_OPEN_DUR,
        MODAL_CLOSE_DUR,
    )
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Reveal(f32, f32, f32);
impl Reveal {
    pub fn apply(self, surface: El) -> El {
        animate(
            surface,
            Transition::offset(0., self.0).combined(Transition::opacity()),
            self.1,
            self.2,
        )
    }
}

pub(crate) fn panel(surface: El) -> El {
    PANEL.apply(surface)
}

pub(crate) fn screen(surface: El) -> El {
    let mut transition = Transition::offset(0., PAGE_SLIDE_DISTANCE / 2.);
    transition.insertion.opacity = 0.55;
    animate(
        surface,
        Transition::asymmetric(transition, Transition::none()),
        SCREEN_ENTER_DUR,
        0.,
    )
}

#[cfg(test)]
mod tests;
