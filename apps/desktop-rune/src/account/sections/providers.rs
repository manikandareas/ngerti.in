use super::*;

const PROVIDERS: [(&str, &str); 4] = [
    ("openai-api", "OpenAI"),
    ("anthropic-api", "Anthropic"),
    ("muse-code", "Muse Code"),
    ("custom-openai", "Custom OpenAI"),
];

pub(super) fn workspace_keys(rows: &mut Vec<Value>, team: &str) {
    rows.retain_mut(|record| {
        if record["scope"] != "org"
            || record["teamId"] != team
            || record["billingMode"] != "api_key"
            || record["backing"] != "control_plane_proxy"
        {
            return false;
        }
        // Keep the public connection view only. Never retain credentials in list or edit state.
        if let Some(fields) = record.as_object_mut() {
            fields.retain(|k, _| {
                matches!(
                    k.as_str(),
                    "scope"
                        | "teamId"
                        | "connectionId"
                        | "ownerId"
                        | "label"
                        | "provider"
                        | "baseUrl"
                        | "canManage"
                        | "hasSecret"
                        | "access"
                        | "status"
                        | "limits"
                )
            });
        }
        true
    });
}

fn editable(record: &Value) -> bool {
    record["scope"] == "org" && record["canManage"] == true && record["status"] != "revoked"
}

fn valid(edit: &Editor, existing: Option<&Value>) -> bool {
    let key_length = edit
        .key
        .expose_secret(|key| key.trim().encode_utf16().count());
    let models = edit
        .content
        .text
        .split(',')
        .map(str::trim)
        .filter(|v| !v.is_empty());
    let title = edit.title.text.trim().encode_utf16().count();
    if title > 120
        || key_length > 4096
        || models.clone().count() > 200
        || models.clone().any(|m| m.encode_utf16().count() > 200)
        || existing.is_some_and(|p| !editable(p) || title == 0)
        || existing.is_none() && key_length == 0
    {
        return false;
    }
    if PROVIDERS[edit.provider].0 != "custom-openai" {
        return true;
    }
    let endpoint = edit.base.text.trim();
    let changed = existing.is_none_or(|p| p["baseUrl"] != endpoint);
    (!changed || key_length > 0)
        && endpoint.encode_utf16().count() <= 500
        && models.count() > 0
        && reqwest::Url::parse(endpoint).is_ok_and(|u| {
            u.scheme() == "https"
                && u.has_host()
                && u.username().is_empty()
                && u.password().is_none()
                && u.query().is_none()
                && u.fragment().is_none()
        })
}

fn save(s: &mut State) {
    if s.busy
        || s.queue_busy
        || !Page::Providers.visible(s.teams.iter().find(|t| t["id"] == s.team))
    {
        return;
    }
    let a = &mut s.account.sections;
    let e = &mut a.edit;
    let Some(key) = e.target.as_deref() else {
        return;
    };
    let existing = list(&a.data, "providers")
        .iter()
        .find(|p| p["connectionId"] == key);
    if existing.is_none() != key.is_empty() || !valid(e, existing) {
        return;
    }
    let (provider, fallback) = PROVIDERS[e.provider];
    let mut endpoint = format!("/teams/{}/providers", s.team);
    let mut body = if existing.is_some() {
        endpoint.push('/');
        endpoint.push_str(key);
        json!({})
    } else {
        json!({"provider":provider,"scope":"org","billingMode":"api_key","backing":"control_plane_proxy"})
    };
    let title = e.title.text.trim();
    body["label"] = json!(if title.is_empty() { fallback } else { title });
    if provider == "custom-openai" && existing.is_none_or(|p| p["baseUrl"] != e.base.text.trim()) {
        body["baseUrl"] = json!(e.base.text.trim());
    }
    let models: Vec<_> = e
        .content
        .text
        .split(',')
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .collect();
    let mut limits = existing
        .and_then(|p| p["limits"].as_object())
        .cloned()
        .unwrap_or_default();
    limits.remove("allowedModels");
    if !models.is_empty() {
        limits.insert("allowedModels".into(), json!(models));
    }
    if !limits.is_empty() {
        body["limits"] = Value::Object(limits);
    } else if existing.is_some_and(|p| p["limits"].is_object()) {
        body["limits"] = Value::Null;
    }
    // Only the authenticated request receives the key. It never enters confirmation or list state.
    e.key.expose_secret(|secret| {
        if !secret.trim().is_empty() {
            body["apiKey"] = json!(secret.trim());
        }
    });
    e.key.clear_and_hide();
    let method = if existing.is_some() {
        Method::PATCH
    } else {
        Method::POST
    };
    s.update_settings(method, endpoint, Some(body));
}

