use super::*;

fn field(
    p: &Palette,
    edit: &TextEdit,
    key: &'static str,
    title: &'static str,
    access: fn(&mut Integrations) -> Option<&mut TextEdit>,
) -> El {
    p.field(
        text_input(edit, design::font(14., 400.))
            .single_line()
            .key(key)
            .label(tr(title))
            .placeholder(tr(title), p.muted)
            .grow(1.)
            .min_w(0.)
            .h(38.)
            .py(9.)
            .px(12.)
            .on_edit_opt(move |s: &mut State| access(&mut s.integrations)),
        false,
    )
}

fn search(s: &mut State, category: Option<String>, page: usize) {
    let a = &mut s.integrations;
    let query = Catalog {
        search: a.filter.text.trim().chars().take(200).collect(),
        category: category.unwrap_or_default(),
        page,
    };
    a.navigation = Uuid::new_v4();
    a.source = Some(Query::Discover(query));
    a.data = Value::Null;
    a.categories = false;
    a.detail = None;
    s.refresh_integrations();
}

fn matches_featured(row: &Value, q: &Catalog) -> bool {
    let names = list(row, "categories");
    if q.page != 0 || (!q.category.is_empty() && !names.iter().any(|r| r["id"] == q.category)) {
        return false;
    }
    let text = format!(
        "{} {} {} {}",
        string(&row["name"]),
        string(&row["description"]),
        string(&row["slug"]),
        names
            .iter()
            .map(|c| string(&c["name"]))
            .collect::<Vec<_>>()
            .join(" ")
    )
    .to_lowercase();
    q.search
        .to_lowercase()
        .split_whitespace()
        .all(|word| text.contains(word))
}

fn tools(data: &Value) -> impl Iterator<Item = &Value> {
    list(data, "featured").iter().chain(list(data, "items"))
}

fn connect(s: &mut State, shared: bool) {
    let a = &s.integrations;
    let Some(slug) = a.detail.as_ref() else {
        return;
    };
    if a.data["canConnect"] != true
        || shared && (a.data["canManageTeam"] != true || !admin(s))
        || !tools(&a.data).any(|r| r["slug"] == *slug)
    {
        return;
    }
    let body = json!({"toolkit":slug,"scope":if shared {"team"} else {"personal"}});
    s.change_integration(
        Method::POST,
        format!("/teams/{}/composio-connectors", s.team),
        Some(body),
        false,
    );
}

