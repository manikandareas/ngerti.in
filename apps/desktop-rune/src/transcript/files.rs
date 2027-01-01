//! Read only the attachment group posted to this specific conversation.
//! A single inline preview owns bounded memory. Switching pages drops playback.
use super::*;
use crate::client::transcript::Files;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rune::{FileDialogOptions, ImageCache, ImageLimits, MediaStream, Pixels, Player, SurfaceFit};
use std::{io::Write, path::PathBuf};

#[derive(Default)]
pub(super) struct Images(std::cell::RefCell<std::collections::HashMap<[u8; 32], rune::Image>>);

fn inline_data(part: &Value) -> Option<&str> {
    if !matches!(part["type"].as_str(), Some("image" | "file")) {
        return None;
    }
    let media = part["mediaType"].as_str()?;
    if !matches!(
        media,
        "image/png" | "image/jpeg" | "image/webp" | "image/gif"
    ) {
        return None;
    }
    let data = part["url"]
        .as_str()?
        .strip_prefix(&format!("data:{media};base64,"))?;
    (!data.is_empty() && data.len() <= 4 * 1024 * 1024).then_some(data)
}

fn raster(bytes: &[u8]) -> bool {
    bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(&[255, 216, 255])
        || bytes.starts_with(b"GIF8")
        || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"))
}

pub(super) fn inline(s: &State, p: &Palette, part: &Value, width: f32) -> Option<El> {
    let data = inline_data(part)?;
    let key: [u8; 32] = ring::digest::digest(&ring::digest::SHA256, data.as_bytes())
        .as_ref()
        .try_into()
        .ok()?;
    let mut images = s.transcript.images.0.borrow_mut();
    if images.len() >= 12 && !images.contains_key(&key) {
        return Some(label(tr("Image preview limit reached"), 12., 400., p.muted));
    }
    let image = images.entry(key).or_insert_with(|| {
        let handle = s.handle.clone();
        let scope = Arc::downgrade(&s.transcript.lifetime);
        let cache = ImageCache::new(Arc::new(move || {
            if let Some(handle) = &handle {
                let pending = scope.clone();
                handle
                    .update_if(move |s, _| pending.upgrade().is_some() && !s.platform.suspended());
            }
        }));
        let limits = ImageLimits::new()
            .with_first_frame_only(true)
            .with_max_side(720)
            .with_max_pixels(16_777_216)
            .with_max_source_side(8192)
            .with_max_alloc(64 * 1024 * 1024);
        let data = data.to_owned();
        cache.fetch_keyed_scaled_with_limits(key, 360., 2., limits, move |limit| {
            STANDARD
                .decode(data)
                .ok()
                .filter(|bytes| bytes.len() <= limit && raster(bytes))
                .map(Arc::from)
                .ok_or_else(|| rune::ImageError("Invalid image".into()))
        })
    });
    let frame = el()
        .size(width.min(360.), 190.)
        .center()
        .radius(8.)
        .fill(p.sunken);
    Some(if image.error().is_some() {
        frame.child(label(tr("Image unavailable"), 12., 400., p.muted))
    } else {
        frame.pixels_fit(image.pixels(), SurfaceFit::Fit)
    })
}

#[derive(Default)]
pub(super) struct Panel {
    group: String,
    items: Vec<Value>,
    file: String,
    loading: bool,
    error: bool,
    request: Arc<()>,
    preview: Option<Preview>,
    status: String,
}

enum Preview {
    Picture(Pixels),
    Text(String),
    Clip(Player, bool),
}

pub(crate) fn poll(s: &mut State, tx: &mut Tx) -> bool {
    let panel = &mut s.transcript.files;
    let Some(Preview::Clip(player, _)) = &panel.preview else {
        return false;
    };
    if s.platform.suspended() {
        player.pause();
        return false;
    }
    if player.is_playing()
        || player.is_seeking()
        || matches!(player.state(), rune::PlayerState::Loading)
    {
        tx.wake_after(std::time::Duration::from_millis(250));
    }
    let status = match player.state() {
        rune::PlayerState::Failed(_) => tr("Preview unavailable").to_owned(),
        rune::PlayerState::Loading => tr("Loading…").to_owned(),
        _ => format!(
            "{:.0} / {:.0} s",
            player.time(),
            player.duration().unwrap_or_default()
        ),
    };
    if panel.status == status {
        return false;
    }
    panel.status = status;
    true
}
impl Drop for Preview {
    fn drop(&mut self) {
        if let Self::Clip(player, _) = self {
            player.pause();
        }
    }
}

