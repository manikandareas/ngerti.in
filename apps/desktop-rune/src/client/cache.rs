//! Read-through snapshots for explicit workspace reads. A new server constructs a
//! new client. A retired account/team bucket cannot be reused by late workers.
use super::*;
use std::{collections::VecDeque, sync::Mutex, time::Instant};

const FRESH: Duration = Duration::from_secs(30);
const THREADS: (usize, usize) = (5, 12 * 1024 * 1024);
const WORKSPACE: (usize, usize) = (24, 16 * 1024 * 1024);

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    Thread,
    Workspace,
}

struct Snapshot {
    key: String,
    kind: Kind,
    at: Instant,
    value: Arc<Value>,
    bytes: usize,
}

#[derive(Default)]
struct Entries {
    retired: bool,
    sockets: Vec<std::sync::Weak<TcpStream>>,
    revision: u64,
    items: VecDeque<Snapshot>,
}

impl Entries {
    fn invalidate(&mut self) {
        self.revision = self.revision.wrapping_add(1);
        self.items.clear();
    }

    fn fresh(&mut self, key: &str, now: Instant) -> Option<Arc<Value>> {
        self.items
            .retain(|e| now.saturating_duration_since(e.at) < FRESH);
        let index = self.items.iter().position(|e| e.key == key)?;
        let item = self.items.remove(index)?;
        let value = item.value.clone();
        self.items.push_front(item);
        Some(value)
    }

    fn store(&mut self, snapshot: Snapshot) {
        let kind = snapshot.kind;
        let (limit, max_bytes) = if kind == Kind::Thread {
            THREADS
        } else {
            WORKSPACE
        };
        self.items.retain(|e| e.key != snapshot.key);
        if snapshot.bytes > max_bytes || !snapshot.value["activeRun"].is_null() {
            return;
        }
        self.items.push_front(snapshot);
        let (mut count, mut bytes) = (0, 0);
        self.items.retain(|e| {
            if e.kind != kind {
                return true;
            }
            count += 1;
            bytes += e.bytes;
            count <= limit && bytes <= max_bytes
        });
    }
}

// Count retained payload without rendering a second copy of the JSON.
fn payload(value: &Value) -> usize {
    std::mem::size_of::<Value>()
        + match value {
            Value::String(text) => text.capacity(),
            Value::Array(items) => items.iter().map(payload).sum(),
            Value::Object(entries) => entries
                .iter()
                .map(|(k, v)| 32 + k.capacity() + payload(v))
                .sum(),
            _ => 0,
        }
}

pub(super) struct Scope {
    pub(super) owner: String,
    pub(super) team: String,
    entries: Mutex<Entries>,
    pub(super) stop: CancellationToken,
}

impl Scope {
    fn new(owner: &str, team: &str) -> Self {
        Self {
            owner: owner.into(),
            team: team.into(),
            entries: Mutex::default(),
            stop: CancellationToken::new(),
        }
    }

    pub(super) fn retire(&self) {
        let mut entries = self.entries.lock().unwrap();
        entries.retired = true;
        self.stop.cancel();
        for socket in entries.sockets.drain(..).filter_map(|s| s.upgrade()) {
            let _ = socket.shutdown(std::net::Shutdown::Both);
        }
        entries.invalidate();
    }

    pub(super) fn register(&self, tcp: &TcpStream) -> Result<Arc<TcpStream>> {
        let mut entries = self.entries.lock().unwrap();
        ensure!(!entries.retired, "Workspace changed");
        let shutdown = Arc::new(tcp.try_clone()?);
        entries.sockets.retain(|s| s.strong_count() != 0);
        entries.sockets.push(Arc::downgrade(&shutdown));
        Ok(shutdown)
    }

    pub(super) fn current(&self) -> bool {
        !self.entries.lock().unwrap().retired
    }