pub(super) fn discover(mut pane: El, s: &State, p: &Palette, q: &Catalog) -> El {
    let a = &s.integrations;
    let data = &a.data;
    if let Some(slug) = &a.detail {
        pane = pane.child(p.button("Back", |s| s.integrations.detail = None));
        let Some(toolkit) = tools(data).find(|r| r["slug"] == *slug) else {
            return pane.child(hint(p, "No results"));
        };
        let mut detail = card(p)
            .child(label(string(&toolkit["name"]), 20., 600., p.ink))
            .child(label(string(&toolkit["description"]), 14., 400., p.secondary).wrap());
        let categories = list(toolkit, "categories")
            .iter()
            .map(|c| string(&c["name"]))
            .collect::<Vec<_>>()
            .join(" · ");
        detail = detail.child(
            label(
                &format!(
                    "{} {}  ·  {categories}",
                    toolkit["toolsCount"].as_u64().unwrap_or(0),
                    tr("Tools")
                ),
                13.,
                400.,
                p.muted,
            )
            .wrap(),
        );
        if data["canConnect"] != true {
            return pane.child(detail.child(hint(p, "You have read-only access.")));
        }
        let ready = a.request.is_none() && !s.busy && !s.queue_busy;
        let mut actions = row().w_full().flex_wrap().gap(5.).child(p.primary(
            "Connect personal account",
            ready,
            |s| connect(s, false),
        ));
        if data["canManageTeam"] == true && admin(s) {
            actions = actions.child(p.button("Connect for workspace", |s| connect(s, true)));
        }
        return pane.child(detail.child(actions));
    }
    if data["enabled"] != true {
        return pane
            .child(hint(p, "Composio is not configured for this workspace."))
            .child(p.button("Connections", |s| s.browse(Query::Connections)));
    }
    let selected = q.category.clone();
    let category = list(data, "categories")
        .iter()
        .find(|r| r["id"] == selected)
        .map(|v| string(&v["name"]))
        .unwrap_or(tr("All categories"));
    let submit = selected.clone();
    pane = pane
        .child(
            row()
                .w_full()
                .center_y()
                .gap(6.)
                .child(
                    field(p, &a.filter, "marketplace-search", "Search apps", |a| {
                        Some(&mut a.filter)
                    })
                    .on_submit(move |s: &mut State, _| search(s, Some(submit.clone()), 0)),
                )
                .child(p.button("Search", move |s| search(s, Some(selected.clone()), 0))),
        )
        .child(
            row()
                .w_full()
                .flex_wrap()
                .gap(4.)
                .child(p.button_raw(category, |s| {
                    s.integrations.categories = !s.integrations.categories
                }))
                .child(p.button("Messaging", |s| {
                    s.integrations.filter = TextEdit::new("messaging");
                    search(s, None, 0)
                }))
                .child(p.button("Reset", |s| s.browse(Query::Discover(Catalog::default())))),
        );
    if a.categories {
        let mut categories = row()
            .w_full()
            .flex_wrap()
            .gap(4.)
            .child(p.button("All categories", |s| search(s, None, 0)));
        for cat in list(data, "categories") {
            let key = string(&cat["id"]).to_owned();
            categories = categories.child(p.button_raw(string(&cat["name"]), move |s| {
                search(s, Some(key.clone()), 0)
            }));
        }
        return pane.child(categories);
    }
    let mut count = 0;
    for toolkit in list(data, "featured")
        .iter()
        .filter(|r| matches_featured(r, q))
        .chain(list(data, "items"))
    {
        let slug = string(&toolkit["slug"]).to_owned();
        let name = string(&toolkit["name"]);
        if slug.is_empty() || name.is_empty() {
            continue;
        }
        count += 1;
        pane = pane.child(
            p.control(name)
                .key(format!("app-{slug}"))
                .w_full()
                .min_h(66.)
                .padding(12.)
                .radius(10.)
                .gap(12.)
                .child(description(name, string(&toolkit["description"]), p))
                .child(design::icon("chevron-right", 16., p.muted))
                .on_press(move |s: &mut State| s.integrations.detail = Some(slug.clone())),
        );
    }
    if count == 0 {
        pane = pane.child(hint(p, "No results"));
    }
    let mut pages = row().w_full().gap(8.).center_y();
    let page = q.page;
    if page > 0 {
        let cat = q.category.clone();
        pages = pages.child(p.button("Previous", move |s| search(s, Some(cat.clone()), page - 1)));
    }
    if page < 100 && (page + 1) * 48 < data["total"].as_u64().unwrap_or_default() as usize {
        let cat = q.category.clone();
        pages = pages.child(p.button("Next", move |s| search(s, Some(cat.clone()), page + 1)));
    }
    pane.child(pages)
}

fn valid_url(raw: &str) -> bool {
    raw.encode_utf16().count() <= 2048
        && !raw.chars().any(char::is_control)
        && reqwest::Url::parse(raw).is_ok_and(|u| {
            u.scheme() == "https"
                && u.has_host()
                && u.username().is_empty()
                && u.password().is_none()
                && u.query().is_none()
                && u.fragment().is_none()
        })
}

impl Form {
    fn valid(&self) -> bool {
        let name = self.name.text.trim().encode_utf16().count();
        let key = self.key.expose_secret(|s| s.trim().encode_utf16().count());
        (1..=100).contains(&name)
            && if self.instabox {
                (1..=300).contains(&key)
            } else {
                valid_url(self.url.text.trim()) && (!self.with_key || (1..=4096).contains(&key))
            }
    }
}

fn save(s: &mut State) {
    let a = &s.integrations;
    let Some(f) = a.form.as_ref() else {
        return;
    };
    if !f.valid()
        || (f.instabox || f.shared) && !admin(s)
        || !f.instabox
            && (a.data["canConnect"] != true || f.shared && a.data["canManageTeam"] != true)
    {
        return;
    }
    let instabox = f.instabox;
    let (endpoint, mut body) = if instabox {
        ("instabox-accounts", json!({"label":f.name.text.trim()}))
    } else {
        (
            "composio-connectors/custom",
            json!({"name":f.name.text.trim(),"url":f.url.text.trim(),
            "auth":if f.with_key {"api_key"} else {"none"},"scope":if f.shared {"team"} else {"personal"}}),
        )
    };
    if instabox || f.with_key {
        f.key
            .expose_secret(|key| body["apiKey"] = json!(key.trim()));
    }
    s.clear_integration_key();
    s.change_integration(
        Method::POST,
        format!("/teams/{}/{endpoint}", s.team),
        Some(body),
        instabox,
    );
}