fn editor(s: &State, p: &Palette, key: &str) -> El {
    let a = &s.account.sections;
    let edit = &a.edit;
    let existing = list(&a.data, "providers")
        .iter()
        .find(|p| p["connectionId"] == key);
    let mut body = panel().child(heading(
        if key.is_empty() {
            "Add API key"
        } else {
            "Edit provider"
        },
        p,
    ));
    if key.is_empty() {
        let mut options = row().w_full().flex_wrap().gap(5.);
        for (index, (_, name)) in PROVIDERS.into_iter().enumerate() {
            options = options.child(tab(p, name, index == edit.provider, move |s| {
                let e = &mut s.account.sections.edit;
                e.provider = index;
                e.key.clear_and_hide();
                e.content = Default::default();
                e.base = Default::default();
            }));
        }
        body = body.child(options);
    }
    body = body.child(field(
        p,
        &edit.title,
        "provider-name",
        "Display name",
        |s| &mut s.account.sections.edit.title,
    ));
    if PROVIDERS[edit.provider].0 == "custom-openai" {
        body = body
            .child(field(p, &edit.base, "provider-url", "Base URL", |s| {
                &mut s.account.sections.edit.base
            }))
            .child(hint(p, "Changing the base URL requires a new API key."));
    }
    let key_label = if existing.is_some() {
        "Replace API key (optional)"
    } else {
        "API key"
    };
    body.child(
        p.field(
            secret_input(&edit.key, design::font(14., 400.))
                .key("provider-secret")
                .label(tr(key_label))
                .placeholder(tr(key_label), p.muted)
                .w_full()
                .h(38.)
                .padding(9.)
                .color(p.ink)
                .fill(p.raised)
                .on_secret_edit_opt(|s: &mut State| {
                    (!s.busy).then_some(&mut s.account.sections.edit.key)
                }),
            false,
        ),
    )
    .child(field(
        p,
        &edit.content,
        "provider-models",
        "Allowed models",
        |s| &mut s.account.sections.edit.content,
    ))
    .child(hint(p, "Separate model names with commas."))
    .child(
        row()
            .w_full()
            .flex_wrap()
            .gap(6.)
            .child(p.button("Cancel", |s| s.account.sections.edit = Editor::default()))
            .child(p.primary("Save changes", !s.busy && valid(edit, existing), save)),
    )
}

