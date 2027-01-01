//! Runtime-owned blocking requests and decisions. Backend replicas are RPC brokers only.
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Default)]
pub struct SessionRequests(
    Mutex<HashMap<String, HashMap<String, Value>>>,
    Mutex<HashSet<String>>,
);
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

// Keep the wait readable after its decision window closes. The polling server
// must distinguish a timeout from a runtime restart, and retain a timely answer.
fn pending(record: &Value) -> bool {
    record["decision"].is_null()
        && record["permissionDeadlineMs"]
            .as_u64()
            .is_none_or(|deadline| now_ms() < deadline)
}

fn live_control(wait: &Value) -> bool {
    wait["kind"] == "authorization-rule" && wait["liveControl"] == true
}

impl SessionRequests {
    pub fn open(&self, session: &str) {
        let _records = self.0.lock().unwrap_or_else(|e| e.into_inner());
        self.1
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(session);
    }
    pub fn cancel_pending(&self, session: &str) {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        self.1
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(session.into());
        if let Some(requests) = all.get_mut(session) {
            for record in requests.values_mut().filter(|r| pending(r)) {
                record["decision"] = json!({"kind":record["wait"]["kind"],"resolvedAt":now_ms(),"payload":{"approved":false,"decision":"rejected","cancelled":true,"reason":"runtime_cancelled"}});
            }
        }
    }

    pub fn pending(&self, session: &str) -> Vec<Value> {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let Some(requests) = all.get_mut(session) else {
            return vec![];
        };
        requests.retain(|_, r| r["expiresAt"].as_u64().unwrap_or(0) > now_ms());
        requests
            .values()
            .filter(|r| pending(r))
            .map(|r| r["wait"].clone())
            .collect()
    }

