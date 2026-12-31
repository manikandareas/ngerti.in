use anyhow::{Context, Result, ensure};
use std::{fs, io::Write, path::Path};
use zip::{ZipWriter, write::SimpleFileOptions};

// The desktop fixture has a 4 MiB object store. Keep all reads inside its sample folder.
pub fn pack(root: &Path, path: &Path) -> Result<(String, Vec<u8>)> {
    let samples = root.join("Samples");
    ensure!(
        samples.symlink_metadata()?.is_dir()
            && path.starts_with(&samples)
            && path.canonicalize()? == path,
        "Choose a fixture attachment from Samples"
    );
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .context("Invalid attachment name")?
        .to_owned();
    let read = |file: &Path| -> Result<Vec<u8>> {
        let info = file.symlink_metadata()?;
        ensure!(
            info.is_file() && info.len() <= 4 * 1024 * 1024,
            "Expected a small test file"
        );
        Ok(fs::read(file)?)
    };
    if !path.is_dir() {
        return Ok((name, read(path)?));
    }
    let mut files = fs::read_dir(path)?
        .take(21)
        .collect::<std::io::Result<Vec<_>>>()?;
    ensure!(
        (1..=20).contains(&files.len()),
        "Choose a folder containing 1–20 test files"
    );
    files.sort_by_key(|e| e.file_name());
    let mut archive = ZipWriter::new_stream(Vec::new());
    let options = SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .compression_level(Some(6));
    let mut total = 0;
    for entry in files {
        let bytes = read(&entry.path())?;
        total += bytes.len();
        ensure!(
            total < 4 * 1024 * 1024 - 16384,
            "Folder exceeds the fixture capacity"
        );
        let file = entry
            .file_name()
            .into_string()
            .map_err(|_| anyhow::anyhow!("Invalid filename"))?;
        ensure!(!file.contains('\\'), "Unexpected filename");
        archive.start_file(format!("{name}/{file}"), options)?;
        archive.write_all(&bytes)?;
    }
    let archive = archive.finish()?.into_inner();
    ensure!(
        archive.len() <= 4 * 1024 * 1024,
        "ZIP exceeds the fixture capacity"
    );
    Ok((format!("{name}.zip"), archive))
}

#[test]
fn a_retry_keeps_unicode_and_refuses_outside_paths() -> Result<()> {
    let root = std::env::temp_dir()
        .canonicalize()?
        .join(format!("ngertiin-pack-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&root)?;
    let folder = root.join("Samples");
    fs::create_dir(&folder)?;
    assert!(pack(&root, &folder).is_err());
    assert!(pack(&root, &root).is_err());
    let file = folder.join("雪.txt");
    fs::write(&file, "One · 日本")?;
    let (name, bytes) = pack(&root, &folder)?;
    assert_eq!(name, "Samples.zip");
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes))?;
    let saved = zip.by_name("Samples/雪.txt")?;
    assert_eq!(saved.compression(), zip::CompressionMethod::Deflated);
    assert_eq!(std::io::read_to_string(saved)?, "One · 日本");
    fs::remove_file(file)?;
    fs::remove_dir(folder)?;
    fs::remove_dir(root)?;
    Ok(())
}
