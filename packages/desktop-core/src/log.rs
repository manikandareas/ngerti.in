use regex::Regex;
use serde_json::{Value, json};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::Path,
    sync::LazyLock,
    time::Duration,
};

use tokio::sync::{mpsc, oneshot};

struct Entry {
    event: String,
    detail: Value,
    written: Option<oneshot::Sender<()>>,
}

#[derive(Clone)]
pub struct Log(mpsc::Sender<Entry>);

impl Log {
    pub fn new(home: &Path, secrets: Vec<String>) -> Self {
        let path = home.join("tauri.log");
        let (sender, mut receiver) = mpsc::channel::<Entry>(128);
        std::thread::spawn(move || {
            while let Some(Entry {
                event,
                detail,
                written,
            }) = receiver.blocking_recv()
            {
                if fs::metadata(&path).is_ok_and(|m| m.len() > 2_000_000) {
                    let _ = fs::rename(&path, path.with_extension("log.previous"));
                }
                let detail = redact(detail, &secrets);
                let detail: String = detail.to_string().chars().take(8000).collect();
                let line = json!({"at": chrono::Utc::now().to_rfc3339(), "event": event, "detail": detail});
                let mut options = OpenOptions::new();
                options.create(true).append(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    options.mode(0o600);
                }
                // Encode before writing so readers see one complete JSON line.
                if options
                    .open(&path)
                    .and_then(|mut file| file.write_all(format!("{line}\n").as_bytes()))
                    .is_ok()
                    && let Some(done) = written
                {
                    let _ = done.send(());
                }
            }
        });
        Self(sender)
    }

    pub fn event(&self, event: &str, detail: impl Into<Value>) {
        let _ = self.0.try_send(Entry {
            event: event.to_string(),
            detail: detail.into(),
            written: None,
        });
    }

    // app.exit can terminate the writer halfway through the final record.
    // Drain the queue up to this event before allowing exit or restart, but
    // never let a full queue or stalled disk keep the application running.
    pub async fn stopped(&self) {
        let (done, written) = oneshot::channel();
        let _ = tokio::time::timeout(Duration::from_secs(1), async {
            let entry = Entry {
                event: "desktop.stopped".into(),
                detail: json!({}),
                written: Some(done),
            };
            if self.0.send(entry).await.is_ok() {
                let _ = written.await;
            }
        })
        .await;
    }
}

fn redact(value: Value, secrets: &[String]) -> Value {
    static KEYS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new("(?i)token|password|secret|api.?key|authorization|cookie").unwrap()
    });
    static BEARER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#"(?i)Bearer\s+[^\s"\\]+"#).unwrap());
    match value {
        Value::Object(values) => Value::Object(
            values
                .into_iter()
                .map(|(key, value)| {
                    let value = if KEYS.is_match(&key) {
                        json!("[redacted]")
                    } else {
                        redact(value, secrets)
                    };
                    (key, value)
                })
                .collect(),
        ),
        Value::Array(values) => {
            Value::Array(values.into_iter().map(|v| redact(v, secrets)).collect())
        }
        Value::String(mut text) => {
            for secret in secrets.iter().filter(|s| s.len() > 7) {
                text = text.replace(secret, "[redacted]");
            }
            Value::String(BEARER.replace_all(&text, "Bearer [redacted]").into_owned())
        }
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn orderly_exit_writes_a_complete_last_record_after_queued_events() {
        let dir = tempfile::tempdir().unwrap();
        let log = Log::new(dir.path(), vec!["test-secret".into()]);
        log.event("desktop.started", json!({"message":"test-secret"}));
        for _ in 0..256 {
            log.event("desktop.busy", json!({}));
        }
        log.stopped().await;
        let text = fs::read_to_string(dir.path().join("tauri.log")).unwrap();
        assert!(text.ends_with('\n'));
        assert!(!text.contains("test-secret"));
        let events: Vec<Value> = text
            .lines()
            .map(|s| serde_json::from_str(s).unwrap())
            .collect();
        assert_eq!(events.first().unwrap()["event"], "desktop.started");
        assert_eq!(events.last().unwrap()["event"], "desktop.stopped");
    }

    #[tokio::test]
    async fn a_stalled_writer_cannot_hold_exit_indefinitely() {
        let (tx, _blocked) = mpsc::channel(1);
        let log = Log(tx);
        log.event("desktop.started", json!({}));
        tokio::time::timeout(Duration::from_secs(3), log.stopped())
            .await
            .unwrap();
    }

    #[test]
    fn redacts_backend_credentials_without_losing_status() {
        let value = redact(
            json!({"status":"ready", "nested":{"api_key":"private"},
            "message":"Bearer generated-token and known-secret"}),
            &["known-secret".into()],
        );
        assert_eq!(value["status"], "ready");
        assert_eq!(value["nested"]["api_key"], "[redacted]");
        assert_eq!(value["message"], "Bearer [redacted] and [redacted]");
    }
}