enum Loaded {
    Group(Vec<Value>),
    Picture(Pixels),
    Text(String),
    Clip(Arc<[u8]>, &'static str, &'static str),
    Saved,
}

fn decode(bytes: Vec<u8>, name: &str) -> anyhow::Result<Loaded> {
    let extension = name
        .rsplit_once('.')
        .map_or(String::new(), |(_, ext)| ext.to_ascii_lowercase());
    let magic = |mark: &[u8]| bytes.starts_with(mark);
    if raster(&bytes) {
        let limits = ImageLimits::new()
            .with_max_source_side(8192)
            .with_max_side(1280)
            .with_max_pixels(16_777_216)
            .with_max_alloc(96 * 1024 * 1024)
            .with_max_encoded_bytes(24 * 1024 * 1024)
            .with_first_frame_only(true);
        let cache = ImageCache::new(Arc::new(|| {}));
        let image = cache.load_scaled_with_limits(Arc::<[u8]>::from(bytes), 640., 2., limits);
        image
            .wait()
            .map_err(|_| anyhow::anyhow!("Image unavailable"))?;
        return Ok(Loaded::Picture(image.pixels().clone()));
    }
    if extension == "pdf" && magic(b"%PDF-") {
        let pdf = rune::PdfPreview::open(bytes.into())?;
        let page = pdf.rasterize(0, 960)?;
        return Ok(Loaded::Picture(Pixels::from_rgba(
            page.width,
            page.height,
            page.rgba,
        )));
    }
    let mp4 = bytes.get(4..8) == Some(b"ftyp");
    let (mime, ext) = match extension.as_str() {
        "wav" if magic(b"RIFF") && bytes.get(8..12) == Some(b"WAVE") => ("audio/wav", "wav"),
        "mp3"
            if magic(b"ID3")
                || (bytes.first() == Some(&255)
                    && bytes.get(1).is_some_and(|v| v & 224 == 224)) =>
        {
            ("audio/mpeg", "mp3")
        }
        "m4a" if mp4 => ("audio/mp4", "m4a"),
        "mov" if mp4 => ("video/quicktime", "mov"),
        "mp4" | "m4v" if mp4 => ("video/mp4", "mp4"),
        "webm" if magic(&[26, 69, 223, 163]) => ("video/webm", "webm"),
        "flac" if magic(b"fLaC") => ("audio/flac", "flac"),
        "ogg" | "opus" if magic(b"OggS") => ("audio/ogg", "ogg"),
        "txt" | "md" | "json" | "csv" | "html" | "svg" if bytes.len() <= 256 * 1024 => {
            return Ok(Loaded::Text(String::from_utf8(bytes)?));
        }
        _ => anyhow::bail!("Preview unavailable"),
    };
    Ok(Loaded::Clip(bytes.into(), mime, ext))
}

fn begin(s: &mut State, group: String, file: Option<Value>, save: Option<PathBuf>) {
    let (Some(api), Some(handle)) = (s.api.clone(), s.handle.clone()) else {
        return;
    };
    let scope = Scope::new(s);
    if s.platform.suspended() || s.user.is_empty() {
        return;
    }
    let Ok(route) = Files::new(&scope.team, &scope.sid, s.chat["kind"] == "channel", &group) else {
        return;
    };
    let panel = &mut s.transcript.files;
    if panel.loading {
        return;
    }
    if panel.group != group {
        *panel = Panel {
            group,
            ..Default::default()
        };
    }
    panel.loading = true;
    panel.error = false;
    panel.request = Arc::new(());
    if save.is_none()
        && let Some(item) = &file
    {
        panel.file = item["id"].as_str().unwrap_or_default().to_owned();
        panel.preview = None;
        panel.status.clear();
    }
    let request = Arc::downgrade(&panel.request);
    std::thread::spawn(move || {
        let result = (|| -> anyhow::Result<Loaded> {
            let Some(item) = file else {
                return Ok(Loaded::Group(route.files(&api)?));
            };
            let file = crate::id(&item["id"])?;
            let max = if save.is_some() { 100 } else { 24 } * 1024 * 1024;
            anyhow::ensure!(
                item["size"].as_u64().is_none_or(|n| n <= max),
                "File too large"
            );
            let bytes = route.bytes(&api, file, max)?;
            anyhow::ensure!(
                item["size"]
                    .as_u64()
                    .is_none_or(|size| size == bytes.len() as u64)
                    && request.upgrade().is_some(),
                "Incomplete download"
            );
            if let Some(path) = save {
                let mut options = std::fs::OpenOptions::new();
                options.create_new(true).write(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    options.mode(0o600);
                }
                let mut output = options.open(&path)?;
                if let Err(error) = output.write_all(&bytes) {
                    drop(output);
                    let _ = std::fs::remove_file(path);
                    return Err(error.into());
                }
                return Ok(Loaded::Saved);
            }
            decode(bytes, item["fileName"].as_str().unwrap_or_default())
        })();
        handle.update(move |s, _| {
            if !scope.active(s) || request.upgrade().is_none() {
                return;
            }
            let panel = &mut s.transcript.files;
            panel.loading = false;
            match result {
                Ok(Loaded::Group(files)) => panel.items = files,
                Ok(Loaded::Picture(pixels)) => panel.preview = Some(Preview::Picture(pixels)),
                Ok(Loaded::Text(text)) => panel.preview = Some(Preview::Text(text)),
                Ok(Loaded::Clip(bytes, mime, ext)) => {
                    let source = MediaStream::from_bytes(bytes, mime, ext);
                    let video = mime.starts_with("video/");
                    let player = if video {
                        Player::stream(source)
                    } else {
                        Player::audio_stream(source)
                    };
                    panel.preview = Some(Preview::Clip(player, video));
                }
                Ok(Loaded::Saved) => s.notice = tr("File saved").into(),
                Err(_) => panel.error = true,
            }
        })
    });
}

