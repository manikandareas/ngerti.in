// Use the same build-time Marketplace entries and bundle format as the web client.
use super::*;
use anyhow::{Context, Result, ensure};
use std::io::{Cursor, Write};

#[derive(Default)]
pub(super) struct Editor {
    name: TextEdit,
    instructions: TextEdit,
    zone: TextEdit,
}

fn local_zone() -> String {
    std::env::var("TZ")
        .ok()
        .filter(|v| !v.is_empty())
        .or_else(|| {
            let path = std::fs::read_link("/etc/localtime").ok()?;
            Some(path.to_str()?.split_once("zoneinfo/")?.1.to_owned())
        })
        .unwrap_or_else(|| "UTC".to_owned())
}

fn select(s: &mut State, slug: &str) {
    let a = &mut s.integrations;
    if let Some(bot) = list(&a.data, "templates")
        .iter()
        .find(|r| r["slug"] == slug)
    {
        a.template = Editor {
            name: TextEdit::new(string(&bot["name"])),
            instructions: TextEdit::new(string(&bot["instructions"])),
            zone: TextEdit::new(local_zone()),
        };
    }
    a.detail = Some(slug.to_owned());
}

fn bundle(data: &Value, slug: &str, e: &Editor) -> Result<Vec<u8>> {
    let bot = list(data, "templates")
        .iter()
        .find(|r| r["slug"] == slug)
        .context("Template unavailable")?;
    let skill = list(data, "skills")
        .iter()
        .find(|r| r["slug"] == bot["skill"])
        .context("Skill unavailable")?;
    let skill_key = id(&skill["slug"])?;
    let directory = format!("skills/{skill_key}");
    let version = "1.0.0";
    let mut schedules = vec![];
    if bot["routine"].is_object() {
        let mut routine = bot["routine"].clone();
        routine["key"] = json!("morning-briefing");
        routine["requestedEnabled"] = json!(false);
        routine["timeZone"] = json!(e.zone.text.trim());
        routine["schedule"] = json!({"kind":"cron","expression":"0 8 * * 1-5"});
        schedules.push(routine);
    }
    let requirements = list(bot, "providers")
        .iter()
        .map(|p| json!({"provider":p,"required":false,"reason":bot["summary"]}))
        .collect::<Vec<_>>();
    let manifest = json!({"format":"ngertiin-bot-bundle","version":1,"source":{"application":"ngertiin-template","templateId":slug,"version":version},
        "requirements":requirements,"bots":[{"key":slug,"name":e.name.text.trim(),"instructions":e.instructions.text.trim(),
            "pixelAvatar":bot["avatar"],"skills":[{"key":skill_key,"directory":directory,"version":version}],"schedules":schedules}]});
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opts =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    zip.start_file("manifest.json", opts)?;
    serde_json::to_writer(&mut zip, &manifest)?;
    zip.start_file(format!("{directory}/SKILL.md"), opts)?;
    zip.write_all(
        skill["markdown"]
            .as_str()
            .context("Missing skill instructions")?
            .as_bytes(),
    )?;
    let bytes = zip.finish()?.into_inner();
    ensure!(
        bytes.len() <= 100 * 1024 * 1024,
        "Template archive is too large"
    );
    Ok(bytes)
}

fn create(s: &mut State) {
    let a = &s.integrations;
    let Some(slug) = &a.detail else {
        return;
    };
    match bundle(&a.data, slug, &a.template) {
        Ok(bytes) => s.open_bot_template(bytes),
        Err(e) => s.notice = e.to_string(),
    }
}

fn may_share(s: &State) -> bool {
    s.teams
        .iter()
        .any(|r| r["id"] == s.team && matches!(string(&r["role"]), "ADMINISTRATOR" | "EDITOR"))
}

fn install(s: &mut State, personal: bool) {
    if !personal && !may_share(s) {
        return;
    }
    let a = &s.integrations;
    let Some(skill) = list(&a.data, "skills")
        .iter()
        .find(|item| item["slug"].as_str() == a.detail.as_deref())
    else {
        return;
    };
    let key = string(&skill["slug"]).to_owned();
    let text = string(&skill["markdown"]).to_owned();
    let team = s.team.clone();
    s.run(move |api, _| {
        let path = client::productivity::skill_path(&team, personal, "objects");
        let inventory = api.get(&path)?;
        let prefix = format!("skills/{key}/");
        ensure!(
            inventory["truncated"] != true
                && inventory["objects"].as_array().is_some_and(|items| !items
                    .iter()
                    .any(|obj| string(&obj["key"]).starts_with(&prefix))),
            "Check installed skills before adding another copy."
        );
        api.create_skill(&team, personal, &key, text)?;
        Ok(Box::new(move |s| {
            if s.team == team && s.viewing_integrations() {
                s.notice = tr("Skill installed").into();
            }
        }))
    });
}

