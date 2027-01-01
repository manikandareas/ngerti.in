use super::*;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use rune::{ImageCache, ImageLimits, Pixels, SurfaceFit};

pub(super) struct File {
    path: String,
    base: String,
    revision: String,
    editable: bool,
    draft: TextEdit,
    bytes: Option<Arc<[u8]>>,
    picture: Option<Pixels>,
    clip: Option<(&'static str, &'static str)>,
    conflict: Option<(String, String)>,
}

impl File {
    pub(super) fn conflicted(&self) -> bool {
        self.conflict.is_some()
    }
    pub fn dirty(&self) -> bool {
        self.draft.text != self.base
    }
    fn read(path: String, data: Value) -> Result<Self> {
        let revision = string(&data["revision"]).to_owned();
        let text = data["text"].as_str();
        let picture_data = preview_bytes(&data)?;
        let bytes = if let Some(text) = text {
            Some(Arc::<[u8]>::from(text.as_bytes()))
        } else {
            picture_data.clone()
        };
        let clip = picture_data.as_deref().and_then(media_type);
        let picture = picture_data
            .filter(|_| clip.is_none())
            .and_then(|bytes| decode(bytes).ok());
        let base = text.unwrap_or_default().to_owned();
        Ok(Self {
            path,
            revision,
            editable: text.is_some() && data["editable"] == true,
            draft: TextEdit::new(&base),
            base,
            bytes,
            picture,
            clip,
            conflict: None,
        })
    }
}

// Re-read after the save picker returns. An earlier preview is not permission
// to export a file from a checkout whose access or contents have changed.
pub(super) fn download(
    project: &Project,
    api: &Workspace,
    path: &str,
    revision: &str,
) -> Result<Arc<[u8]>> {
    let data = project.read(api, path)?;
    ensure!(
        data["revision"] == revision,
        "The file changed. Reopen it before downloading."
    );
    if let Some(text) = data["text"].as_str() {
        ensure!(
            data["size"].as_u64() == Some(text.len() as u64),
            "Incomplete file"
        );
        return Ok(Arc::from(text.as_bytes()));
    }
    preview_bytes(&data)?.context("Download unavailable")
}

fn preview_bytes(data: &Value) -> Result<Option<Arc<[u8]>>> {
    let Some(source) = data["preview"]["data"].as_str() else {
        return Ok(None);
    };
    ensure!(source.len() <= 16 * 1024 * 1024, "Preview too large");
    let bytes = STANDARD.decode(source)?;
    ensure!(
        data["size"].as_u64() == Some(bytes.len() as u64),
        "Incomplete preview"
    );
    Ok(Some(bytes.into()))
}

pub(super) fn decode(bytes: Arc<[u8]>) -> Result<Pixels> {
    if bytes.starts_with(b"%PDF-") {
        return crate::media::pdf::Document::open(bytes)?.rasterize(0, 1024);
    }
    let limits = ImageLimits::new()
        .with_max_pixels(16_777_216)
        .with_max_alloc(96 * 1024 * 1024)
        .with_first_frame_only(true)
        .with_max_source_side(8192)
        .with_max_side(1600);
    let image = ImageCache::new(Arc::new(|| {})).load_scaled_with_limits(bytes, 800., 2., limits);
    image
        .wait()
        .map_err(|_| anyhow::anyhow!("Image unavailable"))?;
    Ok(image.pixels().clone())
}

impl State {
    pub(super) fn browse_code(&mut self, path: String) {
        self.project_job(move |api, t| {
            if !path.is_empty() {
                relative(&path)?;
            }
            let files = t.get(&api, "files", &[("path", &path)])?;
            Ok(Box::new(move |s| {
                let c = &mut s.code_workspace;
                c.panel = Panel::Files;
                c.listing = files;
                c.folder = path;
                c.searching = false;
            }))
        })
    }

    fn search_code(&mut self, content: bool) {
        self.code_workspace.content_search = content;
        let query = self.code_workspace.query.text.trim().to_owned();
        if query.is_empty() {
            return self.browse_code(self.code_workspace.folder.clone());
        }
        self.project_job(move |api, t| {
            let mut args = vec![("query", query.as_str())];
            if content {
                args.push(("content", "1"))
            }
            let found = t.get(&api, "search", &args)?;
            Ok(Box::new(move |s| {
                s.code_workspace.listing = found;
                s.code_workspace.searching = true;
            }))
        })
    }

