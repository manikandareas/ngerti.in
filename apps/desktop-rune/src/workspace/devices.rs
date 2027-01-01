//! The computer selection belongs to the Bot or standalone task, even in a DM.
//! Refresh it independently so access can be withdrawn during an active turn.
use super::*;
use std::collections::BTreeSet;

#[derive(Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Device {
    device_id: String,
    label: String,
    available: Option<bool>,
}

#[derive(Clone)]
struct Access {
    title: String,
    devices: Vec<Device>,
    selected: BTreeSet<String>,
    full_access: Option<bool>,
}

enum Change {
    Computer(String, bool),
    Mode(bool),
}

pub(super) struct Panel {
    bot: String,
    request: Uuid,
    result: Option<Result<Access>>,
}

fn targets(chat: &Value) -> Vec<(&str, &str)> {
    if chat["readOnly"] == true {
        return vec![];
    }
    if chat["kind"] == "channel" {
        return chat["faces"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|f| f["agent"].is_object())
            .filter_map(|f| {
                let sid = id(&f["id"]).ok()?;
                chat["agentSessionIds"]
                    .as_array()?
                    .contains(&f["id"])
                    .then_some((sid, f["name"].as_str()?))
            })
            .collect();
    }
    if chat["isOwner"] != true {
        return vec![];
    }
    let source = &chat["credentialSource"];
    let key = if source.is_null() {
        &chat["sessionId"]
    } else {
        &source["sessionId"]
    };
    id(key).map(|sid| vec![(sid, "")]).unwrap_or_default()
}

fn selected(data: &Value) -> Result<BTreeSet<String>> {
    let ids = &data["credentialAccess"]["deviceIds"];
    if ids.is_null() {
        return Ok(Default::default());
    }
    ids.as_array()
        .context("Invalid computer selection")?
        .iter()
        .map(|v| id(v).map(str::to_owned))
        .collect()
}

impl Access {
    fn read(api: &Workspace, team: &str, bot: &str) -> Result<Self> {
        let data = api.get(&format!(
            "/agent/conversations/{bot}?teamId={team}&messages=omit&runtimeState=omit"
        ))?;
        ensure!(
            data["isOwner"] == true
                && data["teamId"] == team
                && data["sessionId"] == bot
                && data["kind"] != "channel"
                && data["readOnly"] != true
                && data["archivedAt"].is_null()
                && data["credentialSource"].is_null(),
            "Only the owner can change computer access."
        );
        let mut options = api.get(&format!("/agent/credential-options?teamId={team}"))?;
        // An unavailable mode picker must not prevent revoking a computer.
        let full_access = match api.get(&format!("/agent/auto-mode/bypass?sessionId={bot}")) {
            Ok(data) if data["enabled"] == true => data["bypass"].as_bool(),
            Err(err) if client::session_expired(&err) => return Err(err),
            _ => None,
        };
        Ok(Self {
            selected: selected(&data)?,
            title: title(&data).to_owned(),
            devices: serde_json::from_value(options["devices"].take())?,
            full_access,
        })
    }

    fn change(&self, previous: &Access, key: &str, grant: bool) -> Result<BTreeSet<String>> {
        let current = self.devices.iter().find(|d| d.device_id == key);
        ensure!(
            self.selected == previous.selected
                && self.selected.contains(key) != grant
                && current == previous.devices.iter().find(|d| d.device_id == key)
                && (!grant || current.is_some_and(|d| d.available != Some(false))),
            "Computer access changed. Refresh and try again."
        );
        let mut next = self.selected.clone();
        if grant {
            next.insert(key.to_owned());
        } else {
            next.remove(key);
        }
        Ok(next)
    }
}

fn open(s: &mut State, bot: &str, change: Option<Change>) {
    if !targets(&s.chat).iter().any(|(key, _)| *key == bot) || !s.in_workspace() {
        return;
    }
    let Some((api, handle)) = s.api.clone().zip(s.handle.clone()) else {
        return;
    };
    let team = s.team.clone();
    let bot = bot.to_owned();
    let update = if let Some(change) = change {
        let Some(panel) = s.nav.devices.as_ref().filter(|p| p.bot == bot) else {
            return;
        };
        let Some(Ok(access)) = &panel.result else {
            return;
        };
        Some((access.clone(), change))
    } else {
        None
    };
    let request = Uuid::new_v4();
    s.nav.devices = Some(Panel {
        bot: bot.clone(),
        request,
        result: None,
    });
    std::thread::spawn(move || {
        let result = (|| {
            let mut access = Access::read(&api, &team, &bot)?;
            if let Some((previous, Change::Mode(full))) = &update {
                ensure!(
                    access.full_access == previous.full_access && access.full_access == Some(!full),
                    "The permission mode changed. Refresh and try again."
                );
                let saved = api.change(
                    reqwest::Method::PUT,
                    "/agent/auto-mode/bypass",
                    Some(json!({"sessionId":bot,"bypass":full})),
                )?;
                ensure!(
                    saved["ok"] == true && saved["bypass"].as_bool() == Some(*full),
                    "Permission mode was not confirmed. Refresh before trying again."
                );
                access.full_access = Some(*full);
            }
            if let Some((previous, Change::Computer(key, grant))) = update {
                let next = access.change(&previous, &key, grant)?;
                // Only patch this category. The server resolves the current owner,
                // effective Bot and allowed computers again at write time.
                let saved = api.change(
                    reqwest::Method::PATCH,
                    &format!("/agent/conversations/{bot}/credentials?teamId={team}"),
                    Some(json!({"teamId":team,"credentialAccess":{"deviceIds":next}})),
                )?;
                ensure!(
                    saved["credentialAccess"]["deviceIds"].is_array() && selected(&saved)? == next,
                    "Computer access was not confirmed. Refresh before trying again."
                );
                access.selected = next;
            }
            Ok(access)
        })();
        handle.update(move |s, _| {
            let Some(panel) = s.nav.devices.as_mut().filter(|p| p.request == request) else {
                return;
            };
            if result.as_ref().is_err_and(client::session_expired) {
                s.expire_session();
            } else {
                panel.result = Some(result);
            }
        })
    });
}

