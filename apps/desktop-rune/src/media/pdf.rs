//! Render one page as pixels off the UI thread. No embedded links or actions.
use anyhow::Result;
#[cfg(target_os = "linux")]
use anyhow::{Context, ensure};
use rune::Pixels;
use std::sync::Arc;

#[cfg(not(target_os = "linux"))]
pub(crate) struct Document(rune::PdfPreview);

#[cfg(not(target_os = "linux"))]
impl Document {
    pub fn open(bytes: Arc<[u8]>) -> Result<Self> {
        Ok(Self(rune::PdfPreview::open(bytes)?))
    }

    pub fn page_count(&self) -> usize {
        self.0.page_count()
    }

    pub fn rasterize(&self, page: usize, edge: u32) -> Result<Pixels> {
        let image = self.0.rasterize(page, edge)?;
        Ok(Pixels::from_rgba(image.width, image.height, image.rgba))
    }
}

#[cfg(target_os = "linux")]
pub(crate) struct Document {
    bytes: Arc<[u8]>,
    pages: usize,
}

#[cfg(target_os = "linux")]
impl Document {
    pub fn open(bytes: Arc<[u8]>) -> Result<Self> {
        ensure!(
            bytes.starts_with(b"%PDF-") && bytes.len() <= 64 * 1024 * 1024,
            "Invalid PDF"
        );
        let info = poppler(&bytes, "pdfinfo", &[], 64 * 1024)?;
        let info = String::from_utf8_lossy(&info);
        let field = |key: &str| {
            info.lines()
                .rev()
                .find_map(|line| line.strip_prefix(key).map(str::trim))
        };
        ensure!(field("Encrypted:") == Some("no"), "Locked document");
        let pages = field("Pages:")
            .and_then(|s| s.parse().ok())
            .filter(|n| (1..=100_000).contains(n))
            .context("Invalid PDF page count")?;
        Ok(Self { bytes, pages })
    }

    pub fn page_count(&self) -> usize {
        self.pages
    }

    pub fn rasterize(&self, page: usize, edge: u32) -> Result<Pixels> {
        use rune::{ImageCache, ImageLimits};
        ensure!(
            page < self.pages && (1..=2400).contains(&edge),
            "Invalid PDF page or size"
        );
        let index = (page + 1).to_string();
        let png = poppler(
            &self.bytes,
            "pdftoppm",
            &[
                "-png",
                "-singlefile",
                "-cropbox",
                "-f",
                &index,
                "-l",
                &index,
                "-scale-to",
                &edge.to_string(),
            ],
            24 * 1024 * 1024,
        )?;
        ensure!(
            png.starts_with(b"\x89PNG\r\n\x1a\n"),
            "Invalid PDF page image"
        );
        let limits = ImageLimits::new()
            .with_max_pixels(2400 * 2400)
            .with_max_source_side(2400)
            .with_max_alloc(64 * 1024 * 1024);
        let image = ImageCache::new(Arc::new(|| {})).load_with_limits(png, limits);
        image
            .wait()
            .map_err(|_| anyhow::anyhow!("Invalid PDF page image"))?;
        Ok(image.pixels().clone())
    }
}

#[cfg(target_os = "linux")]
fn poppler(bytes: &[u8], program: &str, args: &[&str], max: usize) -> Result<Vec<u8>> {
    use std::{
        io::{Read, Write},
        process::{Command, Stdio},
    };
    // The child gets a pipe, never a workspace path, URL or session environment.
    // Keep both its processing time and its output bounded for malformed documents.
    let mut command = Command::new("/usr/bin/timeout");
    command
        .env_clear()
        .env("PATH", "/usr/bin:/usr/local/bin")
        .env("LC_ALL", "C")
        .current_dir("/");
    #[cfg(debug_assertions)]
    for name in ["PATH", "LD_LIBRARY_PATH", "FONTCONFIG_FILE"] {
        if let Some(value) = std::env::var_os(name) {
            command.env(name, value);
        }
    }
    let mut child = command
        .args([
            "--kill-after=1s",
            "8s",
            "/usr/bin/prlimit",
            "--as=536870912",
            "--cpu=5",
            "--fsize=0",
            "--core=0",
            "--",
            program,
        ])
        .args(args)
        .arg("-")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context("PDF preview unavailable")?;
    let mut input = child.stdin.take().context("PDF input unavailable")?;
    let output = child.stdout.take().context("PDF output unavailable")?;
    let mut data = Vec::new();
    let (sent, read) = std::thread::scope(|scope| {
        let sender = scope.spawn(move || input.write_all(bytes));
        let read = output.take(max as u64 + 1).read_to_end(&mut data);
        (sender.join(), read)
    });
    let status = child.wait()?;
    ensure!(
        !matches!(status.code(), Some(126 | 127)),
        "Install poppler-utils to preview PDFs."
    );
    ensure!(
        status.success() && matches!(sent, Ok(Ok(()))) && read.is_ok() && data.len() <= max,
        "Could not preview this PDF."
    );
    Ok(data)
}