pub(super) fn render(mut pane: El, s: &State, p: &Palette) -> El {
    let a = &s.integrations;
    if let Some(slug) = &a.detail {
        pane = pane.child(p.button("Back", |s| s.integrations.detail = None));
        if let Some(bot) = list(&a.data, "templates")
            .iter()
            .find(|r| r["slug"] == *slug)
        {
            let e = &a.template;
            pane = pane
                .child(label(string(&bot["summary"]), 14., 400., p.secondary).wrap())
                .child(
                    p.field(
                        text_input(&e.name, design::font(14., 500.))
                            .single_line()
                            .w_full()
                            .h(38.)
                            .key("template-name")
                            .padding(9.)
                            .label(tr("Bot name"))
                            .on_edit(|s: &mut State| &mut s.integrations.template.name),
                        false,
                    ),
                )
                .child(
                    p.field(
                        text_input(&e.instructions, design::font(14., 400.))
                            .wrap()
                            .key("template-instructions")
                            .w_full()
                            .h(145.)
                            .padding(9.)
                            .label(tr("Instructions"))
                            .on_edit(|s: &mut State| &mut s.integrations.template.instructions),
                        false,
                    ),
                );
            if bot["routine"].is_object() {
                pane = pane
                    .child(hint(
                        p,
                        "Morning briefing runs at 08:00 on weekdays. The schedule starts disabled.",
                    ))
                    .child(
                        p.field(
                            text_input(&e.zone, design::font(14., 400.))
                                .single_line()
                                .key("template-timezone")
                                .w_full()
                                .h(38.)
                                .padding(9.)
                                .label(tr("Time zone"))
                                .on_edit(|s: &mut State| &mut s.integrations.template.zone),
                            false,
                        ),
                    );
            }
            return pane.child(p.primary(
                "Review setup",
                !s.busy
                    && !s.queue_busy
                    && !e.name.text.trim().is_empty()
                    && !e.instructions.text.trim().is_empty()
                    && (!bot["routine"].is_object() || !e.zone.text.trim().is_empty()),
                create,
            ));
        }
        if let Some(skill) = list(&a.data, "skills").iter().find(|r| r["slug"] == *slug) {
            let mut buttons = row()
                .w_full()
                .flex_wrap()
                .gap(6.)
                .child(p.button("Install for me", |s| install(s, true)));
            if may_share(s) {
                buttons = buttons.child(p.button("Install for workspace", |s| install(s, false)));
            }
            return pane
                .child(label(string(&skill["name"]), 18., 600., p.ink))
                .child(label(string(&skill["summary"]), 14., 400., p.secondary).wrap())
                .child(
                    label(string(&skill["instructions"]), 14., 400., p.secondary)
                        .wrap()
                        .selectable(true),
                )
                .child(buttons);
        }
    }
    pane = pane.child(
        row()
            .w_full()
            .flex_wrap()
            .gap(6.)
            .child(p.button("Installed skills", State::open_skills_marketplace))
            .child(p.button("Import", State::open_bot_import)),
    );
    for (key, name) in [("templates", "Bot templates"), ("skills", "Skills")] {
        pane = pane.child(label(tr(name), 16., 600., p.ink));
        for r in list(&a.data, key) {
            let title = string(&r["name"]);
            let slug = string(&r["slug"]).to_owned();
            pane = pane.child(
                p.control(title)
                    .key(format!("marketplace-{slug}"))
                    .w_full()
                    .padding(10.)
                    .radius(8.)
                    .child(description(title, string(&r["subtitle"]), p))
                    .child(design::icon("chevron-right", 16., p.muted))
                    .on_press(move |s: &mut State| select(s, &slug)),
            );
        }
    }
    pane
}

#[cfg(test)]
#[test]
fn template_bundles_keep_skills_and_leave_schedules_off() -> Result<()> {
    let data = api::templates()?;
    assert!(!list(&data, "templates").is_empty());
    for bot in list(&data, "templates") {
        let mut s = State::default();
        s.integrations.data = data.clone();
        let slug = string(&bot["slug"]);
        select(&mut s, slug);
        let bytes = bundle(&data, slug, &s.integrations.template)?;
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
        let manifest: Value = serde_json::from_reader(zip.by_name("manifest.json")?)?;
        assert_eq!(manifest["bots"][0]["key"], slug);
        for routine in list(&manifest["bots"][0], "schedules") {
            assert_eq!(routine["requestedEnabled"], false);
        }
        assert!(
            zip.by_name(&format!("skills/{}/SKILL.md", string(&bot["skill"])))?
                .size()
                > 0
        );
    }
    Ok(())
}
