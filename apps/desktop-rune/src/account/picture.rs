//! Preview a bounded first frame. Positions stay in upright image pixels
//! so window zoom and a drag never change which pixels are published.
use super::*;
use crate::client::PHOTO_LIMITS;
use rune::{CropRect, FileDialogOptions, ImageCache, Phase, Pixels, RasterFormat, SurfaceFit};
use std::path::Path;

const PREVIEW: f32 = 240.;
pub(super) struct Crop {
    source: Arc<[u8]>,
    preview: Pixels,
    size: [u32; 2],
    center: [f32; 2],
    start: [f32; 2],
    zoom: f32,
}

impl Crop {
    fn load(path: &Path) -> Result<Self> {
        let bad = "Choose a PNG, JPEG or WebP image under 25 MB.";
        let source: Arc<[u8]> = desktop_core::files::read_beneath(
            path.parent().context(bad)?,
            Path::new(path.file_name().context(bad)?),
            25 * 1024 * 1024,
        )
        .context(bad)?
        .into();
        let (info, format) = rune::probe_raster_with_format(&source, PHOTO_LIMITS)
            .map_err(|_| anyhow::anyhow!(bad))?;
        ensure!(
            matches!(
                format,
                RasterFormat::Png | RasterFormat::Jpeg | RasterFormat::Webp
            ),
            "{bad}"
        );
        let size = info
            .upright_size
            .context("Cannot determine photo orientation")?;
        let image = ImageCache::new(Arc::new(|| {})).load_scaled_with_limits(
            source.clone(),
            1024.,
            1.,
            PHOTO_LIMITS,
        );
        image.wait().map_err(|_| anyhow::anyhow!(bad))?;
        let center = size.map(|n| n as f32 / 2.);
        Ok(Self {
            source,
            size,
            center,
            start: center,
            preview: image.pixels().clone(),
            zoom: 1.,
        })
    }

    fn rect(&self) -> CropRect {
        let [w, h] = self.size;
        let side = ((w.min(h) as f32 / self.zoom).round() as u32).max(1);
        let offset = |axis: usize| {
            ((self.center[axis] - side as f32 / 2.).round() as u32).min(self.size[axis] - side)
        };
        CropRect::new(offset(0), offset(1), side, side)
    }

    fn clamp_center(&mut self) {
        let r = self.rect();
        self.center = [r.x, r.y].map(|n| n as f32 + r.width as f32 / 2.);
    }
}

fn editable(team: &Value) -> bool {
    matches!(team["role"].as_str(), Some("ADMINISTRATOR" | "EDITOR"))
}

fn can_edit(s: &State, page: Page) -> bool {
    s.nav.settings
        && s.account.page == page
        && s.account.confirm.is_none()
        && s.account.migration.is_none()
        && !s.platform.suspended()
        && match page {
            Page::Profile => !s.user.is_empty() && s.account.profile["id"] == s.user,
            Page::General => s.teams.iter().any(|t| t["id"] == s.team && editable(t)),
            _ => false,
        }
}

fn choose(s: &mut State, files: &[PathBuf], page: Page) {
    if s.busy || s.queue_busy || !can_edit(s, page) {
        return;
    }
    let [path] = files else {
        s.notice = tr("Choose one image.").into();
        return;
    };
    let file = path.clone();
    let epoch = s.account.dialog_epoch;
    s.run(move |_, _| {
        let picture = Crop::load(&file)?;
        Ok(Box::new(move |s| {
            if s.account.dialog_epoch == epoch && can_edit(s, page) {
                s.account.picture = Some(picture);
            }
        }))
    })
}

