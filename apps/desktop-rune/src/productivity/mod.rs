//! Team-scoped productivity screens. The server owns scheduling and run state.
use crate::{
    State,
    client::{
        id,
        productivity::{Page, skill_path},
    },
    design::{self, Palette, label},
    i18n::tr,
};
use anyhow::ensure;
use reqwest::Method;
use rune::{El, ScrollSpec, TextEdit, col, row, text_input};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

mod board;
mod import;
#[cfg(test)]
mod instabox;
mod library;
#[cfg(test)]
mod probe;
mod schedule;
#[cfg(test)]
pub(crate) use probe::probe;

#[derive(Default)]
pub(crate) struct Productivity {
    page: Page,
    data: Value,
    loaded: Option<Instant>,
    form: Form,
    filter: TextEdit,
    expanded: usize,
    confirm: Option<String>,
    preview: Value,
    template: Option<std::sync::Arc<[u8]>>,
    chosen: Value,
}

#[derive(Default)]
struct Form {
    kind: &'static str,
    fields: [TextEdit; 5],
    choice: String,
    flag: bool,
    original: Value,
}

impl Form {
    fn value(&self, i: usize) -> &str {
        self.fields[i].text.trim()
    }
    fn start(kind: &'static str, defaults: &[&str]) -> Self {
        let mut f = Self {
            kind,
            ..Self::default()
        };
        for (field, value) in f.fields.iter_mut().zip(defaults) {
            *field = TextEdit::new(*value);
        }
        f
    }
}