    fn read_code(&mut self, path: String, line: Option<usize>) {
        if self.code_workspace.dirty() {
            self.notice = "Save or discard your edits before opening a different file.".into();
            return;
        }
        self.project_job(move |api, t| {
            let data = t.read(&api, &path)?;
            let mut file = File::read(path, data)?;
            if let Some(n) = line {
                let offset = file
                    .base
                    .split_inclusive('\n')
                    .take(n.saturating_sub(1))
                    .map(str::len)
                    .sum();
                file.draft.set_selection(offset, offset);
            }
            Ok(Box::new(move |s| {
                s.code_workspace.playback = None;
                s.code_workspace.file = Some(file);
                s.code_workspace.editors = Value::Null;
            }))
        })
    }

    fn write_code(&mut self) {
        let Some(f) = self
            .code_workspace
            .file
            .as_ref()
            .filter(|f| f.editable && f.dirty() && f.conflict.is_none())
        else {
            return;
        };
        let (path, revision, proposed) = (f.path.clone(), f.revision.clone(), f.draft.text.clone());
        self.project_job(move |api, t| {
            let result = t.save(&api, &path, &proposed, Some(&revision));
            let outcome = match result {
                Ok(next) => Ok(next),
                Err(e) if e.to_string().contains("409") => {
                    let current = t.read(&api, &path)?;
                    ensure!(
                        current["editable"] == true && current["text"].is_string(),
                        "The file changed. Your edits are still here."
                    );
                    Err((
                        string(&current["revision"]).to_owned(),
                        string(&current["text"]).to_owned(),
                    ))
                }
                Err(e) => return Err(e),
            };
            Ok(Box::new(move |s| {
                let Some(f) = s
                    .code_workspace
                    .file
                    .as_mut()
                    .filter(|f| f.path == path && f.revision == revision)
                else {
                    return;
                };
                match outcome {
                    Ok(rev) => {
                        f.revision = rev;
                        f.bytes = Some(Arc::from(proposed.as_bytes()));
                        f.base = proposed;
                        s.notice = "Saved".into()
                    }
                    Err(pair) => {
                        s.notice =
                            "The file changed on disk. Compare your edits before saving again."
                                .into();
                        s.code_workspace.review = review::Review::default();
                        s.code_workspace.review.diff = DiffState::new(vec![FileDiff::from_texts(
                            &f.path,
                            &pair.1,
                            &f.draft.text,
                        )]);
                        s.code_workspace.review.diff.set_mode(DiffMode::Split);
                        f.conflict = Some(pair);
                    }
                }
            }))
        })
    }

    fn handoff(&mut self, app: Option<String>) {
        let path = self.code_workspace.file.as_ref().map(|f| f.path.clone());
        self.project_job(move |api, t| {
            let result = t.editor(&api, app.as_deref(), path.as_deref())?;
            Ok(Box::new(move |s| {
                if app.is_some() {
                    s.notice = "Opened in the selected editor".into()
                }
                s.code_workspace.editors = result;
            }))
        })
    }
}

