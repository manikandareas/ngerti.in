//! The host already supplies JPEG frames. Store them as a silent MJPEG AVI
//! without another codec or a temporary file. Sample static pages at 4 fps.
use super::{Arc, Instant};
const FPS: u32 = 4;
const LIMIT: usize = 20 * 1024 * 1024;

pub(super) struct Movie {
    size: (u32, u32),
    start: Instant,
    frames: Vec<Arc<[u8]>>,
    bytes: usize,
}

impl Movie {
    pub(super) fn new(size: (u32, u32), jpeg: &Arc<[u8]>) -> Self {
        Self {
            size,
            start: Instant::now(),
            frames: vec![jpeg.clone()],
            bytes: jpeg.len(),
        }
    }
    pub(super) fn push(&mut self, size: (u32, u32), jpeg: &Arc<[u8]>) -> bool {
        if self.size != size {
            return false;
        }
        let due = (self.start.elapsed().as_secs_f64() * FPS as f64) as usize;
        while self.frames.len() <= due {
            if self.frames.len() >= 120 * FPS as usize || self.bytes + jpeg.len() > LIMIT {
                return false;
            }
            self.frames.push(jpeg.clone());
            self.bytes += jpeg.len();
        }
        true
    }
    pub(super) fn finish(self) -> Option<Arc<[u8]>> {
        let (w, h) = self.size;
        if !(1..=4096).contains(&w) || !(1..=4096).contains(&h) || self.bytes > LIMIT {
            return None;
        }
        let n = self.frames.len() as u32;
        let max = self.frames.iter().map(|v| v.len() as u32).max()?;
        let mjpg = u32::from_le_bytes(*b"MJPG");
        let mut out = Vec::with_capacity(self.bytes + 1024 + self.frames.len() * 28);
        let riff = begin(&mut out, b"RIFF", b"AVI ");
        let header = begin(&mut out, b"LIST", b"hdrl");
        let avih = begin(&mut out, b"avih", b"");
        words(
            &mut out,
            &[
                1_000_000 / FPS,
                max * FPS,
                0,
                16,
                n,
                0,
                1,
                max,
                w,
                h,
                0,
                0,
                0,
                0,
            ],
        );
        end(&mut out, avih);
        let stream = begin(&mut out, b"LIST", b"strl");
        let strh = begin(&mut out, b"strh", b"vids");
        words(
            &mut out,
            &[
                mjpg,
                0,
                0,
                0,
                1,
                FPS,
                0,
                n,
                max,
                u32::MAX,
                0,
                0,
                w | (h << 16),
            ],
        );
        end(&mut out, strh);
        let strf = begin(&mut out, b"strf", b"");
        words(
            &mut out,
            &[40, w, h, 1 | (24 << 16), mjpg, w * h * 3, 0, 0, 0, 0],
        );
        end(&mut out, strf);
        end(&mut out, stream);
        end(&mut out, header);
        let movie = begin(&mut out, b"LIST", b"movi");
        let mut index = vec![];
        for frame in self.frames {
            let offset = out.len() - movie - 4;
            let chunk = begin(&mut out, b"00dc", &frame);
            end(&mut out, chunk);
            words(
                &mut index,
                &[
                    u32::from_le_bytes(*b"00dc"),
                    16,
                    offset as u32,
                    frame.len() as u32,
                ],
            );
        }
        end(&mut out, movie);
        let idx = begin(&mut out, b"idx1", &index);
        end(&mut out, idx);
        end(&mut out, riff);
        Some(out.into())
    }
}

fn words(out: &mut Vec<u8>, values: &[u32]) {
    for v in values {
        out.extend(v.to_le_bytes())
    }
}
fn begin(out: &mut Vec<u8>, kind: &[u8; 4], body: &[u8]) -> usize {
    out.extend(kind);
    let pos = out.len();
    out.extend([0; 4]);
    out.extend(body);
    pos
}
fn end(out: &mut Vec<u8>, pos: usize) {
    let size = out.len() - pos - 4;
    out[pos..pos + 4].copy_from_slice(&(size as u32).to_le_bytes());
    if size % 2 == 1 {
        out.push(0)
    }
}

#[test]
fn capture_is_bounded_and_indexes_jpeg_frames() {
    let frame: Arc<[u8]> = Arc::from([255, 216, 255, 217]);
    let mut movie = Movie::new((320, 240), &frame);
    assert!(!movie.push((640, 480), &frame));
    movie.start -= std::time::Duration::from_millis(550);
    assert!(movie.push((320, 240), &frame));
    let video = movie.finish().unwrap();
    assert_eq!(&video[..4], b"RIFF");
    assert_eq!(
        u32::from_le_bytes(video[4..8].try_into().unwrap()) as usize,
        video.len() - 8
    );
    assert_eq!(&video[video.len() - 56..video.len() - 52], b"idx1");
}
