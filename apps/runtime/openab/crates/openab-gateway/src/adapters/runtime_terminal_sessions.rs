//! Reconnectable Project terminals. Only the operator protocol can provide
//! the private binding. Each socket still owns its own input lease.
use super::{unix, FRAME_METHOD};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    sync::{Arc, LazyLock},
    time::Duration,
};
use tokio::sync::mpsc::{self, UnboundedSender};

const MAX_FRAMES: usize = 256;
const MAX_BYTES: usize = 512 * 1024;
const WINDOW: u64 = 8;
type Shared = Arc<Mutex<Session>>;
static SESSIONS: LazyLock<Mutex<HashMap<String, Shared>>> = LazyLock::new(Default::default);

#[derive(Default)]
pub(super) struct Leases {
    active: HashMap<String, (Shared, UnboundedSender<String>)>,
}

struct Reader {
    socket: UnboundedSender<String>,
    sent: u64,
    acknowledged: u64,
}
struct Session {
    id: String,
    binding: String,
    session: String,
    cwd: String,
    input: Option<mpsc::Sender<Value>>,
    reader: Option<Reader>,
    replay: VecDeque<(u64, String)>,
    bytes: usize,
    sequence: u64,
    exit: Option<String>,
}

impl Session {
    fn flush(&mut self) {
        let Some(reader) = self.reader.as_mut() else {
            return;
        };
        if reader.sent - reader.acknowledged >= WINDOW {
            return;
        }
        if let Some((first, _)) = self.replay.front() {
            if reader.sent + 1 < *first {
                let _=reader.socket.send(json!({"jsonrpc":"2.0","method":FRAME_METHOD,"params":{
                    "terminalId":self.id,"frame":{"type":"gap","from":reader.sent+1,"through":first-1}
                }}).to_string());
                reader.sent = first - 1;
                reader.acknowledged = first - 1;
            }
        }
        for (seq, frame) in &self.replay {
            if *seq <= reader.sent {
                continue;
            }
            if reader.sent - reader.acknowledged >= WINDOW {
                return;
            }
            if reader.socket.send(frame.clone()).is_err() {
                self.reader = None;
                return;
            }
            reader.sent = *seq;
        }
        if let Some(exit) = &self.exit {
            let _ = reader.socket.send(exit.clone());
            self.reader = None;
        }
    }

    fn push(&mut self, sequence: u64, frame: String) {
        self.sequence = sequence;
        self.bytes += frame.len();
        self.replay.push_back((sequence, frame));
        while self.replay.len() > MAX_FRAMES || self.bytes > MAX_BYTES {
            if let Some((_, frame)) = self.replay.pop_front() {
                self.bytes -= frame.len();
            }
        }
        self.flush();
    }
}

impl Leases {
    pub fn owns(&self, id: &str) -> bool {
        self.active.contains_key(id)
    }

