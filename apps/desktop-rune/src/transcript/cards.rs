//! Explicit output tools are the only calls that produce a public card.
//! Never render an arbitrary tool result, receipt, input or error.
use super::*;
use rune::{Shape, canvas};

fn toggle(s: &State, p: &Palette, key: &str, open: &'static str, closed: &'static str) -> El {
    let expanded = s.transcript.expanded.as_deref() == Some(key);
    let key = key.to_owned();
    p.button(if expanded { open } else { closed }, move |s| {
        s.transcript.expanded = (!expanded).then(|| key.clone());
    })
}

fn artifact(
    s: &State,
    p: &Palette,
    body: &Value,
    key: &str,
    width: f32,
    find: &mut find::Transcript<'_>,
) -> Option<El> {
    let id = body["artifactId"].as_str()?;
    if !(1..=64).contains(&id.len())
        || id.starts_with('-')
        || !id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return None;
    }
    let title = body["title"].as_str()?.trim();
    let content = body["content"].as_str()?;
    let kind = body["kind"].as_str()?;
    if title.is_empty()
        || content.is_empty()
        || !matches!(kind, "code" | "markdown" | "html" | "svg")
    {
        return None;
    }
    let mut controls = row()
        .w_full()
        .center_y()
        .child(label(&kind.to_uppercase(), 11., 500., p.muted))
        .child(spacer());
    if kind == "html" {
        controls =
            controls.child(crate::preview::button(p, title, content).key(format!("{key}-preview")));
    }
    let mut card = col()
        .key(key.to_owned())
        .w(width)
        .padding(10.)
        .gap(6.)
        .radius(10.)
        .fill(p.sheet)
        .child(
            row()
                .w_full()
                .gap(6.)
                .center_y()
                .child(icon("file-text", 15., p.secondary))
                .child(
                    find.plain(
                        title,
                        label(title, 14., 600., p.ink)
                            .grow(1.)
                            .min_w(0.)
                            .max_lines(2),
                    ),
                )
                .child(copy(p, "Copy artifact", content.to_owned())),
        )
        .child(controls.child(toggle(
            s,
            p,
            key,
            "Collapse",
            if kind == "html" {
                "View source"
            } else {
                "View artifact"
            },
        )));
    if s.transcript.expanded.as_deref() == Some(key) {
        // Source stays inert even when a separate preview is open.
        let rendered = if kind == "markdown" && content.len() <= 256 * 1024 {
            find.markdown(content)
        } else {
            find.plain(
                content,
                label(content, 12., 400., p.ink).selectable(true).wrap(),
            )
        };
        card = card.child(
            col()
                .key(format!("{key}-body"))
                .w_full()
                .max_h(360.)
                .scroll(ScrollSpec::default())
                .child(rendered),
        );
    }
    Some(card)
}

struct Chart {
    kind: String,
    title: String,
    description: String,
    series: Vec<String>,
    xs: Vec<String>,
    data: Vec<Vec<Option<f64>>>,
    stacked: bool,
}

impl Chart {
    fn parse(body: &Value) -> Option<Self> {
        let decoded;
        let body = if let Some(json) = body.as_str() {
            if json.len() > 512 * 1024 {
                return None;
            }
            decoded = serde_json::from_str::<Value>(json).ok()?;
            &decoded
        } else {
            body
        };
        let kind = body["type"].as_str()?;
        if !matches!(kind, "area" | "bar" | "line") {
            return None;
        }
        let title = body["title"].as_str()?.trim().to_string();
        let x = body["xKey"].as_str().filter(|k| !k.is_empty())?;
        let specs = body["series"].as_array()?;
        let rows = body["data"].as_array()?;
        if !(1..=16).contains(&specs.len()) || !(1..=2048).contains(&rows.len()) {
            return None;
        }
        let mut series = Vec::new();
        let mut keys = Vec::new();
        for spec in specs {
            let key = spec["key"].as_str().filter(|k| !k.is_empty())?;
            series.push(spec["label"].as_str().unwrap_or(key).to_owned());
            keys.push(key);
        }
        let mut xs = Vec::new();
        let mut data = Vec::new();
        for row in rows {
            let value = match row.get(x)? {
                Value::String(v) => v.clone(),
                Value::Number(n) => n.to_string(),
                Value::Null => String::new(),
                _ => return None,
            };
            xs.push(value);
            let mut values = Vec::new();
            for key in &keys {
                let v = row.get(*key)?;
                values.push(if v.is_null() {
                    None
                } else {
                    Some(v.as_f64().filter(|n| n.abs() <= 1e100)?)
                });
            }
            data.push(values);
        }
        Some(Self {
            kind: kind.to_owned(),
            title,
            description: body["description"].as_str().unwrap_or_default().to_owned(),
            series,
            xs,
            data,
            stacked: body["stacked"] == true && kind != "line",
        })
    }

    fn table(&self) -> String {
        let mut lines = vec![self.series.join("  ·  ")];
        for (x, values) in self.xs.iter().zip(&self.data) {
            let values = values
                .iter()
                .map(|v| v.map_or_else(|| "—".to_string(), |n| n.to_string()))
                .collect::<Vec<_>>();
            lines.push(format!("{x}    {}", values.join("  ·  ")));
        }
        lines.join("\n")
    }

