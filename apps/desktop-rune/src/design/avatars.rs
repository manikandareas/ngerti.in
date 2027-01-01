use super::*;
use rune::{AnimatedRgba, ImageFilter, Live, Pixels, SurfaceFit, el};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::{sync::Arc, time::Duration};

thread_local! {
    static REDUCED: Cell<bool> = const { Cell::new(false) };
}

impl Palette {
    // Set at the start of each window's render. A Rune Live pulse still snaps to
    // its peak under Reduce Motion, so omit the binding and handler altogether.
    pub fn set_reduced_motion(reduced: bool) {
        REDUCED.set(reduced);
    }

    pub fn login_artwork(&self, requested: bool, mfa: bool) -> El {
        macro_rules! scene {
            ($name:literal) => {
                Pixels::from_rgba(
                    208,
                    60,
                    include_bytes!(concat!(env!("OUT_DIR"), "/office-", $name, ".rgba")).to_vec(),
                )
            };
        }
        thread_local! {
            static OFFICE: [[Pixels; 3]; 2] = [
                [scene!("paper-start"), scene!("paper-code"), scene!("paper-mfa")],
                [scene!("ink-start"), scene!("ink-code"), scene!("ink-mfa")],
            ];
        }
        let scene = if mfa { 2 } else { usize::from(requested) };
        OFFICE.with(|images| {
            el().w_full()
                .aspect_ratio(3.5)
                .min_h(78.)
                .max_h(158.)
                .pixels_fit(&images[self.dark as usize][scene], SurfaceFit::Fill)
                .image_filter(ImageFilter::Nearest)
                .a11y_hidden()
        })
    }
}

pub(crate) fn office(dark: bool) -> El {
    Palette::new(dark).login_artwork(false, false)
}

fn hash(seed: &str) -> u32 {
    seed.chars()
        .fold(2166136261, |n, ch| (n ^ ch as u32).wrapping_mul(16777619))
}

// Match the width model in web/src/lib/avatarInitials.ts, including mixed scripts.
fn full_width(c: char) -> bool {
    matches!(c as u32, 0x1100..=0x11ff | 0x2e80..=0x303f | 0x3041..=0x33ff |
        0x3400..=0x4dbf | 0x4e00..=0x9fff | 0xa960..=0xa97f | 0xac00..=0xd7a3 |
        0xf900..=0xfaff | 0xfe30..=0xfe4f | 0xff01..=0xff60 | 0xffe0..=0xffe6 |
        0x20000..=0x3fffd)
}

fn initials(name: &str, diameter: f32) -> (String, f32) {
    let mut words = name.split_whitespace();
    let mut first = words.next().unwrap_or("?").chars();
    let initial = first.next().unwrap_or('?');
    let second = words
        .next_back()
        .and_then(|w| w.chars().next())
        .or_else(|| first.next())
        .filter(|_| !full_width(initial));
    let text: String = std::iter::once(initial)
        .chain(second)
        .filter_map(|c| c.to_uppercase().next())
        .collect();
    let width: f32 = text
        .chars()
        .map(|c| if full_width(c) { 1. } else { 0.62 })
        .sum();
    (text, (diameter * 0.52).min(diameter * 0.84 / width).floor())
}

pub(crate) fn avatar(name: &str, diameter: f32) -> El {
    let (from, to) = GRADIENTS[hash(name.trim()) as usize % GRADIENTS.len()];
    let (text, size) = initials(name, diameter);
    el().size(diameter, diameter)
        .radius(diameter / 2.)
        .center()
        .linear_gradient(
            std::f32::consts::FRAC_PI_4 * 3.,
            [(0., Color::srgb(from)), (1., Color::srgb(to))],
        )
        .child(label(&text, size, 600., Color::WHITE))
        .a11y_hidden()
}

pub(super) fn mulberry32(mut state: u32) -> impl FnMut() -> f64 {
    move || {
        state = state.wrapping_add(0x6d2b79f5);
        let mut n = (state ^ (state >> 15)).wrapping_mul(1 | state);
        n ^= n.wrapping_add((n ^ (n >> 7)).wrapping_mul(61 | n));
        f64::from(n ^ (n >> 14)) / 4294967296.
    }
}

