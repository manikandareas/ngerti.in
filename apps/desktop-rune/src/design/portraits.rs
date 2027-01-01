//! Each signed-in window owns its image handles. Dropping a scope drops all
//! references, including pending work queued in Rune's bounded fetch pool.
use super::{
    avatars::avatar,
    defaults::{Kind, Seed},
};
use crate::State;
use rune::{AnimatedRgba, El, Image, ImageCache, ImageError, ImageLimits, Pixels, SurfaceFit, el};
use serde_json::Value;
use std::{
    cell::RefCell,
    collections::HashMap,
    sync::Arc,
    time::{Duration, Instant},
};

const MAX_IMAGES: usize = 96;
const LIMITS: ImageLimits = ImageLimits::new()
    .with_first_frame_only(true)
    .with_max_side(256)
    .with_max_pixels(256 * 256)
    .with_max_source_side(256)
    .with_max_encoded_bytes(2 * 1024 * 1024)
    .with_max_alloc(4 * 1024 * 1024);

struct Entry {
    image: Image,
    seen: u64,
    requested: Instant,
}

struct Scope {
    server: String,
    user: String,
    team: String,
    lifetime: Arc<()>,
    cache: ImageCache,
    entries: HashMap<String, Entry>,
    defaults: HashMap<(Kind, Seed), (u64, Pixels)>,
    sprites: HashMap<[u8; 32], (u64, Image)>,
    frame: u64,
}

#[derive(Default)]
pub(crate) struct Portraits(RefCell<Option<Scope>>);

impl Portraits {
    pub fn begin_frame(&self, s: &State) {
        let mut active = self.0.borrow_mut();
        let (Some(api), Some(handle)) = (&s.api, &s.handle) else {
            *active = None;
            return;
        };
        if s.user.is_empty() || s.platform.suspended() {
            *active = None;
            return;
        }
        if let Some(scope) = active.as_mut()
            && scope.server == api.server_label()
            && scope.user == s.user
            && scope.team == s.team
        {
            scope.frame += 1;
            return;
        }
        let lifetime = Arc::new(());
        let pending = Arc::downgrade(&lifetime);
        let handle = handle.clone();
        let cache = ImageCache::new(Arc::new(move || {
            let pending = pending.clone();
            handle.update_if(move |state, _| {
                pending.upgrade().is_some() && !state.platform.suspended()
            });
        }));
        *active = Some(Scope {
            server: api.server_label().to_owned(),
            user: s.user.clone(),
            team: s.team.clone(),
            lifetime,
            cache,
            entries: HashMap::new(),
            defaults: HashMap::new(),
            sprites: HashMap::new(),
            frame: 1,
        });
    }

    fn generated(&self, kind: Kind, id: &str) -> Option<Pixels> {
        if id.is_empty() {
            return None;
        }
        let seed = Seed::new(id);
        let mut active = self.0.borrow_mut();
        let Some(scope) = active.as_mut() else {
            return Some(seed.pixels(kind));
        };
        let now = scope.frame;
        if scope.defaults.len() >= MAX_IMAGES && !scope.defaults.contains_key(&(kind, seed)) {
            scope.defaults.retain(|_, (seen, _)| *seen + 1 >= now);
            if scope.defaults.len() >= MAX_IMAGES {
                return None;
            }
        }
        let (seen, pixels) = scope
            .defaults
            .entry((kind, seed))
            .or_insert_with(|| (now, seed.pixels(kind)));
        *seen = now;
        Some(pixels.clone())
    }

    // Bounded independently from uploaded photos. Rune samples animated images
    // only while they are actually painted, and sleeps between frame changes.
    pub(super) fn sprite(
        &self,
        key: [u8; 32],
        bake: impl FnOnce() -> AnimatedRgba,
    ) -> Option<Pixels> {
        let mut active = self.0.borrow_mut();
        let scope = active.as_mut()?;
        let now = scope.frame;
        if scope.sprites.len() >= 24 && !scope.sprites.contains_key(&key) {
            scope.sprites.retain(|_, (seen, _)| *seen + 1 >= now);
            if scope.sprites.len() >= 24 {
                return None;
            }
        }
        let (seen, image) = scope.sprites.entry(key).or_insert_with(|| {
            let limits = ImageLimits::new().with_max_side(32).with_mips(false);
            (now, scope.cache.rgba_animated_keyed(key, bake(), limits))
        });
        *seen = now;
        image.size().map(|_| image.pixels().clone())
    }