fn team_role(s: &State) -> &str {
    s.teams
        .iter()
        .find(|t| t["id"] == s.team)
        .map(|t| txt(&t["role"]))
        .unwrap_or_default()
}
fn txt(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn items(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn heading(p: &Palette, s: &str) -> El {
    label(s, 16., 600., p.ink).wrap()
}
fn note(p: &Palette, s: &str) -> El {
    label(s, 13., 400., p.secondary).wrap().selectable(true)
}
fn actions() -> El {
    row().w_full().flex_wrap().gap(5.)
}
fn pane() -> El {
    col().w_full().min_w(0.).gap(9.)
}
fn card(p: &Palette) -> El {
    pane().fill(p.raised).radius(12.).padding(12.)
}
fn field(s: &State, p: &Palette, i: usize, title: &'static str, multiline: bool) -> El {
    let f = &s.productivity.form;
    let mut input = text_input(&f.fields[i], design::font(14., 400.))
        .key(format!("work-{}-{i}", f.kind))
        .label(tr(title))
        .placeholder(tr(title), p.muted)
        .color(p.ink)
        .fill(p.raised)
        .padding(10.)
        .w_full()
        .on_edit_opt(move |s: &mut State| (!s.busy).then_some(&mut s.productivity.form.fields[i]));
    input = if multiline {
        input.h(98.).wrap()
    } else {
        input.h(39.).single_line()
    };
    col()
        .gap(4.)
        .w_full()
        .child(label(tr(title), 12., 500., p.secondary))
        .child(p.field(input, false))
}
fn search(s: &State, p: &Palette) -> El {
    p.field(
        text_input(&s.productivity.filter, design::font(14., 400.))
            .key("work-search")
            .label(tr("Filter"))
            .placeholder(tr("Filter"), p.muted)
            .color(p.ink)
            .fill(p.raised)
            .padding(10.)
            .w_full()
            .h(38.)
            .single_line()
            .on_edit(|s: &mut State| &mut s.productivity.filter),
        false,
    )
}
fn option(p: &Palette, name: &str, active: bool, action: impl Fn(&mut State) + 'static) -> El {
    let button = p.button_raw(name, move |s| {
        if !s.busy && !s.queue_busy {
            action(s)
        }
    });
    if active {
        button.fill(p.selected)
    } else {
        button
    }
}
fn begin(p: &Palette, title: &'static str, kind: &'static str) -> El {
    p.button(title, move |s| {
        if !s.busy {
            s.productivity.edit(Form::start(kind, &[]))
        }
    })
}
fn cancel(p: &Palette) -> El {
    p.button("Cancel", |s| {
        if !s.busy {
            s.productivity.edit(Form::default())
        }
    })
}
fn confirm(
    s: &State,
    p: &Palette,
    key: String,
    title: &'static str,
    action: impl Fn(&mut State) + 'static,
) -> El {
    if s.productivity.confirm.as_ref() == Some(&key) {
        actions()
            .child(p.primary("Confirm", !s.busy, action))
            .child(p.button("Cancel", |s| s.productivity.confirm = None))
    } else {
        p.button(title, move |s| s.productivity.confirm = Some(key.clone()))
    }
}
impl Productivity {
    fn edit(&mut self, form: Form) {
        self.form = form;
        self.confirm = None;
        self.preview = Value::Null;
    }
    fn matches(&self, values: &[&str]) -> bool {
        let q = self.filter.text.trim().to_lowercase();
        q.is_empty() || values.iter().any(|v| v.to_lowercase().contains(&q))
    }
    fn limit(&self) -> usize {
        self.expanded + 35
    }
    fn more(&self, p: &Palette, view: El, count: usize) -> El {
        if count <= self.limit() {
            return view;
        }
        view.child(p.button("Show more", |s| s.productivity.expanded += 35))
    }
}

impl State {
    pub(crate) fn open_skills_marketplace(&mut self) {
        self.open_marketplace_page(Page::Skills(true))
    }
    pub(crate) fn open_bot_import(&mut self) {
        self.open_marketplace_page(Page::Import)
    }
    fn open_marketplace_page(&mut self, page: Page) {
        if !self.busy && !self.queue_busy {
            self.productivity = Productivity {
                page,
                ..Default::default()
            };
            self.go_board();
        }
    }

    pub(crate) fn refresh_productivity_if_stale(&mut self) {
        let a = &self.productivity;
        if a.loaded
            .is_none_or(|at| at.elapsed() >= Duration::from_secs(30))
            && a.form.kind.is_empty()
            && a.confirm.is_none()
            && a.preview.is_null()
        {
            self.open_productivity()
        }
    }
    pub(crate) fn open_productivity(&mut self) {
        if self.busy || self.queue_busy || self.team.is_empty() {
            return;
        }
        if self.productivity.page == Page::Import && !self.productivity.preview.is_null() {
            self.import_status();
            return;
        }
        let team = self.team.clone();
        let page = self.productivity.page.clone();
        self.productivity.loaded = None;
        self.productivity.data = Value::Null;
        self.productivity.confirm = None;
        self.run(move |api, _| {
            let data = page.read(&api, &team)?;
            Ok(Box::new(move |s| {
                if s.team == team && s.productivity.page == page {
                    s.productivity.data = data;
                    s.productivity.loaded = Some(Instant::now());
                }
            }))
        });
    }
    fn productivity_page(&mut self, page: Page) {
        if self.busy || self.queue_busy {
            return;
        }
        self.productivity = Productivity {
            page,
            ..Default::default()
        };
        self.open_productivity()
    }
    fn work_change(&mut self, method: Method, path: String, body: Option<Value>, next: Page) {
        self.run(move |api, _| {
            api.change(method, &path, body)?;
            // A failed read after a successful mutation must never offer a second submission.
            Ok(Box::new(move |s| s.productivity_page(next)))
        })
    }
}

pub(crate) fn render(s: &State, p: &Palette, w: f32, h: f32) -> El {
    let a = &s.productivity;
    let mut tabs = actions();
    for (name, dest) in [
        ("Board", Page::Boards),
        ("Goals", Page::Goals),
        ("Routine", Page::Routines),
        ("Calendar", Page::Calendar),
        ("Knowledge", Page::Knowledge),
        ("Skills", Page::Skills(true)),
        ("Import", Page::Import),
    ] {
        let active = std::mem::discriminant(&a.page) == std::mem::discriminant(&dest)
            || (dest == Page::Boards && matches!(a.page, Page::Board(_) | Page::Ticket(..)));
        tabs = tabs.child(option(p, tr(name), active, move |s| {
            s.productivity_page(dest.clone())
        }));
    }
    tabs = tabs
        .child(p.button("Memories", State::open_memories))
        .child(p.button("Refresh", State::open_productivity));
    let mut body = col()
        .key(format!("productivity-{:?}", a.page))
        .w_full()
        .min_h(0.)
        .grow(1.)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .gap(12.);
    if !s.notice.is_empty() {
        body = body.child(label(&s.notice, 13., 500., p.danger).wrap())
    }
    if a.loaded.is_none() {
        body = body.child(if s.busy {
            note(p, tr("Loading…"))
        } else {
            p.button("Try again", State::open_productivity)
        });
    } else {
        body = body.child(match &a.page {
            Page::Boards => board::boards(s, p),
            Page::Board(b) => board::board(s, p, b),
            Page::Ticket(b, c) => board::ticket(s, p, b, c),
            Page::Goals => schedule::goals(s, p),
            Page::Routines => schedule::routines(s, p),
            Page::Calendar => schedule::calendar(s, p),
            Page::Knowledge => library::knowledge(s, p),
            Page::Skills(personal) => library::skills(s, p, *personal),
            Page::Import => import::render(s, p),
        })
    }
    col()
        .w(w)
        .h(h)
        .gap(12.)
        .padding(if w < 520. { 10. } else { 18. })
        .child(tabs)
        .child(body)
}
