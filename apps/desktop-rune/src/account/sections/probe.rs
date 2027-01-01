use super::*;

pub(crate) fn verify_sections(api: &Workspace, team: &str) -> Result<()> {
    let read = |page| load(api, page, team, Default::default(), None);
    let path = format!("/teams/{team}/instructions");
    for scope in ["personal", "team"] {
        let record = api.post(
            &path,
            json!({"scope":scope,"title":"Response style","content":"Use short sentences."}),
        )?;
        let target = format!("{path}/{}", id(&record["id"])?);
        api.change(
            Method::PATCH,
            &target,
            Some(json!({"enabled":false,"content":"Keep this brief."})),
        )?;
        let listing = read(Page::Instructions)?;
        ensure!(
            listing[scope][0]["content"] == "Keep this brief."
                && listing[scope][0]["enabled"] == false
        );
        api.change(Method::DELETE, &target, None)?;
        ensure!(list(&read(Page::Instructions)?, scope).is_empty());
    }
    println!("Verified personal and workspace instructions");
    ensure!(read(Page::Archived)?["conversations"].is_array());
    for workspace in [true, false] {
        for removed in [true, false] {
            let q = Query {
                workspace,
                removed,
                ..Default::default()
            };
            let list = load(api, Page::Memories, team, q, None)?;
            ensure!(list["memories"].is_array());
        }
    }
    println!("Verified archived, personal and team memories");
    let computers = read(Page::Computers)?;
    ensure!(computers["runtimes"].is_array() && computers["devices"].is_array());
    ensure!(read(Page::Usage)?["rows"].is_array());
    ensure!(api.get(&format!("/teams/{team}/agent-runtimes/quota"))?["quotas"].is_array());
    println!("Verified computers, runtimes and team usage");
    let providers = format!("/teams/{team}/providers");
    let provider = api.post(&providers,json!({"scope":"org","label":"Test connection","provider":"openai-api","billingMode":"api_key","backing":"control_plane_proxy"}))?;
    let key = id(&provider["provider"]["connectionId"])?;
    let path = format!("{providers}/{key}");
    api.change(
        Method::PATCH,
        &path,
        Some(json!({"status":"disabled","label":"Disabled connection"})),
    )?;
    let listing = read(Page::Providers)?;
    ensure!(
        list(&listing, "providers")
            .iter()
            .any(|p| p["connectionId"] == key
                && p["status"] == "disabled"
                && p["apiKey"].is_null())
    );
    api.change(Method::DELETE, &path, None)?;
    println!("Verified organization provider controls without billing or a real API key");
    Ok(())
}

#[test]
fn foreground_role_changes_discard_admin_controls() {
    let mut s = State {
        team: "west".into(),
        teams: vec![json!({"id":"west","role":"ADMINISTRATOR"})],
        ..Default::default()
    };
    s.account.page = Page::Providers;
    s.account.sections.navigate(Page::Providers);
    s.account.sections.edit.key = SecretInput::new("discard".to_string());
    s.account.sections.data = json!({"providers":[{"connectionId":"one"}]});
    s.revalidate_team_settings(vec![json!({"id":"west","role":"VIEWER"})]);
    assert!(s.account.page == Page::Profile);
    assert!(s.account.sections.edit.key.is_empty());
    assert!(s.account.sections.data.is_null());
}

#[test]
fn settings_navigation_and_edits_are_scoped() {
    let admin = json!({"role":"ADMINISTRATOR"});
    let viewer = json!({"role":"VIEWER"});
    assert!(Page::Providers.visible(Some(&admin)));
    assert!(!Page::Providers.visible(Some(&viewer)));
    assert!(!Page::Memories.visible(None));
    let mut state = State::default();
    let a = &mut state.account.sections;
    a.navigate(Page::Providers);
    a.edit.key = SecretInput::new("never-render-this".to_string());
    a.edit.target = Some(String::new());
    let mut rt = rune::Runtime::new(
        state,
        |s, _| providers::render(s, &Palette::new(false)),
        (340., 480.),
        rune::Env::default(),
    );
    rt.frame(0.);
    assert!(rt.find("provider-secret").is_some());
    assert!(!rt.elements().iter().any(|e| {
        e.text
            .as_deref()
            .is_some_and(|v| v.contains("never-render-this"))
    }));
    rt.update(|s, _| {
        s.clear_team_settings();
        assert!(s.account.sections.edit.key.is_empty() && s.account.sections.data.is_null());
    });
    let encoded = page_path("test?teamId=one".into(), Some("token&teamId=two")).unwrap();
    assert_eq!(encoded, "test?teamId=one&cursor=token%26teamId%3Dtwo");
}