fn explorer(s: &State, p: &Palette) -> El {
    let c = &s.code_workspace;
    let mut entries = scroll();
    if !c.folder.is_empty() || c.searching {
        let parent = if c.searching {
            c.folder.clone()
        } else {
            c.folder.rsplit_once('/').map_or("", |v| v.0).to_owned()
        };
        entries = entries.child(p.button("Parent folder", move |s| s.browse_code(parent.clone())));
    }
    for e in list(&c.listing["entries"]) {
        let name = string(if c.searching { &e["path"] } else { &e["name"] });
        let path = if c.searching || c.folder.is_empty() {
            name.to_owned()
        } else {
            format!("{}/{name}", c.folder)
        };
        let dir = e["kind"] == "directory";
        let line = e["line"].as_u64().map(|n| n as usize);
        let title = if dir {
            format!("▸ {name}")
        } else if let Some(n) = line {
            format!("{name} · {n}")
        } else {
            name.to_owned()
        };
        let selected = c.file.as_ref().is_some_and(|f| f.path == path);
        let mut button = p.button_raw(&title, move |s| {
            if dir {
                s.browse_code(path.clone())
            } else {
                s.read_code(path.clone(), line)
            }
        });
        if selected {
            button = button.fill(p.selected)
        }
        entries = entries.child(button);
        if let Some(snippet) = e["snippet"].as_str() {
            entries = entries.child(label(snippet, 11., 400., p.muted).max_lines(2).wrap());
        }
    }
    if c.listing["truncated"] == true {
        entries = entries.child(
            label(
                tr("More results available. Refine your search."),
                12.,
                400.,
                p.muted,
            )
            .wrap(),
        )
    }
    if list(&c.listing["entries"]).is_empty() {
        entries = entries.child(label(tr("No files"), 13., 400., p.muted))
    }
    col()
        .w(225.)
        .h_full()
        .gap(4.)
        .child(
            field(
                s,
                p,
                "file-query",
                if c.content_search {
                    "Search project contents"
                } else {
                    "Find file in project"
                },
                |c| &c.query,
                |c| &mut c.query,
            )
            .on_submit(|s: &mut State, _| s.search_code(s.code_workspace.content_search))
            .max_h(32.),
        )
        .child(
            controls()
                .child(p.button("Name", |s| s.search_code(false)))
                .child(p.button("Content", |s| s.search_code(true))),
        )
        .child(
            controls()
                .child(p.button("Root", |s| s.browse_code(String::new())))
                .child(transfers::upload(s, p)),
        )
        .child(p.button("Import attachment…", |s| {
            s.code_workspace.panel = Panel::Attachments
        }))
        .child(label(&c.folder, 12., 500., p.muted).wrap())
        .child(entries)
}

pub(super) fn render(s: &State, p: &Palette) -> El {
    let c = &s.code_workspace;
    let mut bar = controls().child(p.button("Open in…", |s| s.handoff(None)));
    for app in list(&c.editors["available"])
        .iter()
        .filter_map(Value::as_str)
    {
        let name = app.to_owned();
        bar = bar.child(p.button_raw(app, move |s| s.handoff(Some(name.clone()))));
    }
    if c.editors["available"].as_array().is_some_and(Vec::is_empty) {
        bar = bar.child(label(tr("No editors available"), 12., 400., p.muted));
    }
    let root = row().grow(1.).min_h(0.).gap(10.).child(explorer(s, p));
    let mut body = stack().child(bar);
    let Some(f) = &c.file else {
        return root.child(body.child(label(
            tr("Select a file to preview or edit."),
            14.,
            400.,
            p.muted,
        )));
    };
    let mut actions = controls().child(label(&f.path, 13., 500., p.ink).max_lines(1));
    if f.bytes.is_some()
        && let Some(project) = c.project.clone()
    {
        let path = f.path.clone();
        let revision = f.revision.clone();
        actions = actions.child(transfers::destination(
            &c.lifetime,
            p,
            "Download",
            f.path.rsplit('/').next().unwrap_or("file"),
            move |api| download(&project, api, &path, &revision),
            false,
        ));
    }
    if f.path
        .rsplit_once('.')
        .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm"))
        && !f.draft.text.is_empty()
    {
        actions = actions
            .child(crate::preview::button(p, &f.path, &f.draft.text).key("project-html-preview"));
    }
    if f.editable && f.conflict.is_none() {
        actions = actions.child(p.primary("Save", !s.busy && f.dirty(), State::write_code));
    }
    if f.dirty() {
        actions = actions.child(transfers::save(
            s,
            p,
            "Save draft as…",
            f.path.rsplit('/').next().unwrap_or("draft.txt"),
            Arc::from(f.draft.text.as_bytes()),
        ));
        actions = actions.child(p.button("Discard edits", |s| {
            if let Some(f) = &mut s.code_workspace.file {
                if let Some((revision, base)) = f.conflict.take() {
                    f.revision = revision;
                    f.bytes = Some(Arc::from(base.as_bytes()));
                    f.base = base;
                }
                f.draft = TextEdit::new(&f.base);
            }
        }));
    }
    body = body.child(actions);
    if f.conflict.is_some() {
        body = body
            .child(label(
                tr("Disk version on the left · your draft on the right"),
                13.,
                500.,
                p.ink,
            ))
            .child(p.button("Keep draft and review before saving", |s| {
                if let Some(f) = &mut s.code_workspace.file
                    && let Some((rev, base)) = f.conflict.take()
                {
                    f.revision = rev;
                    f.bytes = Some(Arc::from(base.as_bytes()));
                    f.base = base;
                }
            }))
            .child(review::diff(s, p));
    } else if let Some(image) = &f.picture {
        body = body.child(el().grow(1.).w_full().pixels_fit(image, SurfaceFit::Fit));
    } else if let (Some((mime, ext)), Some(bytes)) = (f.clip, &f.bytes) {
        if let Some(media::Media::Playback { player, video }) = &c.playback {
            if *video {
                body = body.child(el().w_full().grow(1.).video(player, SurfaceFit::Fit))
            }
            if matches!(player.state(), rune::PlayerState::Failed(_)) {
                body = body.child(label(tr("Preview unavailable"), 13., 500., p.muted));
            }
            body = body.child(p.button("Stop playback", |s| s.code_workspace.playback = None));
        } else {
            let bytes = bytes.clone();
            body = body.child(p.button("Play", move |s| {
                let source = rune::MediaStream::from_bytes(bytes.clone(), mime, ext);
                let video = mime.starts_with("video/");
                let player = if video {
                    rune::Player::stream(source)
                } else {
                    rune::Player::audio_stream(source)
                };
                player.set_muted(false);
                player.play();
                s.code_workspace.playback = Some(media::Media::Playback { player, video });
            }));
        }
    } else if f.editable {
        body = body.child(
            CodeEditor::new(&f.draft)
                .label(f.path.clone())
                .on_edit_opt(|s: &mut State| {
                    if s.busy {
                        return None;
                    }
                    s.code_workspace
                        .file
                        .as_mut()
                        .filter(|f| f.editable && f.conflict.is_none())
                        .map(|f| &mut f.draft)
                })
                .build(&Kit::neutral(p.dark))
                .grow(1.)
                .w_full(),
        );
    } else if f.bytes.is_some() && !f.base.is_empty() {
        body = body.child(scroll().child(label(&f.base, 13., 400., p.ink).wrap().selectable(true)));
    } else {
        body = body.child(label(tr("This file has no preview."), 13., 400., p.muted));
    }
    root.child(body)
}

