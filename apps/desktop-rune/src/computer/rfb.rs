//! The authenticated tunnel carries RFB 3.8. Box hosts use raw TrueColor and
//! personal hosts send Tight JPEG tiles or Mac H.264 frames. Never negotiate clipboard.
use super::*;
use anyhow::bail;

const VERSION: &[u8] = b"RFB 003.008\n";
const MAX_BYTES: usize = 4096 * 2160 * 4;
enum Step {
    Banner,
    Security,
    Result,
    Init,
    Message,
    Rect(u16),
}

pub(super) struct Decoder {
    step: Step,
    bytes: Vec<u8>,
    personal: bool,
    mac: Option<openh264::decoder::Decoder>,
    pub size: (u16, u16),
    pub pixels: Vec<u8>,
    pub image: image::Image,
    dirty: Vec<[u32; 4]>,
}
fn word(v: &[u8]) -> u16 {
    u16::from_be_bytes([v[0], v[1]])
}
fn number(v: &[u8]) -> usize {
    u32::from_be_bytes(v[..4].try_into().unwrap()) as usize
}
fn jpeg(data: &[u8], w: usize, h: usize) -> Result<Option<(usize, Vec<u8>)>> {
    let Some(control) = data.first() else {
        return Ok(None);
    };
    ensure!(
        control >> 4 == 9 && w <= 256 && h <= 256,
        "Unsupported display tile"
    );
    let mut n = 0;
    for i in 0..3 {
        let Some(&b) = data.get(1 + i) else {
            return Ok(None);
        };
        n |= usize::from(if i == 2 { b } else { b & 127 }) << (7 * i);
        if b < 128 || i == 2 {
            let end = i + 2 + n;
            let Some(bytes) = data.get(i + 2..end) else {
                return Ok(None);
            };
            let image = rune_jpeg::decode_rgba8(
                bytes,
                rune_jpeg::DecodeLimits {
                    max_width: w as u32,
                    max_height: h as u32,
                    max_pixels: (w * h) as u64,
                    max_bytes: 2 * 1024 * 1024,
                    max_scans: 4,
                },
            )
            .map_err(|_| anyhow::anyhow!("Invalid display image"))?;
            ensure!(
                image.info.width == w as u32 && image.info.height == h as u32,
                "Display tile changed"
            );
            return Ok(Some((end, image.pixels)));
        }
    }
    bail!("Invalid tile length")
}