    fn build(
        &self,
        s: &State,
        p: &Palette,
        key: &str,
        width: f32,
        find: &mut find::Transcript<'_>,
    ) -> El {
        let colors = [p.focus, p.status_success, p.status_warning, p.secondary];
        let title = if self.title.is_empty() {
            tr("Chart")
        } else {
            &self.title
        };
        let mut panel = col()
            .key(key.to_owned())
            .w(width)
            .padding(10.)
            .gap(6.)
            .radius(10.)
            .fill(p.sheet)
            .child(
                row()
                    .w_full()
                    .center_y()
                    .child(find.plain(
                        title,
                        label(title, 14., 600., p.ink).wrap().min_w(0.).grow(1.),
                    ))
                    .child(copy(p, "Copy chart data", self.table())),
            );
        if !self.description.is_empty() {
            panel = panel.child(find.plain(
                &self.description,
                label(&self.description, 12., 400., p.muted).wrap(),
            ));
        }
        let plot = (width - 20.).max(24.);
        let mut ranges = Vec::with_capacity(self.data.len());
        let (mut lo, mut hi) = (0_f64, 0_f64);
        for row in &self.data {
            let (mut pos, mut neg) = (0., 0.);
            ranges.push(
                row.iter()
                    .map(|v| {
                        v.map(|n| {
                            let total = if n < 0. { &mut neg } else { &mut pos };
                            let base = if self.stacked { *total } else { 0. };
                            *total = base + n;
                            hi = hi.max(*total);
                            lo = lo.min(*total);
                            (base, *total)
                        })
                    })
                    .collect::<Vec<_>>(),
            );
        }
        let span = if hi == lo { 1. } else { hi - lo };
        let y = |v: f64| 4. + ((hi - v) / span * 116.) as f32;
        let step = plot / ranges.len() as f32;
        let mut shape = Shape::new().rect([0., y(0.), plot, 1.], p.line);
        for series in 0..self.series.len() {
            let color = colors[series % colors.len()];
            let mut last = None;
            for (i, row) in ranges.iter().enumerate() {
                let Some((base, value)) = row[series] else {
                    last = None;
                    continue;
                };
                let x = (i as f32 + 0.5) * step;
                if self.kind == "bar" {
                    let group = step * 0.76;
                    let w = if self.stacked {
                        group
                    } else {
                        group / self.series.len() as f32
                    };
                    let x = x - group * 0.5 + if self.stacked { 0. } else { w * series as f32 };
                    shape = shape.rect(
                        [x, y(value).min(y(base)), w, (y(value) - y(base)).abs()],
                        color,
                    );
                } else {
                    let at = [x, y(value)];
                    if let Some((old, from)) = last {
                        if self.kind == "area" {
                            shape =
                                shape.fill(vec![old, at, [x, y(base)], from], color.alpha(0.23));
                        }
                        shape = shape.stroke(vec![old, at], 1.75, color);
                    }
                    if ranges.len() < 40 || last.is_none() {
                        shape = shape.rect([x - 1.6, y(value) - 1.6, 3.2, 3.2], color);
                    }
                    last = Some((at, [x, y(base)]));
                }
            }
        }
        panel = panel.child(
            canvas(shape.view_box(plot, 126.))
                .size(plot, 126.)
                .a11y_hidden(),
        );
        let mut axis = row().w_full().gap(6.).child(
            label(&self.xs[0], 11., 400., p.muted)
                .max_w(plot / 2.)
                .max_lines(1),
        );
        if self.xs.len() > 1 {
            axis = axis.child(spacer()).child(
                label(self.xs.last().unwrap(), 11., 400., p.muted)
                    .max_w(plot / 2.)
                    .max_lines(1),
            );
        }
        panel = panel.child(axis);
        for (i, name) in self.series.iter().enumerate() {
            panel = panel.child(
                row()
                    .gap(6.)
                    .center_y()
                    .child(el().size(8., 8.).radius(3.).fill(colors[i % colors.len()]))
                    .child(label(name, 12., 500., p.secondary).max_lines(1).min_w(0.)),
            );
        }
        panel = panel.child(toggle(s, p, key, "Hide data", "View data"));
        if s.transcript.expanded.as_deref() == Some(key) {
            let table = self.table();
            panel = panel.child(
                col()
                    .key(format!("{key}-data"))
                    .max_h(210.)
                    .scroll(ScrollSpec::default())
                    .child(find.plain(
                        &table,
                        label(&table, 12., 400., p.ink).selectable(true).wrap(),
                    )),
            );
        }
        panel
    }
}

pub(super) fn card(
    s: &State,
    p: &Palette,
    part: &Value,
    key: &str,
    width: f32,
    find: &mut find::Transcript<'_>,
) -> Option<El> {
    if part["type"] != "tool"
        || !matches!(
            part["state"].as_str(),
            Some("output-available" | "input-available")
        )
        || !part["toolCallId"].is_string()
    {
        return None;
    }
    match part["toolName"].as_str()? {
        "render_chart" => Chart::parse(&part["output"])
            .or_else(|| Chart::parse(&part["input"]))
            .map(|chart| chart.build(s, p, key, width, find)),
        "render_artifact" if part["state"] == "output-available" => {
            artifact(s, p, &part["input"], key, width, find)
        }
        _ => None,
    }
}

#[test]
fn nulls_remain_gaps_and_missing_chart_values_are_rejected() {
    let mut chart = json!({"title":"Growth","type":"area","xKey":"q","stacked":true,"series":[{"key":"n"},{"key":"a"}],"data":[{"q":"A","n":null,"a":0},{"q":"B","n":-4,"a":7}]});
    let parsed = Chart::parse(&chart).unwrap();
    assert!(parsed.stacked);
    assert_eq!(parsed.data[0], vec![None, Some(0.)]);
    assert!(parsed.table().contains('—'));
    chart["data"][1].as_object_mut().unwrap().remove("a");
    assert!(Chart::parse(&chart).is_none());
}
