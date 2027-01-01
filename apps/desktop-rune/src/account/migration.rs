//! Import only into a new team after an explicit review. The account and
//! original ZIP never become part of the saved window or navigation state.
use super::*;
use crate::client::migration::Preview;
use rune::FileDialogOptions;

pub(super) enum Dialog {
    Export,
    Import(Box<Preview>),
}

fn eligible(s: &State, export: bool) -> bool {
    s.nav.settings
        && s.account.page == Page::General
        && !s.platform.suspended()
        && !s.busy
        && !s.queue_busy
        && s.teams
            .iter()
            .any(|t| t["id"] == s.team && (!export || t["role"] == "ADMINISTRATOR"))
}

fn choose(p: &Palette) -> El {
    p.button_base(tr("Import ZIP into a new team"))
        .border(1., p.line)
        .on_press(|s: &mut State, tx: &mut rune::Tx| {
            if !eligible(s, false) {
                return;
            }
            let epoch = (s.generation, s.account.dialog_epoch);
            tx.open_files(
                FileDialogOptions {
                    title: tr("Import team data").into(),
                    add_to_recent: false,
                    ..Default::default()
                },
                move |s: &mut State, answer, _| {
                    if !eligible(s, false) || epoch != (s.generation, s.account.dialog_epoch) {
                        return;
                    }
                    let Some(mut files) = s.dialog_selection(answer) else {
                        return;
                    };
                    if files.len() != 1 {
                        s.notice = tr("Choose one ZIP archive").into();
                        return;
                    }
                    let (team, user) = (s.team.clone(), s.user.clone());
                    let path = files.remove(0);
                    s.run(move |api, _| {
                        let preview = api.preview_team(user, team, path)?;
                        Ok(Box::new(move |s| {
                            if s.account.dialog_epoch == epoch.1 && eligible(s, false) {
                                s.account.migration = Some(Dialog::Import(Box::new(preview)));
                            }
                        }))
                    })
                },
            );
        })
}

fn save(p: &Palette) -> El {
    p.button_base(tr("Export ZIP")).border(1., p.line).on_press(
        |s: &mut State, tx: &mut rune::Tx| {
            if !eligible(s, true) || !matches!(s.account.migration, Some(Dialog::Export)) {
                return;
            }
            let epoch = (s.generation, s.account.dialog_epoch);
            tx.save_file(
                FileDialogOptions {
                    file_name: Some("ngertiin-team.zip".into()),
                    add_to_recent: false,
                    ..Default::default()
                },
                move |s: &mut State, answer, _| {
                    if epoch != (s.generation, s.account.dialog_epoch)
                        || !eligible(s, true)
                        || !matches!(s.account.migration, Some(Dialog::Export))
                    {
                        return;
                    }
                    let Some(path) = s.dialog_selection(answer) else {
                        return;
                    };
                    s.account.clear_dialogs();
                    let (team, user) = (s.team.clone(), s.user.clone());
                    s.run(move |api, _| {
                        api.export_team(&user, &team, &path)?;
                        Ok(Box::new(|s| s.notice = tr("Team ZIP saved").into()))
                    })
                },
            );
        },
    )
}

fn create(s: &mut State) {
    if !eligible(s, false) {
        return;
    }
    let Some(Dialog::Import(preview)) = s.account.migration.take() else {
        return;
    };
    s.account.clear_dialogs();
    s.run(move |api, _| {
        let id = api.import_team(*preview)?;
        let teams = rows(&api, "/teams", "teams");
        Ok(Box::new(move |s| {
            if let Ok(list) = teams
                && list.iter().any(|t| t["id"] == id)
            {
                s.revalidate_team_settings(list);
                s.notice = tr("Team imported. Select it from the team switcher.").into();
            } else {
                s.notice = tr("Team imported. Refresh your teams to see it.").into();
            }
        }))
    })
}

pub(super) fn controls(p: &Palette, team: &Value) -> El {
    let mut actions = row().w_full().gap(8.).flex_wrap().child(choose(p));
    if team["role"] == "ADMINISTRATOR" {
        actions = actions.child(p.button("Export ZIP", |s| {
            if eligible(s, true) {
                s.account.migration = Some(Dialog::Export)
            }
        }))
    }
    settings::panel().child(settings::heading("Data migration",p))
       .child(label(tr("Download team settings, knowledge, conversation text and work items as a ZIP. Credentials, running sessions and files are excluded. A reconnect checklist is included."),13.,400.,p.secondary).wrap())
       .child(actions)
}

fn option(p: &Palette, preview: &Preview, id: Option<String>, name: &str) -> El {
    let chosen = preview.member == id;
    let button = p
        .button_raw(name, move |s| {
            if let Some(Dialog::Import(preview)) = &mut s.account.migration {
                preview.member = id.clone();
            }
        })
        .role("radio")
        .a11y_selected(chosen)
        .max_w_frac(1.);
    if chosen {
        button.fill(p.selected)
    } else {
        button
    }
}

pub(super) fn review(s: &State, p: &Palette, dialog: &Dialog) -> El {
    let cancel = p.button("Cancel", |s| s.account.clear_dialogs());
    let pane = settings::panel();
    let Dialog::Import(preview) = dialog else {
        return pane.child(settings::heading("Export team data",p))
            .child(label(tr("This ZIP contains private team conversations and knowledge. Text and scripts may include secrets pasted by members. Store it securely. Import always creates a new team. Accounts and computers must be reconnected."),14.,400.,p.secondary).wrap())
            .child(row().gap(8.).flex_wrap().child(cancel).child(save(p)));
    };
    let data = &preview.data;
    let mut authors = col()
        .w_full()
        .gap(2.)
        .max_h(180.)
        .scroll(ScrollSpec::default())
        .child(option(
            p,
            preview,
            None,
            tr("Keep all authors as historical identities"),
        ));
    for member in data["members"].as_array().into_iter().flatten() {
        if let Ok(id) = id(&member["sourceUserId"]) {
            let mut name = string(&member["name"]).to_owned();
            if let Some(email) = member["email"].as_str() {
                name.push_str(&format!(" ({email})"));
            }
            authors = authors.child(option(p, preview, Some(id.to_owned()), &name));
        }
    }
    let mut omitted = col()
        .gap(6.)
        .w_full()
        .max_h(138.)
        .scroll(ScrollSpec::default());
    for item in data["excluded"].as_array().into_iter().flatten() {
        let text = ["label", "reason", "nextAction"]
            .iter()
            .filter_map(|key| item[key].as_str())
            .collect::<Vec<_>>()
            .join(" · ");
        omitted = omitted.child(label(&text, 12., 400., p.secondary).wrap());
    }
    pane.child(settings::heading("Import team data",p))
        .child(label(string(&data["name"]),15.,600.,p.ink).wrap())
        .child(label(tr("Import creates a new team with you as its only member. Invite teammates afterwards. Reconnect credentials and computers. Triggers and scheduled refreshes stay disabled."),13.,400.,p.secondary).wrap())
        .child(label(tr("Only import a ZIP you trust. Conversation text, instructions and scripts may contain secrets or unsafe content."),13.,500.,p.ink).wrap())
        .child(settings::heading("Your identity in the archive",p))
        .child(p.scrollbar(authors))
        .child(settings::heading("Not migrated",p))
        .child(p.scrollbar(omitted))
        .child(row().gap(8.).flex_wrap().child(cancel).child(p.primary("Create imported team",eligible(s,false),create)))
}
