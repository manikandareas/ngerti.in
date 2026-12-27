//! Reconnectable Project terminals. Only the operator protocol can provide
//! the private binding. Each socket still owns its own input lease.
use super::{native, Output, PtyCommand, PtyFrame, FRAME_METHOD};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    sync::{Arc, LazyLock, Weak},
    time::Duration,
};
use tokio::sync::mpsc::{self, UnboundedSender};

const MAX_FRAMES: usize = 256;
const MAX_BYTES: usize = 512 * 1024;
const WINDOW: u64 = 8;
type Shared = Arc<Mutex<Session>>;
// None reserves an id and one capacity slot during synchronous PTY setup.
static SESSIONS: LazyLock<Mutex<HashMap<String, Option<Shared>>>> = LazyLock::new(Default::default);

#[derive(Default)]
pub(super) struct Leases {
    active: HashMap<String, (Weak<Mutex<Session>>, UnboundedSender<String>)>,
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
    input: Option<mpsc::Sender<PtyCommand>>,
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
        let start = if self
            .replay
            .back()
            .is_none_or(|(last, _)| *last <= reader.sent)
        {
            self.replay.len()
        } else if let Some((first, _)) = self.replay.front() {
            let next = reader.sent.saturating_add(1);
            let idx = next.saturating_sub(*first) as usize;
            if self.replay.get(idx).is_some_and(|(seq, _)| *seq == next) {
                idx
            } else {
                self.replay.partition_point(|(seq, _)| *seq <= reader.sent)
            }
        } else {
            0
        };
        for (seq, frame) in self.replay.range(start..) {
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
        self.active
            .get(id)
            .is_some_and(|(weak, _)| weak.strong_count() > 0)
    }

    pub fn request(
        &mut self,
        method: &str,
        id: &str,
        params: &Value,
        socket: UnboundedSender<String>,
    ) -> Result<Value, String> {
        self.active.retain(|_, (weak, _)| weak.strong_count() > 0);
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
                            let Some(s) = v.as_ref().and_then(|shared| shared.try_lock()) else {
                                return false;
                            };
                            s.exit.is_some() && s.reader.is_none()
                        })
                        .map(|(k, _)| k.to_string());
                    if let Some(key) = expired {
                        registry.remove(&key);
                    } else {
                        return Err("Too many terminals".into());
                    }
                }
                registry.insert(id.into(), None);
                drop(registry);
                let (tx, mut rx) = mpsc::unbounded_channel();
                let input = native::start(id, params, Output::Replay(tx)).map_err(|_| {
                    SESSIONS.lock().remove(id);
                    "Could not start terminal"
                })?;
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

                let owner = shared.clone();
                let key = id.to_string();
                tokio::spawn(async move {
                    while let Some(frame) = rx.recv().await {
                        match frame {
                            PtyFrame::Exit(json) => {
                                let mut state = owner.lock();
                                state.exit = Some(json);
                                state.input = None;
                                state.flush();
                                break;
                            }
                            PtyFrame::Data { sequence, json } => {
                                let input = {
                                    let mut state = owner.lock();
                                    state.push(sequence, json);
                                    state.input.clone()
                                };
                                if let Some(input) = input {
                                    let _ = input.send(PtyCommand::Ack(sequence)).await;
                                }
                            }
                        }
                    }
                    // Preserve the last output briefly for a detached process that
                    // finished between the disconnect and the next attach.
                    tokio::time::sleep(Duration::from_secs(120)).await;
                    let mut registry = SESSIONS.lock();
                    if registry
                        .get(&key)
                        .and_then(Option::as_ref)
                        .is_some_and(|s| Arc::ptr_eq(s, &owner))
                    {
                        registry.remove(&key);
                    }
                });
                shared
            } else {
                let Some(Some(existing)) = registry.get(id) else {
                    return Ok(json!({"expired":true}));
                };
                let existing = existing.clone();
                drop(registry);
                existing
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
            if method.ends_with("/start") {
                SESSIONS.lock().insert(id.into(), Some(shared.clone()));
            }
            if after > state.sequence {
                return Err("Invalid terminal position".into());
            }
            state.reader = Some(Reader {
                socket: socket.clone(),
                sent: after,
                acknowledged: after,
            });
            self.active
                .insert(id.into(), (Arc::downgrade(&shared), socket));
            state.flush();
            return Ok(
                json!({"started":true,"sequence":state.sequence,"exited":state.exit.is_some()}),
            );
        }
        let shared = self
            .active
            .get(id)
            .and_then(|(weak, _)| weak.upgrade())
            .ok_or("Terminal is not attached")?;
        let mut state = shared.lock();
        // A fast exit publishes the final frame and retires its reader before
        // that socket can acknowledge the preceding data. Only that bound
        // socket may harmlessly finish its own acknowledgements.
        if method.ends_with("/ack")
            && state.exit.is_some()
            && state.reader.is_none()
            && self
                .active
                .get(id)
                .is_some_and(|(_, own)| own.same_channel(&socket))
        {
            return Ok(json!({}));
        }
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
            let command = PtyCommand::parse(method, params)?;
            state
                .input
                .as_ref()
                .ok_or("Terminal has exited")?
                .try_send(command)
                .map_err(|_| "Terminal input queue is full")?;
        } else {
            return Err("Invalid terminal operation".into());
        }
        Ok(json!({}))
    }
}

impl Drop for Leases {
    fn drop(&mut self) {
        for (weak, socket) in self.active.values() {
            let Some(shared) = weak.upgrade() else {
                continue;
            };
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