    pub fn handle(&self, session: &str, params: &Value) -> Result<Value, String> {
        let operation = params["operation"].as_str().ok_or("Missing operation")?;
        let user = params["userId"]
            .as_str()
            .filter(|u| !u.is_empty() && u.len() <= 128)
            .ok_or("Invalid userId")?;
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if operation == "register"
            && self
                .1
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .contains(session)
        {
            return Err("Runtime request owner was cancelled".into());
        }
        all.retain(|_, requests| {
            requests.retain(|_, r| r["expiresAt"].as_u64().unwrap_or(0) > now_ms());
            !requests.is_empty()
        });
        if !all.contains_key(session) && operation != "register" {
            return match operation {
                "list" => Ok(json!({"waits":[]})),
                "read" => Ok(json!({"wait":null,"decision":null})),
                "resolve" => Ok(json!({"resolved":false})),
                "expire" => Ok(json!({"ok":true})),
                _ => Err("Unknown request operation".into()),
            };
        }
        if !all.contains_key(session) && all.len() >= 4096 {
            return Err("Runtime request capacity reached".into());
        }
        let requests = all.entry(session.into()).or_default();
        requests.retain(|_, r| r["expiresAt"].as_u64().unwrap_or(0) > now_ms());
        if operation == "list" {
            let waits: Vec<_> = requests
                .values()
                .filter(|r| r["wait"]["userId"] == user && pending(r))
                .map(|r| r["wait"].clone())
                .collect();
            return Ok(json!({"waits":waits}));
        }
        let id = params["waitId"]
            .as_str()
            .filter(|id| !id.is_empty() && id.len() <= 128)
            .ok_or("Invalid waitId")?;
        match operation {
            "register" => {
                let wait = &params["wait"];
                if wait["userId"] != user
                    || wait["waitId"] != id
                    || (wait["liveControl"] == true
                        && (!live_control(wait)
                            || !wait["createdAt"].is_u64()
                            || !wait["expiresAt"].is_u64()))
                    || !matches!(
                        wait["kind"].as_str(),
                        Some(
                            "plan"
                                | "permission-grant"
                                | "authorization-rule"
                                | "client-tool"
                                | "agent-permission"
                        )
                    )
                {
                    return Err("Invalid blocking request".into());
                }
                if let Some(existing) = requests.get(id) {
                    if ["userId", "sessionId", "kind", "ref", "liveControl"]
                        .iter()
                        .any(|key| existing["wait"][key] != wait[key])
                    {
                        return Err("Request identity conflict".into());
                    }
                    return Ok(json!({"wait":existing["wait"]}));
                }
                if requests.len() >= 256 {
                    return Err("Too many outstanding requests".into());
                }
                let now = now_ms();
                let mut record = json!({"wait":wait,"decision":null,"expiresAt":now+6*60*60*1000});
                // Both timestamps come from the server. Only the duration can
                // be applied to this computer's clock.
                if wait["kind"] == "agent-permission" || live_control(wait) {
                    if let (Some(start), Some(end)) =
                        (wait["createdAt"].as_u64(), wait["expiresAt"].as_u64())
                    {
                        record["permissionDeadlineMs"] =
                            json!(now.saturating_add(end.saturating_sub(start)));
                    }
                }
                requests.insert(id.into(), record);
                Ok(json!({"wait":wait}))
            }
            "read" => {
                let record = requests.get(id).filter(|r| r["wait"]["userId"] == user);
                Ok(record
                    .map(|r| json!({"wait":r["wait"],"decision":r["decision"]}))
                    .unwrap_or_else(|| json!({"wait":null,"decision":null})))
            }
            "resolve" => {
                let Some(record) = requests
                    .get_mut(id)
                    .filter(|r| r["wait"]["userId"] == user && pending(r))
                else {
                    return Ok(json!({"resolved":false}));
                };
                if !params["decision"].is_object()
                    || params["decision"].to_string().len() > 1_048_576
                {
                    return Err("Invalid decision".into());
                }
                let mut decision = params["decision"].clone();
                // Registration may have been delayed in transit. Check the
                // server's own deadline as well, atomically with first-wins.
                if live_control(&record["wait"]) && !decision["submittedAt"].is_u64() {
                    return Err("Missing control decision time".into());
                }
                if record["permissionDeadlineMs"].is_u64()
                    && decision["submittedAt"]
                        .as_u64()
                        .zip(record["wait"]["expiresAt"].as_u64())
                        .is_some_and(|(at, end)| at >= end)
                {
                    record["permissionDeadlineMs"] = json!(0);
                    return Ok(json!({"resolved":false}));
                }
                decision["kind"] = record["wait"]["kind"].clone();
                decision["resolvedAt"] = json!(now_ms());
                record["decision"] = decision;
                Ok(json!({"resolved":true}))
            }
            "expire" => {
                if requests
                    .get(id)
                    .is_some_and(|r| r["wait"]["userId"] == user)
                {
                    requests.remove(id);
                }
                Ok(json!({"ok":true}))
            }
            _ => Err("Unknown request operation".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permission_deadline_is_separate_from_record_retention_and_clock_skew() {
        let store = SessionRequests::default();
        let call = |args: Value| store.handle("s", &args).unwrap();
        let approve = |id: &str, end: u64, at: u64| {
            let wait = json!({"waitId":id, "userId":"u", "sessionId":"c",
                "kind":"agent-permission", "createdAt":1000, "expiresAt":end});
            call(json!({"operation":"register","userId":"u","waitId":id,"wait":wait}));
            let decision = json!({"submittedAt":at,"payload":{"decision":"approved"}});
            call(json!({"operation":"resolve","userId":"u","waitId":id,"decision":decision}))
                ["resolved"]
                == true
        };
        let read = |id: &str| call(json!({"operation":"read","userId":"u","waitId":id}));
        // The server's clock is in 1970. Its timestamps must not be compared with ours.
        assert!(approve("early", 481_000, 480_999));
        assert!(!approve("late", 481_000, 481_000));
        assert!(!approve("expired", 1000, 999));
        assert!(store.pending("s").is_empty());
        let list = call(json!({"operation":"list","userId":"u"}));
        assert_eq!(list["waits"], json!([]));
        store.cancel_pending("s");
        assert!(read("expired")["wait"].is_object());
        assert!(read("expired")["decision"].is_null());
        assert_eq!(read("early")["decision"]["payload"]["decision"], "approved");
    }

    #[test]
    fn native_control_expires_without_extending_the_original_permission() {
        let store = SessionRequests::default();
        let register = |id: &str, end: u64| {
            let wait = json!({"waitId":id, "userId":"u", "sessionId":"c",
                "kind":"authorization-rule", "liveControl":true,
                "createdAt":1000, "expiresAt":end});
            store
                .handle(
                    "s",
                    &json!({"operation":"register","userId":"u","waitId":id,"wait":wait}),
                )
                .unwrap()
        };
        let decide = |id: &str, at: Value| {
            let decision = json!({"submittedAt":at,"payload":{"decision":"approved"}});
            store.handle(
                "s",
                &json!({"operation":"resolve","userId":"u","waitId":id,"decision":decision}),
            )
        };
        register("early", 121_000);
        assert!(decide("early", Value::Null).is_err());
        assert_eq!(decide("early", json!(120_999)).unwrap()["resolved"], true);
        assert_eq!(decide("early", json!(120_999)).unwrap()["resolved"], false);
        register("late", 121_000);
        register("late", 241_000);
        assert_eq!(decide("late", json!(121_000)).unwrap()["resolved"], false);
        register("expired", 1000);
        assert_eq!(decide("expired", json!(999)).unwrap()["resolved"], false);
        assert!(store.pending("s").is_empty());
    }

    #[test]
    fn cancellation_resolves_requests_and_registration_retries_keep_the_original_identity() {
        let store = SessionRequests::default();
        let first = json!({"operation":"register","userId":"u","waitId":"w","wait":{"userId":"u","waitId":"w","sessionId":"c","kind":"client-tool","createdAt":1}});
        store.handle("s", &first).unwrap();
        let mut retry = first.clone();
        retry["wait"]["createdAt"] = json!(2);
        assert_eq!(store.handle("s", &retry).unwrap()["wait"]["createdAt"], 1);
        store.cancel_pending("s");
        assert!(
            store.handle("s", &retry).is_err(),
            "late registration cannot reopen a cancelled wait"
        );
        assert!(store.pending("s").is_empty());
        assert_eq!(
            store
                .handle("s", &json!({"operation":"read","userId":"u","waitId":"w"}))
                .unwrap()["decision"]["payload"]["cancelled"],
            true
        );
        store
            .handle("missing", &json!({"operation":"list","userId":"u"}))
            .unwrap();
        assert_eq!(
            store.0.lock().unwrap().len(),
            1,
            "reads never create session state"
        );
    }
    #[test]
    fn request_is_shared_authoritative_and_first_decision_wins() {
        let store = SessionRequests::default();
        let wait = json!({"waitId":"w","userId":"u","sessionId":"c","kind":"plan"});
        let register = json!({"operation":"register","userId":"u","waitId":"w","wait":wait});
        store.handle("s", &register).unwrap();
        assert_eq!(store.pending("s"), vec![wait]);
        let resolve = json!({"operation":"resolve","userId":"u","waitId":"w","decision":{"payload":{"approved":true}}});
        assert_eq!(store.handle("s", &resolve).unwrap()["resolved"], true);
        assert_eq!(store.handle("s", &resolve).unwrap()["resolved"], false);
        assert!(store.pending("s").is_empty());
        let read = store
            .handle("s", &json!({"operation":"read","userId":"u","waitId":"w"}))
            .unwrap();
        assert_eq!(read["decision"]["kind"], "plan");
        assert!(store
            .handle(
                "other",
                &json!({"operation":"read","userId":"u","waitId":"w"})
            )
            .unwrap()["decision"]
            .is_null());
        assert!(store
            .handle(
                "s",
                &json!({"operation":"read","userId":"other","waitId":"w"})
            )
            .unwrap()["decision"]
            .is_null());
    }
}
