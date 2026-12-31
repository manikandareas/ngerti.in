use super::*;
use rune::{Color, Cx, El, ScrollSpec, TextStyle, col, el, row, spacer, text, text_input};
use rune_kit::{CodeEditor, Kit, Markdown, diff::DiffView};

struct Palette {
    canvas: Color,
    sheet: Color,
    raised: Color,
    ink: Color,
    muted: Color,
    line: Color,
    selected: Color,
    bubble: Color,
}
impl Palette {
    fn new(dark: bool) -> Self {
        let c = |light, d| Color::srgb(if dark { d } else { light });
        Self {
            canvas: c(0xfafafa, 0x1b1b1b),
            sheet: c(0xffffff, 0x111111),
            raised: c(0xffffff, 0x1e1e1e),
            ink: c(0x191919, 0xfafafa),
            muted: c(0x666666, 0xafafaf),
            line: c(0xe1e1e1, 0x333333),
            selected: c(0x191919, 0xf5f5f5).alpha(if dark { 0.125 } else { 0.08 }),
            bubble: c(0xeeeeee, 0x333333),
        }
    }
    fn button(&self, name: &str, action: impl Fn(&mut State) + 'static) -> El {
        row()
            .role("button")
            .label(name.to_owned())
            .focusable(true)
            .h(32.)
            .center()
            .px(10.)
            .radius(10.)
            .hover_fill(self.selected)
            .focus_border(Color::srgb(0xff826d))
            .child(label(name, 13., 500., self.ink))
            .on_press(action)
    }
}
fn label(name: &str, size: f32, weight: f32, color: Color) -> El {
    text(name.to_owned())
        .font(TextStyle::new(size, weight))
        .color(color)
}
fn title(chat: &Value) -> &str {
    chat["faces"][0]["name"]
        .as_str()
        .filter(|_| chat["group"] != true)
        .or(chat["title"].as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Chat")
}
fn avatar(name: &str, diameter: f32) -> El {
    el().size(diameter, diameter)
        .radius(diameter / 3.)
        .center()
        .fill(Color::srgb(if name == "Dara" {
            0x9cd4e7
        } else {
            0xd3eedf
        }))
        .child(label(
            &name.chars().next().unwrap_or('?').to_string(),
            diameter * 0.49,
            650.,
            Color::srgb(0x224051),
        ))
}
fn login(s: &State, p: &Palette) -> El {
    let (heading, hint, action) = if s.requested {
        ("Check your email", "Enter the 6-digit code", "Verify code")
    } else {
        (
            "Welcome to Ngertiin",
            "Sign in to join your team or create a workspace.",
            "Continue with email",
        )
    };
    let field = if s.requested { &s.code } else { &s.email };
    let mut form = col()
        .w(360.)
        .gap(16.)
        .child(label(heading, 24., 650., p.ink))
        .child(label(hint, 14., 400., p.muted))
        .child(
            text_input(field, TextStyle::new(15., 400.))
                .key(if s.requested { "code" } else { "email" })
                .label(if s.requested {
                    "Verification code"
                } else {
                    "Email address"
                })
                .placeholder(
                    if s.requested {
                        "000000"
                    } else {
                        "you@example.test"
                    },
                    p.muted,
                )
                .color(p.ink)
                .fill(p.raised)
                .px(12.)
                .h(44.)
                .w_full()
                .radius(12.)
                .border(1., p.line)
                .on_edit(|s: &mut State| {
                    if s.requested {
                        &mut s.code
                    } else {
                        &mut s.email
                    }
                })
                .on_submit(|s: &mut State, _| s.login()),
        )
        .child(
            p.button(if s.busy { "Please wait…" } else { action }, State::login)
                .w_full()
                .h(42.)
                .fill(p.selected),
        );
    if s.requested {
        form = form.child(p.button("Use a different email", |s| {
            if !s.busy {
                s.requested = false;
                s.code = TextEdit::default()
            }
        }))
    }
    if s.root.is_none() {
        form = form.child(label(
            "Start the local test fixture to sign in.",
            13.,
            400.,
            p.muted,
        ))
    }
    col().w_full().h_full().center().child(form)
}
fn sidebar(s: &State, p: &Palette, width: f32) -> El {
    let mut list = col()
        .w_full()
        .grow(1.)
        .min_h(0.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .gap(4.);
    for chat in &s.rows {
        let sid = chat["sessionId"].as_str().unwrap().to_owned();
        let name = title(chat);
        let selected = s.chat["sessionId"] == sid;
        let preview = chat["lastMessage"]["text"]
            .as_str()
            .or(chat["firstMessage"].as_str())
            .unwrap_or("");
        list = list.child(
            row()
                .key(format!("chat-{sid}"))
                .role("button")
                .label(name.to_owned())
                .focusable(true)
                .w_full()
                .h(60.)
                .px(12.)
                .gap(12.)
                .center_y()
                .radius(12.)
                .hover_fill(p.selected)
                .fill(p.selected.alpha(if selected {
                    if s.dark { 0.125 } else { 0.08 }
                } else {
                    0.
                }))
                .child(avatar(name, 30.))
                .child(
                    col()
                        .grow(1.)
                        .min_w(0.)
                        .gap(4.)
                        .child(label(name, 14., 600., p.ink).max_lines(1))
                        .child(label(preview, 13., 400., p.muted).max_lines(1)),
                )
                .on_press(move |s: &mut State| {
                    if !s.busy {
                        s.close_code();
                        s.open(sid.clone())
                    }
                }),
        );
    }
    let mut pane = col()
        .w(width)
        .h_full()
        .px(8.)
        .gap(9.)
        .child(row().w_full().h(40.).window_drag())
        .child(
            row()
                .center_y()
                .child(p.button("Flow", State::close_code))
                .child(if s.sample_team.as_ref() == Some(&s.team) {
                    p.button("Code", State::show_code)
                } else {
                    el()
                })
                .child(spacer())
                .child(p.button(if s.dark { "Paper" } else { "Ink" }, State::theme)),
        )
        .child(list);
    if s.root.is_some()
        && s.sample_team.as_ref() == Some(&s.team)
        && s.editor.is_none()
        && !s.chat.is_null()
    {
        let attach_samples = |s: &mut State| {
            if let Some(root) = &s.root {
                s.attach(root.join("Samples"))
            }
        };
        pane = pane.child(
            p.button("Samples folder", attach_samples)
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
    for team in &s.teams {
        let key = team["id"].as_str().unwrap().to_string();
        let active = s.team == key;
        let tab = p
            .button(team["name"].as_str().unwrap_or("Workspace"), move |s| {
                s.select_team(key.clone())
            })
            .w_full();
        pane = pane.child(if active { tab.fill(p.selected) } else { tab });
    }
    pane.child(p.button("Sign out", State::sign_out)).py(8.)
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

fn conversation(s: &State, p: &Palette, width: f32) -> El {
    let name = title(&s.chat);
    let bar = row()
        .w_full()
        .h(48.)
        .px(16.)
        .center_y()
        .gap(9.)
        .window_drag()
        .child(avatar(name, 20.))
        .child(label(name, 14., 600., p.ink))
        .child(spacer())
        .child(p.button("Refresh", |s| s.foreground(true)));
    let mut surface = col()
        .grow(1.)
        .min_w(0.)
        .h_full()
        .center_y()
        .fill(p.sheet)
        .radius(16.)
        .border(1., p.line.alpha(0.55))
        .child(bar);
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
        let kit = Kit::neutral(s.dark);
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
    let kit = Kit::neutral(s.dark);
    let mut history = col().w(width).gap(16.).py(23.);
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
                    .child(label(&content, 14., 400., p.ink).wrap()),
            );
        } else {
            line = line.child(avatar(name, 29.)).child(
                col()
                    .max_w(width - 54.)
                    .gap(5.)
                    .px(13.)
                    .py(10.)
                    .radius(16.)
                    .fill(p.raised)
                    .child(label(
                        msg["metadata"]["sender"]["name"].as_str().unwrap_or(name),
                        13.,
                        600.,
                        p.ink,
                    ))
                    .child(Markdown::new(&content).build(&kit)),
            );
        }
        history = history.child(line);
    }
    if s.pending.is_some() || !s.partial.is_empty() {
        history = history.child(row().gap(10.).center_y().child(avatar(name, 29.)).child(
            if s.partial.is_empty() {
                label(&format!("{name} is thinking…"), 13., 400., p.muted)
            } else {
                Markdown::new(&s.partial).build(&kit)
            },
        ))
    }
    surface = surface.child(
        col()
            .key(format!("history-{}", s.chat["sessionId"]))
            .w_full()
            .grow(1.)
            .min_h(0.)
            .center_y()
            .scroll(ScrollSpec { stick_bottom: true })
            .child(history),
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
    let mut actions = row().w_full().center_y().gap(6.);
    if let Some(agent) = s.chat["faces"]
        .as_array()
        .and_then(|v| v.iter().find(|f| f["agent"].is_object()))
    {
        let id = agent["id"].as_str().unwrap_or("").to_string();
        let mention = format!("@{}", agent["name"].as_str().unwrap_or("Bot"));
        actions = actions.child(p.button(&mention.clone(), move |s| {
            if !s.busy {
                s.edit.insert_pill(id.clone(), &mention)
            }
        }));
    }
    if let Some(path) = &s.attachment {
        actions = actions.child(
            label(
                path.file_name().and_then(|v| v.to_str()).unwrap_or("File"),
                12.,
                500.,
                p.muted,
            )
            .max_w(150.)
            .max_lines(1),
        );
        if s.upload.is_none() && !s.busy {
            actions = actions.child(p.button("Retry", |s| {
                if let Some(path) = s.attachment.clone() {
                    s.attach(path)
                }
            }))
        }
        actions = actions.child(p.button("Remove", |s| {
            if !s.busy {
                s.attachment = None;
                s.upload = None
            }
        }));
    }
    if !s.stream.is_empty()
        && !s.partial.is_empty()
        && s.approval.is_none()
        && s.stop_intent.is_none()
    {
        actions = actions
            .child(p.button("Queue", State::submit))
            .child(p.button("Reconnect stream", |s| {
                s.reconnect
                    .store(true, std::sync::atomic::Ordering::Relaxed);
                s.notice = "Reconnecting…".into();
            }))
    }
    actions = actions.child(spacer());
    if s.stop_target().is_some() || s.stop_intent.is_some() {
        actions = actions.child(
            p.button(
                s.stop_intent
                    .as_ref()
                    .map_or("Stop", |intent| intent.label()),
                State::stop,
            ),
        );
    }
    if s.stream.is_empty() && s.stop_intent.is_none() {
        actions = actions.child(
            p.button(
                if s.unconfirmed.is_some() {
                    "Check delivery"
                } else {
                    "Send"
                },
                State::submit,
            )
            .fill(p.selected),
        );
    }
    let input = text_input(&s.edit, TextStyle::new(15., 400.))
        .key("composer")
        .label("Message")
        .placeholder(format!("Message {name}"), p.muted)
        .w_full()
        .h(50.)
        .color(p.ink)
        .on_edit_opt(|s: &mut State| {
            (!s.queue_busy
                && s.unconfirmed.is_none()
                && (!s.busy
                    || (!s.stream.is_empty() && !s.partial.is_empty() && s.approval.is_none())))
            .then_some(&mut s.edit)
        })
        .on_submit(|s: &mut State, _| s.submit());
    surface
        .child(
            col()
                .w(width)
                .padding(12.)
                .gap(6.)
                .radius(18.)
                .border(1., p.line)
                .fill(p.raised)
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
        )
        .child(el().h(12.))
}
pub fn render(s: &State, cx: &mut Cx<State>) -> El {
    let p = Palette::new(s.dark);
    let w = cx.window_size().0;
    let side = if w < 960. { 222. } else { 280. };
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
    if !s.notice.is_empty() {
        root = root.child(
            row()
                .w_full()
                .h(38.)
                .center()
                .child(label(&s.notice, 13., 500., p.ink)),
        )
    }
    root.child(if s.user.is_empty() {
        login(s, &p)
    } else {
        row()
            .key("workspace")
            .w_full()
            .grow(1.)
            .min_h(0.)
            .py(8.)
            .gap(8.)
            .child(sidebar(s, &p, side))
            .child(conversation(s, &p, (w - side - 56.).clamp(240., 684.)))
            .child(el().w(0.))
    })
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