fn save(s: &State, p: &Palette, group: &str, item: &Value) -> El {
    let item = item.clone();
    let scope = Arc::downgrade(&s.transcript.lifetime);
    let group = group.to_owned();
    p.button_base(tr("Save as…"))
        .on_press(move |_: &mut State, tx: &mut Tx| {
            let file_name = item["fileName"]
                .as_str()
                .filter(|name| {
                    !name.starts_with('.')
                        && !name.contains(['/', '\\', ':'])
                        && !name.contains(char::is_control)
                })
                .map(String::from);
            let (item, group, scope) = (item.clone(), group.clone(), scope.clone());
            tx.save_file(
                FileDialogOptions {
                    file_name,
                    add_to_recent: false,
                    ..Default::default()
                },
                move |s: &mut State, answer, _| {
                    if let Ok(Some(path)) = answer
                        && scope.upgrade().is_some()
                    {
                        begin(s, group, Some(item), Some(path));
                    }
                },
            );
        })
}

fn preview(p: &Palette, view: &Preview) -> El {
    match view {
        Preview::Picture(image) => el().w_full().h(205.).pixels_fit(image, SurfaceFit::Fit),
        Preview::Text(value) => col()
            .max_h(210.)
            .w_full()
            .scroll(ScrollSpec::default())
            .child(label(value, 12., 400., p.ink).wrap().selectable(true)),
        Preview::Clip(player, video) => {
            let mut panel = col().w_full().gap(6.);
            if *video {
                panel = panel.child(el().w_full().h(200.).video(player, SurfaceFit::Fit));
            }
            panel.child(
                p.button(if player.is_playing() { "Pause" } else { "Play" }, |s| {
                    if let Some(Preview::Clip(player, _)) = &s.transcript.files.preview {
                        if player.is_playing() {
                            player.pause();
                        } else {
                            if matches!(player.state(), rune::PlayerState::Ended) {
                                player.seek(0.);
                            }
                            player.set_muted(false);
                            player.play();
                        }
                    }
                }),
            )
        }
    }
}

