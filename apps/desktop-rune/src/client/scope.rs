//! A scope belongs to one connection, signed-in account and selected team.
//! Changing any of them retires the entire scope, including cloned clients.
use anyhow::{Result, ensure};
use serde_json::Value;
use std::{
    collections::VecDeque,
    net::{Shutdown, TcpStream},
    sync::{Arc, Mutex, Weak},
    time::{Duration, Instant},
};
use tokio_util::sync::CancellationToken;

const FRESH: Duration = Duration::from_secs(30);
const MAX_BYTES: usize = 12 * 1024 * 1024;
const MAX_THREADS: usize = 5;

struct Snapshot {
    path: String,
    saved: Instant,
    data: Arc<[u8]>,
}

impl Snapshot {
    fn fresh(&self, now: Instant) -> bool {
        now.saturating_duration_since(self.saved) < FRESH
    }

    fn thread(&self) -> bool {
        self.path.starts_with("/agent/conversations/")
    }
}

#[derive(Default)]
struct Resources {
    revision: u64,
    snapshots: VecDeque<Snapshot>,
    sockets: Vec<Weak<TcpStream>>,
}

#[derive(Default)]
pub(super) struct Scope {
    pub owner: String,
    pub team: String,
    pub stop: CancellationToken,
    resources: Mutex<Resources>,
}

impl Scope {
    pub fn new(owner: &str, team: &str) -> Self {
        Self {
            owner: owner.into(),
            team: team.into(),
            ..Default::default()
        }
    }

    pub fn check(&self) -> Result<()> {
        ensure!(!self.stop.is_cancelled(), "Workspace changed");
        Ok(())
    }

    pub fn cancel(&self) -> bool {
        let mut resources = self.resources.lock().unwrap();
        if self.stop.is_cancelled() {
            return false;
        }
        self.stop.cancel();
        resources.snapshots.clear();
        for socket in resources.sockets.drain(..).filter_map(|s| s.upgrade()) {
            let _ = socket.shutdown(Shutdown::Both);
        }
        true
    }

    // Closing the descriptor interrupts a blocked TLS handshake or read as well
    // as preventing a detached terminal from sending more input.
    pub fn register(&self, tcp: &TcpStream) -> Result<Arc<TcpStream>> {
        let mut resources = self.resources.lock().unwrap();
        self.check()?;
        let shutdown = Arc::new(tcp.try_clone()?);
        resources.sockets.retain(|s| s.strong_count() != 0);
        resources.sockets.push(Arc::downgrade(&shutdown));
        Ok(shutdown)
    }

    pub fn invalidate(&self) {
        let mut resources = self.resources.lock().unwrap();
        resources.revision += 1;
        resources.snapshots.clear();
    }

    pub fn fresh(&self, path: &str) -> bool {
        self.resources
            .lock()
            .unwrap()
            .snapshots
            .iter()
            .any(|entry| entry.path == path && entry.fresh(Instant::now()))
    }

    // Only the two conversation lists and explicitly opened threads are cached.
    // Polls, admission checks, queue state and authentication always read through.
    pub fn snapshot(&self, path: &str, read: impl FnOnce() -> Result<Value>) -> Result<Value> {
        let (revision, cached) = {
            let mut resources = self.resources.lock().unwrap();
            self.check()?;
            let now = Instant::now();
            let entries = &mut resources.snapshots;
            entries.retain(|entry| entry.fresh(now));
            let cached = entries
                .iter()
                .position(|entry| entry.path == path)
                .map(|i| {
                    let entry = entries.remove(i).unwrap();
                    let data = entry.data.clone();
                    entries.push_back(entry);
                    data
                });
            (resources.revision, cached)
        };
        // Keep decoding out of the lock so a window change can cancel promptly.
        let (value, data) = if let Some(bytes) = cached {
            (serde_json::from_slice(&bytes)?, None)
        } else {
            let value = read()?;
            let bytes = serde_json::to_vec(&value)?;
            let data = (bytes.len() <= MAX_BYTES).then(|| Arc::<[u8]>::from(bytes));
            (value, data)
        };
        let mut resources = self.resources.lock().unwrap();
        self.check()?;
        ensure!(resources.revision == revision, "Workspace data changed");
        if let Some(data) = data {
            let entries = &mut resources.snapshots;
            entries.retain(|entry| entry.path != path);
            entries.push_back(Snapshot {
                path: path.into(),
                data,
                saved: Instant::now(),
            });
            if entries.iter().filter(|s| s.thread()).count() > MAX_THREADS {
                let oldest = entries.iter().position(Snapshot::thread).unwrap();
                entries.remove(oldest);
            }
            while entries.iter().map(|s| s.data.len()).sum::<usize>() > MAX_BYTES {
                entries.pop_front();
            }
        }
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_snapshot_stales_at_thirty_seconds_without_extending_on_access() -> Result<()> {
        let scope = Scope::new("owner", "team");
        let path = "/agent/conversations/one?teamId=team";
        scope.snapshot(path, || Ok(json!({"title":"first"})))?;
        let saved = scope.resources.lock().unwrap().snapshots[0].saved;
        let hit = scope.snapshot(path, || panic!("Cached read reached the network"))?;
        assert_eq!(hit["title"], "first");
        let mut resources = scope.resources.lock().unwrap();
        let entry = &mut resources.snapshots[0];
        assert_eq!(entry.saved, saved);
        assert!(entry.fresh(saved + Duration::from_millis(29_999)));
        assert!(!entry.fresh(saved + Duration::from_secs(30)));
        entry.saved -= Duration::from_secs(30);
        drop(resources);
        assert!(!scope.fresh(path));
        assert_eq!(scope.snapshot(path, || Ok(json!("updated")))?, "updated");
        Ok(())
    }

    #[test]
    fn a_late_read_cannot_overwrite_or_return_a_snapshot_after_a_write_or_switch() -> Result<()> {
        let scope = Scope::new("first", "team");
        let path = "/agent/conversations/chat?teamId=team";
        let late = scope.snapshot(path, || {
            scope.invalidate();
            scope.snapshot(path, || Ok(json!("new")))?;
            Ok(json!("old"))
        });
        assert!(late.is_err());
        assert_eq!(scope.snapshot(path, || unreachable!())?, "new");
        let retired = scope.snapshot("/agent/conversations?teamId=team", || {
            scope.cancel();
            Ok(json!("private"))
        });
        assert!(retired.is_err());
        assert!(scope.resources.lock().unwrap().snapshots.is_empty());
        assert!(scope.snapshot(path, || unreachable!()).is_err());
        Ok(())
    }

    #[test]
    fn least_recent_thread_is_evicted_before_the_active_lists() -> Result<()> {
        let scope = Scope::new("owner", "team");
        let thread = |i| format!("/agent/conversations/{i}?teamId=team");
        let list = "/agent/conversations?teamId=team";
        scope.snapshot(list, || Ok(json!([])))?;
        for i in 0..MAX_THREADS {
            scope.snapshot(&thread(i), || Ok(json!(i)))?;
        }
        scope.snapshot(&thread(0), || unreachable!())?;
        scope.snapshot(&thread(MAX_THREADS), || Ok(json!(MAX_THREADS)))?;
        assert!(scope.fresh(list));
        assert!(scope.fresh(&thread(0)));
        assert!(!scope.fresh(&thread(1)));
        Ok(())
    }
}