pub(super) fn section(s: &State, p: &Palette, mut list: El) -> El {
    for (bot, name) in targets(&s.chat) {
        let key = bot.to_owned();
        let heading = if name.is_empty() {
            tr("Computer access").to_owned()
        } else {
            format!("{} · {name}", tr("Computer access"))
        };
        let Some(panel) = s.nav.devices.as_ref().filter(|panel| panel.bot == bot) else {
            list = list.child(
                p.button_raw(&heading, move |s| open(s, &key, None))
                    .w_full()
                    .border(1., p.line),
            );
            continue;
        };
        list = list.child(
            row()
                .w_full()
                .center_y()
                .child(label(&heading, 14., 500., p.ink).grow(1.).min_w(0.).wrap())
                .child(p.icon_button("refresh-cw", "Refresh", move |s| open(s, &key, None)))
                .child(p.icon_button("x", "Close", |s| s.nav.devices = None)),
        );
        let access = match &panel.result {
            None => {
                list = list.child(label(tr("Loading…"), 13., 400., p.secondary));
                continue;
            }
            Some(Err(e)) => {
                list = list.child(label(&e.to_string(), 13., 400., p.secondary).wrap());
                continue;
            }
            Some(Ok(a)) => a,
        };
        list = list.child(label(&access.title, 14., 500., p.ink).wrap());
        if let Some(full) = access.full_access {
            let mut choices = row().w_full().flex_wrap().gap(4.);
            for (name, mode) in [("Auto Mode", false), ("Full Access", true)] {
                let bot = bot.to_owned();
                choices = choices.child(
                    p.button(name, move |s| {
                        if mode != full {
                            open(s, &bot, Some(Change::Mode(mode)));
                        }
                    })
                    .a11y_selected(full == mode)
                    .border(1., if full == mode { p.focus } else { p.line })
                    .fill(if full == mode { p.sunken } else { p.sheet }),
                );
            }
            let help = tr(if full {
                "Run every command without asking"
            } else {
                "Risky commands ask for your approval"
            });
            list = list
                .child(choices)
                .child(label(help, 13., 400., p.secondary).wrap());
        }
        if access.devices.is_empty() && access.selected.is_empty() {
            list = list.child(label(tr("No computers available"), 13., 400., p.secondary).wrap());
            continue;
        }
        let help = tr(if s.chat["kind"] == "channel" {
            "These settings apply across this Bot’s chats and tasks. Computer access includes commands and files. Screen control also needs confirmation on the computer."
        } else {
            "Access includes commands and files. Screen control also needs confirmation on the computer."
        });
        list = list.child(label(help, 13., 400., p.secondary).wrap());
        for (key, name, available) in access
            .devices
            .iter()
            .map(|d| (&d.device_id, d.label.as_str(), d.available != Some(false)))
            .chain(
                access
                    .selected
                    .iter()
                    .filter(|k| !access.devices.iter().any(|d| d.device_id == **k))
                    .map(|k| (k, k.as_str(), false)),
            )
        {
            let grant = !access.selected.contains(key);
            let key = key.clone();
            let bot = bot.to_owned();
            let mut line = row()
                .w_full()
                .gap(6.)
                .center_y()
                .child(label(name, 13., 500., p.ink).min_w(0.).grow(1.).wrap());
            if available || !grant {
                line = line.child(
                    p.button(if grant { "Grant access" } else { "Revoke" }, move |s| {
                        open(s, &bot, Some(Change::Computer(key.clone(), grant)))
                    })
                    .border(1., p.line),
                );
            } else {
                line = line.child(label(tr("Unavailable"), 12., 400., p.muted));
            }
            list = list.child(line);
        }
    }
    list
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn devices_bind_to_persistent_bot_and_refuse_stale_grants() {
        let channel = json!({"kind":"channel","agentSessionIds":["a"],"faces":[{"id":"a","agent":{},"name":"Ada"},{"id":"b","agent":{},"name":"Ben"}]});
        assert_eq!(targets(&channel), [("a", "Ada")]);
        let task = json!({"isOwner":true,"sessionId":"task","credentialSource":{"sessionId":"a"}});
        assert_eq!(targets(&task), [("a", "")]);
        let a = Access {
            title: "Ada".into(),
            devices: vec![Device {
                device_id: "one".into(),
                label: "Laptop".into(),
                available: Some(true),
            }],
            selected: BTreeSet::from(["two".into()]),
            full_access: Some(false),
        };
        let mut b = a.clone();
        assert_eq!(a.change(&b, "one", true).unwrap().len(), 2);
        assert!(a.change(&b, "three", true).is_err());
        assert!(a.change(&b, "two", false).unwrap().is_empty());
        b.devices[0].label = "Other".into();
        assert!(a.change(&b, "one", true).is_err());
        b.selected.clear();
        assert!(a.change(&b, "two", false).is_err());
    }
}