pub(super) fn card(
    s: &State,
    p: &Palette,
    transfer: &Value,
    width: f32,
    find: &mut find::Transcript<'_>,
) -> Option<El> {
    let group = crate::id(&transfer["groupId"]).ok();
    let active = &s.transcript.files;
    let open = group.is_some_and(|id| id == active.group);
    let items = if open && !active.items.is_empty() {
        active.items.as_slice()
    } else {
        transfer["files"].as_array().map_or(&[][..], Vec::as_slice)
    };
    if group.is_none() && items.is_empty() {
        return None;
    }
    let mut card = col().w(width).radius(10.).fill(p.sheet).padding(9.).gap(6.);
    for (index, file) in items.iter().take(20).enumerate() {
        let Some(name) = file_name(file) else {
            continue;
        };
        let title = format!("📎 {name}");
        card = card.child(
            find.plain(
                &title,
                label(&title, 13., 500., p.ink).wrap().selectable(true),
            )
            .key(format!("file-name-{index}")),
        );
        if let Some(group) = group
            && open
            && !active.items.is_empty()
            && file["status"] == "ready"
        {
            let group_id = group.to_owned();
            let selection = file.clone();
            let file_id = file["id"].as_str()?;
            if !active.loading {
                card = card.child(
                    row()
                        .key(format!("file-actions-{file_id}"))
                        .w_full()
                        .gap(4.)
                        .child(p.button("Preview", move |s| {
                            begin(s, group_id.clone(), Some(selection.clone()), None)
                        }))
                        .child(save(s, p, group, file)),
                );
            }
            if file["id"] == active.file
                && let Some(view) = &active.preview
            {
                card = card.child(preview(p, view).key(format!("file-preview-{file_id}")));
                if !active.status.is_empty() {
                    card =
                        card.child(label(&active.status, 12., 400., p.muted).key("preview-status"));
                }
            } else if file["id"] == active.file && !active.loading && !active.error {
                card = card.child(
                    label(tr("Preview unavailable"), 12., 400., p.muted).key("preview-error"),
                );
            }
        }
    }
    if let Some(group) = group {
        let group = group.to_owned();
        if open && active.loading {
            card = card.child(label(tr("Loading…"), 12., 400., p.muted).key("file-loading"));
        }
        if open && active.error {
            card = card.child(
                label(
                    tr("File unavailable. Try again or save to a new file."),
                    12.,
                    400.,
                    p.danger,
                )
                .wrap()
                .key("file-error"),
            );
        }
        if !open || active.error && active.items.is_empty() {
            card = card.child(
                p.button(if open { "Retry" } else { "Show files" }, move |s| {
                    begin(s, group.clone(), None, None)
                })
                .key("file-open"),
            );
        }
        if open {
            card = card.child(
                p.button("Close", |s| s.transcript.files = Panel::default())
                    .key("file-close"),
            );
        }
    }
    Some(card)
}

#[test]
fn remote_playlists_and_mislabelled_web_content_are_not_media() {
    assert!(decode(b"#EXTM3U\nhttps://example.test/a".to_vec(), "clip.mp4").is_err());
    assert!(
        decode(
            b"<html><script>fetch('/')</script></html>".to_vec(),
            "image.png"
        )
        .is_err()
    );
    assert!(matches!(
        decode(b"notes".to_vec(), "notes.txt"),
        Ok(Loaded::Text(_))
    ));
}

#[test]
fn inline_rasters_are_decoded_in_memory_and_remote_markers_are_rejected() {
    let s = State::default();
    let p = Palette::new(false);
    for url in [
        "https://external.test/image.png",
        "file:///Users/file.png",
        "data:image/svg+xml;base64,PHN2Zy8+",
    ] {
        assert!(
            inline(
                &s,
                &p,
                &json!({"type":"image","mediaType":"image/png","url":url}),
                180.
            )
            .is_none()
        );
    }
    assert!(s.transcript.images.0.borrow().is_empty());
    let data = rune::encode_webp_lossless(8, 8, &[90; 8 * 8 * 4]).unwrap();
    let part = json!({"type":"image","mediaType":"image/webp","url":format!("data:image/webp;base64,{}",STANDARD.encode(data))});
    assert!(inline(&s, &p, &part, 180.).is_some());
    let cache = s.transcript.images.0.borrow();
    let image = cache.values().next().unwrap();
    assert_eq!(image.wait().unwrap(), [8, 8]);
}

#[test]
fn expanding_one_preview_keeps_the_next_files_actions() {
    let mut state = State::default();
    crate::scene(&mut state);
    let files = json!([{"id":"first","fileName":"one.txt","status":"ready"},{"id":"second","fileName":"two.txt","status":"ready"}]);
    state.chat["messages"][0]["parts"] =
        json!([{"type":"transfer-upload","groupId":"docs","files":files}]);
    state.transcript.files.group = "docs".into();
    state.transcript.files.items = files.as_array().unwrap().clone();
    let mut rt = super::tests::runtime(state);
    assert!(rt.find("file-actions-second").is_some());
    rt.update(|s, _| {
        s.transcript.files.file = "first".into();
        s.transcript.files.preview = Some(Preview::Text("Example".into()));
    });
    rt.frame(0.15);
    assert!(rt.find("file-preview-first").is_some());
    assert!(rt.find("file-actions-second").is_some());
    assert!(rt.find("file-close").is_some());
}
