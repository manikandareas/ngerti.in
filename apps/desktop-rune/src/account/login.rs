use super::*;

fn valid_code(value: &str) -> bool {
    value.len() == 6 && value.bytes().all(|byte| byte.is_ascii_digit())
}

impl State {
    fn complete_login(api: &Workspace, login: Login) -> Result<Update> {
        match login {
            Login::SignedIn(user) => {
                let profile = api.get("/auth/me")?;
                ensure!(
                    user["id"] == profile["id"],
                    "Account changed. Sign in again."
                );
                Self::enter(api, profile)
            }
            Login::Challenge(token) => Ok(Box::new(move |s| {
                s.account.challenge = Some(token);
                s.requested = true;
                s.code = TextEdit::default().secure();
                s.focus_account_field("mfa");
            })),
        }
    }

    fn request_code(&mut self) {
        let email = self.email.text.trim().to_ascii_lowercase();
        if let Err(err) = self.validate_email(&email) {
            self.notice = err.to_string();
            return;
        }
        self.run(move |api, _| {
            api.post("/auth/email/request-code", json!({"email":email}))?;
            Ok(Box::new(|s| {
                s.requested = true;
                s.code = TextEdit::default().secure();
                s.focus_account_field("code");
            }))
        });
    }

    pub fn login(&mut self) {
        if self.busy {
            return;
        }
        if !self.requested {
            return self.request_code();
        }
        let email = self.email.text.trim().to_ascii_lowercase();
        let code = self.code.text.trim().to_string();
        if !(valid_code(&code) || (self.account.recovery && !code.is_empty())) {
            return;
        }
        let challenge = self.account.challenge.clone();
        self.run(move |api, _| {
            let result = if let Some(token) = challenge {
                api.authenticate("/auth/mfa/verify", json!({"mfaToken":token, "code":code}))?
            } else {
                ensure!(
                    !api.fixture || fixture_email(&email),
                    "Use a disposable @example.test account."
                );
                api.authenticate(
                    "/auth/email/verify-code",
                    json!({"email":email, "code":code}),
                )?
            };
            Self::complete_login(&api, result)
        });
    }