// This is the FNV + Mulberry32 sequence from packages/pixel-avatar/engine.ts.
// Keep the name draw in the sequence so the remaining choices stay stable.
fn seeded(seed: &str) -> Recipe {
    let mut next = mulberry32(hash(seed));
    let pick = |r: f64, choices: &[&str]| (r * choices.len() as f64) as usize;
    let accessory = if next() < 0.45 {
        0
    } else {
        pick(next(), ACCESSORIES)
    };
    next();
    let shape = pick(next(), SHAPES);
    let color = pick(next(), COLORS);
    let face = pick(next(), FACES);
    let animation = if next() < 0.35 {
        0
    } else {
        pick(next(), ANIMATIONS)
    };
    Recipe::new(
        shape,
        face,
        accessory,
        next() < 0.75,
        next() < 0.25,
        color,
        (animation, seed),
    )
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Recipe {
    frame: usize,
    color: usize,
    animation: usize,
    phase: usize,
}

impl Recipe {
    fn new(
        shape: usize,
        face: usize,
        accessory: usize,
        blush: bool,
        outline: bool,
        color: usize,
        (animation, seed): (usize, &str),
    ) -> Self {
        let phase = seed.chars().fold(0, |phase, ch| {
            (phase + usize::from(ch.encode_utf16(&mut [0; 2])[0]) * 97) % 3600
        });
        let form = (shape * FACES.len() + face) * ACCESSORIES.len() + accessory;
        Self {
            frame: form * 4 + 2 * blush as usize + outline as usize,
            color,
            animation,
            phase: phase / FRAME_MS as usize,
        }
    }

    fn parse(value: &str) -> Option<Self> {
        if value.len() > 256 {
            return None;
        }
        let mut parts = value.split(':');
        if parts.next()? != "pixel-v1" {
            return None;
        }
        let seed = parts.next()?;
        if !(1..=128).contains(&seed.len())
            || !seed
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return None;
        }
        let find = |choices: &[&str], part: &str| choices.iter().position(|c| *c == part);
        let shape = find(SHAPES, parts.next()?)?;
        let color = find(COLORS, parts.next()?)?;
        let face = find(FACES, parts.next()?)?;
        let animation = find(ANIMATIONS, parts.next()?)?;
        let accessory = find(ACCESSORIES, parts.next()?)?;
        let flag = |s| match s {
            "1" => Some(true),
            "0" => Some(false),
            _ => None,
        };
        let blush = flag(parts.next()?)?;
        let outline = flag(parts.next()?)?;
        parts.next().is_none().then(|| {
            Self::new(
                shape,
                face,
                accessory,
                blush,
                outline,
                color,
                (animation, seed),
            )
        })
    }

    fn resolve(seed: &str, picked: &str) -> Self {
        if let Some(parsed) = Self::parse(picked) {
            return parsed;
        }
        if let Some((n, name)) = picked.split_once('-')
            && n.len() == 2
            && n.bytes().all(|b| b.is_ascii_digit())
            && (1..=40).contains(&name.len())
            && name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        {
            return seeded(picked);
        }
        seeded(seed)
    }

    const COSTUMES: usize = FACES.len() * ACCESSORIES.len() * 4;

    fn rgba(self, pose: u8) -> Vec<u8> {
        const ATLAS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/avatars.bin"));
        const BLOCKS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/avatar-blocks.bin"));
        const ROWS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/avatar-rows.bin"));
        let [start, count] = BANKS[self.frame / Self::COSTUMES];
        let frame = (start + self.frame % Self::COSTUMES * count + usize::from(pose)) * 8;
        let mut bytes = Vec::with_capacity(32 * 32 * 4);
        for block in ATLAS[frame..frame + 8].as_chunks::<2>().0 {
            let at = usize::from(u16::from_le_bytes(*block)) * 16;
            for pair in BLOCKS[at..at + 16].as_chunks::<2>().0 {
                let row = usize::from(u16::from_le_bytes(*pair)) * 32;
                for &index in &ROWS[row..row + 32] {
                    bytes.extend_from_slice(&PALETTES[self.color][index as usize].to_be_bytes());
                }
            }
        }
        bytes
    }

    fn animation(self) -> AnimatedRgba {
        let frames = &TRACKS[self.frame / Self::COSTUMES][self.animation];
        let mut delays = Vec::new();
        let mut rgba = Vec::new();
        let mut unique = std::collections::HashMap::new();
        let mut previous = None;
        for i in 0..frames.len() {
            let pose = frames[(self.phase + i) % frames.len()];
            if previous == Some(pose) {
                *delays.last_mut().unwrap() += FRAME_MS;
            } else {
                let bytes: &mut Arc<[u8]> =
                    unique.entry(pose).or_insert_with(|| self.rgba(pose).into());
                rgba.push(bytes.clone());
                delays.push(FRAME_MS);
                previous = Some(pose);
            }
        }
        AnimatedRgba::new(32, 32, rgba, delays)
    }

    fn idle(self, s: &State) -> Option<Pixels> {
        if ANIMATIONS[self.animation] == "still" || REDUCED.get() {
            return None;
        }
        // Cache only the public recipe indices and the coarse animation phase.
        let mut key = [0; 32];
        key[..4].copy_from_slice(&(self.frame as u32).to_le_bytes());
        key[4..7].copy_from_slice(&[self.color as u8, self.animation as u8, self.phase as u8]);
        s.portraits.sprite(key, || self.animation())
    }

    fn pixels(self) -> Pixels {
        // Cache the public combination only, never account IDs, URLs, names or seeds.
        type Still = ((usize, usize), Pixels);
        thread_local! {
            static CACHE: RefCell<VecDeque<Still>> = const { RefCell::new(VecDeque::new()) };
        }
        let key = (self.frame, self.color);
        CACHE.with_borrow_mut(|cache| {
            if let Some((_, image)) = cache.iter().find(|(recipe, _)| *recipe == key) {
                return image.clone();
            }
            if cache.len() >= 128 {
                cache.pop_front();
            }
            let image = Pixels::from_rgba(32, 32, self.rgba(0));
            cache.push_back((key, image.clone()));
            image
        })
    }
}

