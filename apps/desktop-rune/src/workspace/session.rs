//! Actions shared by the sidebar menu and the active conversation's shortcuts.
use super::*;
use rune::{Chord, KeyEvent, Tx};

#[derive(Default)]
pub(super) struct SessionPanel {
    sid: String,
    name: TextEdit,
    config: Value,
}

fn close(s: &mut State) {
    s.nav.overlay = Overlay::None;
    s.nav.session = Default::default();
    s.restore_composer_focus();
}

impl State {
    pub(super) fn copy_chat_link(&self, sid: &str, tx: &mut Tx) {
        if let Some(api) = &self.api
            && self.rows.iter().any(|r| r["sessionId"] == sid)
        {
            tx.copy(format!(
                "{}/teams/{}/agent/{sid}",
                api.conversation_origin(),
                self.team
            ));
        }
    }

    pub(super) fn rename_chat(&mut self, sid: String) {
        let Some(chat) = self
            .rows
            .iter()
            .find(|r| r["sessionId"] == sid && r["isOwner"] == true)
        else {
            return;
        };
        if self.busy || self.queue_busy || !self.in_workspace() {
            return;
        }
        let mut name = TextEdit::new(title(chat));
        name.set_selection(0, name.text.len());
        self.nav.drawer = false;
        self.nav.session = SessionPanel {
            sid,
            name,
            ..Default::default()
        };
        self.nav.overlay = Overlay::Rename;
    }

    fn save_chat_name(&mut self) {
        let panel = &self.nav.session;
        if self.nav.overlay != Overlay::Rename
            || self.busy
            || self.queue_busy
            || panel.name.is_composing()
        {
            return;
        }
        let sid = panel.sid.clone();
        let name = panel.name.text.trim().to_owned();
        if name.is_empty()
            || name.encode_utf16().count() > 120
            || !self
                .rows
                .iter()
                .any(|r| r["sessionId"] == sid && r["isOwner"] == true)
        {
            return;
        }
        let team = self.team.clone();
        self.run(move |api, _| {
            let result = api.change(
                reqwest::Method::PATCH,
                &format!("/agent/conversations/{sid}/title?teamId={team}"),
                Some(json!({"title":name})),
            )?;
            let name = result["title"]
                .as_str()
                .context("Missing conversation title")?
                .to_owned();
            Ok(Box::new(move |s| {
                for item in std::iter::once(&mut s.chat)
                    .chain(s.rows.iter_mut())
                    .filter(|r| r["sessionId"] == sid)
                {
                    item["title"] = json!(name);
                    if item["group"] != true && item["faces"][0]["agent"].is_object() {
                        item["faces"][0]["name"] = json!(name);
                    }
                }
                if s.nav.overlay == Overlay::Rename && s.nav.session.sid == sid {
                    close(s);
                }
            }))
        });
    }

    pub(crate) fn model_settings(&mut self) {
        if !self.composing_here()
            || self.chat["isOwner"] != true
            || self.chat["kind"] == "channel"
            || self.busy
            || self.queue_busy
        {
            return;
        }
        let Ok(sid) = id(&self.chat["sessionId"]) else {
            return;
        };
        self.nav.session = SessionPanel {
            sid: sid.into(),
            ..Default::default()
        };
        self.nav.overlay = Overlay::Model;
        self.configure_model(None);
    }

    fn configure_model(&mut self, change: Option<(String, String)>) {
        let panel = &self.nav.session;
        if self.nav.overlay != Overlay::Model
            || self.chat["sessionId"] != panel.sid
            || self.chat["isOwner"] != true
            || self.busy
            || self.queue_busy
        {
            return;
        }
        if let Some((key, value)) = &change
            && !selectable(&panel.config, key, value)
        {
            return;
        }
        let team = self.team.clone();
        let sid = panel.sid.clone();
        self.run(move |api, _| {
            let path = format!("/agent/conversations/{sid}/model-config?teamId={team}");
            let config = match change {
                Some((config_id, value)) => api.change(
                    reqwest::Method::PATCH,
                    &path,
                    Some(json!({"configId":config_id,"value":value})),
                )?,
                None => api.get(&path)?,
            };
            Ok(Box::new(move |s| {
                if s.nav.overlay == Overlay::Model
                    && s.nav.session.sid == sid
                    && s.chat["sessionId"] == sid
                {
                    s.nav.session.config = config;
                }
            }))
        });
    }
}

