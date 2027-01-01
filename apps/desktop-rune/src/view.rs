use super::*;
use rune::{Cx, El, TextStyle, col, el, row, spacer, text_input};
use rune_kit::{CodeEditor, Kit, diff::DiffView};

use crate::design::{Palette, chat_avatar, label};
use crate::i18n::tr;

fn draft_changed(s: &mut State, tx: &mut rune::Tx) {
    // Rune keeps preedit outside TextEdit.text. A selection-only change
    // needs the same durable checkpoint as a committed text edit.
    if let Some(cause) = tx.input_cause() {
        s.conversations.ime_commit =
            (cause == rune::InputCause::ImeCommit).then(std::time::Instant::now);
    }
    if !s.edit.is_composing() && s.chat["readOnly"] != true {
        s.share_edit();
        let delay = Duration::from_millis(250);
        s.conversations.draft_due = Some(std::time::Instant::now() + delay);
        tx.wake_after(delay);
    }
}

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
            .child(p.button("Save", State::save_code))
            .child(crate::preview::notes_button(p, &edit.text));
        let controls = controls
            .child(p.button("Terminal", State::open_terminal))
            .child(p.button("PDF", |s| s.document(0, 0)))
            .child(p.button("Audio", |s| s.playback(false)))
            .child(p.button("Video", |s| s.playback(true)))
            .child(p.button("Record 3 s", State::microphone));
        surface = surface.child(controls);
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
    surface = crate::transcript::render(s, p, width, &kit, surface);
    surface = crate::turn::controls(s, p, surface);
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

    let writable = s.chat["readOnly"] != true && !s.awaiting_admission();
    let can_attach =
        writable && !s.busy && s.attachment.is_none() && (!s.turn_active() || s.turn.can_queue(s));
    let mut form = col()
        .w(width)
        .padding(12.)
        .gap(6.)
        .radius(18.)
        .key("composer-drop")
        .on_drop_files(|s: &mut State, files, _| s.attach_paths(files.to_vec()));
    if s.sample_team.as_ref() != Some(&s.team) {
        actions = actions
            .child(
                p.icon_button("paperclip", "Choose files", |s| s.select_files(false))
                    .key("choose-files")
                    .disabled(!can_attach),
            )
            .child(
                p.icon_button("folder", "Choose folder", |s| s.select_files(true))
                    .key("choose-folder")
                    .disabled(!can_attach),
            );
    }
    if s.chat["kind"] == "channel" {
        actions = actions.child(
            p.icon_button("at-sign", "Mention", State::mention)
                .key("choose-mention")
                .disabled(!writable || s.busy),
        );
    }
    if s.chat["group"] != true
        && width >= 380.
        && let Some(agent) = s.chat["faces"]
            .as_array()
            .and_then(|v| v.iter().find(|f| f["agent"].is_object()))
    {
        let id = agent["id"].as_str().unwrap_or("").to_string();
        let name = agent["name"].as_str().unwrap_or("Bot").to_owned();
        let key = format!("mention-{id}");
        actions = actions.child(
            p.button_raw(&format!("@{name}"), move |s| {
                s.insert_recipient(crate::conversations::Recipient {
                    id: id.clone(),
                    name: name.clone(),
                    bot: true,
                    detail: String::new(),
                })
            })
            .max_w((width - 270.).clamp(90., 180.))
            .key(key)
            .disabled(!writable || s.busy),
        );
    }
    if s.attachment.is_some() {
        let title = if let Some(files) = s.upload.as_ref().and_then(|up| up["files"].as_array()) {
            files
                .iter()
                .filter_map(|file| file["fileName"].as_str())
                .collect::<Vec<_>>()
                .join(", ")
        } else {
            s.conversations
                .paths
                .iter()
                .filter_map(|path| path.file_name()?.to_str())
                .collect::<Vec<_>>()
                .join(", ")
        };
        let mut staged = row()
            .key("attachment-row")
            .w_full()
            .center_y()
            .gap(6.)
            .child(
                label(&title, 12., 500., p.muted)
                    .key("draft-filename")
                    .grow(1.)
                    .min_w(0.)
                    .max_lines(1),
            );
        if s.upload.is_none() {
            staged = staged.child(if s.busy {
                label(tr("Uploading…"), 12., 400., p.muted)
            } else {
                p.button("Retry", State::retry_attachment)
                    .key("retry-attachment")
            })
        }
        form = form.child(
            staged.child(
                p.button("Remove", |s| {
                    if !s.busy && !s.awaiting_admission() {
                        s.attachment = None;
                        s.upload = None;
                        s.conversations.paths.clear();
                        s.conversations.pasted = None;
                    }
                })
                .key("remove-attachment")
                .disabled(s.busy || !writable),
            ),
        );
    }
    if let Some(voice) = &s.conversations.voice {
        let line = row()
            .key("voice-controls")
            .w_full()
            .center_y()
            .gap(5.)
            .child(label(
                &format!("{:.1} s", voice.rec.elapsed()),
                12.,
                500.,
                p.muted,
            ));
        let line = if voice.ready.is_some() {
            line.child(spacer()).child(
                p.button(
                    if voice.attempted {
                        "Retry"
                    } else {
                        "Transcribe"
                    },
                    State::transcribe_voice,
                )
                .key("voice-transcribe")
                .disabled(s.busy),
            )
        } else {
            line.child(
                el().h(4.)
                    .w((voice.rec.level().meter() * 72.).max(2.))
                    .fill(p.accent)
                    .radius(2.),
            )
            .child(spacer())
            .child(
                p.icon_button("square", "Stop recording", State::voice_stop)
                    .key("voice-stop")
                    .disabled(voice.stopping),
            )
        };
        form = form.child(
            line.child(
                p.button("Discard", |s| s.conversations.voice = None)
                    .key("voice-discard")
                    .disabled(s.busy),
            ),
        );
    } else if s.nav.tasks.voice {
        actions = actions.child(
            p.icon_button("mic", "Record voice", State::voice_start)
                .key("voice-start")
                .disabled(s.busy || !writable || (s.turn_active() && !s.turn.can_queue(s))),
        );
    }
    if s.chat["kind"] != "channel" && s.chat["isOwner"] == true && width >= 340. {
        actions = actions.child(
            p.icon_button(
                "sliders-horizontal",
                "Model settings",
                State::model_settings,
            )
            .key("model-settings")
            .disabled(s.busy || s.queue_busy),
        );
    }
    if let Some(bar) = crate::conversations::compose::controls(s, p) {
        form = form.child(bar);
    } else if writable
        && !s.edit.text.is_empty()
        && !s.busy
        && !s.edit.is_composing()
        && width >= 340.
    {
        actions = actions.child(
            p.icon_button("trash-2", "Discard draft", State::discard_draft)
                .key("discard-draft"),
        );
    }
    let can_send = writable
        && !s.busy
        && s.conversations.voice.is_none()
        && (s.attachment.is_none() || s.upload.is_some())
        && (!s.edit.text.trim().is_empty() || s.upload.is_some());
    if s.turn.can_queue(s) {
        form = form.child(
            row()
                .key("queue-controls")
                .w_full()
                .center_y()
                .gap(6.)
                .child(
                    p.button("Queue", |s| s.send_follow_up(false))
                        .key("queue-message")
                        .disabled(!can_send),
                )
                .child(
                    p.button("Reconnect stream", State::reconcile)
                        .key("reconnect-stream"),
                ),
        );
    }
    actions = actions
        .child(spacer().key("action-spacer"))
        .child(
            p.icon_button("layout-grid", "Toggle workspace panel", State::toggle_dock)
                .key("toggle-dock"),
        )
        .child(if s.stop_target().is_some() {
            let intent = s.turn.stop_intent.as_ref();
            p.button(intent.map_or("Stop", stop::Intent::label), State::stop)
                .key("stop-message")
                .disabled(intent.is_some_and(stop::Intent::pending) || s.awaiting_admission())
        } else {
            let enabled = can_send && !s.turn_active();
            p.icon_button("arrow-up", "Send", State::submit)
                .key("send-message")
                .size(32., 32.)
                .radius(16.)
                .disabled(!enabled)
                .focusable(enabled)
                .fill(if enabled { p.selected } else { p.hover })
                .opacity(if enabled { 1. } else { 0.45 })
        });
    let hint = if let Some(suggestion) = s.suggestion() {
        format!("{suggestion}   ⇥")
    } else if s.chat["group"] == true
        && s.chat["agentSessionIds"]
            .as_array()
            .is_some_and(|a| a.len() > 1)
    {
        tr("Choose one Bot to answer this message.").to_owned()
    } else {
        tr("Message {name}").replace("{name}", name)
    };
    let input = text_input(&s.edit, TextStyle::new(15., 400.).lh(22.))
        .key("composer")
        .landmark_entry()
        .label(tr("Message"))
        .placeholder(hint, p.muted)
        .w_full()
        .color(p.ink)
        .on_edit_opt(|s: &mut State| {
            (s.chat["readOnly"] != true
                && !s.awaiting_admission()
                && (!s.busy
                    || s.attachment.is_some() && s.upload.is_none()
                    || s.conversations.voice.is_some()))
            .then_some(&mut s.edit)
        })
        .on_input_change(draft_changed)
        .on_input_selection(draft_changed)
        .on_input_paste(|s: &mut State, clip, tx| {
            if !clip.files().is_empty() {
                s.attach_paths(clip.files().to_vec());
                true
            } else if let Some(image) = clip.image() {
                s.paste_image(image.png());
                true
            } else if s.paste_links(clip.text()) {
                draft_changed(s, tx);
                true
            } else {
                false
            }
        })
        .on_submit(|s: &mut State, tx| {
            if s.nav.mod_send {
                if !s.edit.is_composing() {
                    s.edit.insert("\n");
                    draft_changed(s, tx);
                }
            } else {
                s.submit();
            }
        });
    // A different conversation mounts its own editor without moving focus on stream updates.
    let mut draft = col()
        .key(format!(
            "draft-{}",
            s.chat["sessionId"].as_str().unwrap_or_default()
        ))
        .w_full()
        .child(rune::auto_grow(input, 2, if width < 370. { 3 } else { 6 }).w_full());
    if writable && !s.nav.has_overlay() {
        draft = draft.on_mount_any(|tx| tx.focus("composer", false));
    }
    let form = form.child(draft).child(actions);
    surface
        .child(design::COMPOSER.apply(p.composer_style(form, scale)))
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
    root = root.child(if s.connection.retry.is_some() && s.user.is_empty() {
        crate::client::server::reconnect(s, &p)
    } else if s.connection.home.is_some() && s.api.is_none() {
        crate::client::server::chooser(s, &p)
    } else if s.user.is_empty() {
        account::login(s, &p)
    } else if s.nav.settings || s.account.onboarding() {
        design::screen(account::settings(s, &p, w).key("settings-screen"))
    } else {
        workspace::render(s, &p, w, h, cx.env().scale)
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
    if let Some(preview) = &s.preview
        && preview.belongs_to(cx.window_key())
        && !s.user.is_empty()
        && !s.nav.settings
    {
        root = root.child(preview.view(&p, w, h));
    }
    let mut root = workspace::overlay(s, &p, w, h, root);
    if let Some(request) = &s.popup {
        let mut layers = vec![];
        let _ = rune_kit::Menu::from_popup_menu(
            "context-menu",
            request,
            |s: &mut State, picked, tx| {
                s.popup = None;
                tx.resolve_popup_menu(picked);
            },
        )
        .build(&Kit::neutral(p.dark), &mut layers);
        for layer in layers {
            root = root.child(layer);
        }
    }
    root
}

#[cfg(test)]
fn message_content(msg: &Value) -> String {
    crate::transcript::message_content(msg)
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
