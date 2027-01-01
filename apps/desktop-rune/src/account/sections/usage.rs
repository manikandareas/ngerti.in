use super::*;
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

#[derive(Clone, Copy)]
pub(super) struct Usage {
    days: i64,
    group: &'static str,
    metric: &'static str,
}

impl Default for Usage {
    fn default() -> Self {
        Self {
            days: 30,
            group: "provider",
            metric: "Cost",
        }
    }
}

fn usage_path(team: &str, q: Usage, now: OffsetDateTime) -> Result<String> {
    let to = now.replace_nanosecond(0)?;
    let from = to - time::Duration::days(q.days);
    Ok(format!(
        "/teams/{team}/usage/query?from={}&to={}&groupBy={}&detail=cost",
        from.format(&Rfc3339)?,
        to.format(&Rfc3339)?,
        q.group
    ))
}

pub(super) fn load(api: &Workspace, team: &str, q: Usage) -> Result<Value> {
    if q.metric == "Limits" {
        let data = api.get(&format!("/teams/{team}/agent-runtimes/quota"))?;
        ensure!(data["quotas"].is_array(), "Missing usage limits");
        return Ok(data);
    }
    let data = api.get(&usage_path(team, q, OffsetDateTime::now_utc())?)?;
    ensure!(data["rows"].is_array(), "Missing usage report");
    Ok(data)
}

fn measure(row: &Value, cost: bool) -> Option<f64> {
    if cost {
        row["priced"]["total"]
            .as_f64()
            .or_else(|| row["costUsd"].as_f64())
    } else {
        row["totalTokens"].as_f64()
    }
}

fn amount(number: Option<f64>, cost: bool) -> String {
    match number {
        None => tr("Unknown").to_owned(),
        Some(n) if cost && n > 0. && n < 0.01 => "< $0.01".into(),
        Some(n) if cost => format!("${n:.2}"),
        Some(n) => format!("{n:.0}"),
    }
}

fn limits(mut pane: El, data: &Value, p: &Palette) -> El {
    let quotas = list(data, "quotas");
    if quotas.is_empty() {
        return pane.child(hint(p, "No usage limits available."));
    }
    for quota in quotas {
        let mut card = panel()
            .border(1., p.line)
            .radius(12.)
            .padding(14.)
            .child(item(string(&quota["provider"]), string(&quota["plan"]), p));
        if quota["available"] != true || list(quota, "windows").is_empty() {
            card = card.child(hint(
                p,
                if quota["offline"] == true {
                    "Offline"
                } else {
                    "Unknown"
                },
            ));
        }
        for w in list(quota, "windows") {
            let resets = string(&w["resetsAt"])
                .get(..16)
                .unwrap_or_default()
                .replace('T', " ");
            let fraction = w["usedPercent"]
                .as_f64()
                .unwrap_or_default()
                .clamp(0., 100.);
            let detail = if resets.is_empty() {
                String::new()
            } else {
                format!("{} {resets} UTC", tr("Resets"))
            };
            card = card
                .child(item(string(&w["label"]), &detail, p).child(label(
                    &format!("{fraction:.0}%"),
                    13.,
                    500.,
                    p.ink,
                )))
                .child(meter(p, fraction / 100.));
        }
        pane = pane.child(card);
    }
    pane
}

fn meter(p: &Palette, fraction: f64) -> El {
    row()
        .h(5.)
        .w_full()
        .radius(3.)
        .fill(p.hover)
        .a11y_hidden()
        .child(
            rune::el()
                .h(5.)
                .w_frac(fraction.clamp(0., 1.) as f32)
                .radius(3.)
                .fill(p.active),
        )
}

pub(super) fn render(s: &State, p: &Palette) -> El {
    let area = &s.account.sections;
    let q = area.query.usage;
    let mut metrics = row().w_full().flex_wrap().gap(4.);
    for name in ["Cost", "Tokens", "Limits"] {
        metrics = metrics.child(tab(p, name, q.metric == name, move |s| {
            let current = &mut s.account.sections.query.usage;
            let query = current.metric == "Limits" || name == "Limits";
            current.metric = name;
            if query {
                s.load_section(false);
            }
        }));
    }
    let mut pane = panel().child(metrics);
    if q.metric == "Limits" {
        return limits(pane, &area.data, p);
    }
    let mut periods = row().w_full().flex_wrap().gap(4.);
    for (days, title) in [
        (1, "Past 24h"),
        (7, "7 days"),
        (30, "30 days"),
        (90, "90 days"),
    ] {
        periods = periods.child(tab(p, title, q.days == days, move |s| {
            s.account.sections.query.usage.days = days;
            s.load_section(false);
        }));
    }
    let mut groups = row().w_full().flex_wrap().gap(4.);
    for (key, title) in [
        ("provider", "Provider"),
        ("model", "Model"),
        ("computer", "Computer"),
        ("member", "Member"),
        ("bot", "Bot"),
    ] {
        groups = groups.child(tab(p, title, q.group == key, move |s| {
            s.account.sections.query.usage.group = key;
            s.load_section(false);
        }));
    }
    pane = pane.child(periods).child(groups);
    let mut records: Vec<_> = list(&area.data, "rows").iter().collect();
    if records.is_empty() {
        return pane.child(hint(p, "No usage in this period."));
    }
    let cost = q.metric == "Cost";
    let total: Option<f64> = records.iter().map(|r| measure(r, cost)).sum();
    pane = pane.child(item(tr("Total"), tr(q.metric), p).child(label(
        &amount(total, cost),
        24.,
        600.,
        p.ink,
    )));
    records.sort_by(|a, b| {
        measure(b, cost)
            .unwrap_or_default()
            .total_cmp(&measure(a, cost).unwrap_or_default())
    });
    for record in records {
        let key = string(&record["keys"][q.group]);
        let name = area.data["names"][q.group][key]
            .as_str()
            .unwrap_or_else(|| {
                if !key.is_empty() && matches!(q.group, "model" | "provider") {
                    key
                } else {
                    tr("Unknown")
                }
            });
        let value = measure(record, cost);
        let detail = format!(
            "{} {} · {} {}",
            tr("Input"),
            amount(record["inputTokens"].as_f64(), false),
            tr("Output"),
            amount(record["outputTokens"].as_f64(), false)
        );
        pane =
            pane.child(item(name, &detail, p).child(label(&amount(value, cost), 14., 500., p.ink)));
        if let (Some(value), Some(total)) = (value, total)
            && total > 0.
        {
            pane = pane.child(meter(p, value / total));
        }
    }
    pane
}

#[test]
fn usage_preserves_unknown_prices_and_the_requested_range() {
    assert_eq!(measure(&json!({"totalTokens":12}), true), None);
    assert_eq!(measure(&json!({"costUsd":0}), true), Some(0.));
    assert_eq!(
        measure(&json!({"priced":{"total":1.2},"costUsd":0.9}), true),
        Some(1.2)
    );
    let now = OffsetDateTime::from_unix_timestamp(86400 * 30).unwrap();
    let path = usage_path("team", Usage::default(), now).unwrap();
    assert!(path.contains("from=1970-01-01T00:00:00Z&to=1970-01-31T00:00:00Z"));
}