fn form(s: &State, p: &Palette, f: &Form) -> El {
    let mut panel = card(p)
        .child(label(
            tr(if f.instabox {
                "Connect instabox"
            } else {
                "Custom MCP"
            }),
            16.,
            600.,
            p.ink,
        ))
        .child(
            row()
                .w_full()
                .child(field(p, &f.name, "app-name", "Name", |a| {
                    Some(&mut a.form.as_mut()?.name)
                })),
        );
    if !f.instabox {
        panel = panel
            .child(
                row()
                    .w_full()
                    .child(field(p, &f.url, "app-url", "Server URL", |a| {
                        Some(&mut a.form.as_mut()?.url)
                    })),
            )
            .child(hint(
                p,
                "Use a public HTTPS URL without credentials, query parameters or a fragment.",
            ));
        if admin(s) && s.integrations.data["canManageTeam"] == true {
            panel = panel.child(
                row()
                    .w_full()
                    .flex_wrap()
                    .gap(6.)
                    .child(tab(p, "Personal", !f.shared, |s| {
                        if let Some(f) = &mut s.integrations.form {
                            f.shared = false;
                        }
                    }))
                    .child(tab(p, "Workspace", f.shared, |s| {
                        if let Some(f) = &mut s.integrations.form {
                            f.shared = true;
                        }
                    })),
            );
        }
        panel = panel.child(
            row()
                .w_full()
                .flex_wrap()
                .gap(6.)
                .child(tab(p, "No authentication", !f.with_key, |s| {
                    if let Some(f) = &mut s.integrations.form {
                        f.key.clear_and_hide();
                        f.with_key = false;
                    }
                }))
                .child(tab(p, "API key", f.with_key, |s| {
                    if let Some(f) = &mut s.integrations.form {
                        f.with_key = true;
                    }
                })),
        );
    } else {
        panel = panel.child(hint(
            p,
            "Boxes created with this account are billed by instabox.",
        ));
    }
    if f.with_key || f.instabox {
        panel = panel.child(
            p.field(
                secret_input(&f.key, design::font(14., 400.))
                    .key("app-secret")
                    .label(tr("API key"))
                    .placeholder(tr("API key"), p.muted)
                    .w_full()
                    .h(38.)
                    .padding(9.)
                    .color(p.ink)
                    .fill(p.raised)
                    .on_secret_edit_opt(|s: &mut State| {
                        Some(&mut s.integrations.form.as_mut()?.key)
                    }),
                false,
            ),
        );
    }
    panel.child(
        row()
            .w_full()
            .center_y()
            .gap(8.)
            .child(p.primary(
                "Connect",
                f.valid() && !s.busy && !s.queue_busy && s.integrations.request.is_none(),
                save,
            ))
            .child(p.button("Cancel", |s| s.integrations.form = None)),
    )
}

fn manage(s: &mut State, key: &str, instabox: bool, disconnect: bool) {
    let a = &s.integrations;
    if (disconnect && a.confirm.as_deref() != Some(key)) || key.is_empty() {
        return;
    }
    let rows = list(&a.data, if instabox { "instabox" } else { "connections" });
    if !rows.iter().any(|row| {
        row["id"] == key
            && id(&row["id"]).is_ok()
            && if instabox {
                admin(s)
            } else {
                row["canManage"] == true && (row["scope"] == "personal" || admin(s))
            }
    }) {
        return;
    }
    let endpoint = if instabox {
        "instabox-accounts"
    } else {
        "composio-connectors"
    };
    let base = format!("/teams/{}/{endpoint}/{key}", s.team);
    if disconnect {
        s.change_integration(Method::DELETE, base, None, instabox);
    } else if !instabox {
        s.change_integration(Method::POST, format!("{base}/refresh"), None, false);
    }
}

fn actions(item: El, s: &State, p: &Palette, key: &str, instabox: bool) -> El {
    let id = key.to_owned();
    if s.integrations.confirm.as_deref() == Some(key) {
        return item
            .child(hint(p, "Bots using this connection will lose access."))
            .child(
                row()
                    .w_full()
                    .flex_wrap()
                    .gap(8.)
                    .child(p.primary(
                        "Disconnect",
                        !s.busy && s.integrations.request.is_none(),
                        move |s| manage(s, &id, instabox, true),
                    ))
                    .child(p.button("Cancel", |s| s.integrations.confirm = None)),
            );
    }
    let mut buttons = row().w_full().flex_wrap().gap(4.);
    if !instabox {
        let check = id.clone();
        buttons = buttons.child(p.button("Check status", move |s| manage(s, &check, false, false)));
    }
    item.child(buttons.child(p.button("Disconnect", move |s| {
        s.integrations.confirm = Some(id.clone())
    })))
}