    fn read(
        &self,
        key: &str,
        kind: Kind,
        force: bool,
        load: impl FnOnce() -> Result<Value>,
    ) -> Result<Value> {
        let revision = {
            let mut entries = self.entries.lock().unwrap();
            ensure!(!entries.retired, "Workspace changed");
            if !force && let Some(hit) = entries.fresh(key, Instant::now()) {
                drop(entries);
                return Ok((*hit).clone());
            }
            if force {
                entries.items.retain(|item| item.key != key);
            }
            entries.revision
        };
        // Never hold a cache lock while fetching or cloning a conversation.
        let value = load()?;
        let snapshot = Snapshot {
            key: key.to_owned(),
            kind,
            at: Instant::now(),
            bytes: key.len() + payload(&value),
            value: Arc::new(value),
        };
        let value = snapshot.value.clone();
        {
            let mut entries = self.entries.lock().unwrap();
            ensure!(
                !entries.retired && entries.revision == revision,
                "Workspace changed"
            );
            entries.store(snapshot);
        }
        Ok(Arc::unwrap_or_clone(value))
    }
}

impl Workspace {
    pub(crate) fn for_window(&self) -> Self {
        // Keep authentication and the transport pool. The child selects and retires
        // its own cache and stream cancellation domain.
        Self {
            scope: None,
            ..self.clone()
        }
    }

    pub(crate) fn same_scope(&self, other: &Self) -> bool {
        matches!((&self.scope,&other.scope), (Some(a),Some(b)) if Arc::ptr_eq(a,b) && a.current())
    }

    pub(crate) fn clear_scope(&mut self) {
        if let Some(previous) = self.scope.take() {
            previous.retire();
        }
    }

    pub(crate) fn select_scope(&mut self, owner: &str, team: &str) {
        if self.scope.as_ref().is_some_and(|s| !s.current()) {
            return;
        }
        if self
            .scope
            .as_ref()
            .is_some_and(|s| s.owner == owner && s.team == team && s.current())
        {
            return;
        }
        self.clear_scope();
        if !owner.is_empty() && !team.is_empty() {
            self.scope = Some(Arc::new(Scope::new(owner, team)));
        }
    }

    pub(crate) fn cached_chats(&self, team: &str) -> Result<Vec<Value>> {
        let rows = self.snapshot(team, "sidebar", Kind::Workspace, false, || {
            self.chats(team).map(Value::Array)
        })?;
        match rows {
            Value::Array(rows) => Ok(rows),
            _ => bail!("Invalid conversation list"),
        }
    }

    pub(crate) fn cached_listing(&self, team: &str, path: &str) -> Result<Value> {
        let route = path.split('?').next().unwrap_or_default();
        ensure!(
            matches!(route, "/agent/boards" | "/agent/conversations")
                || route == format!("/teams/{team}/composio-connectors/catalog"),
            "Unsupported workspace listing"
        );
        self.snapshot(team, path, Kind::Workspace, false, || self.get(path))
    }

    pub(crate) fn visible_reads_fresh(&self, sid: Option<&str>, listing: Option<&str>) -> bool {
        self.scope.as_ref().is_some_and(|scope| {
            // This check runs on the UI thread. Eviction and cloning run on the reader.
            let entries = scope.entries.lock().unwrap();
            let now = Instant::now();
            let fresh = |key: &str| {
                entries
                    .items
                    .iter()
                    .any(|item| item.key == key && now.saturating_duration_since(item.at) < FRESH)
            };
            !entries.retired
                && fresh("sidebar")
                && listing.is_none_or(fresh)
                && sid.is_none_or(|sid| fresh(&format!("thread/{sid}")))
        })
    }

    pub(crate) fn invalidate_reads(&self) {
        if let Some(scope) = &self.scope {
            scope.entries.lock().unwrap().invalidate();
        }
    }

    pub(super) fn snapshot(
        &self,
        team: &str,
        key: &str,
        kind: Kind,
        force: bool,
        load: impl FnOnce() -> Result<Value>,
    ) -> Result<Value> {
        // Account bootstrap and independent probes do not populate an unscoped cache.
        let Some(scope) = &self.scope else {
            return load();
        };
        ensure!(scope.team == team, "Workspace changed");
        scope.read(key, kind, force, load)
    }
}