fn selectable(config: &Value, id: &str, value: &str) -> bool {
    matches!(config["status"].as_str(), Some("ready" | "dormant"))
        && config["options"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|option| {
                option["id"] == id
                    && matches!(option["kind"].as_str(), Some("effort" | "model" | "fast"))
                    && option["options"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .any(|o| o["value"] == value)
            })
}

pub(crate) fn session_shortcut(s: &mut State, event: &KeyEvent, tx: &mut Tx) -> bool {
    if s.nav.settings || tx.focused() == Some("terminal-grid") || event.mods.alt && event.mods.shift
    {
        return false;
    }
    let matches = |text: &str| Chord::parse(text).unwrap().matches_tx(event, tx);
    if matches("ctrl+shift+m") && s.nav.overlay == Overlay::Model {
        close(s);
        return true;
    }
    if s.nav.has_overlay() || !s.composing_here() || s.edit.is_composing() {
        return false;
    }
    if matches("ctrl+shift+m") {
        s.model_settings();
        return true;
    }
    let Ok(sid) = id(&s.chat["sessionId"]) else {
        return false;
    };
    if matches("mod+alt+r") {
        s.rename_chat(sid.to_owned());
    } else if matches("mod+shift+a") && s.chat["canArchive"] == true {
        s.confirm_archive(sid.into(), title(&s.chat).into());
    } else if cfg!(target_os = "macos") && matches("mod+shift+c") {
        s.copy_chat_link(sid, tx);
    } else {
        return false;
    }
    true
}

pub(super) fn dialog(s: &State, p: &Palette, w: f32, h: f32) -> El {
    let rename = s.nav.overlay == Overlay::Rename;
    let session = &s.nav.session;
    let bot = s
        .rows
        .iter()
        .find(|r| r["sessionId"] == session.sid)
        .is_some_and(|r| r["group"] != true && r["faces"][0]["agent"].is_object());
    let heading = tr(if !rename {
        "Model settings"
    } else if bot {
        "Rename Bot"
    } else {
        "Rename chat"
    });
    let mut panel = col()
        .key(if rename {
            "rename-chat"
        } else {
            "model-config"
        })
        .role("dialog")
        .label(heading)
        .modal(true, close)
        .w((w - 32.).min(460.))
        .max_h(h - 40.)
        .padding(18.)
        .gap(12.)
        .fill(p.raised)
        .radius(14.)
        .child(
            row()
                .w_full()
                .center_y()
                .child(label(heading, 17., 600., p.ink))
                .child(spacer())
                .child(p.icon_button("x", "Close", close)),
        );
    if rename {
        let length = session.name.text.trim().encode_utf16().count();
        panel = panel
            .child(
                text_input(&session.name, design::font(15., 400.))
                    .key("session-title")
                    .label(heading)
                    .single_line()
                    .w_full()
                    .h(42.)
                    .px(10.)
                    .radius(8.)
                    .fill(p.sunken)
                    .color(p.ink)
                    .focus_ring(2., 1., p.focus)
                    .on_mount_any(|tx| tx.focus("session-title", false))
                    .on_edit(|s: &mut State| &mut s.nav.session.name)
                    .on_submit(|s: &mut State, _| s.save_chat_name()),
            )
            .child(
                row()
                    .w_full()
                    .gap(8.)
                    .center_y()
                    .child(label(&format!("{length} / 120"), 12., 400., p.secondary))
                    .child(spacer())
                    .child(p.button("Cancel", close))
                    .child(p.primary(
                        "Save",
                        !s.busy && (1..=120).contains(&length),
                        State::save_chat_name,
                    )),
            );
    } else {
        let config = &session.config;
        let mut list = col().min_h(0.).w_full().gap(4.).scroll(ScrollSpec {
            stick_bottom: false,
        });
        for group in config["options"].as_array().into_iter().flatten() {
            let Some(key) = group["id"].as_str() else {
                continue;
            };
            let caption = match group["kind"].as_str() {
                Some("effort") => "Reasoning effort",
                Some("model") => "Model",
                Some("fast") => "Fast mode",
                _ => continue,
            };
            list = list.child(label(tr(caption), 13., 600., p.ink).py(4.));
            for choice in group["options"].as_array().into_iter().flatten() {
                let Some(value) = choice["value"].as_str() else {
                    continue;
                };
                let selected = group["currentValue"] == value;
                let selection = (key.to_owned(), value.to_owned());
                let name = choice["name"].as_str().unwrap_or(value);
                let text = if selected {
                    format!("✓  {name}")
                } else {
                    name.to_owned()
                };
                list = list.child(
                    p.button_raw(&text, move |s| s.configure_model(Some(selection.clone())))
                        .a11y_selected(selected)
                        .w_full()
                        .disabled(s.busy || selected || !selectable(config, key, value)),
                );
            }
        }
        panel = panel.child(p.scrollbar(list));
        let hint = if s.busy {
            "Loading…"
        } else {
            match config["status"].as_str() {
                Some("unsupported") => "This runtime has no model settings.",
                Some("busy") => "Wait for this reply, then refresh.",
                Some("dormant") => "Selected for the next reply.",
                Some("ready") => "",
                _ => "Model unavailable",
            }
        };
        if !hint.is_empty() {
            panel = panel.child(label(tr(hint), 13., 400., p.secondary).wrap());
        }
        panel = panel.child(
            p.button("Refresh", |s| s.configure_model(None))
                .disabled(s.busy),
        );
    }
    if !s.notice.is_empty() {
        panel = panel.child(label(&s.notice, 13., 500., p.secondary).wrap().max_lines(3));
    }
    design::modal(panel)
}

#[test]
fn only_runtime_offered_values_can_be_applied() {
    let mut config = json!({"status":"ready","options":[{"id":"thinking","kind":"effort","options":[{"value":"high"}]}]});
    assert!(selectable(&config, "thinking", "high"));
    assert!(!selectable(&config, "other", "high"));
    assert!(!selectable(&config, "thinking", "low"));
    config["status"] = "busy".into();
    assert!(!selectable(&config, "thinking", "high"));
}