pub(crate) fn chat_avatar(s: &State, chat: &Value, diameter: f32, dark: bool) -> El {
    let p = Palette::new(dark);
    let faces = chat["faces"].as_array().map_or(&[][..], Vec::as_slice);
    match faces {
        [] if chat["faces"].is_array() => el()
            .size(diameter, diameter)
            .center()
            .radius(4.)
            .fill(p.ink.alpha(0.09))
            .child(icon("hash", diameter * 0.6, p.secondary))
            .a11y_hidden(),
        [] => bot(s, chat, &chat["sessionId"], diameter, &p, true),
        [face] => member(s, face, diameter, &p, true),
        _ => {
            // Same recent-speaker order and 36-point coordinate grid as channelParts.tsx.
            let scale = diameter / 36.;
            let mut cluster = el()
                .size(diameter, diameter)
                .radius(4.)
                .fill(p.ink.alpha(0.09));
            for (face, (x, y, d)) in
                faces
                    .iter()
                    .zip([(0., 0., 24.), (18., 12., 18.), (5., 22., 14.)])
            {
                let d = d * scale;
                cluster = cluster.child(
                    el().absolute(x * scale, y * scale)
                        .size(d, d)
                        .radius(d / 2.)
                        .fill(p.sunken)
                        .clip_rounded(d / 2.)
                        .child(member(s, face, d, &p, false)),
                );
            }
            cluster.a11y_hidden()
        }
    }
}

fn member(s: &State, face: &Value, diameter: f32, p: &Palette, single: bool) -> El {
    if face["agent"].is_object() {
        bot(s, &face["agent"], &face["id"], diameter, p, single)
    } else {
        profile_avatar(s, face, diameter)
    }
}