    pub fn request(
        &mut self,
        method: &str,
        id: &str,
        params: &Value,
        socket: UnboundedSender<String>,
    ) -> Result<Value, String> {
        if method.ends_with("/start") || method.ends_with("/attach") {
            let binding = params["binding"]
                .as_str()
                .filter(|v| (32..=128).contains(&v.len()))
                .ok_or("Missing terminal binding")?;
            let session = params["sessionId"].as_str().ok_or("Missing session")?;
            let cwd = params["cwd"].as_str().ok_or("Missing terminal cwd")?;
            let mut registry = SESSIONS.lock();
            let shared = if method.ends_with("/start") {
                if registry.contains_key(id) {
                    return Err("Terminal already exists".into());
                }
                if registry.len() >= 64 {
                    let expired = registry
                        .iter()
                        .find(|(_, v)| {
                            let s = v.lock();
                            s.exit.is_some() && s.reader.is_none()
                        })
                        .map(|(k, _)| k.to_string());
                    if let Some(key) = expired {
                        registry.remove(&key);
                    } else {
                        return Err("Too many terminals".into());
                    }
                }
                let (tx, mut rx) = mpsc::unbounded_channel();
                let input = unix::start(id, params, tx).map_err(|_| "Could not start terminal")?;
                let shared = Arc::new(Mutex::new(Session {
                    id: id.into(),
                    binding: binding.into(),
                    session: session.into(),
                    cwd: cwd.into(),
                    reader: None,
                    input: Some(input),
                    replay: VecDeque::new(),
                    bytes: 0,
                    sequence: 0,
                    exit: None,
                }));
                registry.insert(id.into(), shared.clone());
                let owner = shared.clone();
                let key = id.to_string();
                tokio::spawn(async move {
                    while let Some(message) = rx.recv().await {
                        let Ok(value) = serde_json::from_str::<Value>(&message) else {
                            continue;
                        };
                        let frame = &value["params"]["frame"];
                        if frame["type"] == "exit" {
                            let mut state = owner.lock();
                            state.exit = Some(message);
                            state.input = None;
                            state.flush();
                            break;
                        }
                        if let Some(sequence) = frame["sequence"].as_u64() {
                            let input = {
                                let mut state = owner.lock();
                                state.push(sequence, message);
                                state.input.clone()
                            };
                            if let Some(input) = input {
                                let _ = input
                                    .send(json!({"method":"/ack","params":{"sequence":sequence}}))
                                    .await;
                            }
                        }
                    }
                    // Preserve the last output briefly for a detached process that
                    // finished between the disconnect and the next attach.
                    tokio::time::sleep(Duration::from_secs(120)).await;
                    let mut registry = SESSIONS.lock();
                    if registry.get(&key).is_some_and(|s| Arc::ptr_eq(s, &owner)) {
                        registry.remove(&key);
                    }
                });
                shared
            } else {
                let Some(existing) = registry.get(id) else {
                    return Ok(json!({"expired":true}));
                };
                existing.clone()
            };
            let mut state = shared.lock();
            if state.binding != binding || state.session != session || state.cwd != cwd {
                return Err("Terminal scope changed".into());
            }
            if state
                .reader
                .as_ref()
                .is_some_and(|reader| !reader.socket.is_closed())
            {
                return Ok(json!({"busy":true}));
            }
            let after = params["after"].as_u64().unwrap_or(0);
            if after > state.sequence {
                return Err("Invalid terminal position".into());
            }
            state.reader = Some(Reader {
                socket: socket.clone(),
                sent: after,
                acknowledged: after,
            });
            self.active.insert(id.into(), (shared.clone(), socket));
            state.flush();
            return Ok(
                json!({"started":true,"sequence":state.sequence,"exited":state.exit.is_some()}),
            );
        }
        let shared = self
            .active
            .get(id)
            .ok_or("Terminal is not attached")?
            .0
            .clone();
        let mut state = shared.lock();
        if !state
            .reader
            .as_ref()
            .is_some_and(|reader| reader.socket.same_channel(&socket))
        {
            return Err("This connection does not own terminal input".into());
        }
        if method.ends_with("/detach") {
            self.active.remove(id);
            state.reader = None;
        } else if method.ends_with("/close") {
            // Closing the final input sender requests process-group termination.
            state.input = None;
        } else if method.ends_with("/ack") {
            if let (Some(reader), Some(seq)) = (&mut state.reader, params["sequence"].as_u64()) {
                if seq > reader.acknowledged && seq <= reader.sent {
                    reader.acknowledged = seq
                }
            }
            state.flush();
        } else if method.ends_with("/resize") || method.ends_with("/input") {
            if method.ends_with("/input") && params["data"].as_str().is_none_or(|s| s.len() > 16384)
            {
                return Err("Invalid terminal input".into());
            }
            state
                .input
                .as_ref()
                .ok_or("Terminal has exited")?
                .try_send(json!({"method":method,"params":params}))
                .map_err(|_| "Terminal input queue is full")?;
        } else {
            return Err("Invalid terminal operation".into());
        }
        Ok(json!({}))
    }
}

impl Drop for Leases {
    fn drop(&mut self) {
        for (shared, socket) in self.active.values() {
            let mut state = shared.lock();
            if state
                .reader
                .as_ref()
                .is_some_and(|reader| reader.socket.same_channel(socket))
            {
                state.reader = None;
            }
        }
    }
}
