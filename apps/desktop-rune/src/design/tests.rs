use super::*;
use rune::{Env, Key, KeyEvent, Runtime, col, el};

#[test]
fn semantic_colors_keep_straight_alpha_and_srgb() {
    let paper = Palette::new(false);
    let ink = Palette::new(true);
    assert_eq!(paper.canvas, Color::srgb(0xfafafa));
    assert_eq!(ink.canvas, Color::srgb(0x080808));
    assert_eq!(paper.hover, Color::srgb(0x191919).alpha(0.045));
    assert_eq!(ink.selected, Color::srgb(0xf5f5f5).alpha(0.125));
    assert_eq!(paper.focus, Color::srgb(0xc64635));
    assert_eq!(ink.focus, Color::srgb(0xff826d));
    assert_eq!(glyph("panel-left").view_box(), Some([0., 0., 24., 24.]));
}

#[test]
fn controls_keep_semantics_and_pointer_feedback_in_both_themes() {
    for dark in [false, true] {
        let mut rt = Runtime::new(
            State::default(),
            |_, cx| {
                let p = Palette::new(cx.system_dark());
                col()
                    .w_full()
                    .h_full()
                    .fill(p.canvas)
                    .child(
                        p.primary("Continue", false, |_| panic!("disabled"))
                            .key("disabled"),
                    )
                    .child(
                        p.icon_button("search", "Search", |s| s.notice = "search".into())
                            .key("search"),
                    )
                    .child(p.field(el().size(108., 30.).key("invalid"), true))
            },
            (720., 500.),
            Env::new(dark, 2.),
        );
        rt.set_tab_visits_controls(true);
        rt.frame(0.);
        let disabled = rt.find_by_role("button", tr("Continue")).unwrap();
        assert!(disabled.disabled && !disabled.focusable);
        assert_eq!(disabled.fill, Palette::new(dark).sunken);
        let error = rt
            .elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some("invalid"))
            .unwrap();
        assert_eq!(error.border_color, Some(Palette::new(dark).danger));
        rt.key(KeyEvent::from(Key::Tab));
        rt.frame(0.016);
        let search = |rt: &Runtime<State>| rt.find_by_role("button", tr("Search")).unwrap();
        assert!(search(&rt).focus_visible);
        let (x, y) = rt.find("search").unwrap();
        rt.pointer_move(x, y);
        rt.frame(0.);
        rt.frame(0.16);
        assert_eq!(search(&rt).effective_fill, Some(Palette::new(dark).hover));
        rt.pointer_down(x, y);
        rt.frame(0.);
        rt.frame(0.16);
        assert!(search(&rt).scale < 1.);
        rt.pointer_up(x, y);
        rt.frame(0.);
        assert_eq!(rt.state.notice, "search");
    }
}

