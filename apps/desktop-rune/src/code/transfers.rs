use super::*;
use rune::{FileDialogOptions, Tx};
use std::{
    io::{Read, Write},
    path::Path,
};

pub(super) fn upload(s: &State, p: &Palette) -> El {
    let lifetime = Arc::downgrade(&s.code_workspace.lifetime);
    let folder = s.code_workspace.folder.clone();
    p.button_base(tr("Upload text…"))
        .on_press(move |_: &mut State, tx: &mut Tx| {
            let lifetime = lifetime.clone();
            let folder = folder.clone();
            tx.open_files(
                FileDialogOptions {
                    add_to_recent: false,
                    ..Default::default()
                },
                move |s: &mut State, result, _| {
                    if lifetime.upgrade().is_none() {
                        return;
                    }
                    let Some(files) = s.dialog_selection(result) else {
                        return;
                    };
                    if files.len() != 1 {
                        s.notice = "Choose one text file.".into();
                        return;
                    }
                    s.project_job(move |api, t| {
                        let file = &files[0];
                        let (name, text) = load(file)?;
                        let path = if folder.is_empty() {
                            name
                        } else {
                            format!("{folder}/{name}")
                        };
                        t.save(&api, &path, &text, None)?;
                        Ok(Box::new(move |s| s.browse_code(folder)))
                    })
                },
            );
        })
}

fn load(file: &Path) -> Result<(String, String)> {
    let name = relative(
        file.file_name()
            .and_then(|n| n.to_str())
            .context("Missing file name")?,
    )?;
    ensure!(
        !name.starts_with('.') && file.symlink_metadata()?.is_file(),
        "Choose a regular text file"
    );
    let mut text = String::new();
    std::fs::File::open(file)?
        .take(48 * 1024 + 1)
        .read_to_string(&mut text)
        .context("Choose a UTF-8 text file")?;
    ensure!(
        text.len() <= 48 * 1024 && !text.contains('\0'),
        "Choose a text file up to 48 KiB"
    );
    Ok((name.to_owned(), text))
}

pub(super) fn write(path: &Path, bytes: &[u8], current: impl Fn() -> bool) -> Result<()> {
    ensure!(current() && path.is_absolute(), "Save cancelled");
    let mut options = std::fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut out = options
        .open(path)
        .context("Choose a new destination file")?;
    let result = out.write_all(bytes).and_then(|_| out.sync_all());
    if result.is_err() || !current() {
        drop(out);
        let _ = std::fs::remove_file(path);
        anyhow::bail!("Save cancelled")
    }
    Ok(())
}

pub(super) fn destination(
    scope: &Arc<()>,
    p: &Palette,
    title: &'static str,
    name: &str,
    source: impl Fn(&Workspace) -> Result<Arc<[u8]>> + Send + Sync + 'static,
    zip: bool,
) -> El {
    let lifetime = Arc::downgrade(scope);
    let file_name = (!name.starts_with('.') && relative(name).is_ok() && !name.contains('/'))
        .then(|| name.to_owned());
    let source = Arc::new(source);
    p.button_base(tr(title))
        .on_press(move |_: &mut State, tx: &mut Tx| {
            let lifetime = lifetime.clone();
            let source = source.clone();
            tx.save_file(
                FileDialogOptions {
                    file_name: file_name.clone(),
                    add_to_recent: false,
                    ..Default::default()
                },
                move |s: &mut State, result, _| {
                    if lifetime.upgrade().is_none() {
                        return;
                    }
                    let Some(path) = s.dialog_selection(result) else {
                        return;
                    };
                    s.run(move |api, _| {
                        ensure!(
                            !zip || path
                                .extension()
                                .is_some_and(|ext| ext.eq_ignore_ascii_case("zip")),
                            "Choose a ZIP file"
                        );
                        let bytes = source(&api)?;
                        write(&path, &bytes, || lifetime.upgrade().is_some())?;
                        Ok(Box::new(|s| s.notice = "Saved".into()))
                    });
                },
            )
        })
}

pub(super) fn save(
    s: &State,
    p: &Palette,
    title: &'static str,
    name: &str,
    bytes: Arc<[u8]>,
) -> El {
    destination(
        &s.code_workspace.lifetime,
        p,
        title,
        name,
        move |_| Ok(bytes.clone()),
        false,
    )
}

pub(super) fn tools(s: &State, p: &Palette) -> El {
    if s.account.profile["cloudEnabled"] != true {
        return el();
    }
    let export = &s.code_workspace.export;
    let mut body =
        col()
            .w_full()
            .gap(4.)
            .child(label(tr("Private conversation export"), 14., 600., p.ink));
    if let (Ok(key), Some(size)) = (
        Uuid::parse_str(string(&export["id"])),
        export["bytes"].as_u64(),
    ) {
        let team = s.team.clone();
        body = body.child(
            label(
                &format!(
                    "{} conversations · {} files · about {size} bytes · available until {}",
                    export["conversations"],
                    export["files"],
                    string(&export["expiresAt"])
                ),
                12.,
                400.,
                p.muted,
            )
            .wrap(),
        );
        if export["omitted"]["files"].as_u64().unwrap_or(0) > 0
            || export["omitted"]["conversations"].as_u64().unwrap_or(0) > 0
        {
            body = body.child(label(
                tr("Some conversations or files were omitted."),
                12.,
                400.,
                p.muted,
            ));
        }
        body = body.child(
            controls()
                .child(destination(
                    &s.code_workspace.lifetime,
                    p,
                    "Save private ZIP…",
                    "ngertiin-private-export.zip",
                    move |api| Ok(api.private_export(&team, key)?.into()),
                    true,
                ))
                .child(p.button("Dismiss", |s| s.code_workspace.export = Value::Null)),
        );
    } else {
        body = body.child(p.button("Prepare private export", |s| {
            let key = *s.code_workspace.export_key.get_or_insert_with(Uuid::new_v4);
            let team = s.team.clone();
            s.run(move |api, _| {
                let data = api.prepare_private_export(&team, key)?;
                Ok(Box::new(move |s| {
                    if s.code_workspace.export_key == Some(key) {
                        s.code_workspace.export = data;
                        s.code_workspace.export_key = None;
                    }
                }))
            })
        }));
    }
    body
}