/// Limit retries to allowlisted JSON reads without an HTTP response. In
/// particular, event streams and authentication exchanges own their recovery.
pub(super) fn transmit<T, E>(
    method: &Method,
    path: &str,
    mut send: impl FnMut() -> std::result::Result<T, E>,
    unanswered: impl FnOnce(&E) -> bool,
) -> std::result::Result<T, E> {
    match send() {
        Err(error) if retryable(method, path) && unanswered(&error) => send(),
        response => response,
    }
}

fn retryable(method: &Method, path: &str) -> bool {
    if method != Method::GET {
        return false;
    }
    let route = path.split('?').next().unwrap_or_default();
    match route {
        "/teams"
        | "/invitations"
        | "/agent/conversations"
        | "/agent/devices"
        | "/agent/boards"
        | "/agent/memories" => true,
        _ => {
            let mut parts = route.trim_start_matches('/').split('/');
            match (parts.next(), parts.next(), parts.next(), parts.next()) {
                (Some("agent"), Some("conversations" | "memories"), Some(id), None) => {
                    !id.is_empty()
                }
                (
                    Some("teams"),
                    Some(_),
                    Some(
                        "members" | "invitations" | "instructions" | "providers" | "agent-runtimes",
                    ),
                    None,
                ) => true,
                (Some("teams"), Some(_), Some("usage"), Some("query")) => parts.next().is_none(),
                _ => false,
            }
        }
    }
}

