//! Native equivalents of web/src/lib/defaultAvatar.ts. DiceBear's Prng uses
//! independent draws keyed by UTF-16 FNV-1a(seed + ":" + option name).
//! See licenses/dicebear-{core,styles}.txt for provenance.
use super::avatars::mulberry32;
use rune::Pixels;

struct Layer {
    show: &'static str,
    chance: f64,
    pick: &'static str,
    overlays: usize,
    frames: &'static [[usize; 5]],
}
include!(concat!(env!("OUT_DIR"), "/default-avatars.rs"));

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum Kind {
    User,
    Team,
}

fn fnv(state: u32, unit: u16) -> u32 {
    (state ^ u32::from(unit)).wrapping_mul(16777619)
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(super) struct Seed(u32);

impl Seed {
    pub fn new(id: &str) -> Self {
        Self(id.encode_utf16().chain([b':' as u16]).fold(2166136261, fnv))
    }

    fn roll(self, key: &str) -> f64 {
        mulberry32(key.encode_utf16().fold(self.0, fnv))()
    }

    fn background(self, kind: Kind) -> [u8; 4] {
        let colors = match kind {
            Kind::User => USER_COLORS,
            Kind::Team => TEAM_COLORS,
        };
        let mut sorted = colors.to_vec();
        let mut next = mulberry32("backgroundColor".encode_utf16().fold(self.0, fnv));
        for i in (1..sorted.len()).rev() {
            sorted.swap(i, (next() * (i + 1) as f64) as usize);
        }
        let [_, r, g, b] = sorted[0].to_be_bytes();
        [r, g, b, 255]
    }

    fn user(self, rgba: &mut [u8]) {
        const ATLAS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/notionists.bin"));
        for layer in LAYERS {
            if layer.chance < 100. && self.roll(layer.show) * 100. >= layer.chance {
                continue;
            }
            let n = layer.frames.len() / layer.overlays;
            let variant = (self.roll(layer.pick) * n as f64) as usize;
            let overlay = if layer.overlays > 1
                && self.roll("clothesGraphicProbability") * 100. < GRAPHIC_CHANCE
            {
                1 + (self.roll("clothesGraphicVariant") * (layer.overlays - 1) as f64) as usize
            } else {
                0
            };
            let [mut src, left, top, right, bottom] =
                layer.frames[variant * layer.overlays + overlay];
            for y in top..bottom {
                let line = &mut rgba[(y * SIDE + left) * 4..(y * SIDE + right) * 4];
                for pixel in line.as_chunks_mut::<4>().0 {
                    let color = u32::from(ATLAS[src]);
                    let alpha = u32::from(ATLAS[src + 1]);
                    src += 2;
                    if alpha == 0 {
                        continue;
                    }
                    for dst in &mut pixel[..3] {
                        *dst =
                            ((color * alpha + u32::from(*dst) * (255 - alpha) + 127) / 255) as u8;
                    }
                }
            }
        }
    }

    fn team(self, rgba: &mut [u8]) {
        const GLASS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/glass.bin"));
        // Glass composes two translated, rotated white shapes over a solid
        // background. Inverse-map pixel centers to the padded, preblurred mask.
        for shape in ["shape02", "shape01"] {
            let draw = |key: &str| self.roll(&format!("{shape}{key}")) as f32;
            // Keep the index draw in f64. An f32 can round the last draw up to 1.
            let variant = (self.roll(&format!("{shape}Variant")) * SHAPES as f64) as usize;
            let mask = &GLASS[variant * MASK * MASK..];
            let (sin, cos) = (draw("Rotate") * 320. - 160.).to_radians().sin_cos();
            let cx = 50. + (draw("TranslateX") - 0.5) * 150.;
            let cy = 50.3 + (draw("TranslateY") - 0.5) * 149.4;
            for (i, pixel) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                let x = (i % SIDE) as f32;
                let y = (i / SIDE) as f32;
                let dx = (x + 0.5) * (100. / SIDE as f32) - cx;
                let dy = (y + 0.5) * (100. / SIDE as f32) - cy;
                let u = (125. + cos * dx + sin * dy).floor() as i32;
                let v = (124.7 - sin * dx + cos * dy).floor() as i32;
                if !(0..MASK as i32).contains(&u) || !(0..MASK as i32).contains(&v) {
                    continue;
                }
                // Screen with white at 60% opacity (3/5), rounded to the nearest byte.
                let alpha = u32::from(mask[v as usize * MASK + u as usize]) * 3;
                for dst in &mut pixel[..3] {
                    *dst += ((u32::from(255 - *dst) * alpha + 637) / 1275) as u8;
                }
            }
        }
    }

    fn rgba(self, kind: Kind) -> Vec<u8> {
        let mut rgba = self.background(kind).repeat(SIDE * SIDE);
        match kind {
            Kind::User => self.user(&mut rgba),
            Kind::Team => self.team(&mut rgba),
        }
        rgba
    }

    pub fn pixels(self, kind: Kind) -> Pixels {
        Pixels::from_rgba(SIDE as u32, SIDE as u32, self.rgba(kind))
    }
}

#[test]
fn seeded_user_and_team_match_the_complete_web_svgs() {
    let seeds: &[&str] = include!(concat!(env!("OUT_DIR"), "/default-seeds.rs"));
    let refs = include_bytes!(concat!(env!("OUT_DIR"), "/default-refs.rgba"));
    let mut references = refs.as_chunks::<{ SIDE * SIDE * 4 }>().0.iter();
    for id in seeds {
        for kind in [Kind::User, Kind::Team] {
            let actual = Seed::new(id).rgba(kind);
            let expected = references.next().unwrap();
            let delta: usize = actual
                .iter()
                .zip(expected)
                .map(|(a, b)| usize::from(a.abs_diff(*b)))
                .sum();
            let mean = delta as f64 / (SIDE * SIDE * 3) as f64;
            let team = kind == Kind::Team;
            assert!(
                mean < if team { 1. } else { 0.1 },
                "{id}, team={team}, mean channel difference {mean}"
            );
        }
    }
    assert!(references.next().is_none());
}