pub(super) fn connections(mut pane: El, s: &State, p: &Palette) -> El {
    let a = &s.integrations;
    if a.data["canConnect"] == true {
        if let Some(f) = &a.form {
            return pane.child(form(s, p, f));
        }
        pane = pane.child(
            row()
                .w_full()
                .flex_wrap()
                .gap(6.)
                .child(p.button("Add connection", |s| {
                    s.browse(Query::Discover(Catalog::default()))
                }))
                .child(p.button("Custom MCP", |s| {
                    s.integrations.form = Some(Form::default())
                })),
        );
    } else {
        pane = pane.child(hint(p, "You have read-only access."));
    }
    pane = pane.child(p.button("Manage Bot access", |s| {
        s.browse(Query::Bots(String::new()))
    }));
    let rows = list(&a.data, "connections");
    if rows.is_empty() {
        return pane.child(hint(p, "No connections yet."));
    }
    for r in rows {
        let Ok(key) = id(&r["id"]) else {
            continue;
        };
        let detail = format!(
            "{} · {} · {}",
            tr(if r["scope"] == "team" {
                "Workspace"
            } else {
                "Personal"
            }),
            if r["direct"] == true {
                "Custom MCP"
            } else {
                "Composio"
            },
            tr(if r["status"] == "active" {
                "Connected"
            } else {
                "Awaiting authorization"
            })
        );
        let mut item = card(p).key(format!("connection-{key}")).child(description(
            string(&r["label"]),
            &detail,
            p,
        ));
        if r["canManage"] == true && (r["scope"] == "personal" || admin(s)) {
            if r["status"] == "pending" && r["direct"] != true {
                item = item.child(hint(p, "Approve access in your browser, then check the status. If the link expired, disconnect and connect again."));
            }
            item = actions(item, s, p, key, false);
        }
        pane = pane.child(item);
    }
    pane
}

pub(super) fn team(mut pane: El, s: &State, p: &Palette) -> El {
    let a = &s.integrations;
    if admin(s) {
        if let Some(f) = &a.form {
            return pane.child(form(s, p, f));
        }
        pane = pane.child(
            row()
                .w_full()
                .flex_wrap()
                .gap(6.)
                .child(p.button("Connect instabox", |s| {
                    s.integrations.form = Some(Form {
                        instabox: true,
                        ..Default::default()
                    })
                }))
                .child(p.button("Workspace settings", State::open_team_settings)),
        );
    }
    let mut count = 0;
    for (kind, title, field) in [
        ("github", "GitHub", "accountLogin"),
        ("linear", "Linear", "workspaceName"),
        ("instabox", "instabox", "label"),
    ] {
        for r in list(&a.data, kind) {
            let Ok(key) = id(&r["id"]) else {
                continue;
            };
            count += 1;
            let mut item = card(p).child(description(string(&r[field]), title, p));
            if kind == "instabox" {
                let account = key.to_owned();
                item = item.child(p.button("Available sizes", move |s| {
                    s.browse(Query::Account(account.clone()))
                }));
                if admin(s) {
                    item = actions(item, s, p, key, true);
                }
            }
            pane = pane.child(item);
        }
    }
    if count == 0 {
        pane = pane.child(hint(p, "No workspace connections yet."));
    }
    pane = pane.child(label(tr("Messaging"), 16., 600., p.ink));
    for name in ["Slack", "Discord", "Lark"] {
        pane = pane.child(p.button_raw(name, move |s| {
            s.integrations.start(Query::Discover(Catalog::default()));
            s.integrations.filter = TextEdit::new(name);
            search(s, None, 0);
        }));
    }
    pane
}

pub(super) fn account(mut pane: El, s: &State, p: &Palette) -> El {
    let data = &s.integrations.data;
    pane = pane
        .child(p.button("Back", |s| s.browse(Query::Team)))
        .child(label(string(&data["label"]), 18., 600., p.ink));
    for size in list(data, "sizes") {
        pane = pane.child(label(
            &format!("{} vCPU · {} MiB", size["vcpus"], size["memMiB"]),
            14.,
            400.,
            p.secondary,
        ));
    }
    pane
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filters_featured_across_category_and_pages() {
        let row = json!({"name":"Google Drive","description":"file sharing","categories":[{"id":"docs","name":"Collaboration"}]});
        let mut q = Catalog {
            search: "google collaboration".into(),
            category: "docs".into(),
            page: 0,
        };
        assert!(matches_featured(&row, &q));
        q.page = 1;
        assert!(!matches_featured(&row, &q));
        q.page = 0;
        q.category = "social".into();
        assert!(!matches_featured(&row, &q));
    }
    #[test]
    fn mcp_does_not_embed_secrets_in_the_endpoint() {
        assert!(valid_url("https://mcp.example.test/tools"));
        for bad in [
            "http://mcp.example.test",
            "https://mcp.example.test?key=x",
            "https://me@server.test",
            "https://host.test/#secret",
        ] {
            assert!(!valid_url(bad));
        }
    }
}
