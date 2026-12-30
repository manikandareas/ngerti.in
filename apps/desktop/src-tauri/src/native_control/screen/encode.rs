use super::{MAX_FRAME, Size};
use anyhow::{Result, ensure};
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};

/// A viewer always gets the same pixel grid for the lifetime of a grant.
/// A changed display or portal mapping ends the grant; a fresh viewer gets
/// the new coordinates. Preserve aspect ratio on high-DPI desktops.
pub(super) struct Picture {
    source: Size,
    pub size: Size,
    last: Vec<u8>,
    scaled: Vec<u8>,
}
impl Picture {
    pub fn new(source: Size) -> Self {
        let scale = (1920. / f64::from(source.width))
            .min(1200. / f64::from(source.height))
            .min(1.);
        let dim = |n| ((f64::from(n) * scale).round() as u16).max(1);
        let size = Size {
            width: dim(source.width),
            height: dim(source.height),
        };
        Self {
            source,
            size,
            last: Vec::new(),
            scaled: Vec::new(),
        }
    }
    pub fn position(&self, x: u16, y: u16) -> Result<(u16, u16)> {
        ensure!(x < self.size.width && y < self.size.height);
        Ok((
            map(x, self.size.width, self.source.width),
            map(y, self.size.height, self.source.height),
        ))
    }
    // Each update has independent JPEG rectangles. A changed tile is
    // compared to the image actually sent, not a timer or a capture hint.
    pub fn encode(&mut self, bgra: Vec<u8>, full: bool) -> Result<Vec<u8>> {
        ensure!(bgra.len() == self.source.bytes());
        self.scaled = if self.source == self.size {
            bgra
        } else {
            let mut buffer = std::mem::take(&mut self.scaled);
            buffer.clear();
            buffer.reserve(self.size.bytes());
            let columns: Vec<_> = (0..self.size.width)
                .map(|x| usize::from(map(x, self.size.width, self.source.width)) * 4)
                .collect();
            for y in 0..self.size.height {
                let sy = usize::from(map(y, self.size.height, self.source.height));
                let row = &bgra[sy * usize::from(self.source.width) * 4..];
                for x in &columns {
                    buffer.extend_from_slice(&row[*x..*x + 4]);
                }
            }
            buffer
        };
        self.update(full)
    }
    // PipeWire and Graphics Capture may provide no new buffer for a static
    // desktop. A non-incremental request still needs a complete picture.
    pub fn refresh(&mut self) -> Result<Vec<u8>> {
        if self.last.is_empty() {
            return Ok(Vec::new());
        }
        std::mem::swap(&mut self.last, &mut self.scaled);
        self.update(true)
    }
    fn update(&mut self, full: bool) -> Result<Vec<u8>> {
        let mut out = vec![0; 4];
        let mut payload = Vec::new();
        let mut tile = Vec::new();
        let mut count = 0u16;
        let stride = usize::from(self.size.width) * 4;
        const EDGE: u16 = 256;
        for top in (0..self.size.height).step_by(EDGE.into()) {
            for left in (0..self.size.width).step_by(EDGE.into()) {
                let width = EDGE.min(self.size.width - left);
                let height = EDGE.min(self.size.height - top);
                let at = usize::from(top) * stride + usize::from(left) * 4;
                let ranges = (0..usize::from(height)).map(|row| {
                    let start = at + row * stride;
                    start..start + usize::from(width) * 4
                });
                if !full
                    && !self.last.is_empty()
                    && ranges
                        .clone()
                        .all(|r| self.last[r.clone()] == self.scaled[r])
                {
                    continue;
                }
                tile.clear();
                for range in ranges {
                    tile.extend_from_slice(&self.scaled[range]);
                }
                payload.clear();
                let mut jpeg = Encoder::new(&mut payload, 78);
                jpeg.set_sampling_factor(SamplingFactor::F_1_1);
                jpeg.encode(&tile, width, height, ColorType::Bgra)?;
                for n in [left, top, width, height] {
                    out.extend(n.to_be_bytes());
                }
                out.extend(7i32.to_be_bytes()); // Tight
                out.push(0x90); // independent JPEG
                length(payload.len(), &mut out)?;
                out.extend_from_slice(&payload);
                ensure!(out.len() <= MAX_FRAME);
                count += 1;
            }
        }
        if count == 0 {
            return Ok(Vec::new());
        }
        std::mem::swap(&mut self.last, &mut self.scaled);
        out[2..4].copy_from_slice(&count.to_be_bytes());
        Ok(out)
    }
}
fn map(n: u16, from: u16, to: u16) -> u16 {
    let last = u32::from(from.saturating_sub(1)).max(1);
    ((u32::from(n) * u32::from(to - 1) + last / 2) / last) as u16
}
fn length(mut n: usize, out: &mut Vec<u8>) -> Result<()> {
    ensure!(n < 1 << 22);
    for _ in 0..2 {
        if n < 128 {
            break;
        }
        out.push((n as u8) | 0x80);
        n >>= 7;
    }
    out.push(n as u8);
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scaled_edges_and_rotations() -> Result<()> {
        for (w, h) in [(1920, 1080), (3840, 2160), (2160, 3840), (1373, 768)] {
            let image = Picture::new(Size::new(w, h)?);
            assert_eq!(image.position(0, 0)?, (0, 0));
            assert_eq!(
                image.position(image.size.width - 1, image.size.height - 1)?,
                (w - 1, h - 1)
            );
            assert!(image.position(image.size.width, 0).is_err());
            assert!(image.size.width <= 1920 && image.size.height <= 1200);
        }
        Ok(())
    }
    #[test]
    fn only_changed_rectangles_are_encoded() -> Result<()> {
        let size = Size::new(312, 256)?;
        let mut image = Picture::new(size);
        let mut p = vec![0; size.bytes()];
        let initial = image.encode(p.clone(), false)?;
        assert_eq!(initial, image.refresh()?);
        assert_eq!(&initial[..4], &[0, 0, 0, 2]);
        assert_eq!(&initial[12..17], &[0, 0, 0, 7, 0x90]);
        assert!(image.encode(p.clone(), false)?.is_empty());
        *p.get_mut(1200).unwrap() = 255;
        let next = image.encode(p, false)?;
        assert_eq!(&next[..6], &[0, 0, 0, 1, 1, 0]);
        assert!(image.encode(vec![0; 16], true).is_err());
        Ok(())
    }
}
