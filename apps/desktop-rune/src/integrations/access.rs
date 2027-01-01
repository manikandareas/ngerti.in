use super::*;

fn save(s: &mut State, bot: &str, key: &str, grant: bool) {
    if s.busy
        || s.queue_busy
        || !s.viewing_integrations()
        || s.integrations.request.is_some()
        || s.integrations.confirm.as_deref() != Some(key)
    {
        return;
    }
    let navigation = s.integrations.navigation;
    let previous = s.integrations.data["selected"].clone();
    let (team, bot, key) = (s.team.clone(), bot.to_owned(), key.to_owned());
    s.integrations.confirm = None;
    s.run(move |api, _| {
        let changed = match api::update_access(&api, &team, &bot, &key, &previous, grant) {
            Err(e) if client::session_expired(&e) => return Err(e),
            result => result.is_ok(),
        };
        Ok(Box::new(move |s| {
            if s.team == team && s.integrations.navigation == navigation {
                s.refresh_integrations();
                if !changed {
                    s.notice = tr("Review the current access before trying again.").into();
                }
            }
        }))
    });
}

pub(super) fn render(mut pane: El, s: &State, p: &Palette, source: &Query) -> El {
    let a = &s.integrations;
    let Query::Access(bot) = source else {
        pane = pane
            .child(p.button("Back", |s| s.browse(Query::Connections)))
            .child(hint(p, "Choose a Bot you own."));
        let bots = list(&a.data, "bots");
        if bots.is_empty() {
            pane = pane.child(hint(p, "No Bots yet."));
        }
        for r in bots {
            let key = string(&r["sessionId"]).to_owned();
            let title = r["title"]
                .as_str()
                .filter(|v| !v.is_empty())
                .unwrap_or(tr("Bot"));
            pane = pane.child(
                p.button_raw(title, move |s| s.browse(Query::Access(key.clone())))
                    .key(format!("owner-{}", r["sessionId"])),
            );
        }
        return reports::paginate(pane, s, p, &a.data["nextCursor"]);
    };
    pane = pane
        .child(p.button("Back", |s| s.browse(Query::Bots(String::new()))))
        .child(label(string(&a.data["title"]), 18., 600., p.ink))
        .child(hint(p, "Choose which connected accounts this Bot can use."));
    let rows = list(&a.data, "connections");
    if rows.is_empty() {
        return pane.child(hint(p, "No connected accounts."));
    }
    for r in rows {
        let Ok(key) = id(&r["id"]) else {
            continue;
        };
        if r["status"] != "active" {
            continue;
        }
        let granted = list(&a.data, "selected").iter().any(|v| v == key);
        let verb = if granted {
            "Remove access"
        } else {
            "Grant access"
        };
        let mut block = card(p).key(format!("access-{key}")).child(description(
            string(&r["label"]),
            tr(if r["scope"] == "team" {
                "Workspace"
            } else {
                "Personal"
            }),
            p,
        ));
        let key = key.to_owned();
        if a.confirm.as_ref() == Some(&key) {
            let bot = bot.clone();
            let navigation = a.navigation;
            block = block
                .child(hint(
                    p,
                    if granted {
                        "This Bot will lose access to this connection."
                    } else {
                        "This Bot will be able to use this connection."
                    },
                ))
                .child(
                    row()
                        .w_full()
                        .center_y()
                        .gap(6.)
                        .child(p.primary(verb, !s.busy && a.request.is_none(), move |s| {
                            if s.integrations.navigation == navigation {
                                save(s, &bot, &key, !granted);
                            }
                        }))
                        .child(p.button("Cancel", |s| s.integrations.confirm = None)),
                );
        } else {
            block =
                block.child(p.button(verb, move |s| s.integrations.confirm = Some(key.clone())));
        }
        pane = pane.child(block);
    }
    pane
}
