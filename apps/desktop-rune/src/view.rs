use super::*;
use rune::{Cx, El, ScrollSpec, TextStyle, col, el, row, spacer, text_input};
use rune_kit::{CodeEditor, Kit, diff::DiffView};

use crate::design::{Palette, chat_avatar, label};
use crate::i18n::tr;

pub fn title(chat: &Value) -> &str {
    chat["faces"][0]["name"]
        .as_str()
        .filter(|_| chat["group"] != true)
        .or(chat["title"].as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Chat")
}
fn media_panel(media: &media::Media, p: &Palette) -> El {
    use media::Media;
    use rune::SurfaceFit;
    let controls = row()
        .center_y()
        .gap(8.)
        .py(10.)
        .child(p.button("Back to code", |s| s.media = None));
    let pane = col().w_full().grow(1.).min_h(0.).center_y().gap(10.);
    match media {
        Media::Microphone(rec) => pane
            .child(label(
                &format!("Microphone · {:.1} / 3.0 s", rec.elapsed()),
                15.,
                500.,
                p.ink,
            ))
            .child(p.button("Discard", |s| {
                s.media = None;
                s.notice = "Recording discarded".into()
            })),
        Media::Document {
            pdf,
            page,
            zoom,
            image,
        } => {
            let controls = controls
                .child(p.button("Previous", |s| s.document(-1, 0)))
                .child(label(
                    &format!("Page {} of {}", page + 1, pdf.page_count()),
                    14.,
                    500.,
                    p.ink,
                ))
                .child(p.button("Next", |s| s.document(1, 0)))
                .child(p.button("Zoom out", |s| s.document(0, -25)))
                .child(label(&format!("{zoom}%"), 14., 500., p.ink))
                .child(p.button("Zoom in", |s| s.document(0, 25)));
            let size = *zoom as f32 / 100.;
            pane.child(controls).child(
                col()
                    .key("pdf-viewport")
                    .w_full()
                    .grow(1.)
                    .min_h(0.)
                    .scroll_xy()
                    .center_y()
                    .child(
                        el().key("pdf-page")
                            .size(612. * size, 432. * size)
                            .pixels_fit(image, SurfaceFit::Fit),
                    ),
            )
        }
        Media::Playback { player, video } => {
            let controls = controls
                .child(
                    p.button(if player.is_playing() { "Pause" } else { "Play" }, |s| {
                        if let Some(Media::Playback { player, .. }) = &s.media {
                            if player.is_playing() {
                                player.pause()
                            } else {
                                if matches!(player.state(), rune::PlayerState::Ended) {
                                    player.seek(0.)
                                }
                                player.play()
                            }
                        }
                    }),
                )
                .child(p.button("Restart", |s| {
                    if let Some(Media::Playback { player, .. }) = &s.media {
                        player.seek(0.);
                        player.play()
                    }
                }));
            let status = match player.state() {
                rune::PlayerState::Failed(_) => "Unable to play the sample".to_string(),
                state => format!(
                    "{state:?} · {:.1} / {:.1} s",
                    player.time(),
                    player.duration().unwrap_or_default()
                ),
            };
            let pane = pane.child(controls).child(label(&status, 14., 500., p.ink));
            if *video {
                pane.child(
                    el().key("video")
                        .w_full()
                        .grow(1.)
                        .video(player, SurfaceFit::Fit),
                )
            } else {
                pane.child(label("Audio sample · 523 Hz", 16., 500., p.muted))
            }
        }
    }
}

pub fn conversation(s: &State, p: &Palette, width: f32, scale: f32, mut bar: El) -> El {
    let name = title(&s.chat);
    if !s.chat.is_null() {
        bar = bar
            .child(chat_avatar(s, &s.chat, 20., p.dark).key("chat-avatar"))
            .child(
                label(name, 14., 550., p.ink)
                    .key("chat-title")
                    .max_lines(1)
                    .min_w(0.),
            );
    }
    let bar = bar.child(spacer()).child(p.icon_button(
        "panel-right",
        "Toggle task summary or Bot details",
        State::toggle_secondary,
    ));
    let mut surface = p.sheet_style(col().grow(1.).min_w(0.).h_full().center_y().child(bar));
    if let Some(t) = &s.terminal {
        return surface
            .child(
                row()
                    .gap(12.)
                    .center_y()
                    .child(label(&t.heading(), 13., 500., p.ink))
                    .child(p.button("Reconnect", |s| {
                        if let Some(t) = &mut s.terminal {
                            t.reconnect()
                        }
                    }))
                    .child(p.button("Close terminal", |s| s.terminal = None)),
            )
            .child(t.view());
    }
    if let Some(edit) = &s.editor {
        if let Some(m) = &s.media {
            return surface.child(media_panel(m, p));
        }
        let kit = Kit::neutral(p.dark);
        let controls = row()
            .center_y()
            .gap(12.)
            .child(label("notes.txt", 14., 600., p.ink))
            .child(p.button("Save", State::save_code));
        #[cfg(target_os = "macos")]
        let controls = controls.child(p.button(
            if s.preview.is_some() {
                "Back to diff"
            } else {
                "Preview"
            },
            |s| {
                if s.preview.is_some() {
                    s.preview = None
                } else {
                    s.preview = Some(Default::default())
                }
            },
        ));
        let controls = controls
            .child(p.button("Terminal", State::open_terminal))
            .child(p.button("PDF", |s| s.document(0, 0)))
            .child(p.button("Audio", |s| s.playback(false)))
            .child(p.button("Video", |s| s.playback(true)))
            .child(p.button("Record 3 s", State::microphone));
        surface = surface.child(controls);
        #[cfg(target_os = "macos")]
        if let Some(preview) = &s.preview {
            return surface.child(preview.view());
        }
        return surface
            .child(
                CodeEditor::new(edit)
                    .label("notes.txt")
                    .on_edit_opt(|s: &mut State| s.editor.as_mut())
                    .on_change(|s: &mut State, _| {
                        if let Some(e) = &s.editor {
                            s.diff = changes(&e.text)
                        }
                    })
                    .build(&kit)
                    .h(180.)
                    .w_full(),
            )
            .child(
                DiffView::new(|s: &State| &s.diff, |s: &mut State| &mut s.diff)
                    .key("review")
                    .build(s, &kit)
                    .grow(1.)
                    .w_full(),
            );
    }
    if s.chat.is_null() {
        return surface
            .child(spacer())
            .child(label(
                if s.busy {
                    "Loading…"
                } else {
                    "No conversations in this workspace."
                },
                14.,
                400.,
                p.muted,
            ))
            .child(spacer());
    }
    let kit = Kit::neutral(p.dark);
    let mut history = col().w(width).gap(16.).py(23.);
    let mut find = workspace::find::Transcript::new(s, &kit);
    for msg in s.chat["messages"]
        .as_array()
        .into_iter()
        .flatten()
        .chain(s.pending.iter())
    {
        if msg["role"] != "user" && msg["role"] != "assistant" {
            continue;
        }
        let me = if s.chat["kind"] == "channel" {
            msg["metadata"]["sender"]["id"] == s.user || s.pending.as_ref() == Some(msg)
        } else {
            msg["role"] == "user"
        };
        let content = message_content(msg);
        if content.is_empty() {
            continue;
        }
        let mut line = row().w_full().gap(9.);
        if let Some(id) = msg["id"].as_str() {
            line = line.key(format!("message-{id}"))
        }
        if me {
            line = line.child(spacer()).child(
                col()
                    .max_w(width * 0.8)
                    .px(13.)
                    .py(11.)
                    .radius(16.)
                    .fill(p.bubble)
                    .child(find.plain(
                        &content,
                        label(&content, 14., 400., p.ink).wrap().selectable(true),
                    )),
            );
        } else {
            line = line.child(chat_avatar(s, &s.chat, 26., p.dark)).child(
                col()
                    .max_w(width - 54.)
                    .gap(5.)
                    .px(13.)
                    .py(10.)
                    .radius(16.)
                    .fill(p.assistant)
                    .child(label(
                        msg["metadata"]["sender"]["name"].as_str().unwrap_or(name),
                        13.,
                        600.,
                        p.ink,
                    ))
                    .child(find.markdown(&content)),
            );
        }
        history = history.child(if s.pending.as_ref() == Some(msg) {
            design::SEND.apply(line)
        } else {
            line
        });
    }
    if s.pending.is_some() || !s.partial.is_empty() {
        history = history.child(
            row()
                .gap(10.)
                .center_y()
                .child(chat_avatar(s, &s.chat, 26., p.dark))
                .child(if s.partial.is_empty() {
                    label(&format!("{name} is thinking…"), 13., 400., p.muted)
                } else {
                    find.markdown(&s.partial)
                }),
        )
    }
    if let Some(bar) = find.bar(s, p, width) {
        surface = surface.child(bar);
    }
    surface = surface.child(
        p.scrollbar(
            col()
                .key(workspace::find::history_key(s))
                .w_full()
                .grow(1.)
                .min_h(0.)
                .center_y()
                .scroll(ScrollSpec { stick_bottom: true })
                .child(history),
        ),
    );
    if s.approval.is_some() {
        surface = surface.child(
            row()
                .gap(10.)
                .center_y()
                .child(label("Read fixture.txt?", 14., 500., p.ink))
                .child(p.button("Allow once", |s| s.answer(true)))
                .child(p.button("Deny", |s| s.answer(false))),
        );
    }
    let mut actions = row().key("composer-actions").w_full().center_y().gap(6.);
    if s.root.is_some() && s.sample_team.as_ref() == Some(&s.team) {
        let attach_samples = |s: &mut State| {
            if let Some(root) = &s.root {
                s.attach(root.join("Samples"))
            }
        };
        actions = actions.child(
            p.icon_button("plus", "Samples folder", attach_samples)
                .size(32., 32.)
                .key("sample-folder")
                .drag_threshold(4.)
                .on_drag(move |_: &mut State, drag, tx| {
                    if drag.phase == rune::Phase::Up
                        && !drag.cancelled()
                        && drag.dx.hypot(drag.dy) >= 4.
                    {
                        let [x, y] = drag.window_point();
                        tx.element_at_in("composer-drop", x, y, move |s: &mut State, target, _| {
                            if target.is_some() {
                                attach_samples(s)
                            } else {
                                s.notice = "Drop the folder on the message box.".into()
                            }
                        });
                    }
                }),
        );
    }

    if let Some(agent) = s.chat["faces"]
        .as_array()
        .and_then(|v| v.iter().find(|f| f["agent"].is_object()))
    {
        let id = agent["id"].as_str().unwrap_or("").to_string();
        let mention = format!("@{}", agent["name"].as_str().unwrap_or("Bot"));
        let key = format!("mention-{id}");
        actions = actions.child(
            p.button_raw(&mention.clone(), move |s| {
                if !s.busy {
                    s.edit.insert_pill(id.clone(), &mention)
                }
            })
            .key(key),
        );
    }
    if let Some(path) = &s.attachment {
        actions = actions.child(
            label(
                path.file_name().and_then(|v| v.to_str()).unwrap_or("File"),
                12.,
                500.,
                p.muted,
            )
            .key("draft-filename")
            .max_w(150.)
            .max_lines(1),
        );
        if s.upload.is_none() && !s.busy {
            actions = actions.child(
                p.button("Retry", |s| {
                    if let Some(path) = s.attachment.clone() {
                        s.attach(path)
                    }
                })
                .key("retry-attachment"),
            )
        }
        actions = actions.child(
            p.button("Remove", |s| {
                if !s.busy {
                    s.attachment = None;
                    s.upload = None
                }
            })
            .key("remove-attachment"),
        );
    }
    if !s.stream.is_empty() && !s.partial.is_empty() && s.approval.is_none() {
        actions = actions
            .child(p.button("Queue", State::submit).key("queue-message"))
            .child(
                p.button("Reconnect stream", |s| {
                    s.reconnect
                        .store(true, std::sync::atomic::Ordering::Relaxed);
                    s.notice = "Reconnecting…".into();
                })
                .key("reconnect-stream"),
            )
    }
    actions = actions
        .child(spacer().key("action-spacer"))
        .child(
            p.icon_button("layout-grid", "Toggle workspace panel", State::toggle_dock)
                .key("toggle-dock"),
        )
        .child(if !s.stream.is_empty() {
            p.button("Stop", State::stop).key("stop-message")
        } else {
            let can_send = !s.busy
                && !s.queue_busy
                && s.chat["readOnly"] != true
                && (!s.edit.text.trim().is_empty() || s.upload.is_some());
            p.icon_button("arrow-up", "Send", State::submit)
                .key("send-message")
                .size(32., 32.)
                .radius(16.)
                .disabled(!can_send)
                .focusable(can_send)
                .fill(if can_send { p.selected } else { p.hover })
                .opacity(if can_send { 1. } else { 0.45 })
        });
    let input = text_input(&s.edit, TextStyle::new(15., 400.))
        .key("composer")
        .landmark_entry()
        .label(tr("Message"))
        .placeholder(tr("Message {name}").replace("{name}", name), p.muted)
        .w_full()
        .h(50.)
        .color(p.ink)
        .on_edit_opt(|s: &mut State| {
            (!s.queue_busy
                && (!s.busy
                    || (!s.stream.is_empty() && !s.partial.is_empty() && s.approval.is_none())))
            .then_some(&mut s.edit)
        })
        .on_submit(|s: &mut State, _| {
            if s.nav.mod_send {
                if !s.edit.is_composing() {
                    s.edit.insert("\n");
                }
            } else {
                s.submit();
            }
        });
    surface
        .child(
            design::COMPOSER.apply(
                p.composer_style(
                    col()
                        .w(width)
                        .padding(12.)
                        .gap(6.)
                        .radius(18.)
                        .key("composer-drop")
                        .on_drop_files(|s: &mut State, files, _| {
                            if let [path] = files {
                                s.attach(path.clone())
                            } else {
                                s.notice = "Drop one test file or one folder.".into()
                            }
                        })
                        .child(input)
                        .child(actions),
                    scale,
                ),
            ),
        )
        .child(el().h(12.))
}
pub fn render(s: &State, cx: &mut Cx<State>) -> El {
    Palette::set_reduced_motion(cx.is_reduced_motion());
    cx.web_focus();
    cx.zoom(s.platform.zoom());
    let p = Palette::new(if s.nav.system {
        cx.system_dark()
    } else {
        s.dark
    });
    let (w, h) = cx.window_size();
    s.portraits.begin_frame(s);
    if s.platform.suspended() {
        return col()
            .key("locked")
            .w_full()
            .h_full()
            .fill(p.canvas)
            .center()
            .child(label(tr("Workspace locked"), 14., 500., p.ink));
    }
    let mut root = col().w_full().h_full().fill(p.canvas);
    if s.terminal.is_some() {
        root = root.on_paste(|s: &mut State, v, tx| {
            if tx.focused() == Some("terminal-grid")
                && let Some(t) = &mut s.terminal
            {
                t.paste(v)
            }
        });
    }
    root = root.child(if s.connection.home.is_some() && s.api.is_none() {
        crate::client::server::chooser(s, &p)
    } else if s.user.is_empty() {
        account::login(s, &p)
    } else if s.nav.settings || s.account.onboarding() {
        design::screen(account::settings(s, &p, w).key("settings-screen"))
    } else {
        workspace::render(s, &p, w, cx.env().scale)
    });
    if !s.notice.is_empty() {
        root = root.child(
            row()
                .key("notice")
                .role("status")
                .pin(Some(12.), None, Some(12.), Some(12.))
                .center()
                .child(
                    row()
                        .max_w((w - 24.).min(640.))
                        .px(14.)
                        .py(8.)
                        .gap(10.)
                        .center_y()
                        .radius(12.)
                        .fill(p.raised)
                        .border(1., p.line)
                        .child(
                            label(&s.notice, 13., 500., p.ink)
                                .min_w(0.)
                                .wrap()
                                .max_lines(3)
                                .selectable(true),
                        )
                        .child(p.icon_button("x", "Dismiss", |s| s.notice.clear())),
                ),
        );
    }
    workspace::overlay(s, &p, w, h, root)
}

fn message_content(msg: &Value) -> String {
    let Some(parts) = msg["parts"].as_array() else {
        return String::new();
    };
    let mut content = parts
        .iter()
        .filter(|v| v["type"] == "text")
        .filter_map(|v| v["text"].as_str())
        .collect::<String>();
    for part in parts {
        let transfer = if part["type"] == "data-attachment" {
            &part["data"]
        } else {
            part
        };
        if !matches!(
            transfer["type"].as_str(),
            Some("transfer-upload" | "transfer-download")
        ) {
            continue;
        }
        for file in transfer["files"].as_array().into_iter().flatten() {
            let Some(name) = file["fileName"].as_str() else {
                continue;
            };
            if !content.is_empty() {
                content.push('\n');
            }
            content.push_str(&format!("📎 {name}"));
            if let Some(bytes) = file["size"].as_u64() {
                let size = match bytes {
                    0..1024 => format!("{bytes} B"),
                    1024..1048576 => format!("{:.1} KB", bytes as f64 / 1024.),
                    _ => format!("{:.1} MB", bytes as f64 / 1048576.),
                };
                content.push_str(&format!(" {size}"))
            }
        }
    }
    content
}

#[test]
fn posted_files_survive_replacing_the_pending_message() {
    let transfer =
        json!({"type":"transfer-upload","files":[{"fileName":"Samples.zip","size":179}]});
    for part in [json!({"type":"data-attachment","data":transfer}), transfer] {
        let message = json!({"parts":[{"type":"text","text":"日本"},part,{"type":"reasoning","text":"private"}]});
        assert_eq!(message_content(&message), "日本\n📎 Samples.zip 179 B")
    }
}
