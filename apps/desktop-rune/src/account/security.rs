use super::*;
use rune::{SecretInput, SecretString, secret_input};
use settings::{heading, item};

#[derive(Default)]
pub(super) struct Security {
    status: Value,
    view: View,
    code: SecretInput,
    revision: u64,
    browser: Option<Arc<AtomicBool>>,
}

#[derive(Default)]
enum View {
    #[default]
    Summary,
    Enroll(SecretString),
    Replace,
    Disable,
    Remove(String),
    Verify,
    Register,
    Codes(Vec<SecretString>),
}

impl Drop for Security {
    fn drop(&mut self) {
        if let Some(cancel) = self.browser.take() {
            cancel.store(true, Ordering::Relaxed);
        }
    }
}

pub(super) fn load(api: &Workspace) -> Result<Security> {
    let status = api.security_status()?;
    ensure!(
        status.is_null() || status["enabled"].is_boolean(),
        "Could not load two-factor authentication"
    );
    let mut security = Security::default();
    security.status = status;
    Ok(security)
}

fn valid_passkey(key: &str) -> bool {
    (1..=1364).contains(&key.len())
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn valid_code(view: &View, code: &str) -> bool {
    let code = code.trim();
    (code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit()))
        || (!matches!(view, View::Enroll(_))
            && code.bytes().filter(|&b| b != b'-').count() == 16
            && code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
}

fn secret(value: Value) -> Result<SecretString> {
    match value {
        Value::String(text) if !text.is_empty() && text.len() <= 128 && text.is_ascii() => {
            Ok(SecretString::from(text))
        }
        _ => anyhow::bail!("Invalid account security response"),
    }
}

impl State {
    // A return from the system browser must survive focus loss. No private setup
    // material survives it, including replies to an earlier, still in-flight UI.
    pub fn clear_security(&mut self) {
        let a = &mut self.account.security;
        a.revision = a.revision.wrapping_add(1);
        a.view = View::Summary;
        a.code = SecretInput::empty();
        if (!self.nav.settings || self.platform.suspended())
            && let Some(cancel) = a.browser.take()
        {
            cancel.store(true, Ordering::Relaxed);
        }
    }

    fn security_view(&mut self, view: View) {
        self.clear_security();
        self.notice.clear();
        let focus = !matches!(view, View::Summary | View::Codes(_));
        self.account.security.view = view;
        if focus {
            self.focus_account_field("security-code");
        }
    }

    fn security_visible(&self, saved: u64) -> bool {
        self.nav.settings
            && !self.platform.suspended()
            && self.account.page == Page::Devices
            && self.account.security.revision == saved
    }

    fn start_authenticator(&mut self) {
        let saved = self.account.security.revision;
        self.run(move |api, _| {
            let mut data = api.post("/auth/mfa/totp/setup", json!({}))?;
            let key = secret(data.get_mut("secret").context("Missing setup key")?.take())?;
            Ok(Box::new(move |s| {
                if s.security_visible(saved) {
                    s.security_view(View::Enroll(key))
                }
            }))
        });
    }

    fn submit_security(&mut self) {
        if self.busy || self.queue_busy {
            return;
        }
        let security = &mut self.account.security;
        let saved = security.revision;
        let register = matches!(security.view, View::Register);
        let (method, path) = match &security.view {
            View::Enroll(_) => (Method::POST, "/auth/mfa/totp/confirm".into()),
            View::Replace => (Method::POST, "/auth/mfa/recovery-codes".into()),
            View::Disable => (Method::POST, "/auth/mfa/disable".into()),
            View::Verify | View::Register => (Method::POST, "/auth/mfa/reauth".into()),
            View::Remove(key) if valid_passkey(key) => {
                (Method::DELETE, format!("/auth/mfa/passkeys/{key}"))
            }
            _ => return,
        };
        if !security
            .code
            .expose_secret(|v| valid_code(&security.view, v))
        {
            return;
        }
        let code = security.code.take_secret();
        self.run(move |api, _| {
            let mut reply = code.expose_secret(|value| {
                api.change(method, &path, Some(json!({"code":value.trim()})))
            })?;
            let codes = match path.as_str() {
                "/auth/mfa/totp/confirm" | "/auth/mfa/recovery-codes" => {
                    let Value::Array(codes) = reply
                        .get_mut("recoveryCodes")
                        .context("Missing recovery codes")?
                        .take()
                    else {
                        anyhow::bail!("Could not read recovery codes")
                    };
                    ensure!(!codes.is_empty(), "No recovery codes");
                    Some(codes.into_iter().map(secret).collect::<Result<Vec<_>>>()?)
                }
                _ => None,
            };
            Ok(Box::new(move |s| {
                if !s.security_visible(saved) {
                    if s.nav.settings && s.account.page == Page::Devices {
                        s.open_account();
                    }
                    return;
                }
                match codes {
                    Some(codes) => {
                        s.account.security.status["enabled"] = true.into();
                        s.account.security.status["recoveryCodesRemaining"] = codes.len().into();
                        s.security_view(View::Codes(codes));
                    }
                    None if register => s.add_passkey(),
                    None if path == "/auth/mfa/reauth" => {
                        s.open_account();
                        s.notice = tr("Verified").into();
                    }
                    None => s.open_account(),
                }
            }))
        });
    }

    fn add_passkey(&mut self) {
        self.clear_security();
        let cancel = Arc::new(AtomicBool::new(false));
        self.account.security.browser = Some(cancel.clone());
        self.run(move |api, handle| {
            let result = api.register_passkey(&cancel, |url| {
                let (send, receive) = std::sync::mpsc::sync_channel(1);
                let cancelled = cancel.clone();
                handle.update(move |_: &mut State, tx| {
                    if !cancelled.load(Ordering::Relaxed) {
                        let _ = tx.open_url_redacted_then(&url, move |_: &mut State, result, _| {
                            let _ = send.send(result.is_ok());
                        });
                    }
                });
                ensure!(
                    receive
                        .recv_timeout(Duration::from_secs(10))
                        .unwrap_or(false),
                    "Could not open the browser"
                );
                Ok(())
            });
            let result = match result {
                Err(e) if client::session_expired(&e) => return Err(e),
                answer => answer,
            };
            Ok(Box::new(move |s| {
                s.account.security.browser = None;
                if cancel.load(Ordering::Relaxed) || !s.nav.settings {
                    return;
                }
                s.open_account();
                s.notice = match result {
                    Ok(()) => tr("Passkey added").into(),
                    Err(e) => e.to_string(),
                };
            }))
        });
    }
}

fn confidential(value: &SecretString, p: &Palette) -> El {
    value.expose_secret(|text| label(text, 14., 600., p.ink).secure().revealed(true).wrap())
}

pub(super) fn panel(s: &State, p: &Palette) -> El {
    let a = &s.account.security;
    let mut pane = settings::panel().child(heading("Two-factor authentication", p));
    if let Some(cancel) = &a.browser {
        let cancel = cancel.clone();
        return pane.child(
            item(tr("Waiting for the browser…"), "", p)
                .child(p.button("Cancel", move |_| cancel.store(true, Ordering::Relaxed))),
        );
    }
    if a.status.is_null() {
        return pane.child(
            label(
                tr(if s.busy {
                    "Loading…"
                } else {
                    "Two-factor authentication isn’t available on this server yet."
                }),
                13.,
                400.,
                p.muted,
            )
            .wrap(),
        );
    }
    let (title, hint, submit) = match &a.view {
        View::Summary => {
            if a.status["enabled"] != true {
                return pane.child(
                    item(tr("Authenticator app"), tr("Off"), p)
                        .child(p.button("Turn on", State::start_authenticator)),
                );
            }
            let since = string(&a.status["enabledAt"])
                .get(..10)
                .map(|date| tr("Since {date} · {n} recovery codes left").replace("{date}", date))
                .unwrap_or_else(|| tr("{n} recovery codes left").to_owned())
                .replace(
                    "{n}",
                    &a.status["recoveryCodesRemaining"]
                        .as_u64()
                        .unwrap_or(0)
                        .to_string(),
                );
            pane = pane
                .child(item(tr("Authenticator app"), &since, p))
                .child(p.button("Confirm it’s you", |s| s.security_view(View::Verify)))
                .child(p.button("New recovery codes", |s| s.security_view(View::Replace)))
                .child(p.button("Turn off", |s| s.security_view(View::Disable)));
            if let Some(keys) = a.status["passkeys"].as_array() {
                pane = pane.child(heading("Passkeys", p));
                for key in keys {
                    let id = string(&key["id"]).to_owned();
                    if !valid_passkey(&id) {
                        continue;
                    }
                    pane = pane.child(
                        item(
                            string(&key["name"]),
                            string(&key["createdAt"]).get(..10).unwrap_or_default(),
                            p,
                        )
                        .child(
                            p.button("Remove", move |s| s.security_view(View::Remove(id.clone()))),
                        ),
                    );
                }
                pane = pane.child(p.button("Add a passkey", |s| s.security_view(View::Register)));
            }
            return pane;
        }
        View::Codes(codes) => {
            let hint = tr(
                "If you lose your authenticator, each code signs you in once. They are shown only now.",
            );
            pane = pane
                .child(heading("Save your recovery codes", p))
                .child(label(hint, 13., 400., p.secondary).wrap());
            for code in codes {
                pane = pane.child(confidential(code, p));
            }
            return pane.child(p.primary("Done", !s.busy, State::open_account));
        }
        View::Enroll(secret) => {
            pane = pane
                .child(
                    label(
                        tr("Enter this key in your authenticator app."),
                        14.,
                        500.,
                        p.ink,
                    )
                    .wrap(),
                )
                .child(confidential(secret, p));
            (
                "Authenticator app",
                "Enter the 6-digit code from your authenticator app.",
                "Turn on",
            )
        }
        View::Replace => (
            "Replace your recovery codes",
            "Your current recovery codes will stop working. Enter a code to confirm.",
            "Replace codes",
        ),
        View::Disable => (
            "Turn off two-factor authentication",
            "Sign-in will no longer ask for a code. Enter one to confirm.",
            "Turn off",
        ),
        View::Register | View::Verify => (
            if matches!(a.view, View::Register) {
                "Add a passkey"
            } else {
                "Confirm it’s you"
            },
            "Enter a code from your authenticator app to continue.",
            "Continue",
        ),
        View::Remove(_) => (
            "Remove passkey",
            "This passkey will no longer work for this account. Enter a code to confirm.",
            "Remove",
        ),
    };
    let input = secret_input(&a.code, design::font(14., 400.))
        .key("security-code")
        .label(tr("Code"))
        .placeholder(tr("Code"), p.muted)
        .w_full()
        .h(38.)
        .px(12.)
        .py(9.)
        .on_secret_edit_opt(|s: &mut State| (!s.busy).then_some(&mut s.account.security.code))
        .on_submit(|s: &mut State, _| s.submit_security());
    pane.child(item(tr(title), tr(hint), p))
        .child(p.field(input, false))
        .child(p.primary(
            submit,
            !s.busy && a.code.expose_secret(|v| valid_code(&a.view, v)),
            State::submit_security,
        ))
        .child(p.button("Cancel", |s| {
            if !s.busy {
                s.security_view(View::Summary)
            }
        }))
}

#[test]
fn security_clears_material_and_invalidates_late_replies() {
    let mut s = State::default();
    s.nav.settings = true;
    s.account.page = Page::Devices;
    s.account.security.code = SecretInput::new("123456");
    s.account.security.view = View::Codes(vec![SecretString::from("temporary")]);
    let revision = s.account.security.revision;
    s.clear_security();
    assert!(matches!(s.account.security.view, View::Summary));
    assert!(s.account.security.code.is_empty());
    assert!(!s.security_visible(revision));
    assert!(!valid_passkey("../other"));
    assert!(valid_passkey("valid_key-123"));
}
