use super::*;
use rune::{PdfPreview, Pixels, Player};
use std::sync::Arc;

pub enum Media {
    Microphone(rune::Recorder),
    Document {
        pdf: Arc<PdfPreview>,
        page: usize,
        zoom: u32,
        image: Pixels,
    },
    Playback {
        player: Player,
        video: bool,
    },
}

impl Drop for Media {
    fn drop(&mut self) {
        match self {
            Media::Playback { player, .. } => player.pause(),
            Media::Microphone(rec) => rec.cancel(),
            _ => (),
        }
    }
}

impl State {
    pub fn microphone(&mut self) {
        if self.busy || self.sample_team.as_ref() != Some(&self.team) || self.root.is_none() {
            return;
        }
        self.notice.clear();
        let rec = rune::Recorder::to_memory().max_duration(Duration::from_secs(3));
        rec.start();
        self.media = Some(Media::Microphone(rec));
    }
    pub fn document(&mut self, step: isize, scale: i32) {
        if self.busy || self.sample_team.as_ref() != Some(&self.team) {
            return;
        }
        let Some(root) = self.root.clone() else {
            return;
        };
        let (pdf, page, zoom) = match &self.media {
            Some(Media::Document {
                pdf, page, zoom, ..
            }) => (
                Some(pdf.clone()),
                page.saturating_add_signed(step).min(pdf.page_count() - 1),
                zoom.saturating_add_signed(scale).clamp(50, 200),
            ),
            _ => (None, 0, 100),
        };
        self.run(move |_, _| {
            let pdf = match pdf {
                Some(pdf) => pdf,
                None => Arc::new(PdfPreview::open(
                    std::fs::read(sample(&root, "review.pdf")?)?.into(),
                )?),
            };
            let pixels = pdf.rasterize(page, 12 * zoom)?;
            Ok(Box::new(move |s| {
                if s.editor.is_some() {
                    s.media = Some(Media::Document {
                        pdf,
                        page,
                        zoom,
                        image: Pixels::from_rgba(pixels.width, pixels.height, pixels.rgba),
                    });
                }
            }))
        })
    }

    pub fn playback(&mut self, video: bool) {
        if self.busy || self.sample_team.as_ref() != Some(&self.team) {
            return;
        }
        let Some(root) = &self.root else { return };
        match sample(root, if video { "motion.mp4" } else { "tone.wav" }) {
            Ok(path) => {
                let player = if video {
                    Player::file(path)
                } else {
                    Player::audio(path)
                };
                self.media = Some(Media::Playback { player, video });
            }
            Err(_) => {
                self.notice = "Playback sample unavailable. Prepare the fixture with FFmpeg.".into()
            }
        }
    }
}

fn sample(root: &std::path::Path, name: &str) -> Result<PathBuf> {
    let path = root.join(name);
    ensure!(
        path.canonicalize()? == path && path.is_file() && path.metadata()?.len() <= 8 * 1024 * 1024,
        "Invalid media sample"
    );
    Ok(path)
}

pub fn poll(s: &mut State, _: f64, tx: &mut rune::Tx) -> bool {
    match &s.media {
        Some(Media::Playback { player, .. }) => {
            if player.is_playing()
                || player.is_seeking()
                || matches!(player.state(), rune::PlayerState::Loading)
            {
                tx.wake_after(Duration::from_millis(100));
            }
        }
        Some(Media::Microphone(rec)) => {
            use rune::RecorderState;
            let result = match rec.state() {
                RecorderState::Starting | RecorderState::Recording => {
                    tx.wake_after(Duration::from_millis(80));
                    return true;
                }
                RecorderState::Stopped
                    if rec.recording().is_some_and(|recording| {
                        recording.path.as_os_str().is_empty()
                            && recording.bytes.as_ref().is_some_and(|b| b.len() > 44)
                    }) =>
                {
                    format!("Recorded {:.1} s · discarded from memory", rec.elapsed())
                }
                _ => "Microphone unavailable · nothing saved".into(),
            };
            s.media = None;
            s.notice = result;
        }
        _ => return false,
    }
    true
}
