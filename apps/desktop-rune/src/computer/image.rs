//! A single large image repaints the entire panel on CPU renderers, even
//! when the GPU upload only changes a few texels. Give the independent
//! JPEG tiles from desktop-core their own paint bounds.
use rune::{El, Pixels, col, el, row};

const EDGE: usize = 256;

#[derive(Clone)]
pub(super) struct Image {
    pub size: (u16, u16),
    tiles: Vec<Pixels>,
}

impl Image {
    pub fn new(size: (u16, u16), tiled: bool) -> Self {
        let count = if tiled {
            usize::from(size.0).div_ceil(EDGE) * usize::from(size.1).div_ceil(EDGE)
        } else {
            1
        };
        Self {
            size,
            tiles: (0..count).map(|_| Pixels::new()).collect(),
        }
    }

    pub fn publish(&self, rgba: &[u8], dirty: &[[u32; 4]]) {
        let (width, height) = self.size;
        if let [image] = self.tiles.as_slice() {
            image.update_rects(width.into(), height.into(), rgba, dirty);
            return;
        }
        let stride = usize::from(width);
        let cols = stride.div_ceil(EDGE);
        // A negotiated update need not align exactly with the tile grid.
        let mut changed = vec![false; self.tiles.len()];
        for rect in dirty {
            let [x, y, w, h] = rect.map(|v| v as usize);
            for r in y / EDGE..(y + h).div_ceil(EDGE) {
                changed[r * cols + x / EDGE..r * cols + (x + w).div_ceil(EDGE)].fill(true);
            }
        }
        for (i, update) in changed.into_iter().enumerate() {
            if !update {
                continue;
            }
            let left = i % cols * EDGE;
            let top = i / cols * EDGE;
            let w = EDGE.min(stride - left);
            let h = EDGE.min(usize::from(height) - top);
            let mut data = Vec::with_capacity(w * h * 4);
            for y in top..top + h {
                let start = (y * stride + left) * 4;
                data.extend_from_slice(&rgba[start..start + w * 4]);
            }
            self.tiles[i].set(w as u32, h as u32, data);
        }
    }

    pub fn panel(&self, scale: f32) -> El {
        let (w, h) = self.size;
        let size = |n: u16| f32::from(n) * scale;
        if let [image] = self.tiles.as_slice() {
            return el().size(size(w), size(h)).pixels(image);
        }
        let mut panel = col().size(size(w), size(h));
        let cols = usize::from(w).div_ceil(EDGE);
        for (y, tiles) in self.tiles.chunks(cols).enumerate() {
            let height = size((h - (y * EDGE) as u16).min(EDGE as u16));
            let mut line = row().inert().size(size(w), height);
            for (x, tile) in tiles.iter().enumerate() {
                let width = size((w - (x * EDGE) as u16).min(EDGE as u16));
                line = line.child(el().size(width, height).pixels(tile));
            }
            panel = panel.child(line);
        }
        panel
    }

    #[cfg(test)]
    pub fn first(&self) -> &Pixels {
        &self.tiles[0]
    }
}

#[test]
fn partial_rows_span_tiles_without_touching_other_rows() {
    let image = Image::new((258, 257), true);
    let mut data = vec![15; 258 * 257 * 4];
    image.publish(&data, &[[0, 0, 258, 257]]);
    let bottom = image.tiles[3].signature();
    data[255 * 4..257 * 4].fill(43);
    image.publish(&data, &[[255, 0, 2, 1]]);
    assert_eq!(&image.tiles[0].rgba()[255 * 4..256 * 4], &[43; 4]);
    assert_eq!(
        &image.tiles[1].rgba()[..8],
        &[43, 43, 43, 43, 15, 15, 15, 15]
    );
    assert_eq!(image.tiles[3].signature(), bottom);
    assert_eq!(image.tiles[3].size(), (2, 1));
}
