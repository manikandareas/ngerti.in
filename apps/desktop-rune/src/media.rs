use super::*;
pub(crate) mod pdf;
use pdf::Document;
use rune::{Pixels, Player};
use std::sync::Arc;

pub enum Media {
    Microphone(rune::Recorder),
    Document {
        pdf: Arc<Document>,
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
                None => Arc::new(Document::open(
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
                        image: pixels,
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
    if crate::conversations::compose::poll(s, tx) {
        return true;
    }
    if let Some(deadline) = s.conversations.draft_due {
        if let Some(delay) = deadline.checked_duration_since(std::time::Instant::now()) {
            tx.wake_after(delay);
        } else {
            s.conversations.draft_due = None;
            // Save the last committed text even if another composition
            // started during the debounce interval.
            s.save_draft();
        }
    }
    let composing_here = s.composing_here();
    if let Some(voice) = &mut s.conversations.voice {
        if !composing_here || s.chat["sessionId"] != voice.sid || s.team != voice.team {
            s.conversations.voice = None;
            return true;
        }
        if voice.ready.is_none() {
            use rune::RecorderState;
            match voice.rec.state() {
                RecorderState::Starting | RecorderState::Recording => {
                    tx.wake_after(Duration::from_millis(80))
                }
                RecorderState::Stopped => {
                    voice.ready = voice
                        .rec
                        .recording()
                        .and_then(|r| r.bytes)
                        .filter(|bytes| bytes.len() > 44 && bytes.len() <= 25 * 1024 * 1024);
                    if voice.ready.is_none() {
                        s.conversations.voice = None;
                        s.notice = "No usable recording. Try again.".into();
                    }
                }
                _ => {
                    s.conversations.voice = None;
                    s.notice =
                        "Microphone unavailable. Check the microphone permission and try again."
                            .into();
                }
            }
            return true;
        }
    }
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

pub(crate) struct Voice {
    pub rec: rune::Recorder,
    pub ready: Option<Vec<u8>>,
    pub attempted: bool,
    pub stopping: bool,
    sid: String,
    team: String,
    token: Uuid,
}

impl Drop for Voice {
    fn drop(&mut self) {
        self.rec.cancel();
    }
}

impl State {
    pub(crate) fn voice_start(&mut self) {
        if self.busy
            || !self.nav.tasks.voice
            || self.queue_busy
            || self.conversations.voice.is_some()
            || self.platform.suspended()
            || self.nav.settings
            || self.chat["readOnly"] == true
            || self.api.is_none()
            || self.editor.is_some()
            || self.turn_active() && !self.turn.can_queue(self)
        {
            return;
        }
        let Ok(sid) = id(&self.chat["sessionId"]) else {
            return;
        };
        let rec = rune::Recorder::to_memory()
            .sample_rate(16000)
            .channels(1)
            .max_duration(Duration::from_secs(300));
        self.notice.clear();
        rec.start();
        self.conversations.voice = Some(Voice {
            rec,
            ready: None,
            attempted: false,
            stopping: false,
            token: Uuid::new_v4(),
            sid: sid.to_owned(),
            team: self.team.clone(),
        });
    }

    pub(crate) fn voice_stop(&mut self) {
        if let Some(voice) = &mut self.conversations.voice
            && voice.ready.is_none()
            && !voice.stopping
        {
            voice.stopping = true;
            voice.rec.stop_async(|_| {});
        }
    }

    pub(crate) fn transcribe_voice(&mut self) {
        if self.busy
            || self.queue_busy
            || self.platform.suspended()
            || self.nav.settings
            || self.chat["readOnly"] == true
        {
            return;
        }
        let Some(voice) = &mut self.conversations.voice else {
            return;
        };
        if self.chat["sessionId"] != voice.sid || self.team != voice.team {
            return;
        }
        let Some(wav) = voice.ready.clone() else {
            return;
        };
        voice.attempted = true;
        let token = voice.token;
        let team = self.team.clone();
        self.run(move |api, _| {
            let text = api.transcribe(&team, wav)?;
            Ok(Box::new(move |s| {
                if s.platform.suspended()
                    || s.nav.settings
                    || s.team != team
                    || !s
                        .conversations
                        .voice
                        .as_ref()
                        .is_some_and(|v| v.token == token && s.chat["sessionId"] == v.sid)
                {
                    return;
                }
                s.conversations.voice = None;
                let end = s.edit.text.len();
                s.edit.set_selection(end, end);
                if end > 0 && !s.edit.text.ends_with(char::is_whitespace) {
                    s.edit.insert(" ");
                }
                s.edit.insert(&text);
                s.save();
                if let Some(handle) = &s.handle {
                    handle.update(|_, tx| tx.focus("composer", false));
                }
            }))
        })
    }
}

#[test]
fn voice_stays_local_until_transcription_and_drops_on_navigation() {
    use rune::{Env, FakeMicrophone, Recorder, Runtime};
    let mut s = State::default();
    scene(&mut s);
    s.edit.insert("Keep this draft");
    let mut rt = Runtime::new(s, view::render, (800., 600.), Env::default());
    rt.frame(0.);
    let rec = Recorder::to_memory()
        .sample_rate(16000)
        .channels(1)
        .fake(FakeMicrophone::sine(440., 0.3));
    rec.start();
    rt.update(|s, _| {
        s.conversations.voice = Some(Voice {
            rec: rec.clone(),
            ready: None,
            attempted: false,
            stopping: false,
            sid: "one".into(),
            team: s.team.clone(),
            token: Uuid::new_v4(),
        });
    });
    rt.frame(0.4);
    rt.update(|s, tx| {
        assert!(poll(s, 0.4, tx));
        assert!(!s.ready_to_send());
        s.voice_stop();
    });
    rt.frame(0.5);
    rt.update(|s, tx| {
        assert!(poll(s, 0.5, tx));
        let voice = s
            .conversations
            .voice
            .as_ref()
            .expect("Recording is available for review");
        assert!(
            voice
                .ready
                .as_deref()
                .is_some_and(|v| v.starts_with(b"RIFF"))
                && !voice.attempted
        );
        assert!(!s.busy);
        s.chat["sessionId"] = json!("two");
        assert!(poll(s, 0.6, tx));
        assert!(s.conversations.voice.is_none());
        assert_eq!(s.edit.text, "Keep this draft");
    });
}
