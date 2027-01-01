//! Recover only reads and already identified streams. Never reconstruct the
//! original write after a connection loss, including a lost acknowledgement.
use super::*;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::Instant,
};

pub(crate) fn transport_failure(error: &anyhow::Error) -> bool {
    if let Some(request) = error.downcast_ref::<reqwest::Error>() {
        return request.status().is_none()
            && (request.is_timeout()
                || request.is_connect()
                || request.is_body()
                || request.is_request()
                || request.is_decode());
    }
    error.downcast_ref::<std::io::Error>().is_some_and(|e| {
        use std::io::ErrorKind::*;
        matches!(
            e.kind(),
            ConnectionReset
                | TimedOut
                | UnexpectedEof
                | NotConnected
                | ConnectionRefused
                | ConnectionAborted
                | BrokenPipe
                | NetworkUnreachable
                | HostUnreachable
        )
    })
}

#[derive(Default)]
struct Recovery {
    started: Option<Instant>,
    retries: u32,
}

impl Recovery {
    fn back_off(&mut self, api: &Workspace, cancelled: &AtomicBool) -> Result<()> {
        let since = self.started.get_or_insert_with(Instant::now);
        ensure!(
            since.elapsed() < Duration::from_secs(120),
            "Could not reconnect. Check delivery before trying again."
        );
        let ticks = (3 << self.retries.min(5)).min(60);
        self.retries += 1;
        for _ in 0..ticks {
            ensure!(!cancelled.load(Ordering::Acquire), "Detached");
            api.delay(Duration::from_millis(100))?;
        }
        Ok(())
    }
}

impl Workspace {
    pub(crate) fn read_with_reconnect<T>(
        &self,
        cancelled: &AtomicBool,
        mut read: impl FnMut() -> Result<T>,
        mut status: impl FnMut(bool),
    ) -> Result<T> {
        let mut recovery = Recovery::default();
        loop {
            ensure!(!cancelled.load(Ordering::Acquire), "Detached");
            match read() {
                Ok(data) => {
                    if recovery.retries != 0 {
                        status(true)
                    }
                    return Ok(data);
                }
                Err(error) if transport_failure(&error) => {
                    if recovery.retries == 0 {
                        status(false)
                    }
                    recovery.back_off(self, cancelled)?;
                }
                Err(error) => return Err(error),
            }
        }
    }

    pub fn stream_with_reconnect(
        &self,
        body: &Value,
        cancelled: &AtomicBool,
        mut event: impl FnMut(Value),
    ) -> Result<()> {
        let team = id(&body["teamId"])?;
        self.check_team(team)?;
        id(&body["id"])?;
        id(&body["streamId"])?;
        let mut offset = body["resumeFrom"].as_u64().unwrap_or(0);
        let mut first = true;
        let mut recovery = Recovery::default();
        loop {
            ensure!(!cancelled.load(Ordering::Acquire), "Detached");
            let resume = json!({"teamId":body["teamId"],"streamId":body["streamId"],"id":body["id"],"messages":[],"resume":true,"resumeFrom":offset});
            let request = if std::mem::take(&mut first) {
                body
            } else {
                &resume
            };
            let response = self
                .request("/agent/chat", Some(request))
                .and_then(|r| self.receipt(body, r));
            match response {
                Ok(Admission::Receipt(kind)) => {
                    self.check_team(team)?;
                    ensure!(!cancelled.load(Ordering::Acquire), "Detached");
                    event(json!({"type":kind}));
                    return Ok(());
                }
                Ok(Admission::Stream(r)) => {
                    let mut reader = self.read_body(r);
                    loop {
                        ensure!(!cancelled.load(Ordering::Acquire), "Detached");
                        let frame = match read_frame(&mut reader) {
                            Ok(Some(frame)) => frame,
                            Ok(None) => break,
                            Err(e) if e.is::<std::io::Error>() => break,
                            Err(e) => return Err(e),
                        };
                        self.check_team(team)?;
                        ensure!(!cancelled.load(Ordering::Acquire), "Detached");
                        offset = offset.checked_add(1).context("Invalid stream cursor")?;
                        let kind = frame["type"].as_str().unwrap_or_default();
                        if kind == "error" {
                            bail!("The run failed. Refresh the conversation.")
                        }
                        let done = matches!(
                            kind,
                            "atlas-stream-done" | "atlas-turn-complete" | "atlas-turn-paused"
                        );
                        if recovery.retries != 0 {
                            event(json!({"type":"resumed"}));
                            recovery = Recovery::default();
                        }
                        event(frame);
                        if done {
                            return Ok(());
                        }
                    }
                }
                Err(error) if transport_failure(&error) => (),
                Err(error) => return Err(error),
            }
            // An interrupted reader may also mean we just retired its account.
            // Never announce reconnection in the next workspace.
            self.check_team(team)?;
            ensure!(!cancelled.load(Ordering::Acquire), "Detached");
            if recovery.retries == 0 {
                event(json!({"type":"reconnecting"}))
            }
            recovery.back_off(self, cancelled)?;
        }
    }
}
