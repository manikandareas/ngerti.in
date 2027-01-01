use super::*;
use std::{fs, io::Write};

#[tokio::test]
async fn saves_only_complete_authorized_downloads_and_pins_uploads() -> Result<()> {
    let root = tempfile::tempdir()?;
    let folder = root.path().join("Ngertiin");
    let path = folder.join("Laporan 日本.txt");
    let target = Target::inspect(&path, Some(&folder))?;
    let mut access = Access::default();
    assert!(!access.prompt(&target, Operation::Save, Some(&folder)));
    assert!(access.prompt(&target, Operation::Save, None));
    for size in [2, 6] {
        assert!(
            write(&target, size, Body::from("hello"), || true)
                .await
                .is_err()
        );
        assert_eq!(fs::read_dir(&folder)?.count(), 0);
    }
    write(&target, 5, Body::from("hello"), || true).await?;
    assert!(target.validate().is_err());
    let existing = Target::inspect(&path, Some(&folder))?;
    assert!(access.prompt(&existing, Operation::Save, Some(&folder)));
    assert_eq!(existing.read()?, b"hello");
    let cancelled = std::cell::Cell::new(0);
    assert!(
        write(&existing, 5, Body::from("world"), || {
            cancelled.set(cancelled.get() + 1);
            cancelled.get() < 3
        })
        .await
        .is_err()
    );
    assert_eq!(existing.read()?, b"hello");
    assert_eq!(fs::read_dir(&folder)?.count(), 1);
    write(&existing, 5, Body::from("world"), || true).await?;
    assert!(existing.read().is_err());
    assert_eq!(fs::read(&path)?, b"world");
    let current = Target::inspect(&path, None)?;
    let mut extra = fs::OpenOptions::new().append(true).open(&path)?;
    extra.write_all(b"!")?;
    drop(extra);
    assert!(current.validate().is_err());
    Ok(())
}

#[test]
fn invalidates_folders_and_grants_on_replacement_and_scope_change() -> Result<()> {
    let root = tempfile::tempdir()?;
    let folder = root.path().join("folder");
    fs::create_dir(&folder)?;
    let path = folder.join("test");
    fs::write(&path, b"test")?;
    let mut access = Access::default();
    let (tx, scope) = watch::channel(None);
    let ticket = Ticket {
        operation: Operation::Upload,
        target: Target::inspect(&path, None)?,
        size: 4,
        created: Instant::now(),
        epoch: 3,
        scope,
    };
    assert!(!ticket.current(None));
    assert!(!ticket.current(Some(4)));
    assert!(ticket.current(Some(3)));
    let id = access.issue(ticket, true)?;
    let file = Target::inspect(&path, None)?;
    assert!(!access.prompt(&file, Operation::Upload, None));
    assert!(access.prompt(&file, Operation::Save, None));
    assert!(!access.prompt(
        &Target::inspect(&folder.join("next"), None)?,
        Operation::Save,
        None
    ));
    let ticket = access.tickets.remove(&id).unwrap();
    assert!(access.tickets.remove(&id).is_none());
    fs::rename(&folder, root.path().join("old"))?;
    fs::create_dir(&folder)?;
    fs::write(&path, b"fake")?;
    assert!(file.read().is_err());
    assert!(access.prompt(&Target::inspect(&path, None)?, Operation::Upload, None));
    tx.send_replace(None);
    assert!(!ticket.current(Some(3)));
    assert!(access.prompt(&file, Operation::Upload, None));
    Ok(())
}

#[test]
fn rejects_aliases_links_and_target_changes_while_staging() -> Result<()> {
    let root = tempfile::tempdir()?;
    let path = root.path().join("result");
    let grant = Target::inspect(&path, None)?;
    let stage = grant.stage()?;
    stage.writer()?.write_all(b"new")?;
    fs::write(&path, b"old")?;
    assert!(stage.publish(&grant, 3, || true).is_err());
    assert_eq!(fs::read(&path)?, b"old");
    fs::hard_link(&path, root.path().join("second"))?;
    assert!(Target::inspect(&path, None).is_err());
    #[cfg(target_os = "linux")]
    {
        std::os::unix::fs::symlink(root.path(), root.path().join("alias"))?;
        assert!(Target::inspect(&root.path().join("alias").join("other"), None).is_err());
        std::os::unix::fs::symlink(&path, root.path().join("symlink"))?;
        assert!(Target::inspect(&root.path().join("symlink"), None).is_err());
    }
    for invalid in [
        "../escape",
        ".ngertiin-download-hidden",
        "invalid\nname",
        "a\u{202e}txt.exe",
    ] {
        assert!(Target::inspect(&root.path().join(invalid), None).is_err());
    }
    #[cfg(windows)]
    for invalid in ["AUX.txt", "h:stream", "invalid.", "checkout. "] {
        assert!(Target::inspect(&root.path().join(invalid), None).is_err());
    }
    Ok(())
}
