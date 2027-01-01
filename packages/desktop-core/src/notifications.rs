//! Only the originating document can resolve an opaque handle to a conversation.
use axum::http::StatusCode;
use std::{collections::HashMap, sync::Mutex};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Status,
    Request,
    Show {
        id: Uuid,
        title: String,
        body: String,
    },
    Close {
        id: Uuid,
    },
}

impl Action {
    pub(crate) fn parse(bytes: &[u8]) -> Result<Self, StatusCode> {
        let action = serde_json::from_slice(bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
        if let Self::Show { title, body, .. } = &action
            && (title.chars().count() > 160 || body.chars().count() > 500)
        {
            return Err(StatusCode::BAD_REQUEST);
        }
        Ok(action)
    }
}

struct Pending {
    generation: Uuid,
    cancel: CancellationToken,
}
#[derive(Default)]
pub struct Live(Mutex<HashMap<Uuid, Pending>>);

impl Live {
    pub fn reserve(
        &self,
        id: Uuid,
        session: &CancellationToken,
    ) -> Result<(Uuid, CancellationToken), StatusCode> {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if session.is_cancelled() {
            return Err(StatusCode::UNAUTHORIZED);
        }
        if current.contains_key(&id) {
            return Err(StatusCode::CONFLICT);
        }
        if current.len() >= 50 {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let generation = Uuid::new_v4();
        let cancel = session.child_token();
        current.insert(
            id,
            Pending {
                generation,
                cancel: cancel.clone(),
            },
        );
        Ok((generation, cancel))
    }
    /// Resolve an OS identifier without allowing an old notification to
    /// target a reused document handle. There are at most 50 live entries.
    pub fn resolve(&self, generation: Uuid) -> Option<Uuid> {
        self.0.lock().ok()?.iter().find_map(|(&id, pending)| {
            (pending.generation == generation && !pending.cancel.is_cancelled()).then_some(id)
        })
    }

    /// Recheck the generation when dispatching a queued native callback.
    pub fn remove(&self, id: Uuid, generation: Uuid) -> bool {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if current.get(&id).is_none_or(|p| p.generation != generation) {
            return false;
        }
        let Some(pending) = current.remove(&id) else {
            return false;
        };
        let live = !pending.cancel.is_cancelled();
        pending.cancel.cancel();
        live
    }
    /// Only an active document can request a close by its renderer handle.
    pub fn close(&self, id: Uuid, session: &CancellationToken) -> Option<Uuid> {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if session.is_cancelled() {
            return None;
        }
        let pending = current.remove(&id)?;
        pending.cancel.cancel();
        Some(pending.generation)
    }

    /// Return the native identifiers to withdraw from the notification center.
    pub fn clear(&self) -> Vec<Uuid> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .drain()
            .map(|(_, pending)| {
                pending.cancel.cancel();
                pending.generation
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notification_commands_validate_handles_and_unicode_limits_before_dispatch() {
        let id = Uuid::new_v4();
        let show = |title, body| {
            let json = serde_json::json!({"action":"show", "id":id, "title":"雪".repeat(title), "body":"🌕".repeat(body)});
            Action::parse(&serde_json::to_vec(&json).unwrap())
        };
        assert!(matches!(show(160, 500), Ok(Action::Show { id: handle, .. }) if id == handle));
        assert!(matches!(show(161, 0), Err(StatusCode::BAD_REQUEST)));
        assert!(matches!(show(0, 501), Err(StatusCode::BAD_REQUEST)));
        assert!(Action::parse(br#"{"action":"close","id":"invalid"}"#).is_err());
    }

    #[test]
    fn stale_events_cannot_open_the_next_account_or_reused_handle() {
        let live = Live::default();
        let session = CancellationToken::new();
        let id = Uuid::new_v4();
        let (generation, token) = live.reserve(id, &session).unwrap();
        assert_eq!(live.resolve(generation), Some(id));
        assert!(live.reserve(id, &session).is_err());
        session.cancel();
        assert_eq!(live.resolve(generation), None);
        assert_eq!(live.clear(), [generation]);
        assert!(token.is_cancelled());
        assert!(live.reserve(id, &session).is_err());
        let other = CancellationToken::new();
        let (next, _) = live.reserve(id, &other).unwrap();
        assert_eq!(live.resolve(generation), None);
        assert_eq!(live.close(id, &session), None);
        assert!(!live.remove(id, generation));
        assert_eq!(live.resolve(next), Some(id));
        assert!(live.remove(id, next));
        assert!(!live.remove(id, next));
        let (pending, token) = live.reserve(id, &other).unwrap();
        assert_eq!(live.close(id, &other), Some(pending));
        assert!(token.is_cancelled());
        assert_eq!(live.resolve(pending), None);
    }
}
