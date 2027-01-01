use super::*;

#[derive(Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum EditQueue {
    #[default]
    AltUp,
    ModShiftUp,
    Disabled,
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Reading {
    #[default]
    Off,
    Slow,
    Normal,
    Fast,
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) enum Activity {
    #[default]
    Normal,
    Compact,
    HideSuccess,
    Zen,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub(crate) struct Tasks {
    pub queue: bool,
    pub edit_queue: EditQueue,
    pub separate: bool,
    pub reading: Reading,
    pub activity: Activity,
    pub suggestions: bool,
    pub links: bool,
    pub voice: bool,
    pub confirm_discard: bool,
    pub auto_diff: bool,
    pub auto_pull: bool,
    pub auto_child: bool,
    pub bindings: crate::code::Bindings,
}

impl Default for Tasks {
    fn default() -> Self {
        Self {
            queue: false,
            edit_queue: EditQueue::default(),
            separate: true,
            reading: Reading::default(),
            activity: Activity::default(),
            suggestions: true,
            links: true,
            voice: true,
            confirm_discard: true,
            auto_diff: false,
            auto_pull: false,
            auto_child: false,
            bindings: Default::default(),
        }
    }
}

impl State {
    pub(crate) fn task_titles(&mut self, change: Option<bool>) {
        if self.user.is_empty() || !self.nav.settings || self.busy || self.queue_busy {
            return;
        }
        self.run(move |api, _| {
            let data = match change {
                Some(value) => api.change(
                    reqwest::Method::PATCH,
                    "/auth/me/code",
                    Some(json!({"automaticTitles":value})),
                )?,
                None => api.get("/auth/me/code")?,
            };
            let enabled = data["automaticTitles"]
                .as_bool()
                .context("Invalid title preference")?;
            Ok(Box::new(move |s| s.nav.automatic_titles = Some(enabled)))
        });
    }
}

fn options<T: Copy + PartialEq + 'static>(
    p: &Palette,
    current: T,
    choices: &[(&'static str, T)],
    select: fn(&mut State, T),
) -> El {
    let mut group = row().radius(8.).fill(p.sunken).padding(2.).flex_wrap();
    for &(name, value) in choices {
        let active = current == value;
        group = group.child(
            p.button(name, move |s| {
                if !active {
                    select(s, value);
                    s.save_preferences();
                }
            })
            .a11y_selected(active)
            .fill(if active { p.sheet } else { Color::TRANSPARENT }),
        );
    }
    group
}

fn toggle(p: &Palette, active: bool, set: fn(&mut State, bool)) -> El {
    options(p, active, &[("Off", false), ("On", true)], set)
}

pub(super) fn tasks(
    s: &State,
    p: &Palette,
    mut body: El,
    pair: &impl Fn(&'static str, &'static str, El) -> El,
    divider: &impl Fn() -> El,
) -> El {
    let task = &s.nav.tasks;
    let notifications = if s.platform.notifications_enabled() {
        p.button("Disable", platform::disable_notifications)
    } else {
        p.button("Allow", platform::enable_notifications)
    };
    let heading = |name| label(tr(name), 15., 600., p.ink).wrap();
    let titles = if let Some(value) = s.nav.automatic_titles {
        p.button(if value { "On" } else { "Off" }, move |s| {
            s.task_titles(Some(!value))
        })
        .role("switch")
        .checked(value)
        .disabled(s.busy)
        .border(1., p.line)
    } else {
        p.button(if s.busy { "Loading…" } else { "Retry" }, |s| {
            s.task_titles(None)
        })
        .disabled(s.busy)
    };
    let (send, alt_up, mod_shift_up) = if cfg!(target_os = "macos") {
        ("⌘ Enter", "⌥ ↑", "⌘ ⇧ ↑")
    } else {
        ("Ctrl + Enter", "Alt + ↑", "Ctrl + Shift + ↑")
    };
    body = body
        .child(heading("Notifications"))
        .child(pair(
            "System notifications",
            s.platform.notification_status(),
            notifications.border(1., p.line),
        ))
        .child(pair(
            "Message previews",
            "Private hides task names and message text.",
            options(
                p,
                s.nav.previews,
                &[("Private", false), ("Show previews", true)],
                |s, on| {
                    if !on {
                        platform::clear_notifications(s);
                    }
                    s.nav.previews = on
                },
            ),
        ));
    body = body
        .child(divider())
        .child(
            row()
                .w_full()
                .center_y()
                .child(heading("Tasks and messages"))
                .child(spacer())
                .child(p.button("Reset", |s| {
                    let t = &mut s.nav.tasks;
                    t.queue = false;
                    t.edit_queue = EditQueue::default();
                    t.separate = true;
                    t.reading = Reading::default();
                    t.activity = Activity::default();
                    s.nav.mod_send = false;
                    s.save_preferences();
                })),
        )
        .child(pair(
            "Send message",
            "Shift + Enter adds a line break.",
            options(
                p,
                s.nav.mod_send,
                &[("Enter", false), (send, true)],
                |s, on| s.nav.mod_send = on,
            ),
        ))
        .child(pair(
            "While working",
            "",
            options(
                p,
                task.queue,
                &[("Steer when supported", false), ("Queue", true)],
                |s, on| s.nav.tasks.queue = on,
            ),
        ))
        .child(pair(
            "Edit last queued message",
            "At the start of the composer. Keeps the current draft.",
            options(
                p,
                task.edit_queue,
                &[
                    (alt_up, EditQueue::AltUp),
                    (mod_shift_up, EditQueue::ModShiftUp),
                    ("Off", EditQueue::Disabled),
                ],
                |s, key| s.nav.tasks.edit_queue = key,
            ),
        ));
    body = body
        .child(pair(
            "Working tasks",
            "",
            options(
                p,
                task.separate,
                &[("Separate section", true), ("Include in Active", false)],
                |s, v| s.nav.tasks.separate = v,
            ),
        ))
        .child(pair(
            "Read selection aloud",
            "Select text in a task and choose Read aloud. Requires a local voice on this device.",
            options(
                p,
                task.reading,
                &[
                    ("Off", Reading::Off),
                    ("Slow", Reading::Slow),
                    ("Normal", Reading::Normal),
                    ("Fast", Reading::Fast),
                ],
                |s, v| s.nav.tasks.reading = v,
            ),
        ))
        .child(pair(
            "Activity",
            "Questions and failures always stay visible.",
            options(
                p,
                task.activity,
                &[
                    ("Normal", Activity::Normal),
                    ("Compact", Activity::Compact),
                    ("Hide successful steps", Activity::HideSuccess),
                    ("Zen", Activity::Zen),
                ],
                |s, v| s.nav.tasks.activity = v,
            ),
        ));
    body = body
        .child(divider())
        .child(heading("Composer and confirmations"))
        .child(pair(
            "Text suggestions",
            "Show suggestions for your next message.",
            toggle(p, task.suggestions, |s, on| s.nav.tasks.suggestions = on),
        ))
        .child(pair(
            "Prompt link previews",
            "Display pasted Ngertiin links as chips. The original URL is preserved.",
            toggle(p, task.links, |s, on| s.nav.tasks.links = on),
        ))
        .child(pair(
            "Voice input",
            "Show dictation controls when supported.",
            toggle(p, task.voice, |s, on| s.nav.tasks.voice = on),
        ))
        .child(pair(
            "Confirm before discarding a draft",
            "You still have five seconds to undo.",
            toggle(p, task.confirm_discard, |s, on| {
                s.nav.tasks.confirm_discard = on
            }),
        ));
    body = body.child(divider()).child(heading("Account")).child(pair(
        "Automatic task titles",
        "Applies to your Code tasks on all devices.",
        titles,
    ));
    let guidance = tr(
        "Only for new activity while this Task is in focus and the workspace panel is closed. Your current tool keeps its place.",
    );
    body.child(divider())
        .child(heading("Open automatically"))
        .child(label(guidance, 12., 400., p.muted).wrap())
        .child(pair(
            "Changes after a turn",
            "",
            toggle(p, task.auto_diff, |s, on| s.nav.tasks.auto_diff = on),
        ))
        .child(pair(
            "Newly linked pull requests",
            "",
            toggle(p, task.auto_pull, |s, on| s.nav.tasks.auto_pull = on),
        ))
        .child(pair(
            "New subagents",
            "",
            toggle(p, task.auto_child, |s, on| s.nav.tasks.auto_child = on),
        ))
}