impl Decoder {
    pub fn new(personal: bool) -> Self {
        Self {
            step: Step::Banner,
            bytes: vec![],
            personal,
            mac: None,
            size: (0, 0),
            pixels: vec![],
            image: image::Image::new((0, 0), false),
            dirty: vec![],
        }
    }
    pub fn push(
        &mut self,
        chunk: &[u8],
        mut send: impl FnMut(&[u8]) -> Result<()>,
    ) -> Result<bool> {
        ensure!(
            !chunk.is_empty() && self.bytes.len() + chunk.len() <= MAX_BYTES + 262144,
            "Invalid frame length"
        );
        self.bytes.extend_from_slice(chunk);
        let mut used = 0;
        let mut changed = false;
        loop {
            let v = &self.bytes[used..];
            if v.is_empty() {
                break;
            }
            used += match self.step {
                Step::Banner => {
                    if v.len() < 12 {
                        break;
                    }
                    ensure!(&v[..12] == VERSION, "Unsupported display");
                    send(VERSION)?;
                    self.step = Step::Security;
                    12
                }
                Step::Security => {
                    let n = v[0] as usize;
                    if v.len() <= n {
                        break;
                    }
                    ensure!(v[1..=n].contains(&1), "Unsupported display handshake");
                    send(&[1])?;
                    self.step = Step::Result;
                    1 + n
                }
                Step::Result => {
                    if v.len() < 4 {
                        break;
                    }
                    ensure!(number(v) == 0, "Display unavailable");
                    send(&[1])?;
                    self.step = Step::Init;
                    4
                }
                Step::Init => {
                    if v.len() < 24 {
                        break;
                    }
                    let name = number(&v[20..]);
                    ensure!(name <= 4096, "Invalid display name");
                    if v.len() < 24 + name {
                        break;
                    }
                    let (w, h) = (word(v), word(&v[2..]));
                    ensure!(
                        w > 0
                            && h > 0
                            && w <= 8192
                            && h <= 8192
                            && usize::from(w) * usize::from(h) <= MAX_BYTES / 4,
                        "Unsupported display size"
                    );
                    self.size = (w, h);
                    self.pixels = vec![0; usize::from(w) * usize::from(h) * 4];
                    let (red, blue, encoding) =
                        if self.personal && &v[24..24 + name] == b"Ngertiin Mac" {
                            self.mac = Some(openh264::decoder::Decoder::new()?);
                            (16, 0, 50)
                        } else if self.personal {
                            (0, 16, 7)
                        } else {
                            (16, 0, 0)
                        };
                    self.image = image::Image::new(self.size, encoding == 7);
                    send(&[
                        0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, red, 8, blue, 0, 0, 0,
                    ])?;
                    send(&[2, 0, 0, 1, 0, 0, 0, encoding])?;
                    send(&self.refresh(false))?;
                    self.step = Step::Message;
                    24 + name
                }
                Step::Message => match v[0] {
                    0 => {
                        if v.len() < 4 {
                            break;
                        }
                        let count = word(&v[2..]);
                        ensure!(count <= 4096, "Too many rectangles");
                        if count > 0 {
                            self.step = Step::Rect(count)
                        } else {
                            send(&self.refresh(true))?;
                        }
                        4
                    }
                    2 => 1,
                    3 => {
                        if v.len() < 8 {
                            break;
                        }
                        let n = number(&v[4..]);
                        ensure!(n <= 262144, "Unsupported clipboard message");
                        if v.len() < 8 + n {
                            break;
                        }
                        8 + n
                    }
                    _ => bail!("Unknown display message"),
                },
                Step::Rect(remaining) => {
                    if v.len() < 12 {
                        break;
                    }
                    let [x, y, w, h] = [0, 2, 4, 6].map(|i| usize::from(word(&v[i..])));
                    let stride = usize::from(self.size.0);
                    ensure!(
                        w > 0 && h > 0 && x + w <= stride && y + h <= usize::from(self.size.1),
                        "Display changed"
                    );
                    let decoded;
                    let (n, data) = match (self.personal, number(&v[8..])) {
                        (false, 0) => {
                            let n = w * h * 4;
                            let Some(bytes) = v.get(12..12 + n) else {
                                break;
                            };
                            (n, bytes)
                        }
                        (true, 50) => {
                            use openh264::formats::YUVSource;
                            ensure!(
                                x == 0
                                    && y == 0
                                    && w == stride
                                    && h == self.size.1 as usize
                                    && remaining == 1
                            );
                            if v.len() < 20 {
                                break;
                            }
                            let n = number(&v[12..]);
                            ensure!(
                                n > 0 && n <= 8 * 1024 * 1024 && number(&v[16..]) == 0,
                                "Display changed"
                            );
                            let Some(packet) = v.get(20..20 + n) else {
                                break;
                            };
                            let frame = self
                                .mac
                                .as_mut()
                                .context("Unexpected Mac frame")?
                                .decode(packet)?
                                .context("Missing display keyframe")?;
                            ensure!(frame.dimensions() == (w, h), "Display changed");
                            frame.write_rgba8(&mut self.pixels);
                            self.image
                                .publish(&self.pixels, &[[0, 0, w as u32, h as u32]]);
                            changed = true;
                            self.step = Step::Message;
                            send(&self.refresh(true))?;
                            used += 20 + n;
                            continue;
                        }
                        (true, 7) if self.mac.is_none() => {
                            let Some((n, rgba)) = jpeg(&v[12..], w, h)? else {
                                break;
                            };
                            decoded = rgba;
                            (n, decoded.as_slice())
                        }
                        _ => bail!("Unexpected display encoding"),
                    };
                    let mut dirty = false;
                    for (i, row) in data.chunks_exact(w * 4).enumerate() {
                        let start = ((y + i) * stride + x) * 4;
                        let dest = &mut self.pixels[start..start + w * 4];
                        if self.personal && dest == row {
                            continue;
                        }
                        dirty = true;
                        dest.copy_from_slice(row);
                        if !self.personal {
                            for pixel in dest.as_chunks_mut::<4>().0 {
                                pixel.swap(0, 2);
                                pixel[3] = 255;
                            }
                        }
                    }
                    if dirty {
                        self.dirty.push([x, y, w, h].map(|v| v as u32));
                    }
                    if remaining == 1 {
                        // RFB can split an update over several WebSocket messages.
                        // Wake Rune once, after the final rectangle of this update.
                        self.image.publish(&self.pixels, &self.dirty);
                        self.dirty.clear();
                        changed = true;
                        self.step = Step::Message;
                        send(&self.refresh(true))?;
                    } else {
                        self.step = Step::Rect(remaining - 1)
                    }
                    12 + n
                }
            }
        }
        self.bytes.drain(..used);
        Ok(changed)
    }
    fn refresh(&self, incremental: bool) -> [u8; 10] {
        let [a, b] = self.size.0.to_be_bytes();
        let [c, d] = self.size.1.to_be_bytes();
        [3, incremental as u8, 0, 0, 0, 0, a, b, c, d]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mac_keyframe_and_personal_jpeg_decode_without_device_capture() {
        // Generated by the 320 x 200 grey frame in mac-screen-host.test.mjs and a red MJPEG tile.
        for (name, width, height, kind, data) in [
            (
                "Ngertiin Mac",
                320u16,
                200u16,
                50,
                include_bytes!("grey.h264").as_slice(),
            ),
            ("Ngertiin", 16, 16, 7, include_bytes!("red.jpg").as_slice()),
        ] {
            let mut d = Decoder::new(true);
            let mut v = VERSION.to_vec();
            v.extend([1, 1, 0, 0, 0, 0]);
            v.extend(width.to_be_bytes());
            v.extend(height.to_be_bytes());
            v.extend([0; 16]);
            v.extend((name.len() as u32).to_be_bytes());
            v.extend(name.as_bytes());
            v.extend([0, 0, 0, 1, 0, 0, 0, 0]);
            v.extend(width.to_be_bytes());
            v.extend(height.to_be_bytes());
            v.extend([0, 0, 0, kind]);
            if kind == 50 {
                v.extend((data.len() as u32).to_be_bytes());
                v.extend([0; 4]);
            } else {
                v.extend([0x90, (data.len() as u8) | 128, (data.len() >> 7) as u8]);
            }
            v.extend(data);
            let mut shown = 0;
            for c in v.chunks(5) {
                shown += usize::from(d.push(c, |_| Ok(())).unwrap());
            }
            assert_eq!(shown, 1);
            assert!(d.pixels.as_chunks::<4>().0.iter().all(|c| c[3] == 255
                && if kind == 50 {
                    c[..3].iter().all(|v| (110..=145).contains(v))
                } else {
                    c[0] > 220 && c[1] < 25 && c[2] < 25
                }));
        }
    }
    fn start(personal: bool) -> Decoder {
        let mut d = Decoder::new(personal);
        let mut data = VERSION.to_vec();
        data.extend([1, 1, 0, 0, 0, 0, 0, 2, 0, 1]);
        data.extend([0; 20]);
        let mut replies = vec![];
        for c in data.chunks(3) {
            d.push(c, |v| {
                replies.push(v.to_vec());
                Ok(())
            })
            .unwrap();
        }
        assert_eq!(replies[4][7], if personal { 7 } else { 0 });
        assert_eq!(replies[5], [3, 0, 0, 0, 0, 0, 0, 2, 0, 1]);
        d
    }
    #[test]
    fn fragments_multiple_rectangles_and_changed_geometry() {
        let mut d = start(false);
        let mut frame = vec![0, 0, 0, 2];
        for x in [0, 1] {
            frame.extend([0, x, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 2, 3 + x, 0]);
        }
        assert!(!d.push(&frame[..20], |_| Ok(())).unwrap());
        assert_eq!(d.image.first().size(), (0, 0));
        assert!(d.push(&frame[20..], |_| Ok(())).unwrap());
        assert_eq!(d.pixels, [3, 2, 1, 255, 4, 2, 1, 255]);
        let image = d.image.first().clone();
        frame[18] = 9;
        assert!(!d.push(&frame[..20], |_| Ok(())).unwrap());
        assert_eq!(image.rgba(), [3, 2, 1, 255, 4, 2, 1, 255]);
        assert!(d.push(&frame[20..], |_| Ok(())).unwrap());
        assert_eq!(image.rgba(), [9, 2, 1, 255, 4, 2, 1, 255]);
        frame[5] = 2;
        assert!(d.push(&frame, |_| Ok(())).is_err());
        assert!(
            start(true)
                .push(
                    &[0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 7, 0x90, 1, 0],
                    |_| Ok(())
                )
                .is_err()
        );
    }
}