pub(super) fn unanswered(error: &reqwest::Error) -> bool {
    use std::io::ErrorKind::*;
    if error.is_timeout() || error.status().is_some() || !error.is_request() {
        return false;
    }
    let mut source = std::error::Error::source(error);
    while let Some(cause) = source {
        if let Some(io) = cause.downcast_ref::<std::io::Error>() {
            return matches!(
                io.kind(),
                ConnectionRefused
                    | ConnectionReset
                    | ConnectionAborted
                    | NotConnected
                    | NetworkUnreachable
                    | HostUnreachable
                    | UnexpectedEof
                    | BrokenPipe
            );
        }
        source = cause.source();
    }
    // A peer can close before headers without an underlying I/O error.
    !error.is_connect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(key: &str, kind: Kind, at: Instant, bytes: usize) -> Snapshot {
        Snapshot {
            key: key.into(),
            kind,
            at,
            bytes,
            value: Arc::new(json!({"id":key})),
        }
    }

    #[test]
    fn freshness_is_not_extended_by_hits_and_each_bucket_is_bounded() {
        let mut entries = Entries::default();
        let now = Instant::now();
        entries.store(item("one", Kind::Thread, now, 4));
        assert!(
            entries
                .fresh("one", now + Duration::from_secs(29))
                .is_some()
        );
        assert!(entries.fresh("one", now + FRESH).is_none());
        for i in 0..5 {
            entries.store(item(&i.to_string(), Kind::Thread, now, 10));
        }
        assert!(entries.fresh("0", now).is_some());
        entries.store(item("5", Kind::Thread, now, 10));
        assert!(entries.fresh("1", now).is_none());
        assert!(entries.fresh("0", now).is_some());
        for i in 0..30 {
            entries.store(item(&format!("page-{i}"), Kind::Workspace, now, 10));
        }
        assert_eq!(entries.items.len(), THREADS.0 + WORKSPACE.0);
        entries.store(item("large", Kind::Thread, now, THREADS.1));
        assert_eq!(entries.items.len(), 1 + WORKSPACE.0);
        entries.store(item("unbounded", Kind::Workspace, now, WORKSPACE.1 + 1));
        assert!(entries.fresh("unbounded", now).is_none());
    }

    #[test]
    fn late_replies_cannot_repopulate_after_switch_or_write() {
        let scope = Scope::new("person", "one");
        let read = |key: &str, force| scope.read(key, Kind::Thread, force, || Ok(json!(key)));
        assert!(read("first", false).is_ok());
        assert!(
            scope
                .read("second", Kind::Thread, false, || {
                    scope.entries.lock().unwrap().invalidate();
                    Ok(json!({}))
                })
                .is_err()
        );
        assert!(scope.entries.lock().unwrap().items.is_empty());
        assert!(
            scope
                .read("first", Kind::Thread, false, || {
                    scope.retire();
                    Ok(json!({}))
                })
                .is_err()
        );
        assert!(read("third", false).is_err());
    }

    #[test]
    fn snapshots_follow_server_owner_team_and_logout() -> Result<()> {
        let connect = |origin| Workspace::connect(origin, None, "test", true);
        let mut api = connect("https://a.example.test")?;
        let mut other = connect("https://b.example.test")?;
        api.select_scope("owner", "one");
        other.select_scope("owner", "one");
        let seed = |api: &Workspace, text: &str| {
            api.snapshot("one", "sidebar", Kind::Workspace, false, || Ok(json!(text)))
        };
        assert_eq!(seed(&api, "first")?, "first");
        assert_eq!(seed(&api, "cached")?, "first");
        assert_eq!(seed(&other, "second")?, "second");
        let stale = api.clone();
        api.select_scope("owner", "two");
        assert!(seed(&stale, "stale").is_err());
        assert!(seed(&api, "wrong-team").is_err());
        api.select_scope("owner", "one");
        assert_eq!(seed(&api, "returned")?, "returned");
        let stale = api.clone();
        api.select_scope("guest", "one");
        assert!(seed(&stale, "stale").is_err());
        assert_eq!(seed(&api, "another account")?, "another account");
        api.invalidate_reads();
        assert_eq!(seed(&api, "after mutation")?, "after mutation");
        let stale = api.clone();
        api.clear_scope();
        assert!(seed(&stale, "late worker").is_err());
        assert!(!api.visible_reads_fresh(None, None));
        assert!(other.visible_reads_fresh(None, None));
        Ok(())
    }

    #[test]
    fn active_runs_and_failed_reads_never_become_navigation_snapshots() -> Result<()> {
        let scope = Scope::new("owner", "one");
        scope.read("task", Kind::Thread, false, || {
            Ok(json!({"activeRun":{"streamId":"live"}}))
        })?;
        assert!(scope.entries.lock().unwrap().items.is_empty());
        assert!(
            scope
                .read("task", Kind::Thread, false, || bail!("offline"))
                .is_err()
        );
        assert!(scope.entries.lock().unwrap().items.is_empty());
        scope.read("task", Kind::Thread, false, || Ok(json!("settled")))?;
        assert_eq!(
            scope.read("task", Kind::Thread, true, || Ok(json!("fresh")))?,
            "fresh"
        );
        assert_eq!(
            scope.read("task", Kind::Thread, false, || bail!("unexpected fetch"))?,
            "fresh"
        );
        Ok(())
    }

    #[test]
    fn only_an_unanswered_read_gets_a_second_attempt() {
        let attempts = |method, path, unanswered| {
            let mut calls = 0;
            let result: std::result::Result<(), ()> = transmit(
                &method,
                path,
                || {
                    calls += 1;
                    Err(())
                },
                |_| unanswered,
            );
            assert!(result.is_err());
            calls
        };
        assert_eq!(attempts(Method::GET, "/teams", true), 2);
        assert_eq!(attempts(Method::GET, "/teams", false), 1);
        assert_eq!(attempts(Method::POST, "/teams", true), 1);
        assert_eq!(attempts(Method::GET, "/teams/t/agent-changes", true), 1);
    }

    #[test]
    fn no_replay_of_mutations_streams_or_credentials() {
        for verb in [Method::DELETE, Method::POST, Method::PUT, Method::PATCH] {
            assert!(!retryable(&verb, "/agent/conversations"));
        }
        for path in [
            "/teams/a/agent-changes",
            "/agent/chat",
            "/auth/me",
            "/auth/sessions",
            "/auth/mfa",
            "/teams/a/file-transfers",
            "/agent/conversations/a/stop",
        ] {
            assert!(!retryable(&Method::GET, path));
        }
        assert!(retryable(
            &Method::GET,
            "/agent/conversations/one?teamId=t&tail=60"
        ));
    }
}