fn bot(s: &State, agent: &Value, id: &Value, diameter: f32, p: &Palette, single: bool) -> El {
    let uploaded = s.portraits.get(s, &agent["avatar"]);
    let recipe = Recipe::resolve(
        id.as_str().unwrap_or_default(),
        agent["avatar"].as_str().unwrap_or_default(),
    );
    let tint = p.tint(agent["avatarBackground"].as_str().unwrap_or_default());
    let sprite = if let Some(photo) = uploaded.as_ref() {
        portraits::photo(photo, diameter)
    } else {
        // Only the sidebar and avatar chooser run idle loops. Message rows stay still.
        let pixels = if single && (diameter == 36. || diameter >= 96.) {
            recipe.idle(s).unwrap_or_else(|| recipe.pixels())
        } else {
            recipe.pixels()
        };
        el().size(diameter, diameter)
            .pixels(&pixels)
            .image_filter(ImageFilter::Nearest)
    };
    let disc = el()
        .size(diameter, diameter)
        .radius(diameter / 2.)
        .fill(tint)
        .a11y_hidden();
    if !single {
        return disc.child(sprite);
    }
    let disc = if REDUCED.get() || uploaded.is_some() {
        disc.child(sprite)
    } else {
        // A one-shot, paint-only hop. Leave the hit area, background disc and badge still.
        let lift = Live::new([0., 0.]);
        let half = Duration::from_millis(BOUNCE_HALF_MS);
        let motion = lift
            .smooth_with(Curve::tween(half.as_secs_f32(), Easing::EASE_OUT))
            .rest_with(Curve::tween(half.as_secs_f32(), Easing::EASE_IN));
        disc.child(sprite.live_offset(motion))
            .on_hover_change_any(move |inside, tx| {
                tx.live_only();
                if inside {
                    lift.pulse([0., -diameter * BOUNCE_LIFT], [0., 0.], half);
                }
            })
    };
    let disc = if agent["isChiefOfStaff"] == true {
        thread_local! {
            static MARK: Pixels = Pixels::from_rgba(
                128, 128, include_bytes!(concat!(env!("OUT_DIR"), "/crown.rgba")).to_vec()
            );
        }
        let dot = (diameter / 18.).max(1.);
        let mark = el()
            // Preserve the centre of the original 7 × 4 mark at (-15%, -35%).
            .size(8. * dot, 8. * dot)
            .absolute(-1.55 * dot, -3.4 * dot)
            .image_filter(ImageFilter::Nearest);
        disc.child(MARK.with(|pixels| mark.pixels(pixels)))
    } else {
        disc
    };
    let Some(mark) = agent["provider"].as_str().and_then(provider_mark) else {
        return disc;
    };
    let badge = if diameter <= 24. { 9. } else { 12. };
    disc.child(
        el().pin(None, None, Some(0.), Some(0.))
            .size(badge, badge)
            .radius(2.)
            .center()
            .fill(p.sheet)
            .box_shadow(shadow(0., 0., 1.5, p.sheet))
            .child(rune::icon(mark, badge - 3.).color(p.secondary)),
    )
}

#[test]
fn initials_keep_the_first_and_last_words_and_fit_the_disc() {
    for (name, expected) in [
        ("  ", "?"),
        ("工作室", "工"),
        ("  ada   king lovelace ", "AL"),
        ("ßeta", "SE"),
        ("דוד", "דו"),
        ("A 雪", "A雪"),
    ] {
        assert_eq!(initials(name, 20.), (expected.into(), 10.));
    }
}

#[test]
fn seeded_avatar_matches_the_web_engine_pixel_for_pixel() {
    // FNV-1a of the shared renderer's unpremultiplied RGBA for samplePose("still", 0).
    for (seed, expected) in [
        ("one", 0xecdfa317),
        ("29-amelia-earhart", 0xfbd317e2),
        ("office-agent-123", 0xda3d0676),
        ("🌱雪", 0x0eb44a73),
        ("07-ada", 0xfeafdf33),
        ("Hana", 0xeb2026ff),
    ] {
        let actual = seeded(seed)
            .rgba(0)
            .into_iter()
            .fold(2166136261u32, |h, b| (h ^ b as u32).wrapping_mul(16777619));
        assert_eq!(actual, expected, "{seed}");
    }
    let picked = "pixel-v1:one:mushroom:butter:surprised:jelly:bow:0:1";
    assert_eq!(Recipe::resolve("other", picked), seeded("one"));
    assert_eq!(Recipe::resolve("other", "07-ada"), seeded("07-ada"));
    assert_eq!(
        Recipe::resolve("other", &format!("{picked}:0")),
        seeded("other")
    );
}

#[test]
fn compressed_motion_tracks_match_all_web_poses_including_blinks() {
    // FNV-1a over one full blink interval sampled at the web renderer's frame rate.
    for (name, expected) in [
        ("idle", 0x5074f85f),
        ("bounce", 0x3298c886),
        ("jelly", 0x692bc775),
        ("float", 0xad5baf85),
        ("peek", 0xe78bc59b),
        ("nervous", 0x86a12045),
        ("sleep", 0xdd3ecd85),
        ("still", 0x93c10a45),
    ] {
        let id = format!("pixel-v1:one:mushroom:butter:surprised:{name}:bow:0:1");
        let animation = Recipe::parse(&id).unwrap().animation();
        assert_eq!(animation.delays_ms.iter().sum::<u32>(), 3600);
        let mut hash = 2166136261u32;
        for (frame, delay) in animation.frames.iter().zip(&animation.delays_ms) {
            for _ in 0..delay / FRAME_MS {
                for b in frame.iter() {
                    hash = (hash ^ u32::from(*b)).wrapping_mul(16777619);
                }
            }
        }
        assert_eq!(hash, expected, "{name}");
    }
}