fn media_type(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE") {
        Some(("audio/wav", "wav"))
    } else if bytes.starts_with(b"ID3") || bytes.starts_with(&[255, 251]) {
        Some(("audio/mpeg", "mp3"))
    } else if bytes.starts_with(b"OggS") {
        Some(("audio/ogg", "ogg"))
    } else if bytes.get(4..8) == Some(b"ftyp") {
        Some(("video/mp4", "mp4"))
    } else if bytes.starts_with(&[26, 69, 223, 163]) {
        Some(("video/webm", "webm"))
    } else {
        None
    }
}

#[test]
fn file_previews_are_local_and_edits_preserve_the_original_revision() -> Result<()> {
    let mut f = File::read(
        "hello.ts".into(),
        json!({"revision":"a","text":"雪","editable":true}),
    )?;
    f.draft = TextEdit::new("☃");
    assert!(f.dirty());
    assert_eq!(f.revision, "a");
    assert_eq!(f.bytes.as_deref(), Some("雪".as_bytes()));
    assert!(media_type(b"#EXTM3U\nhttps://example.test/stream").is_none());
    assert!(preview_bytes(&json!({"preview":{"data":"AA=="},"size":29})).is_err());
    Ok(())
}

#[cfg(test)]
pub(super) fn verify_preview(path: &str, data: Value, original: &[u8]) -> Result<()> {
    let file = File::read(path.to_owned(), data)?;
    ensure!(
        !file.editable && file.bytes.as_deref() == Some(original),
        "Preview bytes changed"
    );
    match path {
        "review.pdf" | "tile.jpg" => {
            ensure!(file.picture.is_some(), "No rasterized preview for {path}")
        }
        "tone.wav" => ensure!(file.clip == Some(("audio/wav", "wav")), "No audio preview"),
        "motion.mp4" => ensure!(file.clip == Some(("video/mp4", "mp4")), "No video preview"),
        _ => anyhow::bail!("Unexpected sample"),
    }
    Ok(())
}