    pub(super) fn get(&self, s: &State, source: &Value) -> Option<Pixels> {
        let url = source.as_str().filter(|u| !u.is_empty())?;
        let api = s.api.as_ref()?;
        let mut active = self.0.borrow_mut();
        let scope = active.as_mut()?;
        if s.platform.suspended()
            || scope.server != api.server_label()
            || scope.user != s.user
            || scope.team != s.team
        {
            return None;
        }
        if let Some(entry) = scope.entries.get_mut(url) {
            entry.seen = scope.frame;
            if entry.image.error().is_none() || entry.requested.elapsed() < Duration::from_secs(30)
            {
                return entry.image.size().map(|_| entry.image.pixels().clone());
            }
            scope.entries.remove(url);
        }
        if !api.hosted_portrait(url) {
            return None;
        }
        if scope.entries.len() >= MAX_IMAGES {
            // Never churn the currently drawn list just because it has more than MAX_IMAGES faces.
            let key = scope
                .entries
                .iter()
                .filter(|(_, e)| e.seen + 1 < scope.frame)
                .min_by_key(|(_, e)| e.seen)?
                .0
                .clone();
            scope.entries.remove(&key);
        }
        let pending = Arc::downgrade(&scope.lifetime);
        let api = api.clone();
        let path = url.to_owned();
        let key = ring::digest::digest(&ring::digest::SHA256, url.as_bytes());
        let image = scope.cache.fetch_keyed_scaled_with_limits(
            key.as_ref().try_into().ok()?,
            128.,
            1.,
            LIMITS,
            move |limit| {
                pending
                    .upgrade()
                    .and_then(|_| api.portrait_bytes(&path, limit))
                    .ok_or_else(|| ImageError("Portrait unavailable".into()))
            },
        );
        scope.entries.insert(
            url.to_owned(),
            Entry {
                image,
                seen: scope.frame,
                requested: Instant::now(),
            },
        );
        None
    }
}

pub(super) fn photo(image: &Pixels, diameter: f32) -> El {
    el().size(diameter, diameter)
        .radius(diameter / 2.)
        .pixels_fit(image, SurfaceFit::Fill)
        .a11y_hidden()
}

pub(crate) fn profile_avatar(s: &State, profile: &Value, diameter: f32) -> El {
    s.portraits
        .get(s, &profile["avatarURL"])
        .or_else(|| s.portraits.generated(Kind::User, profile["id"].as_str()?))
        .map_or_else(
            || {
                let name = ["name", "username", "email"]
                    .into_iter()
                    .filter_map(|key| profile[key].as_str())
                    .find(|value| !value.trim().is_empty())
                    .unwrap_or("?");
                avatar(name, diameter)
            },
            |image| photo(&image, diameter),
        )
}

pub(crate) fn workspace_icon(s: &State, name: &str, diameter: f32) -> El {
    s.teams
        .iter()
        .find(|team| team["id"] == s.team)
        .and_then(|team| s.portraits.get(s, &team["avatarUrl"]))
        .or_else(|| s.portraits.generated(Kind::Team, &s.team))
        .map_or_else(|| avatar(name, diameter), |image| photo(&image, diameter))
}

pub(crate) fn team_avatar(s: &State, name: &str, diameter: f32) -> El {
    let profile = &s.account.profile;
    let badge = if profile.is_object() { 16. } else { diameter };
    let team = workspace_icon(s, name, badge);
    if !profile.is_object() {
        return team;
    }
    el().size(diameter, diameter)
        .a11y_hidden()
        .child(profile_avatar(s, profile, diameter))
        .child(team.radius(5.).pin(None, None, Some(-6.), Some(-4.)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reduced_motion_and_message_rows_skip_idle_work_and_logout_releases_images() {
        use crate::design::{Palette, chat_avatar};
        let s = State::default();
        let lifetime = Arc::new(());
        let pending = Arc::downgrade(&lifetime);
        s.portraits.0.replace(Some(Scope {
            server: "fixture".into(),
            user: "user".into(),
            team: "orbit".into(),
            lifetime,
            cache: ImageCache::new(Arc::new(|| {})),
            entries: HashMap::new(),
            defaults: HashMap::new(),
            sprites: HashMap::new(),
            frame: 1,
        }));
        let chat = serde_json::json!({"faces":[{"id":"d","agent":{
            "avatar":"pixel-v1:one:mushroom:butter:surprised:idle:bow:0:1"
        }}]});
        Palette::set_reduced_motion(true);
        let _ = chat_avatar(&s, &chat, 36., false);
        Palette::set_reduced_motion(false);
        let _ = chat_avatar(&s, &chat, 26., false);
        assert!(s.portraits.0.borrow().as_ref().unwrap().sprites.is_empty());
        for dark in [false, true] {
            let _ = chat_avatar(&s, &chat, 36., dark);
        }
        {
            let scope = s.portraits.0.borrow();
            let sprites = &scope.as_ref().unwrap().sprites;
            assert_eq!(sprites.len(), 1);
            let (_, image) = sprites.values().next().unwrap();
            assert_eq!(image.wait().unwrap(), [32, 32]);
            assert!(image.frames_rgba().unwrap().count() > 1);
        }
        s.portraits.begin_frame(&s);
        assert!(pending.upgrade().is_none());
        assert!(s.portraits.0.borrow().is_none());
    }

    #[test]
    fn webp_photos_decode_with_limits_and_reject_oversized_sources() {
        let cache = ImageCache::new(Arc::new(|| {}));
        for (index, width) in [256, 257].into_iter().enumerate() {
            let bytes =
                rune::encode_webp_lossless(width, 128, &vec![128; width as usize * 128 * 4])
                    .unwrap();
            let image = cache.fetch_keyed_scaled_with_limits(
                [index as u8; 32],
                128.,
                1.,
                LIMITS,
                move |limit| {
                    assert!(bytes.len() <= limit);
                    Ok(bytes.into())
                },
            );
            if width == 256 {
                assert_eq!(image.wait().unwrap(), [128, 64]);
            } else {
                assert!(image.wait().is_err());
            }
        }
    }
}
