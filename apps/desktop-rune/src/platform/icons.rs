use super::*;
use crate::design::{Palette, label};
use rune::{El, Pixels, SurfaceFit, col, el, row};

struct Choice {
    id: &'static str,
    name: &'static str,
    png: &'static [u8],
}

const CHOICES: &[Choice] = include!(concat!(env!("OUT_DIR"), "/app-icons.rs"));

fn thumbnails() -> Vec<Pixels> {
    include_bytes!(concat!(env!("OUT_DIR"), "/app-icons.rgba"))
        .chunks_exact(144 * 144 * 4)
        .map(|data| Pixels::from_rgba(144, 144, data.to_vec()))
        .collect()
}

pub(super) fn apply(id: &str) -> Result<(), String> {
    let choice = CHOICES
        .iter()
        .find(|choice| choice.id == id)
        .ok_or("Unknown application icon")?;
    if cfg!(target_os = "macos")
        && id == "A"
        && std::env::current_exe()
            .is_ok_and(|p| p.ends_with("Contents/MacOS/ngertiin-desktop-rune"))
    {
        rune::set_app_icon_choice(rune::AppIcon::Bundle)
    } else {
        rune::set_app_icon(choice.png)
    }
}

pub fn icon_choices(s: &State, p: &Palette) -> El {
    let images = s.platform.thumbnails.get_or_init(thumbnails);
    let description = if cfg!(target_os = "macos") {
        tr("Shown in the Dock while Ngertiin runs.")
    } else {
        tr("Used by the running window where supported. Pinned shortcuts keep their original icon.")
    };
    let mut grid = col()
        .role("group")
        .label(tr("App icon"))
        .w_full()
        .gap(8.)
        .child(label(tr("App icon"), 13., 500., p.ink))
        .child(label(description, 12., 400., p.muted).wrap());
    for (i, group) in CHOICES.chunks(8).enumerate() {
        let mut line = row().w_full().gap(8.);
        for (j, choice) in group.iter().enumerate() {
            let id = choice.id;
            let selected = s.platform.prefs.icon == id;
            let mut button = el()
                .key(format!("app-icon-{id}"))
                .role("button")
                .label(choice.name)
                .checked(selected)
                .focusable(true)
                .w_full()
                .aspect_ratio(1.)
                .radius(12.)
                .hover_fill(p.hover)
                .focus_border(p.focus)
                .on_press(move |s: &mut State| {
                    if !s.platform.suspended() && s.platform.prefs.icon != id {
                        match apply(id) {
                            Ok(()) => {
                                s.platform.prefs.icon = id.into();
                                s.platform.changed();
                            }
                            Err(_) => s.notice = tr("Could not change the app icon").into(),
                        }
                    }
                });
            button = button.pixels_fit(&images[i * 8 + j], SurfaceFit::Fit);
            if selected {
                button = button.border(2., p.active).fill(p.selected)
            }
            line = line.child(el().grow(1.).w(0.).min_w(0.).max_w(76.).child(button));
        }
        grid = grid.child(line)
    }
    grid
}

#[test]
fn icon_choices_match_the_shared_manifest() {
    assert_eq!(thumbnails().len(), CHOICES.len());
    for choice in CHOICES {
        assert!(choice.png.starts_with(b"\x89PNG\r\n"));
    }
    assert!(apply("../invalid").is_err());
}

#[test]
fn all_icon_buttons_fit_the_settings_column() {
    for width in [260., 680.] {
        let mut rt = rune::Runtime::new(
            State::default(),
            |s, _| icon_choices(s, &Palette::new(false)),
            (width, 400.),
            rune::Env::default(),
        );
        rt.frame(0.);
        for choice in CHOICES.iter() {
            let button = rt.find_by_role("button", choice.name).unwrap();
            let [x, _, w, h] = button.rect;
            assert!(
                x >= 0. && x + w <= width + 0.5 && w >= 24. && h >= 24.,
                "{:?}",
                button.rect
            );
        }
    }
}