#[test]
fn runtime_badge_stays_fixed_while_the_avatar_hops_once() {
    let chat = serde_json::json!({"faces":[{"id":"dara","agent":{
        "provider":"opencode", "avatar":"07-ada", "avatarBackground":"lilac", "isChiefOfStaff":true
    }}]});
    assert!(provider_mark("unknown").is_none());
    assert_eq!(
        provider_mark("opencode").unwrap().view_box(),
        Some([96., 96., 320., 320.])
    );
    for dark in [false, true] {
        for reduced in [false, true] {
            let mut rt = Runtime::new(
                State {
                    chat: chat.clone(),
                    ..Default::default()
                },
                |s, cx| {
                    Palette::set_reduced_motion(cx.is_reduced_motion());
                    el().size(90., 90.).padding(12.).child(chat_avatar(
                        s,
                        &s.chat,
                        36.,
                        cx.system_dark(),
                    ))
                },
                (90., 90.),
                Env::new(dark, 2.),
            );
            rt.set_system_reduced_motion(reduced);
            rt.frame(0.);
            let sprite_y = |rt: &Runtime<State>| {
                rt.elements()
                    .into_iter()
                    .find(|e| e.rect[2] == 36. && e.radius == 0.)
                    .unwrap()
                    .rect[1]
            };
            let badge = |rt: &Runtime<State>| {
                rt.elements()
                    .into_iter()
                    .find(|e| e.fill == Palette::new(dark).sheet && e.rect[2] == 12.)
                    .unwrap()
                    .rect
            };
            assert_eq!(badge(&rt), [36., 36., 12., 12.]);
            let crown = rt
                .elements()
                .into_iter()
                .find(|e| e.rect[2] == 16.)
                .unwrap();
            assert!((crown.rect[0] + 8. - 16.9).abs() < 0.5);
            assert!((crown.rect[1] + 8. - 13.2).abs() < 0.5);
            assert_eq!(sprite_y(&rt), 12.);
            rt.pointer_move(30., 30.);
            for _ in 0..18 {
                rt.frame(1. / 60.);
            }
            assert_eq!(badge(&rt), [36., 36., 12., 12.]);
            if reduced {
                assert_eq!(sprite_y(&rt), 12.);
            } else {
                assert!(sprite_y(&rt) < 8., "{}", sprite_y(&rt));
            }
            for _ in 0..30 {
                rt.frame(1. / 60.);
            }
            assert_eq!(sprite_y(&rt), 12.);
            assert!(!rt.animating());
        }
    }
}

#[test]
fn motion_matches_css_and_reverses_without_a_position_jump() {
    assert_eq!(
        (DURATION_QUICK, DROPDOWN_OPEN_DUR, DROPDOWN_CLOSE_DUR),
        (0.15, 0.25, 0.15)
    );
    assert_eq!(
        (DROPDOWN_PRE_SCALE, DROPDOWN_CLOSING_SCALE, MODAL_SCALE),
        (0.97, 0.99, 0.96)
    );
    assert_eq!(PANEL, Reveal(100., 0.4, 0.35));
    assert_eq!(DETAIL, Reveal(10., 0.22, 0.15));
    assert_eq!(LOADED, Reveal(14., 0.28, 0.16));
    assert_eq!(COMPOSER, Reveal(14., 0.36, 0.16));
    assert_eq!(SEND, Reveal(6., 0.25, 0.35));
    assert_eq!(SMOOTH, Easing::cubic(0.22, 1., 0.36, 1.));
    for reduced in [false, true] {
        let mut rt = Runtime::new(
            false,
            |show, _| {
                let page = col().size(240., 320.);
                if !show {
                    return page;
                }
                page.child(panel(el().key("panel").size(80., 40.).fill(Color::WHITE)))
                    .child(modal(el().key("modal").size(80., 40.).fill(Color::WHITE)))
                    .child(dropdown(el().key("menu").size(80., 40.).fill(Color::WHITE)))
            },
            (240., 320.),
            Env::default(),
        );
        rt.set_system_reduced_motion(reduced);
        rt.frame(0.);
        rt.update(|show, _| *show = true);
        rt.frame(0.);
        let item = |rt: &Runtime<bool>, key: &str| {
            rt.elements()
                .into_iter()
                .find(|e| e.key.as_deref() == Some(key))
                .unwrap()
        };
        rt.frame(0.04);
        let y = item(&rt, "panel").rect[1];
        if reduced {
            assert_eq!(y, 0.);
            assert_eq!(item(&rt, "modal").scale, 1.);
        } else {
            assert!((y - 100. * (1. - SMOOTH.eval(0.1))).abs() < 1.);
            assert!(item(&rt, "modal").scale < item(&rt, "menu").scale);
            rt.update(|show, _| *show = false);
            rt.frame(0.);
            assert!((item(&rt, "panel").rect[1] - y).abs() < 1.);
            rt.frame(0.035);
            assert!(item(&rt, "panel").rect[1] > y);
        }
    }
}