pub(super) fn render(s: &State, p: &Palette) -> El {
    let area = &s.account.sections;
    if let Some(key) = area.edit.target.as_deref() {
        return editor(s, p, key);
    }
    if let Some(access) = &area.access {
        return machines::sharing(s, p, access);
    }
    let mut pane = panel()
        .child(
            p.primary("Add API key", !s.busy, |s| {
                s.account.sections.edit = Editor {
                    target: Some(String::new()),
                    ..Default::default()
                };
            })
            .key("add-provider"),
        )
        .child(filter(s, p, "Search providers"));
    let mut count = 0;
    for record in list(&area.data, "providers") {
        if record["scope"] != "org" || record["teamId"] != s.team {
            continue;
        }
        let name = string(&record["label"]);
        let provider = string(&record["provider"]);
        let kind = PROVIDERS.iter().position(|(k, _)| *k == provider);
        let models = list(&record["limits"], "allowedModels")
            .iter()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join(", ");
        if !area.matches(&[name, provider, &models]) {
            continue;
        }
        count += 1;
        let status = match record["status"].as_str() {
            Some("ready") if record["hasSecret"] == true => "Ready",
            Some("disabled") => "Disabled",
            Some("revoked") => "Revoked",
            _ => "API key required",
        };
        let summary = format!(
            "{} · {}",
            kind.map_or(provider, |i| PROVIDERS[i].1),
            tr(status)
        );
        let mut card = panel()
            .radius(12.)
            .border(1., p.line)
            .padding(14.)
            .child(item(name, &summary, p));
        if !models.is_empty() {
            card = card.child(label(&models, 13., 400., p.secondary).wrap());
        }
        if editable(record) {
            let key = string(&record["connectionId"]).to_owned();
            let path = format!("/teams/{}/providers/{key}", s.team);
            let enabled = record["status"] != "disabled";
            let next = if enabled {
                "disabled"
            } else if record["hasSecret"] == true {
                "ready"
            } else {
                "sign_in_required"
            };
            let action = if enabled { "Disable" } else { "Enable" };
            let mut actions = row().w_full().flex_wrap().gap(4.);
            if let Some(index) = kind {
                let current = record.clone();
                actions = actions.child(p.button("Edit", move |s| {
                    s.account.sections.edit = Editor {
                        target: Some(key.clone()),
                        provider: index,
                        title: TextEdit::new(string(&current["label"])),
                        base: TextEdit::new(string(&current["baseUrl"])),
                        content: TextEdit::new(models.clone()),
                        ..Default::default()
                    };
                }));
            }
            if record["access"].is_object() {
                actions = actions.child(machines::sharing_button(p, record, true));
            }
            card = card.child(
                actions
                    .child(confirm(
                        p,
                        action,
                        format!("{} · {name}", tr(action)),
                        Method::PATCH,
                        path.clone(),
                        Some(json!({"status":next})),
                    ))
                    .child(confirm(
                        p,
                        "Revoke",
                        format!("{} · {name}", tr("Revoke")),
                        Method::DELETE,
                        path,
                        None,
                    )),
            );
        }
        pane = pane.child(card);
    }
    if count == 0 {
        pane = pane.child(hint(
            p,
            if area.filter.text.is_empty() {
                "No API keys yet."
            } else {
                "No matches"
            },
        ));
    }
    pane
}

#[test]
fn only_public_workspace_key_metadata_reaches_settings() {
    let record = json!({"scope":"org","teamId":"t","connectionId":"c","label":"Mine",
        "billingMode":"api_key","backing":"control_plane_proxy","apiKey":"never",
        "encryptedSecret":"never","hasSecret":true});
    let mut rows = vec![record; 5];
    rows[1]["scope"] = json!("personal");
    rows[2]["teamId"] = json!("elsewhere");
    rows[3]["billingMode"] = json!("account_plan");
    rows[4]["backing"] = json!("desktop");
    workspace_keys(&mut rows, "t");
    assert_eq!(
        rows,
        vec![
            json!({"scope":"org","teamId":"t","connectionId":"c","label":"Mine","hasSecret":true})
        ]
    );
}

#[test]
fn custom_provider_requires_a_new_secret_when_the_target_changes() {
    let current = json!({"scope":"org","canManage":true,"baseUrl":"https://api.example.test/v1"});
    let mut edit = Editor {
        title: TextEdit::new("Test"),
        provider: 3,
        base: TextEdit::new("https://api.example.test/v1"),
        content: TextEdit::new("a"),
        ..Default::default()
    };
    assert!(valid(&edit, Some(&current)));
    edit.base = TextEdit::new("https://other.example.test/v1");
    assert!(!valid(&edit, Some(&current)));
    edit.key = SecretInput::new("test-only".to_owned());
    assert!(valid(&edit, Some(&current)));
    edit.base = TextEdit::new("http://other.example.test");
    assert!(!valid(&edit, Some(&current)));
    edit.base = TextEdit::new("https://other.example.test");
    edit.key = SecretInput::new("x".repeat(4097));
    assert!(!valid(&edit, Some(&current)));
}