pub(super) fn picker(s: &State, p: &Palette, team: Option<&Value>) -> El {
    let (page, icon, title, key, route) = if let Some(team) = team {
        (
            Page::General,
            design::workspace_icon(s, string(&team["name"]), 52.),
            "Workspace icon",
            string(&team["avatarUrl"]),
            format!("/teams/{}/avatar", s.team),
        )
    } else {
        (
            Page::Profile,
            design::profile_avatar(s, &s.account.profile, 52.),
            "Profile picture",
            string(&s.account.profile["avatarURL"]),
            "/auth/me/avatar".into(),
        )
    };
    let line = row().w_full().gap(10.).center_y().child(icon);
    if !can_edit(s, page) {
        return line.child(settings::heading(title, p));
    }
    let mut actions =
        row()
            .flex_wrap()
            .center_y()
            .gap(6.)
            .child(p.button_base(tr("Choose image")).on_press(
                move |s: &mut State, tx: &mut rune::Tx| {
                    if !can_edit(s, page) || s.busy || s.queue_busy {
                        return;
                    }
                    let epoch = (s.generation, s.account.dialog_epoch);
                    tx.open_files(
                        FileDialogOptions {
                            title: tr(title).into(),
                            add_to_recent: false,
                            ..Default::default()
                        },
                        move |s: &mut State, answer, _| {
                            if (s.generation, s.account.dialog_epoch) == epoch
                                && let Some(files) = s.dialog_selection(answer)
                            {
                                choose(s, &files, page)
                            }
                        },
                    )
                },
            ));
    if !key.is_empty() {
        actions = actions.child(settings::confirm(
            p,
            "Remove",
            format!("{} · {}", tr("Remove"), tr(title)),
            Method::DELETE,
            route,
            None,
        ))
    }
    line.child(
        col()
            .grow(1.)
            .min_w(0.)
            .gap(5.)
            .child(settings::heading(title, p))
            .child(
                label(
                    tr("PNG, JPEG or WebP. Drop an image here."),
                    12.,
                    400.,
                    p.muted,
                )
                .wrap(),
            )
            .child(actions),
    )
    .on_drop_files(move |s: &mut State, files, _| choose(s, files, page))
}

fn zoom(s: &mut State, change: f32) {
    if let Some(crop) = &mut s.account.picture {
        crop.zoom = (crop.zoom + change).clamp(1., 4.);
        crop.clamp_center();
    }
}

fn save(s: &mut State) {
    let page = s.account.page;
    if !can_edit(s, page) || s.busy || s.queue_busy {
        return;
    }
    let Some(picture) = &s.account.picture else {
        return;
    };
    let source = picture.source.clone();
    let crop = picture.rect();
    let team = (page == Page::General).then(|| s.team.clone());
    s.run(move |api, _| {
        let updated = api.upload_picture(team.as_deref(), source, crop)?;
        Ok(Box::new(move |s| {
            s.account.picture = None;
            if let Some(team) = team {
                if let Some(row) = s
                    .teams
                    .iter_mut()
                    .find(|t| t["id"] == team && t["id"] == updated["id"])
                {
                    row["avatarUrl"] = updated["avatarUrl"].clone();
                }
            } else if updated["id"] == s.user {
                s.account.profile["avatarURL"] = updated["avatarURL"].clone();
            }
        }))
    });
}

pub(super) fn editor(p: &Palette, crop: &Crop, busy: bool) -> El {
    let rect = crop.rect();
    let ratio = PREVIEW / rect.width as f32;
    let [w, h] = crop.size.map(|n| n as f32 * ratio);
    let image = rune::el()
        .size(w, h)
        .pin(
            Some(-(rect.x as f32) * ratio),
            Some(-(rect.y as f32) * ratio),
            None,
            None,
        )
        .pixels_fit(&crop.preview, SurfaceFit::Stretch);
    let frame = rune::el()
        .size(PREVIEW, PREVIEW)
        .fill(p.canvas)
        .clip_rounded(8.)
        .child(image)
        .label(tr("Drag to reposition"))
        .on_drag(move |s: &mut State, d, _| {
            let Some(crop) = &mut s.account.picture else {
                return;
            };
            if d.phase == Phase::Down {
                crop.start = crop.center;
            }
            let scale = 1. / (s.platform.zoom() * ratio);
            crop.center = if d.cancelled() {
                crop.start
            } else {
                [crop.start[0] - d.dx * scale, crop.start[1] - d.dy * scale]
            };
            crop.clamp_center();
        });
    settings::panel()
        .child(settings::heading("Drag to reposition", p))
        .child(frame)
        .child(
            row()
                .center_y()
                .gap(12.)
                .child(p.icon_button("minus", "Zoom out", |s| zoom(s, -0.25)))
                .child(label(
                    &format!("{:.0}%", crop.zoom * 100.),
                    14.,
                    500.,
                    p.ink,
                ))
                .child(p.icon_button("plus", "Zoom in", |s| zoom(s, 0.25))),
        )
        .child(
            row()
                .gap(8.)
                .flex_wrap()
                .child(p.button("Cancel", |s| s.account.picture = None))
                .child(p.primary("Save changes", !busy, save)),
        )
}