fn sample_pages() -> [(Page, &'static str, Value); 6] {
    [
        (
            Page::Instructions,
            "Instructions",
            json!({"canManageTeam":true,"limits":{"titleChars":120,"contentChars":8000,"snippetsPerScope":20,"totalContentCharsPerScope":24000},"team":[],"personal":[{"id":"test","scope":"personal","title":"Communication style","enabled":true,"content":"Keep updates short. Use a table when comparing options."}]}),
        ),
        (
            Page::Memories,
            "Memories",
            json!({"enabled":true,"memories":[{"id":"item","text":"Prepare the weekly summary on Friday.","title":"Weekly reports","categories":["Planning","Reports"]}]}),
        ),
        (
            Page::Computers,
            "Computers",
            json!({"devices":[{"deviceId":"mac","label":"Studio desktop","access":"owner","platform":"macOS","autoInstall":true,"online":true}],"runtimes":[{"label":"Design review","provider":"Codex","status":"active"}]}),
        ),
        (
            Page::Usage,
            "Usage",
            json!({"rows":[{"keys":{"provider":"OpenAI"},"inputTokens":2100,"outputTokens":312,"totalTokens":2412,"costUsd":0.19},{"keys":{"provider":"Anthropic"},"inputTokens":920,"outputTokens":118,"totalTokens":1038,"costUsd":0.07}]}),
        ),
        (
            Page::Providers,
            "AI Providers",
            json!({"providers":[{"teamId":"fixture","connectionId":"abc","label":"Workspace API","scope":"org","provider":"openai-api","status":"ready","canManage":true,"hasSecret":true,"access":{"everyone":true,"managerIds":[],"userIds":[]}}]}),
        ),
        (
            Page::Archived,
            "Archived",
            json!({"conversations":[{"sessionId":"old","archivedAt":"2026-12-30T00:00:00Z","title":"Research notes"}]}),
        ),
    ]
}

fn show(s: &mut State, page: Page, data: Value) {
    crate::scene(s);
    s.nav.settings = true;
    s.teams[0]["role"] = json!("ADMINISTRATOR");
    s.account.page = page;
    s.account.sections.navigate(page);
    s.account.sections.data = data;
}

#[test]
fn settings_buttons_open_editors_and_discard_secrets_on_navigation() {
    for (page, _, data) in sample_pages() {
        let (button, input) = match page {
            Page::Instructions => ("add-instruction", "instruction-title"),
            Page::Providers => ("add-provider", "provider-secret"),
            _ => continue,
        };
        let mut state = State::default();
        show(&mut state, page, data);
        let mut rt = rune::Runtime::new(
            state,
            crate::view::render,
            (1280., 900.),
            rune::Env::default(),
        );
        rt.frame(0.);
        rt.click(button);
        assert!(rt.find(input).is_some());
        if page == Page::Providers {
            rt.update(|s, _| {
                s.account.sections.edit.key = SecretInput::new("sample".to_owned());
            });
            rt.click("settings-link-Instructions");
            assert!(rt.state.account.page == Page::Instructions);
            assert!(rt.state.account.sections.edit.key.is_empty());
        }
    }
}

#[test]
fn controls_on_all_six_pages_fit_compact_and_wide_settings() {
    for (width, height, zoom) in [(720., 500., 200), (720., 500., 100), (1280., 900., 100)] {
        for (page, title, data) in sample_pages() {
            let mut state = State::default();
            show(&mut state, page, data);
            state.platform.set_zoom(zoom);
            state.dark = width < 1000.;
            let mut rt = rune::Runtime::new(
                state,
                crate::view::render,
                (width, height),
                rune::Env::default(),
            );
            rt.frame(0.);
            rt.frame(0.5);
            let controls = rt.elements();
            assert!(
                controls
                    .iter()
                    .any(|e| e.text.as_deref() == Some(tr(title))),
                "{title}"
            );
            for c in controls.iter().filter(|c| c.role == "button" && !c.exiting) {
                let [x, _, w, h] = c.rect;
                assert!(
                    x >= -0.5 && x + w <= rt.viewport().0 + 0.5 && w > 0. && h > 0.,
                    "{title} {width}x{height} @ {zoom}: {:?} {:?} in {:?}",
                    c.label,
                    c.rect,
                    rt.viewport()
                );
            }
        }
    }
}

#[test]
#[ignore = "Captures local synthetic screenshots for visual review on a GPU"]
fn inspect_rendered_settings() {
    let output = PathBuf::from(std::env::var_os("NGERTIIN_SETTINGS_CAPTURE").unwrap());
    let app = App::new(AppSpec {
        families: (design::SANS, "ui-monospace"),
        ..AppSpec::new(
            "Settings",
            (1024., 720.),
            State::default,
            crate::view::render,
        )
    });
    let mut capture = app.headless_stepper(Default::default()).unwrap();
    for (page, title, data) in sample_pages() {
        capture.runtime_mut().update(|s, _| show(s, page, data));
        capture.step_by(0.5).unwrap();
        capture.step_by(0.5).unwrap();
        let (frame, _) = capture.step_and_read_rgba().unwrap();
        let pixels = rune::Pixels::from_rgba(frame.width, frame.height, frame.bytes);
        std::fs::write(
            output.join(format!("{title}.png")),
            pixels.to_png().unwrap(),
        )
        .unwrap();
    }
}