    fn browser_sign_in(&mut self, login: BrowserLogin) {
        if self.busy || self.api.is_none() {
            return;
        }
        let cancel = Arc::new(AtomicBool::new(false));
        self.account.cancel = Some(cancel.clone());
        self.run(move |api, handle| {
            let result = api
                .browser_login(login, &cancel, |url| {
                    let (send, receive) = std::sync::mpsc::sync_channel(1);
                    let cancelled = cancel.clone();
                    handle.update(move |_: &mut State, tx| {
                        if !cancelled.load(Ordering::Relaxed) {
                            let _ =
                                tx.open_url_redacted_then(&url, move |_: &mut State, result, _| {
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
                })
                .and_then(|result| Self::complete_login(&api, result));
            Ok(Box::new(move |s| {
                s.account.cancel = None;
                match result {
                    Ok(apply) => apply(s),
                    Err(e) if !cancel.load(Ordering::Relaxed) => s.notice = e.to_string(),
                    Err(_) => (),
                }
            }))
        });
    }
}

pub fn login(s: &State, p: &Palette) -> El {
    let a = &s.account;
    let mfa = a.challenge.is_some();
    let (heading, hint) = if mfa {
        (
            "Two-factor authentication",
            tr(if a.recovery {
                "Enter one of your saved recovery codes."
            } else {
                "Enter the 6-digit code from your authenticator app."
            })
            .to_owned(),
        )
    } else if s.requested {
        (
            "Check your email",
            tr("Enter the 6-digit code sent to {email}.").replace("{email}", s.email.text.trim()),
        )
    } else if a.adding {
        (
            "Add an account",
            tr("You can switch back to your other accounts at any time.").into(),
        )
    } else if !a.accounts.is_empty() {
        (
            "Sign in",
            tr("Choose an account or sign in with another one.").into(),
        )
    } else {
        (
            "Welcome to Ngertiin",
            tr("Sign in to join your team or create a workspace.").into(),
        )
    };
    let mut form = col()
        .key(if mfa {
            "login-mfa"
        } else if s.requested {
            "login-code"
        } else {
            "login-start"
        })
        .role("form")
        .label(tr(heading))
        .w_full()
        .max_w(384.)
        .gap(10.)
        .child(p.login_artwork(s.requested, mfa))
        .child(rune::el().h(0.))
        .child(label(tr(heading), 27., 600., p.ink).wrap())
        .child(label(&hint, 14.5, 400., p.secondary).wrap())
        .child(rune::el().h(4.));
    if let Some(cancel) = &a.cancel {
        let cancel = cancel.clone();
        form = form
            .child(label(tr("Waiting for the browser…"), 14., 500., p.muted))
            .child(p.button("Cancel", move |_| cancel.store(true, Ordering::Relaxed)));
    } else if s.requested {
        let key = if mfa { "mfa" } else { "code" };
        let title = if a.recovery {
            "Recovery code"
        } else {
            "Verification code"
        };
        form = form
            .child(
                field(p, &s.code, key, title, |s| &mut s.code)
                    .h(if a.recovery { 52. } else { 38. })
                    .py(if a.recovery { 16. } else { 9. })
                    .fill(p.sheet)
                    .placeholder(
                        if a.recovery {
                            "xxxx-xxxx-xxxx-xxxx"
                        } else {
                            "000000"
                        },
                        p.muted,
                    )
                    .on_input_change(|s: &mut State, _| {
                        if s.account.recovery || s.busy {
                            return;
                        }
                        if !s.code.text.bytes().all(|b| b.is_ascii_digit()) || s.code.text.len() > 6
                        {
                            let digits: String = s
                                .code
                                .text
                                .chars()
                                .filter(char::is_ascii_digit)
                                .take(6)
                                .collect();
                            s.code = TextEdit::new(digits).secure();
                            let end = s.code.text.len();
                            s.code.set_selection(end, end);
                        }
                        if valid_code(&s.code.text) {
                            s.login()
                        }
                    })
                    .on_submit(|s: &mut State, _| s.login()),
            )
            .child(
                p.primary(
                    if s.busy {
                        "Verifying…"
                    } else {
                        "Verify code"
                    },
                    !s.busy
                        && if a.recovery {
                            !s.code.text.trim().is_empty()
                        } else {
                            valid_code(&s.code.text)
                        },
                    State::login,
                )
                .w_full(),
            );
        if let Some(token) = &a.challenge {
            let token = token.clone();
            form = form.child(
                row()
                    .w_full()
                    .gap(8.)
                    .child(
                        p.button(
                            if a.recovery {
                                "Authenticator"
                            } else {
                                "Recovery code"
                            },
                            |s| {
                                if !s.busy {
                                    s.account.recovery = !s.account.recovery;
                                    s.code = TextEdit::default().secure();
                                    s.focus_account_field("mfa")
                                }
                            },
                        )
                        .grow(1.)
                        .fill(p.selected),
                    )
                    .child(
                        p.button("Passkey", move |s| {
                            s.browser_sign_in(BrowserLogin::Passkey(token.clone()))
                        })
                        .grow(1.)
                        .fill(p.selected),
                    ),
            );
        }
        let mut actions = row().w_full().child(p.button(
            if mfa {
                "Back to sign-in"
            } else {
                "Use a different email"
            },
            |s| {
                if !s.busy {
                    s.requested = false;
                    s.account.challenge = None;
                    s.account.recovery = false;
                    s.code = TextEdit::default();
                    s.notice.clear();
                    s.focus_account_field("email")
                }
            },
        ));
        if !mfa {
            actions = actions
                .child(spacer())
                .child(p.button("Resend code", State::request_code));
        }
        form = form.child(actions);
    } else {
        form = account_choices(form, s, p);
        for &(provider, ref name) in &a.providers {
            let title = tr("Continue with {provider}").replace("{provider}", name);
            form = form.child(
                p.button_raw(&title, move |s| {
                    s.browser_sign_in(BrowserLogin::Social(provider))
                })
                .w_full()
                .border(1., p.line),
            );
        }
        form = form
            .child(
                field(p, &s.email, "email", "Email", |s| &mut s.email)
                    .fill(p.sheet)
                    .placeholder(
                        if s.connection.home.is_some() {
                            "you@example.com"
                        } else {
                            "you@example.test"
                        },
                        p.muted,
                    )
                    .on_submit(|s: &mut State, _| s.login()),
            )
            .child(
                p.primary(
                    if s.busy {
                        "Sending code…"
                    } else {
                        "Continue with email"
                    },
                    !s.busy && !s.email.text.trim().is_empty() && s.api.is_some(),
                    State::login,
                )
                .w_full(),
            );
        if let Some(api) = &s.api {
            form = form.child(rune::el().h(1.).w_full().fill(p.line)).child(
                row()
                    .w_full()
                    .h(36.)
                    .px(8.)
                    .gap(9.)
                    .center_y()
                    .child(design::icon("monitor", 16., p.muted))
                    .child(label(api.server_label(), 13., 400., p.secondary)),
            );
            if api.memory_only() {
                form = form.child(label(tr("System credential storage is unavailable. Sign in again after restarting."), 13., 400., p.secondary).wrap());
            }
        }
        if a.adding {
            form = form.child(p.button("Cancel", State::restore));
        } else if s.connection.home.is_some() {
            form = form.child(
                p.button("Change server", State::change_server)
                    .disabled(s.busy),
            );
        }
        if s.root.is_none() {
            form = form.child(label(
                "Start the local test fixture to sign in.",
                13.,
                400.,
                p.muted,
            ));
        } else if !s.notice.is_empty() && !s.busy {
            form = form.child(p.button("Retry", |s| {
                if s.api.is_some() {
                    s.restore()
                } else {
                    s.start()
                }
            }));
        }
    }
    col()
        .w_full()
        .grow(1.)
        .min_h(0.)
        .window_drag()
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .child(
            col()
                .w_full()
                .min_h(400.)
                .grow(1.)
                .center()
                .padding(20.)
                .child(form),
        )
}

#[test]
fn sign_in_validation_matches_the_disposable_inbox() {
    assert!(valid_code("001234") && !valid_code("12345") && !valid_code("12345a"));
    assert!(fixture_email("test+two@example.test"));
    for value in [
        "@example.test",
        "foo@example.test.net",
        "a@b@example.test",
        "guest\n@example.test",
    ] {
        assert!(!fixture_email(value));
    }
}
