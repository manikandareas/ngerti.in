//! The public session projection is assembled inside the runtime, including gateway waits.
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Mutex, time::Instant};

struct OutputReceipt {
    origin: String,
    previous_execution: Option<String>,
    execution: Option<(String, String)>,
    text: Option<String>,
    started_at: Instant,
}

#[derive(Default)]
pub struct SessionSnapshots(
    Mutex<HashMap<String, Value>>,
    Mutex<HashMap<String, (String, u64, String)>>,
    Mutex<HashMap<String, OutputReceipt>>,
);

impl SessionSnapshots {
    pub fn clear_output_receipt(&self, channel: &str) {
        self.2
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(channel);
    }

    pub fn execution_id(&self, channel: &str) -> Option<String> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(channel)
            .and_then(|v| v["execution"]["id"].as_str())
            .map(str::to_owned)
    }

    pub fn begin_output_receipt(
        &self,
        channel: &str,
        origin: &str,
        previous_execution: Option<String>,
    ) {
        let snapshots = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let execution = snapshots.get(channel).and_then(|value| {
            let id = value["execution"]["id"].as_str()?;
            let epoch = value["epoch"].as_str()?;
            (value["execution"]["state"] == "active" && previous_execution.as_deref() != Some(id))
                .then(|| (epoch.into(), id.into()))
        });
        let mut outputs = self.2.lock().unwrap_or_else(|e| e.into_inner());
        if outputs.len() >= 64 && !outputs.contains_key(channel) {
            if let Some(oldest) = outputs
                .iter()
                .min_by_key(|(_, value)| value.started_at)
                .map(|(key, _)| key.clone())
            {
                outputs.remove(&oldest);
            }
        }
        outputs.insert(
            channel.into(),
            OutputReceipt {
                origin: origin.into(),
                previous_execution,
                execution,
                text: None,
                started_at: Instant::now(),
            },
        );
    }

    pub fn record_output_receipt(&self, channel: &str, origin: &str, text: &str) {
        if text.is_empty() || text.len() > 256 * 1024 || matches!(text, "…" | "draft") {
            return;
        }
        let mut outputs = self.2.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(output) = outputs.get_mut(channel) {
            if output.origin == origin && output.execution.is_some() && output.text.is_none() {
                output.text = Some(text.into());
            }
        }
    }

    pub fn output_receipt(&self, channel: &str, epoch: &str, execution: &str) -> Option<String> {
        let snapshots = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let snapshot = snapshots.get(channel)?;
        if snapshot["epoch"] != epoch
            || snapshot["execution"]["id"] != execution
            || snapshot["execution"]["state"] != "finished"
            || snapshot["phase"] != "idle"
        {
            return None;
        }
        let outputs = self.2.lock().unwrap_or_else(|e| e.into_inner());
        let output = outputs.get(channel)?;
        let (receipt_epoch, receipt_id) = output.execution.as_ref()?;
        (receipt_epoch == epoch && receipt_id == execution)
            .then(|| output.text.clone())
            .flatten()
    }

    pub fn should_publish(&self, channel: &str, snapshot: &Value, owner: &str) -> bool {
        let identity = (
            snapshot["epoch"].as_str().unwrap_or_default().to_string(),
            snapshot["revision"].as_u64().unwrap_or(0),
            owner.to_string(),
        );
        let mut published = self.1.lock().unwrap_or_else(|e| e.into_inner());
        if published.get(channel) == Some(&identity) {
            return false;
        }
        published.insert(channel.into(), identity);
        true
    }

    pub fn project(&self, channel: &str, provider: Value, request_pending: bool) -> Value {
        let provider_state = provider["providerState"]
            .as_str()
            .or_else(|| provider["state"].as_str())
            .unwrap_or("unknown");
        let operation = provider["operation"].as_str().unwrap_or("none");
        let tools: Vec<Value> = provider["tools"]
            .as_object()
            .map(|tools| tools.values().cloned().collect())
            .unwrap_or_default();
        let requests: Vec<Value> = provider["requests"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|request| {
                let mut request = request.clone();
                request["label"] = json!(match request["kind"].as_str() {
                    Some("plan") => "Waiting for plan approval",
                    Some("permission-grant") => "Waiting for access approval",
                    Some("authorization-rule" | "agent-permission") => "Waiting for approval",
                    Some("client-tool") => "Waiting for a tool on your device",
                    _ => "Waiting for input",
                });
                request
            })
            .collect();
        let background_tasks = provider["asyncTasks"].as_object().is_some_and(|tasks| {
            tasks.values().any(|task| {
                !matches!(
                    task["state"].as_str(),
                    Some("completed" | "failed" | "cancelled" | "stopped")
                )
            })
        });
        let executing = provider["state"] == "active";
        let automation = provider["automation"].clone();
        let resuming = automation["running"] == true;
        let resume_pending = automation["pending"]
            .as_array()
            .is_some_and(|v| !v.is_empty());
        let active_flags = provider
            .pointer("/providerDetails/activeFlags")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        // An owed continuation is not busy: a person's prompt runs first and the
        // continuation waits for the provider to go idle again.
        let busy =
            resuming || request_pending || executing || operation != "none" || !requests.is_empty();
        // A person is only ever shown as needed through a registered request: that
        // record is what clients render and answer. A relayed permission no client
        // registered (still in flight, auto-allowed, or stranded on a connection
        // that went silent) is part of the running turn, not a wait on anyone.
        // A pending request with an idle provider is either about to start or
        // being released after the provider finished. Only the previous
        // snapshot of this request can tell which: it saw the provider run.
        let ran = self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(channel)
            .is_some_and(|previous| {
                previous["requestPending"] == true
                    && (previous["phase"] == "finishing" || previous["providerState"] == "active")
            });
        let (phase, label) = if operation == "cancelling"
            || (busy && provider["gateway"]["cancelling"] == true)
        {
            ("cancelling", "Stopping…".to_string())
        } else if provider["gateway"]["configuring"].as_u64().unwrap_or(0) > 0 {
            (
                "configuring",
                "Reading or updating session settings…".to_string(),
            )
        } else if operation == "loading" {
            ("loading", "Loading the session…".to_string())
        } else if let Some(request) = requests.first() {
            (
                "waiting_for_input",
                request["label"]
                    .as_str()
                    .unwrap_or("Waiting for input")
                    .to_string(),
            )
        } else if provider["gateway"]["steering"].as_u64().unwrap_or(0) > 0 {
            ("steering", "Sending your message…".to_string())
        } else if resuming {
            (
                "resuming",
                "Continuing after a background task…".to_string(),
            )
        } else if resume_pending
            && automation["blockedOn"] == "connection"
            && !executing
            && !request_pending
        {
            (
                "resume_disconnected",
                "Automatic continuation paused: output connection lost".to_string(),
            )
        } else if resume_pending && !executing && !request_pending {
            (
                "resume_pending",
                "Waiting to continue after a background task…".to_string(),
            )
        } else if executing && !active_flags.is_empty() {
            (
                "provider_wait",
                format!(
                    "Runtime: {}",
                    active_flags
                        .iter()
                        .map(|v| v
                            .as_str()
                            .map(str::to_owned)
                            .unwrap_or_else(|| v.to_string()))
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            )
        } else if !matches!(
            provider_state,
            "idle" | "dormant" | "active" | "unknown" | "interrupted" | "systemError" | "notLoaded"
        ) {
            ("provider_state", format!("Runtime: {provider_state}"))
        } else if request_pending && !executing {
            match provider_state {
                "idle" if ran => ("finishing", "Finishing the request…".to_string()),
                "idle" => ("starting", "Starting…".to_string()),
                "interrupted" | "systemError" | "notLoaded" => (
                    "finishing",
                    "Finalizing the interrupted request…".to_string(),
                ),
                _ => ("preparing", "Preparing the session…".to_string()),
            }
        } else if executing && !tools.is_empty() {
            ("running_tools", "Running tools…".to_string())
        } else if executing {
            if provider["activity"] == "responding" {
                ("responding", "Responding…".to_string())
            } else if provider["activity"] == "thinking" {
                ("thinking", "Thinking…".to_string())
            } else {
                ("working", "Working…".to_string())
            }
        } else if operation == "prompt" {
            (
                "finishing",
                "Waiting for the runtime to finish the request…".to_string(),
            )
        } else if provider
            .pointer("/gateway/lastOutcome/error/message")
            .is_some()
        {
            // Why it failed is the turn's own notice; the agent's raw error is not for people.
            ("failed", "Request failed".to_string())
        } else if provider
            .pointer("/gateway/lastOutcome/result/stopReason")
            .and_then(Value::as_str)
            == Some("cancelled")
        {
            ("cancelled", "Stopped".to_string())
        } else if let Some(reason) = provider
            .pointer("/gateway/lastOutcome/result/stopReason")
            .and_then(Value::as_str)
            .filter(|reason| *reason != "end_turn")
        {
            (
                "stopped",
                match reason {
                    "max_tokens" => "Stopped at the output limit".to_string(),
                    "max_turn_requests" => "Stopped at the turn limit".to_string(),
                    "refusal" => "The agent declined the request".to_string(),
                    _ => format!("Stopped: {reason}"),
                },
            )
        } else if provider_state == "interrupted"
            || provider_state == "systemError"
            || provider_state == "notLoaded"
        {
            ("interrupted", "Session interrupted".to_string())
        } else if let Some(error) = automation["error"].as_str() {
            (
                "resume_failed",
                format!("Automatic continuation failed: {error}"),
            )
        } else if provider_state == "unknown" {
            ("unknown", "Runtime state is unknown".to_string())
        } else if provider_state != "idle" && provider_state != "dormant" {
            ("provider_state", format!("Runtime: {provider_state}"))
        } else if !tools.is_empty() || background_tasks {
            (
                "background_tools",
                "Background tools are still running".to_string(),
            )
        } else if provider_state == "dormant" {
            ("dormant", "Ready to start".to_string())
        } else {
            ("idle", "Ready".to_string())
        };
        let send = !busy
            && matches!(
                provider_state,
                "idle" | "dormant" | "interrupted" | "notLoaded" | "systemError"
            );
        let state = if busy {
            "active"
        } else {
            provider["state"].as_str().unwrap_or("unknown")
        };
        let mut value = json!({
            "schemaVersion": 2, "state": state, "phase": phase, "label": label,
            "providerState": provider_state, "providerEpoch": provider["epoch"],
            "operation": operation, "requestPending": request_pending,
            "providerDetails": provider["providerDetails"], "asyncTasks": provider["asyncTasks"], "automation": automation,
            "commands": provider["commands"],
            "lastOutcome": provider["gateway"]["lastOutcome"],
            "tools": tools, "requests": requests,
            "actions": {"send": send, "cancel": busy && phase != "cancelling" && phase != "configuring", "steer": provider["steeringSupported"] == true && executing && !matches!(phase, "cancelling" | "configuring" | "loading"), "reply": phase != "cancelling" && requests.iter().any(|request| request["kind"] != "client-tool")}
        });
        let mut registry = self.0.lock().unwrap_or_else(|e| e.into_inner());
        // A gateway execution identity survives observer reconnects, not a native
        // process replacement. Configuration and background tools alone do not
        // create a model turn. An unknown intermediate state is not completion.
        let native_changed = registry.get(channel).is_some_and(|previous| {
            previous["providerEpoch"].is_string()
                && value["providerEpoch"].is_string()
                && previous["providerEpoch"] != value["providerEpoch"]
        });
        let prior_execution = registry
            .get(channel)
            .filter(|_| !native_changed)
            .map(|previous| previous["execution"].clone())
            .unwrap_or(Value::Null);
        let model_active = executing
            || resuming
            || (request_pending
                && provider["gateway"]["configuring"].as_u64().unwrap_or(0) == 0
                && operation != "loading"
                && !matches!(phase, "loading" | "configuring"));
        let execution = if model_active {
            if prior_execution["state"] == "active" {
                prior_execution
            } else {
                json!({"id": uuid::Uuid::new_v4().to_string(), "state": "active"})
            }
        } else if prior_execution["state"] == "active" && !busy {
            if provider_state == "idle" {
                json!({"id":prior_execution["id"],"state":"finished"})
            } else if matches!(
                provider_state,
                "dormant" | "interrupted" | "notLoaded" | "systemError"
            ) {
                json!({"id":prior_execution["id"],"state":"interrupted"})
            } else {
                prior_execution
            }
        } else {
            prior_execution
        };
        value["execution"] = execution;
        if let Some(previous) = registry.get(channel) {
            value["epoch"] = previous["epoch"].clone();
            value["revision"] = previous["revision"].clone();
            if value != *previous {
                value["revision"] = json!(previous["revision"].as_u64().unwrap_or(0) + 1);
            }
        } else {
            value["epoch"] = json!(uuid::Uuid::new_v4().to_string());
            value["revision"] = json!(0);
        }
        if value["execution"]["state"] == "active" {
            if let (Some(epoch), Some(id)) =
                (value["epoch"].as_str(), value["execution"]["id"].as_str())
            {
                if let Some(output) = self
                    .2
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .get_mut(channel)
                {
                    if output.execution.is_none()
                        && output.previous_execution.as_deref() != Some(id)
                    {
                        output.execution = Some((epoch.into(), id.into()));
                    }
                }
            }
        }
        registry.insert(channel.to_string(), value.clone());
        value
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn output_receipt_requires_exact_admitted_origin_and_finished_execution() {
        let snapshots = SessionSnapshots::default();
        let idle = json!({"state":"idle","epoch":"native-one"});
        let active = json!({"state":"active","epoch":"native-one"});
        snapshots.project("s", idle.clone(), false);
        snapshots.begin_output_receipt("s", "turn-a", snapshots.execution_id("s"));
        let running = snapshots.project("s", active.clone(), true);
        let epoch = running["epoch"].as_str().unwrap();
        let execution = running["execution"]["id"].as_str().unwrap();
        snapshots.record_output_receipt("s", "wrong-turn", "wrong");
        snapshots.record_output_receipt("s", "turn-a", "answer");
        assert!(snapshots.output_receipt("s", epoch, execution).is_none());
        snapshots.project("s", idle.clone(), false);
        assert_eq!(
            snapshots.output_receipt("s", epoch, execution).as_deref(),
            Some("answer")
        );
        assert!(snapshots.output_receipt("s", epoch, "wrong").is_none());
        assert!(snapshots
            .output_receipt("other", epoch, execution)
            .is_none());
        snapshots.clear_output_receipt("s");
        assert!(snapshots.output_receipt("s", epoch, execution).is_none());
        snapshots.begin_output_receipt("s", "turn-b", snapshots.execution_id("s"));
        snapshots.project("s", active, true);
        snapshots.record_output_receipt("s", "turn-a", "late");
        let next = snapshots.project("s", idle, false);
        assert!(snapshots.output_receipt("s", epoch, execution).is_none());
        assert!(snapshots
            .output_receipt(
                "s",
                next["epoch"].as_str().unwrap(),
                next["execution"]["id"].as_str().unwrap()
            )
            .is_none());
    }
    #[test]
    fn execution_identity_tracks_one_model_segment_without_counting_background_or_config() {
        let snapshots = SessionSnapshots::default();
        let idle = json!({"state":"idle","epoch":"native-one"});
        assert!(snapshots.project("s", idle.clone(), false)["execution"].is_null());
        let configuring = json!({"state":"idle","epoch":"native-one","gateway":{"configuring":1}});
        assert!(snapshots.project("s", configuring, true)["execution"].is_null());
        let active = json!({"state":"active","epoch":"native-one"});
        let first = snapshots.project("s", active.clone(), false);
        let id = first["execution"]["id"].clone();
        assert_eq!(first["execution"]["state"], "active");
        assert_eq!(
            snapshots.project("s", active.clone(), false)["execution"]["id"],
            id
        );
        let unknown = json!({"state":"unknown","epoch":"native-one"});
        assert_eq!(
            snapshots.project("s", unknown, false)["execution"]["state"],
            "active"
        );
        let end = snapshots.project("s", idle.clone(), false);
        assert_eq!(end["execution"], json!({"id":id,"state":"finished"}));
        let background =
            json!({"state":"idle","epoch":"native-one","asyncTasks":{"b":{"state":"running"}}});
        assert_eq!(
            snapshots.project("s", background, false)["execution"],
            end["execution"]
        );
        let next = snapshots.project("s", active, false);
        assert_ne!(next["execution"]["id"], id);
        let replacement =
            snapshots.project("s", json!({"state":"idle","epoch":"native-two"}), false);
        assert!(replacement["execution"].is_null());
    }
    #[test]
    fn the_agents_slash_commands_reach_clients() {
        let snapshots = SessionSnapshots::default();
        let commands = json!([{"name":"review","description":"Review the diff","hint":"branch"}]);
        assert_eq!(
            snapshots.project("s", json!({"state":"idle","commands":commands}), false)["commands"],
            commands
        );
        assert_eq!(
            snapshots.project("t", json!({"state":"idle"}), false)["commands"],
            Value::Null
        );
    }
    #[test]
    fn a_cancelled_background_task_is_over() {
        let phase = |state: &str| {
            let provider = json!({"state":"idle","asyncTasks":{"t":{"id":"t","state":state}}});
            SessionSnapshots::default().project("s", provider, false)["phase"].clone()
        };
        assert_eq!(phase("running"), "background_tools");
        for over in ["completed", "failed", "cancelled", "stopped"] {
            assert_eq!(phase(over), "idle", "{over}");
        }
    }
    #[test]
    fn native_steering_capability_is_runtime_owned() {
        let snapshots = SessionSnapshots::default();
        assert_eq!(
            snapshots.project(
                "s",
                json!({"state":"active","steeringSupported":true}),
                true
            )["actions"]["steer"],
            true
        );
        for provider in [
            json!({"state":"active"}),
            json!({"state":"idle","steeringSupported":true}),
            json!({"state":"active","steeringSupported":true,"operation":"cancelling"}),
        ] {
            assert_eq!(
                snapshots.project("s", provider, true)["actions"]["steer"],
                false
            );
        }
        assert_eq!(
            snapshots.project("s", json!({"state":"idle","gateway":{"steering":1}}), true)["phase"],
            "steering"
        );
    }
    #[test]
    fn owed_continuation_does_not_block_a_person() {
        let owed = SessionSnapshots::default().project(
            "a",
            json!({"state":"idle","automation":{"pending":["task"]}}),
            false,
        );
        assert_eq!(owed["phase"], "resume_pending");
        assert_eq!(owed["actions"]["send"], true);
        let running = SessionSnapshots::default().project(
            "a",
            json!({"state":"idle","automation":{"pending":["task"],"running":true}}),
            false,
        );
        assert_eq!(running["actions"]["send"], false);
    }
    #[test]
    fn a_failed_request_is_labelled_without_the_agent_error() {
        let provider = json!({"state":"idle","gateway":{"lastOutcome":{"error":{
            "code":-32603,"message":"Internal error: You've hit your usage limit"}}}});
        let snapshot = SessionSnapshots::default().project("s", provider, false);
        assert_eq!(snapshot["phase"], "failed");
        assert_eq!(snapshot["label"], "Request failed");
    }

    #[test]
    fn a_successful_request_is_not_labelled_failed() {
        // The gateway records every finished prompt as {result, error}; a success has a null error.
        let provider = json!({"state":"idle","gateway":{"lastOutcome":{
            "result":{"stopReason":"end_turn"},"error":null}}});
        let snapshot = SessionSnapshots::default().project("s", provider, false);
        assert_ne!(snapshot["phase"], "failed");
        assert_ne!(snapshot["label"], "Request failed");
    }

    #[test]
    fn gateway_wait_is_visible_even_after_provider_idle() {
        let states = SessionSnapshots::default();
        let pending = states.project("a", json!({"state":"idle"}), true);
        assert_eq!(pending["phase"], "starting");
        assert_eq!(pending["actions"]["send"], false);
        states.project("a", json!({"state":"active"}), true);
        let finishing = states.project("a", json!({"state":"idle"}), true);
        assert_eq!(finishing["phase"], "finishing");
        assert_eq!(finishing["actions"]["send"], false);
        let done = states.project("a", json!({"state":"idle"}), false);
        assert_eq!(done["actions"]["send"], true);
        assert_eq!(done["epoch"], pending["epoch"]);
        assert_eq!(done["revision"], 3);
        assert_eq!(states.project("a", json!({"state":"idle"}), false), done);
    }
    #[test]
    fn background_work_is_visible_but_does_not_block_new_messages() {
        let state = SessionSnapshots::default().project(
            "a",
            json!({"state":"idle", "tools":{"t":{"id":"t","status":"in_progress"}}}),
            false,
        );
        assert_eq!(state["phase"], "background_tools");
        assert_eq!(state["actions"]["send"], true);
        assert_eq!(state["state"], "idle");
    }
    #[test]
    fn approval_is_shown_only_for_a_registered_request() {
        let states = SessionSnapshots::default();
        let relayed = states.project(
            "a",
            json!({"state":"active","tools":{"t":{"id":"t"}}}),
            true,
        );
        assert_eq!(relayed["label"], "Running tools…");
        let registered = states.project(
            "a",
            json!({"state":"active","requests":[{"waitId":"w","kind":"agent-permission"}]}),
            true,
        );
        assert_eq!(registered["label"], "Waiting for approval");
        assert_eq!(registered["actions"]["reply"], true);
    }
    #[test]
    fn cancel_and_unfamiliar_states_are_never_hidden() {
        let states = SessionSnapshots::default();
        let stopping = states.project(
            "a",
            json!({"state":"active","operation":"cancelling"}),
            true,
        );
        assert_eq!(stopping["phase"], "cancelling");
        assert_eq!(stopping["actions"]["cancel"], false);
        let unknown = states.project(
            "a",
            json!({"state":"unknown","providerState":"rate_limited"}),
            false,
        );
        assert_eq!(unknown["label"], "Runtime: rate_limited");
        assert_eq!(unknown["actions"]["send"], false);
        let unknown_pending = states.project(
            "a",
            json!({"state":"unknown","providerState":"rate_limited","operation":"prompt"}),
            true,
        );
        assert_eq!(unknown_pending["label"], "Runtime: rate_limited");
        assert_eq!(unknown_pending["actions"]["send"], false);
    }
}