#[test]
fn refused_or_expired_transfers_never_overwrite_an_existing_file() -> Result<()> {
    let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
    std::fs::create_dir(&dir)?;
    let path = dir.join("report.txt");
    assert!(write(&path, b"denied", || false).is_err());
    assert!(!path.exists());
    write(&path, b"original", || true)?;
    assert!(write(&path, b"new", || true).is_err());
    assert_eq!(load(&path)?.1, "original");
    std::fs::remove_file(&path)?;
    let denied = std::cell::Cell::new(true);
    assert!(write(&path, b"interrupted", || denied.replace(false)).is_err());
    assert!(!path.exists());
    std::fs::remove_dir(dir)?;
    Ok(())
}

pub(super) struct Attachment {
    message: String,
    group: String,
    name: String,
}

pub(super) fn choices(chat: &Value) -> Vec<Attachment> {
    let mut choices = Vec::new();
    for msg in list(&chat["messages"])
        .iter()
        .filter(|m| m["role"] == "user")
    {
        let Some(message) = msg["id"].as_str() else {
            continue;
        };
        for part in list(&msg["parts"]) {
            let transfer = if part["type"] == "data-attachment" {
                &part["data"]
            } else {
                part
            };
            if transfer["type"] != "transfer-upload" {
                continue;
            }
            let Ok(group) = id(&transfer["groupId"]) else {
                continue;
            };
            for item in list(&transfer["files"])
                .iter()
                .filter(|f| f["status"] == "ready")
            {
                let Some(name) = item["fileName"].as_str() else {
                    continue;
                };
                if name.contains('/') || relative(name).is_err() {
                    continue;
                }
                choices.push(Attachment {
                    message: message.into(),
                    group: group.into(),
                    name: name.into(),
                });
            }
        }
    }
    choices
}

fn import(s: &mut State, attempt: Value) {
    if s.busy || s.queue_busy {
        return;
    }
    s.code_workspace.importing = Some(attempt.clone());
    s.project_job(move |api, t| {
        let path = relative(string(&attempt["path"]))?;
        let folder = path
            .rsplit_once('/')
            .map_or(String::new(), |(d, _)| d.to_owned());
        let group = t.get(
            &api,
            "attachment",
            &[
                ("messageId", string(&attempt["messageId"])),
                ("groupId", string(&attempt["groupId"])),
            ],
        )?;
        ensure!(
            group["groupId"] == attempt["groupId"],
            "Attachment no longer available"
        );
        let name = path.rsplit('/').next().unwrap_or_default();
        let mut matching = list(&group["files"])
            .iter()
            .filter(|v| v["status"] == "ready" && v["fileName"] == name);
        let file = matching
            .next()
            .context("Attachment expired or unavailable")?;
        ensure!(
            matching.next().is_none(),
            "Choose an upload with a unique name"
        );
        let mut body = attempt;
        body["fileId"] = json!(id(&file["id"])?);
        let response = t.post(&api, "attachment", body)?;
        Ok(Box::new(move |s| {
            if response["pending"] == true {
                s.notice = "Import in progress. Check the status to refresh.".into();
            } else {
                s.code_workspace.importing = None;
                s.code_workspace.panel = Panel::Files;
                s.browse_code(folder);
            }
        }))
    });
}

pub(super) fn attachments(s: &State, p: &Palette) -> El {
    let c = &s.code_workspace;
    let mut body = scroll().child(label(
        tr("Import an uploaded task attachment"),
        14.,
        600.,
        p.ink,
    ));
    if let Some(pending) = &c.importing {
        let attempt = pending.clone();
        return body
            .child(label(string(&attempt["path"]), 13., 400., p.muted))
            .child(p.button("Check import", move |s| import(s, attempt.clone())))
            .child(p.button("Dismiss", |s| s.code_workspace.importing = None));
    }
    if c.attachments.is_empty() {
        body = body.child(
            label(
                tr("No ready uploads in the latest messages. Attach a file to the task first."),
                13.,
                400.,
                p.muted,
            )
            .wrap(),
        );
    }
    for item in &c.attachments {
        let path = if c.folder.is_empty() {
            item.name.clone()
        } else {
            format!("{}/{}", c.folder, item.name)
        };
        let request = json!({"path":path,"messageId":item.message,"groupId":item.group});
        body = body.child(
            controls()
                .child(label(&path, 13., 500., p.ink).wrap())
                .child(p.button("Import", move |s| {
                    let mut request = request.clone();
                    request["operationId"] = Uuid::new_v4().to_string().into();
                    import(s, request)
                })),
        );
    }
    body
}

#[test]
fn attachment_import_lists_only_ready_user_uploads_with_safe_names() {
    let part = json!({"type":"transfer-upload","groupId":"g","files":[
        {"status":"ready","fileName":"kept.zip"},
        {"id":"unsafe","status":"ready","fileName":"../escape.zip"},
        {"id":"pending","status":"pending","fileName":"pending.zip"}]});
    let messages = json!({"messages":[{"role":"assistant","id":"a","parts":[part]},
        {"role":"user","id":"u","parts":[{"type":"data-attachment","data":part}]}]});
    let files = choices(&messages);
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].name, "kept.zip");
    assert_eq!(files[0].message, "u");
}
