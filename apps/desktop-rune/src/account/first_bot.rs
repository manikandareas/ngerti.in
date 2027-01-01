// The disposable workspace has no native runtime. Use the same deferred account
// path as the web onboarding flow. Saving this profile must never start a model.
use super::*;

#[derive(Default)]
pub(super) struct FirstBot {
    team: String,
    channel: String,
    revision: u64,
    name: TextEdit,
    shape: usize,
    color: usize,
}

const SHAPES: [&str; 3] = ["cat", "bunny", "round"];
const COLORS: [(&str, &str, u32); 5] = [
    ("peach", "Peach", 0xff9c73),
    ("mint", "Mint", 0x57d69f),
    ("sky", "Sky", 0x64bdef),
    ("lilac", "Lilac", 0xaf77e4),
    ("rose", "Rose", 0xee78b0),
];

impl FirstBot {
    fn avatar(&self) -> String {
        let shape = SHAPES[self.shape];
        let accessory = if shape == "round" { "sprout" } else { "none" };
        let color = COLORS[self.color].0;
        format!("pixel-v1:mochi:{shape}:{color}:dot:idle:{accessory}:1:1")
    }

    fn valid(&self) -> bool {
        let name = self.name.text.trim();
        !name.contains(['\n', '\r']) && (1..=32).contains(&name.encode_utf16().count())
    }
}

impl State {
    pub(super) fn finish_join(&mut self, team: String, created: bool) {
        if !self.account.onboarding {
            return self.select_team(team);
        }
        let locale = i18n::LANGUAGES[i18n::current()].0;
        self.run(move |api, _| {
            let setup = api.get(&format!("/agent/proactive?teamId={team}&locale={locale}"))?;
            if !created
                || setup["status"] != "setup"
                || ["setupRuntimeId", "setupConnectionId", "managedOffer"]
                    .iter()
                    .any(|k| !setup[*k].is_null())
            {
                return Ok(Box::new(move |s| s.select_team(team)));
            }
            let channel = id(&setup["dmChannelId"])?.to_owned();
            let revision = setup["chiefRevision"]
                .as_u64()
                .context("Missing Bot revision")?;
            Ok(Box::new(move |s| {
                s.account.bot = FirstBot {
                    team,
                    channel,
                    revision,
                    name: TextEdit::new("Mochi"),
                    ..Default::default()
                };
                s.focus_account_field("bot-name");
            }))
        });
    }

    fn create_first_bot(&mut self) {
        let bot = &self.account.bot;
        if self.busy || !bot.valid() || !self.teams.iter().any(|t| t["id"] == bot.team) {
            return;
        }
        let team = bot.team.clone();
        let channel = bot.channel.clone();
        let name = bot.name.text.trim().to_owned();
        let body = json!({
            "expectedChiefRevision":bot.revision,
            "firstBot":{"name":name, "avatar":bot.avatar()}
        });
        self.run(move |api, _| {
            api.post(
                &format!("/agent/proactive/introduction?teamId={team}"),
                body,
            )?;
            let saved = api.get(&format!("/agent/proactive?teamId={team}"))?;
            ensure!(
                saved["dmChannelId"] == channel && saved["chiefName"] == name,
                "Your Bot changed. Open the workspace to review it."
            );
            Ok(Box::new(move |s| s.select_team(team)))
        })
    }
}

pub(super) fn screen(s: &State, p: &Palette) -> Option<El> {
    let bot = &s.account.bot;
    if bot.team.is_empty() {
        return None;
    }
    let mut colors = row().w_full().gap(12.).center();
    for (i, (_, name, rgb)) in COLORS.iter().copied().enumerate() {
        let selected = bot.color == i;
        colors = colors.child(
            rune::el()
                .size(26., 26.)
                .radius(13.)
                .border(
                    2.,
                    if selected {
                        p.ink
                    } else {
                        rune::Color::TRANSPARENT
                    },
                )
                .center()
                .child(
                    rune::el()
                        .size(18., 18.)
                        .radius(9.)
                        .fill(rune::Color::srgb(rgb)),
                )
                .role("button")
                .focusable(true)
                .focus_ring(2., 2., p.focus)
                .label(tr(name))
                .a11y_selected(selected)
                .cursor(rune::Cursor::Pointer)
                .on_press(move |s: &mut State| {
                    if !s.busy {
                        s.account.bot.color = i;
                    }
                }),
        );
    }
    let change = |s: &mut State, delta| {
        if !s.busy {
            let shape = &mut s.account.bot.shape;
            *shape = (*shape + delta) % SHAPES.len();
        }
    };
    let portrait = row()
        .w_full()
        .gap(18.)
        .center()
        .child(p.icon_button("chevron-left", "Previous avatar", move |s| change(s, 2)))
        .child(design::chat_avatar(
            s,
            &json!({"avatar":bot.avatar()}),
            120.,
            p.dark,
        ))
        .child(p.icon_button("chevron-right", "Next avatar", move |s| change(s, 1)));
    let pane = col()
        .w_full()
        .max_w(400.)
        .gap(12.)
        .child(portrait)
        .child(colors)
        .child(label(tr("Create your first Bot"), 26., 600., p.ink).wrap())
        .child(
            label(
                tr("Choose a face and name. You can connect an account later."),
                14.,
                400.,
                p.secondary,
            )
            .wrap(),
        )
        .child(
            field(p, &bot.name, "bot-name", "Name", |s| {
                &mut s.account.bot.name
            })
            .on_submit(|s: &mut State, _| s.create_first_bot()),
        )
        .child(p.primary(
            "Create Bot",
            !s.busy && bot.valid(),
            State::create_first_bot,
        ))
        .child(p.button("Skip", |s| s.select_team(s.account.bot.team.clone())));
    Some(
        col()
            .w_full()
            .grow(1.)
            .min_h(0.)
            .window_drag()
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(col().w_full().grow(1.).center().padding(24.).child(pane)),
    )
}
